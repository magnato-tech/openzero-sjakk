import {
  collection,
  doc,
  setDoc,
  getDocs,
  serverTimestamp,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  SerializedLabCheckpoint,
  BlockMeasurementRow,
  TrainingEffort50To60Row,
  FrozenGenerationModel,
  FiveByFiveTrainingLab,
  StopPointMetadata,
  SavedBotGenerationEntry,
  LabRunExtras,
  LearningOptions,
  GenerationOptions,
} from './trainerCore';

const DB_NAME = 'openzero_5x5_lab_db';
const DB_VERSION = 1;
const STORE_NAME = 'checkpoints';

const KEY_CURRENT = 'checkpoint_current';
const KEY_PREVIOUS = 'checkpoint_previous';

function sanitizeFirestoreId(raw: string): string {
  const cleaned = (raw || 'default_id')
    .replace(/æ/gi, 'ae')
    .replace(/ø/gi, 'o')
    .replace(/å/gi, 'a')
    .replace(/[^a-zA-Z0-9_-]/g, '_');
  return cleaned.slice(0, 120) || 'default_id';
}

function openCheckpointDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const dbInstance = request.result;
      if (!dbInstance.objectStoreNames.contains(STORE_NAME)) {
        dbInstance.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function isValidCheckpoint(ckpt: unknown): ckpt is SerializedLabCheckpoint {
  if (!ckpt || typeof ckpt !== 'object') return false;
  const obj = ckpt as Partial<SerializedLabCheckpoint>;
  return !!obj.candidate && Array.isArray(obj.references);
}

// Plan 029: vektene til hver frossen generasjon lagres én gang under sin egen nøkkel, ikke i hvert checkpoint.
const KEY_MODEL_PREFIX = 'checkpoint_model_';
// Sidekanal: checksum for vektene som ligger under checkpoint_model_<refId>. Gjør det billig å se om en
// ref med samme refId har fått nye vekter, uten å lese hele modellen.
const KEY_MODEL_SUM_PREFIX = 'checkpoint_modelsum_';

/** Ref uten vekter. Metadata beholdes; vektene hentes fra checkpoint_model_<refId> ved lasting. */
type SlimFrozenRef = Omit<FrozenGenerationModel, 'weights'> & { weightsInSeparateKey: true };
type SlimCheckpoint = Omit<SerializedLabCheckpoint, 'references'> & { references: SlimFrozenRef[] };

/**
 * Lager en grunn kopi av checkpointet som lagres i IndexedDB: alle felt beholdes, men vektene er
 * fjernet fra hver frossen generasjon. Eksport til fil (serializeCheckpoint) endres ikke.
 */
function toSlimCheckpoint(checkpoint: SerializedLabCheckpoint): SlimCheckpoint {
  return {
    ...checkpoint,
    references: checkpoint.references.map((ref) => {
      const meta: Partial<FrozenGenerationModel> = { ...ref };
      delete meta.weights;
      return { ...meta, weightsInSeparateKey: true } as SlimFrozenRef;
    }),
  };
}

/**
 * Legger på skriving av en frossen generasjon til checkpoint_model_<refId> bare når det trengs:
 * nøkkelen mangler (ny generasjon), eller checksum i sidekanalen ikke stemmer med ref.weightsChecksum
 * (samme refId, nye vekter). Ellers hoppes ref over, og lagringen blir liten og konstant.
 */
function queueModelWriteIfNeeded(store: IDBObjectStore, ref: FrozenGenerationModel): void {
  const modelKey = `${KEY_MODEL_PREFIX}${ref.refId}`;
  const sumKey = `${KEY_MODEL_SUM_PREFIX}${ref.refId}`;
  const writeModel = () => {
    store.put(ref, modelKey);
    store.put(ref.weightsChecksum, sumKey);
  };
  const keyReq = store.getKey(modelKey);
  keyReq.onsuccess = () => {
    if (keyReq.result === undefined) {
      writeModel();
      return;
    }
    const sumReq = store.get(sumKey);
    sumReq.onsuccess = () => {
      if (sumReq.result !== ref.weightsChecksum) writeModel();
    };
  };
}

/** Kobler hver frossen generasjon med vekter til sin modellnøkkel (se queueModelWriteIfNeeded). */
function queueModelWritesForCheckpoint(store: IDBObjectStore, checkpoint: SerializedLabCheckpoint): void {
  if (!Array.isArray(checkpoint.references)) return;
  for (const ref of checkpoint.references) {
    if (ref && ref.refId && ref.weights) {
      queueModelWriteIfNeeded(store, ref);
    }
  }
}

/**
 * Lagrer checkpoint i IndexedDB under `checkpoint_current` (med backup i `checkpoint_previous`).
 * Vektene for frosne generasjoner ligger i egne nøkler `checkpoint_model_<refId>` og skrives bare én gang
 * per generasjon (plan 029), slik at lagringen ikke vokser med antall botter.
 */
export async function saveAtomicCheckpointToIDB(
  checkpoint: SerializedLabCheckpoint
): Promise<{ savedAt: string; hasPreviousBackup: boolean }> {
  const idb = await openCheckpointDB();
  return new Promise((resolve, reject) => {
    const tx = idb.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);

    const getCurrentReq = store.get(KEY_CURRENT);
    let hadCurrent = false;

    getCurrentReq.onsuccess = () => {
      const existingCurrent = getCurrentReq.result;
      if (isValidCheckpoint(existingCurrent)) {
        hadCurrent = true;
        store.put(existingCurrent, KEY_PREVIOUS);
      }
      store.put(toSlimCheckpoint(checkpoint), KEY_CURRENT);
      queueModelWritesForCheckpoint(store, checkpoint);
    };

    tx.oncomplete = () => {
      idb.close();
      resolve({ savedAt: checkpoint.savedAt, hasPreviousBackup: hadCurrent });
    };
    tx.onerror = () => {
      idb.close();
      reject(tx.error);
    };
  });
}

