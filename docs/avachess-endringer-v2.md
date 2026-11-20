# AvaChess: endringer for å importere OpenZero 8MV2 (og 8M)

**Dato:** 20. november 2026 · **Fra:** OpenZero · **Til:** AvaChess-teamet
Gjelder `avatarchess`-repoet (`api/bot-library/v1.ts`, `src/server/botLibrary*.ts`, `src/bots/library/trainedBotPackage.ts`, `firebase/firestore.rules`). Ingen kode er endret i AvaChess. Dette er det som må gjøres der.

## 1. Kort svar: endepunktet finnes allerede

AvaChess har allerede biblioteket **`/api/bot-library/v1`** (`GET /brains?board=…`, `GET /brains/{board}/{rating}`, `PUT /brains/{board}/{rating}` med `?dryRun=true`, `POST /brains:validate`, `Authorization: Bearer <BOT_LIBRARY_IMPORT_TOKEN>`, Firestore-samlingen `botLibrary`). Det trenger **ingen nye ruter**. Det som må utvides er hvilke brett det kjenner:

| OpenZero-bot | `board` i stien | `schema` | Status hos AvaChess |
|---|---|---|---|
| 5×5 | `5x5` | `openzero-brain.v1` | støttet |
| **8M** (842 inntak) | `8x8` | `openzero-brain.v1` | **støttet allerede** |
| **8MV2** (2122 inntak, sjakkfakta) | `8x8-v2` | `openzero-brain.v2` | **må legges til** |

Vi sjekket (20.11.2026) at en 8M-pakke fra OpenZero går rett gjennom `validateTrainedBotPackage` slik koden står i dag, så lenge ratingen er ≤ 500. En 8MV2-pakke avvises med de feilene som er listet under.

OpenZero har ingen tjener, så vi **sender ikke selv**. Filen fra OpenZero (Eksport-fanen, brett 8×8, `Type` 8M eller 8MV2) importeres i AvaChess admin eller med `scripts/import-openzero-jsonl.ts`. Filnavn: `openzero-brains-8x8-m-<dato>.jsonl` (8M) og `openzero-brains-8x8-v2-<dato>.jsonl` (8MV2), én pakke per linje.

## 2. Endringer som kreves

### 2.1 `src/bots/library/trainedBotPackage.ts`

```ts
// nytt brett
export const TRAINED_BOT_BOARDS = ['5x5', '8x8', '8x8-v2'] as const;

// ratingstigen utvides fra 100–500 til 100–2000 (partall)
export const TRAINED_BOT_RATING_MAX = 2000;

export const OPENZERO_BRAIN_SCHEMA_V2 = 'openzero-brain.v2' as const;
export const OPENZERO_ENCODING_8X8_V2 = 'openzero-8x8-state2122-d.v1' as const;

// i OPENZERO_BOARD_SPECS:
'8x8-v2': {
  encoding: OPENZERO_ENCODING_8X8_V2,
  inputDim: 2122,
  paramCount: openZeroMlpParamCount(2122),            // 288 385
  paramsByteLength: openZeroMlpParamCount(2122) * 4,  // 1 153 540
},

// isTrainedBotBoard: godta '8x8-v2'

// schema per brett
export function schemaForBoard(board: TrainedBotBoard): 'openzero-brain.v1' | 'openzero-brain.v2' {
  return board === '8x8-v2' ? OPENZERO_BRAIN_SCHEMA_V2 : OPENZERO_BRAIN_SCHEMA;
}
```

I `validateTrainedBotPackage`: bytt `row.schema !== OPENZERO_BRAIN_SCHEMA` til `row.schema !== schemaForBoard(board)` (feilteksten: «schema må være openzero-brain.v1 for 5x5/8x8 og openzero-brain.v2 for 8x8-v2»), og la pakken som returneres bruke samme schema. Oppdater feilteksten for brett («board må være 5x5, 8x8 eller 8x8-v2») og for rating («partall fra 100 til 2000»). Typen `TrainedBotPackage.schema` utvides til begge verdiene. `encoding`, `inputDim`, `paramCount` og byte-lengde hentes allerede fra `OPENZERO_BOARD_SPECS[board]`, så de følger av spesifikasjonen over.

Konsekvens: `evenRatings()` gir nå 951 plasser, så admin-visningen (`BotLibraryAdminView`) og `applySchoolBrain` (loop til `TRAINED_BOT_RATING_MAX`) må tåle det.

### 2.2 Lagring: Firestore-grensen på 1 MiB per dokument

