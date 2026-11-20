/**
 * Inntakssett for 5×5-nettet med objektive sjakkfakta (OpenZero v0.3).
 *
 * Settene er nøstet: hvert sett er det forrige pluss én gruppe til slutt.
 *   K: dagens 335 brikkeinntak (encodeStateToTensor), bit-identisk.
 *   A: K + attackCount (50).
 *   B: A + potential, attacked, latent, mobility (200).
 *   C: B + kingNeighbour, pawnPath (100).
 *   D: C + dominanceClass som seks plan à 25 felt (150).
 *
 * Layout og skalering:
 *   attackCount: min(antall, 4) / 4
 *   potential, attacked, latent, mobility: min(verdi, 16) / 16
 *   kingNeighbour, pawnPath: 0 eller 1
 *   dominanceClass: plan c (0..5) er 1 på felt der klassen er c, ellers 0
 *
 * Nett: K bruker MlpValueNetwork, A–D bruker SizedMlpValueNetwork (to skjulte lag på 128).
 * Optimizer: K bruker AdamOptimizer, A–D bruker SizedAdamOptimizer (samme mønster som 6×6).
 * Nett for A–D har `featureSet` satt; K har den udefinert, så K oppfører seg som før.
 */

import {
  encodeStateToTensor,
  FiveByFiveState,
  STATE_INPUT_DIM,
  unpackState64ToTensor,
} from './fiveByFiveEngine';
import { computeFacts5x5, createFacts5x5, Facts5x5 } from './chessFacts5x5';
import {
  AdamOptimizer,
  MlpValueNetwork,
  SizedAdamOptimizer,
  SizedMlpValueNetwork,
} from './mlpNetwork';
import { SeededRandom } from './prng';

export type FeatureSetId = 'K' | 'A' | 'B' | 'C' | 'D';

export const FEATURE_SET_IDS: FeatureSetId[] = ['K', 'A', 'B', 'C', 'D'];

export const FEATURE_SET_DIMS: Record<FeatureSetId, number> = {
  K: 335,
  A: 385,
  B: 585,
  C: 685,
  D: 835,
};

const BASE_DIM = STATE_INPUT_DIM;
const B_GROUPS = ['potential', 'attacked', 'latent', 'mobility'] as const;
const scratchFacts: Facts5x5 = createFacts5x5();

// Minimal stilling for pakkede tilstander: fakta trenger bare brett og hvem som er i trekket.
const packedBoard = new Int8Array(25);
const packedStub = {
  board: packedBoard,
  turn: 1,
  isTerminal: false,
} as unknown as FiveByFiveState;

/**
 * Skriver fakta-gruppene for settet `set` (A–D) fra `f` til `out` fra indeks 335.
 */
function writeFactGroups(set: FeatureSetId, f: Facts5x5, out: Float32Array): void {
  let o = BASE_DIM;

  // A: attackCount, hvit så svart
  for (let s = 0; s < 2; s++) {
    const arr = f.attackCount[s];
    for (let sq = 0; sq < 25; sq++) out[o++] = Math.min(arr[sq], 4) / 4;
  }
  if (set === 'A') return;

  // B: potential, attacked, latent, mobility; hver gruppe hvit så svart
  for (let g = 0; g < B_GROUPS.length; g++) {
    const grp = f[B_GROUPS[g]];
    for (let s = 0; s < 2; s++) {
      const arr = grp[s];
      for (let sq = 0; sq < 25; sq++) out[o++] = Math.min(arr[sq], 16) / 16;
    }
  }
  if (set === 'B') return;

  // C: kingNeighbour og pawnPath
  for (let s = 0; s < 2; s++) {
    const arr = f.kingNeighbour[s];
    for (let sq = 0; sq < 25; sq++) out[o++] = arr[sq];
  }
  for (let s = 0; s < 2; s++) {
    const arr = f.pawnPath[s];
    for (let sq = 0; sq < 25; sq++) out[o++] = arr[sq];
  }
  if (set === 'C') return;

  // D: seks dominansplan
  const dom = f.dominanceClass;
  for (let c = 0; c < 6; c++) {
    for (let sq = 0; sq < 25; sq++) out[o++] = dom[sq] === c ? 1 : 0;
  }
}

/**
 * Koder `state` til `out` for settet `set`. Fyller 0..FEATURE_SET_DIMS[set] og rører ikke resten.
 * Bruker `facts` hvis gitt, ellers beregnes fakta i en modulintern scratch-buffer.
 */
export function encodeWithFeatures(
  state: FiveByFiveState,
  set: FeatureSetId,
  out: Float32Array,
  facts?: Facts5x5
): void {
  encodeStateToTensor(state, out, 0);
  if (set === 'K') return;

  const f = facts ?? computeFacts5x5(state, scratchFacts);
  writeFactGroups(set, f, out);
}

/**
 * Koder `state` for nettet `net`: bruker nettets eget inntakssett hvis det er satt, ellers dagens 335 inntak.
 * Standardnett (uten `featureSet`) gir nøyaktig det samme som encodeStateToTensor.
 */
export function encodeStateForNet(state: FiveByFiveState, net: MlpValueNetwork, out: Float32Array): void {
  if (net.featureSet !== undefined) {
    encodeWithFeatures(state, net.featureSet as FeatureSetId, out);
  } else {
    encodeStateToTensor(state, out);
  }
}

/**
 * Koder en pakket 64-bytes stilling til settet `set`. De første 335 er unpackState64ToTensor
 * (samme som replay-bufferen bruker i dag); for A–D beregnes fakta fra brettet og hvem som er i trekket.
 */
export function encodeFromPackedForSet(packed: Uint8Array, set: FeatureSetId, out: Float32Array): void {
  unpackState64ToTensor(packed, out);
  if (set === 'K') return;

  for (let sq = 0; sq < 25; sq++) packedBoard[sq] = packed[sq] - 6;
  packedStub.turn = packed[25] === 1 ? 1 : -1;
  const f = computeFacts5x5(packedStub, scratchFacts);
  writeFactGroups(set, f, out);
}

/** Nettverk med riktig inntaksstørrelse for settet. K er dagens MlpValueNetwork (featureSet udefinert). */
export function createNetForFeatureSet(set: FeatureSetId, rng?: SeededRandom): MlpValueNetwork {
  if (set === 'K') return new MlpValueNetwork(rng);
  const net = new SizedMlpValueNetwork(FEATURE_SET_DIMS[set], rng);
  net.featureSet = set;
  return net;
}

/** Optimizer med riktig inntaksstørrelse for settet. K er dagens AdamOptimizer. */
export function createOptimizerForFeatureSet(set: FeatureSetId, lr = 0.0003): AdamOptimizer {
  if (set === 'K') return new AdamOptimizer(lr);
  return new SizedAdamOptimizer(FEATURE_SET_DIMS[set], lr);
}