/**
 * Laster inn en spesifikk frossen generasjonsmodell fra IndexedDB via dens `checkpointKey` (f.eks. `checkpoint_model_M1`).
 */
export async function loadModelGenerationFromIDB(
  checkpointKey: string
): Promise<FrozenGenerationModel | null> {
  try {
    const idb = await openCheckpointDB();
    return await new Promise((resolve, reject) => {
      const tx = idb.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(checkpointKey);
      req.onsuccess = () => {
        idb.close();
        const res = req.result as FrozenGenerationModel | undefined;
        if (res && typeof res === 'object' && res.refId && res.weights) {
          resolve(res);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => {
        idb.close();
        reject(req.error);
      };
    });
  } catch {
    return null;
  }
}

/**
 * Synkroniserer bottenes konfigurasjon, identitet, intern 5×5 Elo og metadata til Firestore
 * (`/labTrainingRuns/{runDocId}` og `/labBotGenerations/{genDocId}`), koblet til riktig checkpointKey.
 */
export async function syncLabMetadataToFirestore(
  lab: FiveByFiveTrainingLab
): Promise<{ synced: boolean; savedAtIso: string; syncedCount: number }> {
  const savedAtIso = lab.lastSavedAt || new Date().toISOString();
  lab.markSavedAt(savedAtIso);

  const safeRunId = sanitizeFirestoreId(lab.runId);
  const botEntries = lab.getSavedBotsAndGenerationsList();
  const activeRef = lab.getActiveReference();

  try {
    // 1. Lagre kjøringskonfigurasjon og peker til aktivt checkpoint i /labTrainingRuns/{runDocId}
    const runDocRef = doc(db, 'labTrainingRuns', safeRunId);
    const runPayload = {
      runId: safeRunId,
      seed: Math.max(0, Math.min(2147483647, Math.round(lab.seed))),
      boardFormat: '5x5',
      activeReferenceId: sanitizeFirestoreId(activeRef.refId),
      candidateModelVersion: lab.candidate.getModelVersionLabel().slice(0, 128),
      candidateWeightsChecksum: Math.max(
        0,
        Math.min(2147483647, Math.round(lab.candidate.onlineNet.getWeightsChecksum()))
      ),
      totalTrainingGames: Math.max(0, Math.min(10000000, Math.round(lab.totalTrainingGames))),
      elapsedTrainingMs: Math.max(0, Math.min(1000000000, Math.round(lab.elapsedTrainingMs))),
      completedBlocksCount: Math.max(0, Math.min(100000, Math.round(lab.blockCounter))),
      generationsCount: Math.max(1, Math.min(10000, Math.round(lab.references.length))),
      decidedGamesPerBlock: Math.max(
        1,
        Math.min(10000, Math.round(lab.params.decidedGamesPerBlock))
      ),
      learningRateMicro: Math.max(
        0,
        Math.min(1000000, Math.round(lab.params.learningRate * 1000000))
      ),
      checkpointKey: KEY_CURRENT,
      lastStopReason: (lab.lastStopReason || '').slice(0, 400),
      lastSavedIso: savedAtIso.slice(0, 64),
      isPublic: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(runDocRef, runPayload);

    // 2. Lagre hver bot og generasjon (kandidat + M0, M1, M2 ...) i /labBotGenerations/{genDocId}
    for (const entry of botEntries) {
      const safeBotKey = sanitizeFirestoreId(entry.botKey);
      const genDocId = sanitizeFirestoreId(`${safeRunId}_${safeBotKey}`);
      const genDocRef = doc(db, 'labBotGenerations', genDocId);

      const genPayload = {
        botKey: safeBotKey,
        runId: safeRunId,
        name: entry.name.slice(0, 128),
        modelVersionId: entry.modelVersionId.slice(0, 128),
        boardFormat: '5x5',
        gamesPlayedInFormat: Math.max(
          0,
          Math.min(10000000, Math.round(entry.gamesPlayedInFormat))
        ),
        decidedGamesPlayed: Math.max(
          0,
          Math.min(10000000, Math.round(entry.decidedGamesInFormat))
        ),
        cumulativeTrainingGames: Math.max(
          0,
          Math.min(10000000, Math.round(entry.cumulativeTrainingGames))
        ),
        cumulativeOptimizerSteps: Math.max(
          0,
          Math.min(100000000, Math.round(entry.cumulativeOptimizerSteps))
        ),
        cumulativeTrainingMs: Math.max(
          0,
          Math.min(1000000000, Math.round(entry.cumulativeTrainingMs))
        ),
        eloRating:
          entry.eloRating === null
            ? -1
            : Math.max(0, Math.min(5000, Math.round(entry.eloRating))),
        eloLabel: (entry.eloLabel || 'Ikke beregnet').slice(0, 64),
        eloExplanation: (entry.eloExplanation || 'Ikke beregnet').slice(0, 400),
        statusLabel: entry.status.slice(0, 64),
        weightsChecksum: Math.max(0, Math.min(2147483647, Math.round(entry.weightsChecksum))),
        checkpointKey: sanitizeFirestoreId(entry.checkpointKey),
        lastSavedIso: (entry.lastSavedAt || savedAtIso).slice(0, 64),
        isPublic: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(genDocRef, genPayload);
    }

    return { synced: true, savedAtIso, syncedCount: botEntries.length };
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.WRITE, 'labBotGenerations');
    } catch {
      // Fortsett lokalt dersom nettverket er frakoblet
    }
    return { synced: false, savedAtIso, syncedCount: 0 };
  }
}

/**
 * Henter lagrede botter og generasjoner fra Firestore (`/labBotGenerations`).
 */
export async function fetchSavedBotGenerationsFromFirestore(): Promise<
  Array<{
    botKey: string;
    runId: string;
    name: string;
    modelVersionId: string;
    boardFormat: string;
    gamesPlayedInFormat: number;
    decidedGamesPlayed: number;
    cumulativeTrainingGames: number;
    cumulativeOptimizerSteps: number;
    cumulativeTrainingMs: number;
    eloRating: number | null;
    eloLabel: string;
    eloExplanation: string;
    statusLabel: string;
    weightsChecksum: number;
    checkpointKey: string;
    lastSavedIso: string;
  }>
> {
  try {
    const snap = await getDocs(collection(db, 'labBotGenerations'));
    const items: Array<{
      botKey: string;
      runId: string;
      name: string;
      modelVersionId: string;
      boardFormat: string;
      gamesPlayedInFormat: number;
      decidedGamesPlayed: number;
      cumulativeTrainingGames: number;
      cumulativeOptimizerSteps: number;
      cumulativeTrainingMs: number;
      eloRating: number | null;
      eloLabel: string;
      eloExplanation: string;
      statusLabel: string;
      weightsChecksum: number;
      checkpointKey: string;
      lastSavedIso: string;
    }> = [];
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      if (d && d.isPublic) {
        items.push({
          botKey: String(d.botKey || ''),
          runId: String(d.runId || ''),
          name: String(d.name || ''),
          modelVersionId: String(d.modelVersionId || ''),
          boardFormat: String(d.boardFormat || '5x5'),
          gamesPlayedInFormat: Number(d.gamesPlayedInFormat || 0),
          decidedGamesPlayed: Number(d.decidedGamesPlayed || 0),
          cumulativeTrainingGames: Number(d.cumulativeTrainingGames || 0),
          cumulativeOptimizerSteps: Number(d.cumulativeOptimizerSteps || 0),
          cumulativeTrainingMs: Number(d.cumulativeTrainingMs || 0),
          eloRating: Number(d.eloRating) >= 0 ? Number(d.eloRating) : null,
          eloLabel: String(d.eloLabel || 'Ikke beregnet'),
          eloExplanation: String(d.eloExplanation || ''),
          statusLabel: String(d.statusLabel || 'Arkivert'),
          weightsChecksum: Number(d.weightsChecksum || 0),
          checkpointKey: String(d.checkpointKey || KEY_CURRENT),
          lastSavedIso: String(d.lastSavedIso || ''),
        });
      }
    });
    return items;
  } catch {
    return [];
  }
}

