/**
 * Inntakssett for 8×8-nettet med objektive sjakkfakta (OpenZero 8MV2). Bare sett D (fullt sett).
 *
 * Layout (2122 verdier):
 *   0..841     encodeState8x8ToTensor, bit-identisk (dagens 842 inntak).
 *   842..969   A: attackCount, hvit så svart (128). Skalering min(antall, 4) / 4.
 *   970..1481  B: potential, attacked, latent, mobility, hver for hvit og svart i den rekkefølgen
 *              (512). Skalering min(verdi, 27) / 27.
 *   1482..1737 C: kingNeighbour hvit og svart, deretter pawnPath hvit og svart (256). 0 eller 1.
 *   1738..2121 D: seks dominansplan à 64 felt, plan c (0..5) er 1 der klassen er c, ellers 0 (384).
 *
 * Nett: SizedMlpValueNetwork(2122) med featureSet = 'D'. Optimizer: SizedAdamOptimizer(2122).
 *
 * Avhengighet: denne filen importerer eightByEightBrain.ts, men ikke omvendt. Derfor er 842 kopiert
 * som BASE_DIM_8X8 i stedet for å importere INPUT_DIM_8X8. Det hindrer sirkulær import hvis
 * eightByEightBrain.ts får en import av denne filen senere.
 */

import { Chess } from 'chess.js';
import { computeFacts8x8, createFacts8x8, Facts8x8 } from './chessFacts8x8';
import { encodeState8x8ToTensor } from './eightByEightBrain';
import { MlpValueNetwork, SizedAdamOptimizer, SizedMlpValueNetwork } from './mlpNetwork';
import { SeededRandom } from './prng';

export type FeatureSet8x8Id = 'D';

export const FEATURE_SET_8X8_IDS: FeatureSet8x8Id[] = ['D'];

export const FEATURE_SET_8X8_DIMS: Record<FeatureSet8x8Id, number> = {
  D: 2122, // 842 + 128 + 512 + 256 + 384
};

const BASE_DIM_8X8 = 842; // = INPUT_DIM_8X8 i eightByEightBrain.ts (kopiert, se toppkommentaren)
const SQ = 64;
const B_GROUPS = ['potential', 'attacked', 'latent', 'mobility'] as const;
const EMPTY_REPETITION: Map<string, number> = new Map();
const scratchFacts: Facts8x8 = createFacts8x8();

/** Skriver fakta-gruppene for sett D fra `f` til `out` fra indeks 842. */
function writeFactGroups(f: Facts8x8, out: Float32Array): void {
  let o = BASE_DIM_8X8;

  // A: attackCount, hvit så svart
  for (let s = 0; s < 2; s++) {
    const arr = f.attackCount[s];
    for (let sq = 0; sq < SQ; sq++) out[o++] = Math.min(arr[sq], 4) / 4;
  }

  // B: potential, attacked, latent, mobility; hver gruppe hvit så svart
  for (let g = 0; g < B_GROUPS.length; g++) {
    const grp = f[B_GROUPS[g]];
    for (let s = 0; s < 2; s++) {
      const arr = grp[s];
      for (let sq = 0; sq < SQ; sq++) out[o++] = Math.min(arr[sq], 27) / 27;
    }
  }

  // C: kingNeighbour og pawnPath
  for (let s = 0; s < 2; s++) {
    const arr = f.kingNeighbour[s];
    for (let sq = 0; sq < SQ; sq++) out[o++] = arr[sq];
  }
  for (let s = 0; s < 2; s++) {
    const arr = f.pawnPath[s];
    for (let sq = 0; sq < SQ; sq++) out[o++] = arr[sq];
  }

  // D: seks dominansplan
  const dom = f.dominanceClass;
  for (let c = 0; c < 6; c++) {
    for (let sq = 0; sq < SQ; sq++) out[o++] = dom[sq] === c ? 1 : 0;
  }
}

/**
 * Koder `chess` til `out` for sett D. Fyller 0..2121 og rører ikke out[2122] og oppover.
 * `repetitionMap` skal være samme mappe som dagens 8×8-velger bruker (stillinger FØR denne).
 * `facts` må være fakta for akkurat denne stillingen. Hvis den ikke er gitt, beregnes de i en
 * modulintern scratch-buffer.
 */
export function encodeWithFeatures8x8(
  chess: Chess,
  set: FeatureSet8x8Id,
  out: Float32Array,
  repetitionMap: Map<string, number> = EMPTY_REPETITION,
  facts?: Facts8x8
): void {
  if (set !== 'D') throw new Error(`Ukjent inntakssett for 8×8: ${String(set)}`);
  encodeState8x8ToTensor(chess, repetitionMap, out, 0);
  const f = facts ?? computeFacts8x8(chess, scratchFacts);
  writeFactGroups(f, out);
}

/**
 * Koder `chess` for nettet `net`: bruker nettets eget inntakssett hvis det er 'D', ellers dagens
 * 842 inntak (encodeState8x8ToTensor).
 */
export function encodeStateForNet8x8(
  chess: Chess,
  net: MlpValueNetwork,
  out: Float32Array,
  repetitionMap: Map<string, number> = EMPTY_REPETITION
): void {
  if (net.featureSet === 'D') {
    if (net.inputDim !== FEATURE_SET_8X8_DIMS.D) {
      throw new Error(`Nett med inntakssett D må ha ${FEATURE_SET_8X8_DIMS.D} inntak, fikk ${net.inputDim}`);
    }
    encodeWithFeatures8x8(chess, 'D', out, repetitionMap);
  } else {
    encodeState8x8ToTensor(chess, repetitionMap, out, 0);
  }
}

/** Nett med inntak 2122 for sett D. Har `featureSet` satt til 'D'. */
export function createNetForFeatureSet8x8(set: FeatureSet8x8Id, rng?: SeededRandom): SizedMlpValueNetwork {
  if (set !== 'D') throw new Error(`Ukjent inntakssett for 8×8: ${String(set)}`);
  const net = new SizedMlpValueNetwork(FEATURE_SET_8X8_DIMS[set], rng);
  net.featureSet = set;
  return net;
}

/** Optimizer med inntak 2122 for sett D. Samme standard lr som 6×6-settet. */
export function createOptimizerForFeatureSet8x8(set: FeatureSet8x8Id, lr = 0.0003): SizedAdamOptimizer {
  if (set !== 'D') throw new Error(`Ukjent inntakssett for 8×8: ${String(set)}`);
  return new SizedAdamOptimizer(FEATURE_SET_8X8_DIMS[set], lr);
}