En 8MV2-pakke er ca. **1,54 MB** (vektene alene er 1 153 540 byte, og over 1,5 MB som base64). Det er over grensen på 1 MiB (1 048 576 byte), så `db.collection('botLibrary').doc(id).set(pack)` vil feile. 8M (665 kB) går bra som i dag. Anbefalt løsning, to dokumenter pluss metadata:

```ts
const PART_CHARS = 700_000; // base64-tegn per del, godt under 1 MiB

async function setBrainDoc(db: Firestore, id: string, pack: TrainedBotPackage) {
  const b64 = pack.network.paramsF32Base64;
  if (b64.length <= PART_CHARS) {
    await db.collection('botLibrary').doc(id).set(pack);
    return;
  }
  const parts = Math.ceil(b64.length / PART_CHARS);
  const batch = db.batch();
  for (let i = 0; i < parts; i += 1) {
    batch.set(db.collection('botLibraryParts').doc(`${id}_${i}`), {
      id, index: i, data: b64.slice(i * PART_CHARS, (i + 1) * PART_CHARS),
    });
  }
  batch.set(db.collection('botLibrary').doc(id), {
    ...pack,
    network: { ...pack.network, paramsF32Base64: '', paramsParts: parts },
  });
  await batch.commit();
}

async function loadBrainDoc(db: Firestore, id: string) {
  const snap = await db.collection('botLibrary').doc(id).get();
  if (!snap.exists) return null;
  const data = snap.data() as any;
  const parts = data?.network?.paramsParts;
  if (!parts) return data;
  const docs = await Promise.all(
    Array.from({ length: parts }, (_, i) => db.collection('botLibraryParts').doc(`${id}_${i}`).get()),
  );
  data.network.paramsF32Base64 = docs.map((d) => (d.data() as any).data).join('');
  delete data.network.paramsParts;
  return data;
}
```

`putBrain` skal bruke `setBrainDoc`, og `getBrain` skal bruke `loadBrainDoc` før `parseTrainedBotPackage`. `listBrains` kan ikke parse hele pakken for delte dokumenter (vektene er tomme i metadata-dokumentet), så den leser `rating`, `network.sha256` og `importedAtIso` direkte fra metadataene. Samme to hjelpere trengs i `botLibraryFileStore.ts` bare hvis lokal fillagring skal støtte store pakker (JSON-fil per plass tåler 1,5 MB uten endring).

Alternativ: lagre vektene i Cloud Storage og bare metadata i Firestore. Det er også greit; det viktige er at 1 MiB-grensen ikke rammer.

`MAX_BODY_BYTES` (2 MiB i `botLibraryHttp.ts`) holder for en pakke på 1,54 MB. Vercel tillater opp til 4,5 MB request body.

### 2.3 `firebase/firestore.rules`

```
match /botLibraryParts/{partId} {
  allow get: if isSignedIn();
  allow list, create, update, delete: if isPuzzleLabAdmin();
}
```

### 2.4 Ruter

`matchBotLibraryRoute` bruker `/^\/brains\/([^/]+)\/(\d+)\/?$/`, så `8x8-v2` fanges av `[^/]+`, og `normalizeBoard` godtar det når `isTrainedBotBoard` er utvidet. `doc.id.startsWith('8x8_')` i `listBrains` treffer ikke `8x8-v2_418`, så listene holdes adskilt. Ingen endring i `api/bot-library/v1.ts` eller `vercel.json` kreves.

## 3. Hva som er verifisert hos oss, og hva som gjenstår

- **8M** går gjennom dagens validator uendret (pakken har `schema: openzero-brain.v1`, `board: 8x8`, 842 inntak, rating ≤ 500).
- **8MV2** gir i dag disse feilene, som er de som forsvinner med 2.1: «schema må være openzero-brain.v1», «board må være 5x5 eller 8x8», og feil `encoding`, `inputDim`, `paramCount` og byte-lengde (forventer 5×5-verdiene).
- **Ikke verifisert hos AvaChess:** delingen i flere dokumenter (2.2), reglene (2.3) og at admin-visningen tåler 951 plasser. Dette er skissert, ikke kjørt.
- **Spillkoden:** å importere pakken er bare lagring. For at 8MV2 skal spille i AvaChess, må AvaChess kunne regne ut de 2122 inntakene (842 vanlige og 20 faktaplan), se `docs/avachess-8mv2-kontrakt.md` kapittel 4 og 5. Referansekoden ligger i OpenZero (`chessFacts8x8.ts`, `featureSets8x8.ts`). Testvektorer lager vi når dere er klare til å implementere.
- **Ratingstigen** er nå 100–2000 hos OpenZero. Pakker med rating over 500 avvises av AvaChess til 2.1 er gjort.