/**
 * Lagrer både komplett checkpoint i IndexedDB og synkroniserer bot-/generasjonsmetadata til Firestore.
 */
export async function saveCompleteLabStateAndSyncFirestore(
  lab: FiveByFiveTrainingLab,
  maxReplayEntries: number = 30000
): Promise<{
  savedAt: string;
  hasPreviousBackup: boolean;
  firestoreSynced: boolean;
  syncedGenerationsCount: number;
}> {
  const ckpt = lab.serializeCheckpoint(maxReplayEntries);
  const idbRes = await saveAtomicCheckpointToIDB(ckpt);
  const fsRes = await syncLabMetadataToFirestore(lab);
  return {
    savedAt: idbRes.savedAt,
    hasPreviousBackup: idbRes.hasPreviousBackup,
    firestoreSynced: fsRes.synced,
    syncedGenerationsCount: fsRes.syncedCount,
  };
}

/**
 * Lagrer modell og komplett treningstilstand for et spesifikt stopp-punkt i IndexedDB
 * (både som aktiv checkpoint og under nøkkelen `checkpoint_stop_<stopPointId>`).
 */
export async function saveStopPointCheckpointToIDB(
  stopPointId: string,
  checkpoint: SerializedLabCheckpoint
): Promise<void> {
  const idb = await openCheckpointDB();
  return new Promise((resolve, reject) => {
    const tx = idb.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);

    const getCurrentReq = store.get(KEY_CURRENT);
    getCurrentReq.onsuccess = () => {
      const existingCurrent = getCurrentReq.result;
      if (isValidCheckpoint(existingCurrent)) {
        store.put(existingCurrent, KEY_PREVIOUS);
      }
      const slim = toSlimCheckpoint(checkpoint);
      store.put(slim, KEY_CURRENT);
      store.put(slim, `checkpoint_stop_${stopPointId}`);
      queueModelWritesForCheckpoint(store, checkpoint);
    };

    tx.oncomplete = () => {
      idb.close();
      resolve();
    };
    tx.onerror = () => {
      idb.close();
      reject(tx.error);
    };
  });
}

/**
 * Laster inn modell og treningstilstand fra et spesifikt lagret stopp-punkt i IndexedDB.
 */
/**
 * Leser ett checkpoint rått fra IndexedDB (uten å hente vekter). Kan være slankt (plan 029) eller gammelt format.
 */
async function readRawCheckpointByKey(key: string): Promise<SerializedLabCheckpoint | null> {
  try {
    const idb = await openCheckpointDB();
    return await new Promise((resolve, reject) => {
      const tx = idb.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => {
        idb.close();
        const res = req.result;
        if (isValidCheckpoint(res)) {
          resolve(res);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => {
        idb.close();
        reject(req.error);
      };
    });
  } catch {
    return null;
  }
}

/**
 * Fyller inn vektene for slanke refs fra checkpoint_model_<refId>, én ref om gangen (plan 029).
 * Returnerer null hvis en modellnøkkel mangler, slik at lasteren kan falle tilbake til forrige checkpoint.
 * Gamle checkpoints med vekter inni returneres uendret.
 */
async function hydrateCheckpointWeights(
  ckpt: SerializedLabCheckpoint
): Promise<SerializedLabCheckpoint | null> {
  const refs: FrozenGenerationModel[] = [];
  for (const ref of ckpt.references) {
    if (ref.weights) {
      refs.push(ref);
      continue;
    }
    const model = await loadModelGenerationFromIDB(`${KEY_MODEL_PREFIX}${ref.refId}`);
    if (!model || !model.weights) return null;
    // Hvis nøkkelen er skrevet over med nye vekter etter dette checkpointet (f.eks. previous mot current),
    // er checkpointet ugyldig. Da laster vi ikke feil vekter stille.
    if (model.weightsChecksum !== ref.weightsChecksum) return null;
    // Metadata fra checkpointet er fasit (den kan ha endret seg uten nye vekter); vektene kommer fra modellnøkkelen
    refs.push({ ...ref, weights: model.weights });
  }
  return { ...ckpt, references: refs };
}

/**
 * Laster inn modell og treningstilstand fra et spesifikt lagret stopp-punkt i IndexedDB.
 */
export async function loadStopPointCheckpointFromIDB(
  stopPointId: string
): Promise<SerializedLabCheckpoint | null> {
  const raw = await readRawCheckpointByKey(`checkpoint_stop_${stopPointId}`);
  if (!raw) return null;
  try {
    return await hydrateCheckpointWeights(raw);
  } catch {
    return null;
  }
}

export async function loadCheckpointFromIDB(
  slot: 'current' | 'previous' = 'current'
): Promise<SerializedLabCheckpoint | null> {
  const raw = await readRawCheckpointByKey(slot === 'current' ? KEY_CURRENT : KEY_PREVIOUS);
  if (!raw) return null;
  try {
    return await hydrateCheckpointWeights(raw);
  } catch {
    return null;
  }
}

/** Nøkler for de to løpene i A/B-sammenligning (plan 034). Dagens checkpoint_current røres ikke. */
export const RUN_SLOT_KEY_A = 'checkpoint_run_A';
export const RUN_SLOT_KEY_B = 'checkpoint_run_B';

/** Metadata for ett løp som lagres sammen med checkpointet (valg, aktiv klokketid, serie). */
export interface RunSlotMeta {
  series: 'A' | 'B';
  learning: LearningOptions;
  generation: GenerationOptions;
  /** Aktiv klokketid for løpet (ms). Bare tid mens løpet var aktivt. */
  elapsedMs: number;
  /** Maks generasjonsnummer ved start (delt startpunkt). Brukes til å telle nye generasjoner. */
  sharedGenerationNumber: number;
  /** Partier i delt startpunkt (telles ikke som partier i løpet). */
  startGamesPlayed: number;
}

/** Et løp lagret i IndexedDB: slankt checkpoint med tilleggstilstand og metadata. */
export interface RunSlotStored extends SerializedLabCheckpoint {
  runExtras?: LabRunExtras;
  runMeta?: RunSlotMeta;
}

/**
 * Lagrer ett A/B-løp under sin egen nøkkel (checkpoint_run_A eller checkpoint_run_B) i slank form (plan 029).
 * Vektene for frosne generasjoner ligger i checkpoint_model_<refId>, og refId med suffiks (M119B) er unike.
 */
export async function saveRunSlotToIDB(slotKey: string, ckpt: RunSlotStored): Promise<void> {
  const idb = await openCheckpointDB();
  return new Promise((resolve, reject) => {
    const tx = idb.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    // toSlimCheckpoint kopierer alle felt (også runExtras og runMeta), bare vektene fjernes.
    store.put(toSlimCheckpoint(ckpt), slotKey);
    queueModelWritesForCheckpoint(store, ckpt);
    tx.oncomplete = () => {
      idb.close();
      resolve();
    };
    tx.onerror = () => {
      idb.close();
      reject(tx.error);
    };
  });
}

/** Laster et A/B-løp fra IndexedDB og fyller inn vektene fra checkpoint_model_<refId>. Null hvis mangler. */
export async function loadRunSlotFromIDB(slotKey: string): Promise<RunSlotStored | null> {
  const raw = await readRawCheckpointByKey(slotKey);
  if (!raw) return null;
  try {
    return (await hydrateCheckpointWeights(raw)) as RunSlotStored | null;
  } catch {
    return null;
  }
}

/**
 * Laster inn siste gyldige treningstilstand automatisk når appen åpnes (prøver `current`, med fallback til `previous`).
 */
export async function loadLatestValidCheckpointFromIDB(): Promise<{
  checkpoint: SerializedLabCheckpoint | null;
  slotUsed: 'current' | 'previous' | null;
}> {
  const current = await loadCheckpointFromIDB('current');
  if (current) {
    return { checkpoint: current, slotUsed: 'current' };
  }
  const previous = await loadCheckpointFromIDB('previous');
  if (previous) {
    return { checkpoint: previous, slotUsed: 'previous' };
  }
  return { checkpoint: null, slotUsed: null };
}

export async function getCheckpointMetadataFromIDB(): Promise<{
  hasCurrent: boolean;
  currentSavedAt: string | null;
  currentGames: number;
  currentStopReason: string | null;
  hasPrevious: boolean;
  previousSavedAt: string | null;
  previousGames: number;
}> {
  // Lest rått (uten vekter): metadata trenger ikke alle generasjonene, og den kalles etter hver lagring
  const current = await readRawCheckpointByKey(KEY_CURRENT);
  const previous = await readRawCheckpointByKey(KEY_PREVIOUS);
  return {
    hasCurrent: !!current,
    currentSavedAt: current ? current.savedAt : null,
    currentGames: current ? current.totalTrainingGames : 0,
    currentStopReason: current?.lastStopReason || null,
    hasPrevious: !!previous,
    previousSavedAt: previous ? previous.savedAt : null,
    previousGames: previous ? previous.totalTrainingGames : 0,
  };
}

export async function clearCheckpointsInIDB(): Promise<void> {
  const idb = await openCheckpointDB();
  return new Promise((resolve, reject) => {
    const tx = idb.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.clear();
    tx.oncomplete = () => {
      idb.close();
      resolve();
    };
    tx.onerror = () => {
      idb.close();
      reject(tx.error);
    };
  });
}

export function downloadStopPointsCsv(stopPoints: StopPointMetadata[]): void {
  const headers = [
    'stop_point_number',
    'stop_point_id',
    'run_id',
    'trigger_type',
    'stop_reason',
    'total_training_games',
    'elapsed_training_ms',
    'completed_blocks_count',
    'incomplete_blocks_count',
    'active_reference_id',
    'candidate_model_version',
    'candidate_weights_checksum',
    'timestamp',
  ];
  const lines = [headers.join(',')];
  for (const sp of stopPoints) {
    lines.push(
      [
        sp.stopPointNumber,
        `"${sp.stopPointId}"`,
        `"${sp.runId}"`,
        sp.triggerType,
        `"${(sp.stopReason || '').replace(/"/g, '""')}"`,
        sp.totalTrainingGames,
        Math.round(sp.elapsedTrainingMs),
        sp.completedBlocksCount,
        sp.incompleteBlocksCount,
        sp.activeReferenceId,
        `"${sp.candidateModelVersion || ''}"`,
        sp.candidateWeightsChecksum || 0,
        `"${sp.timestamp}"`,
      ].join(',')
    );
  }
  triggerFileDownload(
    lines.join('\n'),
    `openzero_5x5_stopp_punkter_${stopPoints.length}.csv`,
    'text/csv;charset=utf-8;'
  );
}

function triggerFileDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function downloadCheckpointFile(checkpoint: SerializedLabCheckpoint): void {
  const json = JSON.stringify(checkpoint, null, 2);
  triggerFileDownload(
    json,
    `openzero_5x5_checkpoint_${checkpoint.runId || 'run'}_games_${checkpoint.totalTrainingGames}.json`,
    'application/json'
  );
}

/**
 * Eksporterer blokkresultater (både fullførte og eventuelle ufullførte blokker ved stopp) til CSV.
 */
export function downloadEvaluationsCsv(rows: BlockMeasurementRow[]): void {
  const headers = [
    'run_id',
    'block_number',
    'block_in_generation_number',
    'block_status',
    'reference_id',
    'candidate_model_version',
    'promoted_model_version',
    'wins',
    'losses',
    'draws',
    'decided_games',
    'total_block_games',
    'win_rate_seire_delt_pa_avgjorte',
    'ci_lower',
    'ci_upper',
    'total_training_games',
    'candidate_games_played',
    'candidate_decided_games_played',
    'candidate_training_moves',
    'candidate_optimizer_steps',
    'candidate_optimizer_steps_in_block',
    'elapsed_training_ms',
    'block_duration_ms',
    'avg_game_plies',
    'unique_games_count',
    'tie_break_count',
    'draws_3x_repetition',
    'draws_50_move',
    'draws_max_length',
    'draws_stalemate',
    'hold_out_probe_accuracy',
    'weight_norm_l2',
    'saturation_fraction',
    'timestamp',
  ];

  const lines = [headers.join(',')];
  for (const r of rows) {
    lines.push(
      [
        `"${r.runId || ''}"`,
        r.blockNumber,
        r.blockInGenerationNumber,
        r.isComplete ? 'Fullfort' : 'Ufullfort_gir_ikke_opprykk',
        r.referenceId,
        `"${r.candidateModelVersion}"`,
        r.promotedModelVersion || '',
        r.wins,
        r.losses,
        r.draws,
        r.decidedGames,
        r.totalBlockGames,
        r.winRate.toFixed(4),
        r.ciLower.toFixed(4),
        r.ciUpper.toFixed(4),
        r.totalTrainingGames,
        r.candidateGamesPlayed,
        r.candidateDecidedGamesPlayed,
        r.candidateTrainingMoves,
        r.candidateOptimizerSteps,
        r.candidateOptimizerStepsInBlock ?? 0,
        Math.round(r.elapsedTrainingMs || 0),
        Math.round(r.blockDurationMs || 0),
        r.avgGamePlies.toFixed(2),
        r.uniqueGamesCount,
        r.tieBreakCount,
        r.draws3xRepetition,
        r.draws50Move,
        r.drawsMaxLength,
        r.drawsStalemate,
        r.holdOutProbeAccuracy.toFixed(4),
        r.weightNormL2.toFixed(4),
        r.saturationFraction.toFixed(4),
        `"${r.timestamp}"`,
      ].join(',')
    );
  }

  triggerFileDownload(
    lines.join('\n'),
    `openzero_5x5_blokkresultater_${rows.length}_rader.csv`,
    'text/csv;charset=utf-8;'
  );
}

/**
 * Eksporterer tabellen «Treningsmengde fra 50 % til 60 %» per referansegenerasjon (M0, M1, M2...) til CSV.
 */
export function downloadTrainingEffort50To60Csv(rows: TrainingEffort50To60Row[]): void {
  const headers = [
    'run_id',
    'reference_id',
    'target_next_reference_id',
    'status',
    'first_50_block_number',
    'first_50_win_rate',
    'first_50_model_id',
    'first_60_block_number',
    'first_60_win_rate',
    'first_60_model_id',
    'both_thresholds_in_same_block',
    'threshold_note',
    'decided_games_between_50_and_60',
    'total_games_incl_draws_between_50_and_60',
    'draws_between_50_and_60',
    'training_ms_between_50_and_60',
    'optimizer_steps_between_50_and_60',
    'cumulative_decided_games_to_60',
    'cumulative_total_games_incl_draws_to_60',
    'cumulative_optimizer_steps_to_60',
    'cumulative_training_ms_to_60',
    'global_training_games_at_60',
    'global_optimizer_steps_at_60',
    'global_elapsed_ms_at_60',
  ];

  const lines = [headers.join(',')];
  for (const r of rows) {
    lines.push(
      [
        `"${r.runId}"`,
        r.referenceId,
        r.targetNextReferenceId,
        `"${r.status}"`,
        r.first50BlockNumber ?? '',
        r.first50WinRate !== null ? r.first50WinRate.toFixed(4) : '',
        `"${r.first50ModelId || ''}"`,
        r.first60BlockNumber ?? '',
        r.first60WinRate !== null ? r.first60WinRate.toFixed(4) : '',
        `"${r.first60ModelId || ''}"`,
        r.bothThresholdsInSameBlock ? 'JA' : 'NEI',
        `"${r.thresholdNote || ''}"`,
        r.decidedGamesBetween50And60 ?? '',
        r.totalGamesBetween50And60 ?? '',
        r.drawsBetween50And60 ?? '',
        r.trainingMsBetween50And60 !== null ? Math.round(r.trainingMsBetween50And60) : '',
        r.optimizerStepsBetween50And60 ?? '',
        r.cumulativeDecidedGamesTo60 ?? '',
        r.cumulativeTotalGamesTo60 ?? '',
        r.cumulativeOptimizerStepsTo60 ?? '',
        r.cumulativeTrainingMsTo60 !== null ? Math.round(r.cumulativeTrainingMsTo60) : '',
        r.globalTrainingGamesAt60 ?? '',
        r.globalOptimizerStepsAt60 ?? '',
        r.globalElapsedMsAt60 !== null ? Math.round(r.globalElapsedMsAt60) : '',
      ].join(',')
    );
  }

  triggerFileDownload(
    lines.join('\n'),
    `openzero_5x5_treningsmengde_50_til_60_${rows.length}_generasjoner.csv`,
    'text/csv;charset=utf-8;'
  );
}

/**
 * Eksporterer botliste og generasjonshistorikk (inkl. lærende kandidat og M0, M1, M2 ...) til CSV.
 */
export function downloadSavedBotGenerationsCsv(entries: SavedBotGenerationEntry[]): void {
  const headers = [
    'm_number',
    'bot_key',
    'name',
    'generation_id',
    'opponent_m_number',
    'model_version_id',
    'board_format',
    'sim_wins_vs_opponent',
    'sim_losses_vs_opponent',
    'sim_draws_vs_opponent',
    'sim_decided_vs_opponent',
    'sim_win_rate_vs_opponent',
    'games_played_in_format',
    'decided_games_in_format',
    'draws_in_format',
    'cumulative_training_games',
    'cumulative_decided_games',
    'cumulative_optimizer_steps',
    'cumulative_training_ms',
    'estimated_sim_elo',
    'elo_delta_from_opponent',
    'elo_delta_from_m0',
    'elo_ci_95_lower',
    'elo_ci_95_upper',
    'internal_5x5_elo_label',
    'internal_5x5_elo_explanation',
    'status',
    'last_saved_at',
    'checkpoint_key',
    'weights_checksum',
  ];

  const lines = [headers.join(',')];
  for (const e of entries) {
    lines.push(
      [
        `"${e.mNumber}"`,
        `"${e.botKey}"`,
        `"${e.name.replace(/"/g, '""')}"`,
        `"${e.generationId}"`,
        `"${e.opponentMNumber || 'Startanker'}"`,
        `"${e.modelVersionId}"`,
        `"${e.boardFormat}"`,
        e.simWinsAgainstOpponent,
        e.simLossesAgainstOpponent,
        e.simDrawsAgainstOpponent,
        e.simDecidedAgainstOpponent,
        e.simWinRateAgainstOpponent !== null ? e.simWinRateAgainstOpponent.toFixed(4) : '',
        e.gamesPlayedInFormat,
        e.decidedGamesInFormat,
        e.drawsInFormat,
        e.cumulativeTrainingGames,
        e.cumulativeDecidedGames,
        e.cumulativeOptimizerSteps,
        Math.round(e.cumulativeTrainingMs),
        e.estimatedSimElo,
        e.eloDeltaFromOpponent !== null ? e.eloDeltaFromOpponent : '',
        e.eloDeltaFromM0,
        e.eloCiLower !== null ? e.eloCiLower : '',
        e.eloCiUpper !== null ? e.eloCiUpper : '',
        `"${e.eloLabel}"`,
        `"${e.eloExplanation.replace(/"/g, '""')}"`,
        `"${e.status}"`,
        `"${e.lastSavedAt || ''}"`,
        `"${e.checkpointKey}"`,
        e.weightsChecksum,
      ].join(',')
    );
  }

  triggerFileDownload(
    lines.join('\n'),
    `openzero_5x5_botliste_og_generasjonshistorikk_${entries.length}.csv`,
    'text/csv;charset=utf-8;'
  );
}

/**
 * Eksporterer generasjonshistorikk (M0, M1, M2 ...) til CSV.
 */
export function downloadReferenceHistoryCsv(references: FrozenGenerationModel[]): void {
  const headers = [
    'reference_level_id',
    'generation_number',
    'defeated_reference_id',
    'candidate_model_version',
    'wins',
    'losses',
    'draws',
    'decided_games',
    'total_block_games',
    'win_rate_seire_delt_pa_avgjorte',
    'promoted_at_block_number',
    'promoted_at_training_games',
    'promoted_at_decided_games',
    'promoted_at_optimizer_steps',
    'elapsed_training_ms',
    'weights_checksum',
    'timestamp',
  ];

  const lines = [headers.join(',')];
  for (const ref of references) {
    lines.push(
      [
        ref.refId,
        ref.generationNumber,
        ref.defeatedRefId || '',
        `"${ref.candidateModelVersion}"`,
        ref.wins,
        ref.losses,
        ref.draws,
        ref.decidedGames,
        ref.totalBlockGames,
        ref.winRate.toFixed(4),
        ref.promotedAtBlockNumber,
        ref.promotedAtTrainingGames,
        ref.promotedAtDecidedGames,
        ref.promotedAtOptimizerSteps,
        Math.round(ref.elapsedTrainingMs),
        ref.weightsChecksum,
        `"${ref.timestamp}"`,
      ].join(',')
    );
  }

  triggerFileDownload(
    lines.join('\n'),
    `openzero_5x5_generasjonshistorikk_M0_til_M${references.length - 1}.csv`,
    'text/csv;charset=utf-8;'
  );
}

/**
 * Eksporterer en samlet kjøringsrapport (Markdown) for det sammenhengende modellforløpet
 * med konfigurasjon, start- og sluttid, aktiv treningstid, stoppårsak, botliste med intern 5×5 Elo,
 * tabell for 50 % til 60 % per referansegenerasjon og blokkresultater.
 */
export function downloadFullRunReportMarkdown(
  lab: FiveByFiveTrainingLab,
  isRunning: boolean
): void {
  const effortRows = lab.computeTrainingEffort50To60Table(isRunning);
  const botEntries = lab.getSavedBotsAndGenerationsList();
  const incompleteBlocks = lab.getIncompleteBlockSnapshots();
  const activeSec = (lab.elapsedTrainingMs / 1000).toFixed(2);

  const lines: string[] = [
    `# Kjøringsrapport: 5×5 Nevrale Treningslaboratorium (Ett Sammenhengende Modellforløp M0 → M1 → M2 …)`,
    ``,
    `## 1. Kjøringsmetadata og Stoppbetingelser`,
    `- **Kjørings-ID:** \`${lab.runId}\``,
    `- **Starttid:** ${lab.runStartedAt || 'Ikke startet'}`,
    `- **Sluttid:** ${lab.runEndedAt || (isRunning ? 'Pågår' : 'Ikke avsluttet')}`,
    `- **Siste lagringstidspunkt:** ${lab.lastSavedAt || 'Ikke lagret ennå'}`,
    `- **Aktiv treningstid:** ${activeSec} sekunder (${Math.round(lab.elapsedTrainingMs)} ms)`,
    `- **Totalt spilte treningspartier:** ${lab.totalTrainingGames}`,
    `- **Fullførte måleblokker:** ${lab.blockCounter}`,
    `- **Aktiv lærende kandidat:** \`${lab.candidate.getModelVersionLabel()}\` (vektsjekksum: \`${lab.candidate.onlineNet.getWeightsChecksum()}\`)`,
    `- **Aktiv frossen referanse (motpart):** \`${lab.getActiveReference().refId}\` (vektsjekksum: \`${lab.getActiveReference().weightsChecksum}\`)`,
    `- **Stoppårsak:** ${lab.lastStopReason || (isRunning ? 'Kjøring pågår' : 'Ingen stoppbetingelse utløst ennå')}`,
    ``,
    `## 2. Botliste og Generasjonshistorikk (Lærende kandidat og M0, M1, M2 …)`,
    `| Navn | Modell-/Generasjons-ID | Brettformat | Spilte partier i 5×5 | Samlet treningsmengde frem til versjonen | Estimert Elo (Intern 5×5) | Beregningsgrunnlag for 5×5-Elo | Status | Siste lagring |`,
    `|---|---|---|---|---|---|---|---|---|`,
  ];

  for (const e of botEntries) {
    lines.push(
      `| ${e.name} | \`${e.modelVersionId}\` | ${e.boardFormat} | ${e.gamesPlayedInFormat} (${e.decidedGamesInFormat} avgj., ${e.drawsInFormat} remis) | ${e.cumulativeTrainingGames} partier / ${e.cumulativeOptimizerSteps} steg / ${(e.cumulativeTrainingMs / 1000).toFixed(1)}s | **${e.eloLabel}** | ${e.eloExplanation} | ${e.status} | ${e.lastSavedAt || '—'} |`
    );
  }

  lines.push(
    ``,
    `## 3. Treningsmengde fra 50 % til 60 % (per referansegenerasjon)`,
    `| Kjørings-ID | Referanse (Motpart) | Neste Generasjon | Første blokk >= 50 % | Første påfølgende blokk >= 60 % | Avgjorte (50->60%) | Totalt inkl. remis (50->60%) | Tid (50->60%) | Steg (50->60%) | Samlet mot referanse til 60 % (avgjorte / totalt / steg / tid) | Merknad / Status |`,
    `|---|---|---|---|---|---|---|---|---|---|---|`
  );

  for (const r of effortRows) {
    const b50 = r.reached50
      ? `Blokk #${r.first50BlockNumber} (${((r.first50WinRate || 0) * 100).toFixed(1)}%, ${r.first50ModelId})`
      : 'Ikke nådd';
    const b60 = r.reached60
      ? `Blokk #${r.first60BlockNumber} (${((r.first60WinRate || 0) * 100).toFixed(1)}%, ${r.first60ModelId})`
      : 'Ikke nådd';
    const noteStr = r.thresholdNote ? `${r.status} (${r.thresholdNote})` : r.status;
    lines.push(
      `| ${r.runId} | ${r.referenceId} | -> ${r.targetNextReferenceId} | ${b50} | ${b60} | ${r.decidedGamesBetween50And60 ?? '-'} | ${r.totalGamesBetween50And60 ?? '-'} | ${r.trainingMsBetween50And60 !== null ? `${(r.trainingMsBetween50And60 / 1000).toFixed(1)}s` : '-'} | ${r.optimizerStepsBetween50And60 ?? '-'} | ${r.cumulativeDecidedGamesTo60 ?? '-'} avgj. / ${r.cumulativeTotalGamesTo60 ?? '-'} tot. / ${r.cumulativeOptimizerStepsTo60 ?? '-'} steg / ${r.cumulativeTrainingMsTo60 !== null ? `${(r.cumulativeTrainingMsTo60 / 1000).toFixed(1)}s` : '-'} | ${noteStr} |`
    );
  }

  lines.push(
    ``,
    `## 4. Blokkresultater i det sammenhengende modellforløpet`,
    `| Blokk # | Status | Motpart (Referanse) | Kandidatens Modell-ID | Seire | Tap | Remiser | Seiersandel | Totalt partier | Optimizer-steg | Tid |`,
    `|---|---|---|---|---|---|---|---|---|---|---|`
  );

  for (const b of [...lab.blockLog, ...incompleteBlocks]) {
    lines.push(
      `| #${b.blockNumber} | ${b.isComplete ? (b.promotedAfterBlock ? `Fullført -> Frosset som ${b.promotedModelVersion}` : 'Fullført') : 'Ufullført (gir ikke opprykk)'} | ${b.referenceId} | ${b.candidateModelVersion} | ${b.wins} | ${b.losses} | ${b.draws} | ${(b.winRate * 100).toFixed(1)} % (${b.wins}/${b.decidedGames}) | ${b.totalTrainingGames} | ${b.candidateOptimizerSteps} | ${(b.elapsedTrainingMs / 1000).toFixed(1)}s |`
    );
  }

  triggerFileDownload(
    lines.join('\n'),
    `openzero_5x5_rapport_${lab.runId}.md`,
    'text/markdown;charset=utf-8;'
  );
}
