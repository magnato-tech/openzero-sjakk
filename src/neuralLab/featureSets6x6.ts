/**
 * Inntakssett for 6×6-nettet med objektive sjakkfakta (OpenZero 6MV2). Bare sett D (fullt sett).
 *
 * Layout (1198 verdier):
 *   0..477     encodeState6x6ToTensor, bit-identisk (dagens 478 inntak).
 *   478..549   A: attackCount, hvit så svart (72). Skalering min(antall, 4) / 4.
 *   550..837   B: potential, attacked, latent, mobility, hver for hvit og svart i den rekkefølgen
 *              (288). Skalering min(verdi, 20) / 20.
 *   838..981   C: kingNeighbour hvit og svart, deretter pawnPath hvit og svart (144). 0 eller 1.
 *   982..1197  D: seks dominansplan à 36 felt, plan c (0..5) er 1 der klassen er c, ellers 0 (216).
 *
 * Nett: SizedMlpValueNetwork(1198) med featureSet = 'D'. Optimizer: SizedAdamOptimizer(1198).
 */

import { computeFacts6x6, createFacts6x6, Facts6x6 } from './chessFacts6x6';
import { encodeState6x6ToTensor } from './sixBySixBrain'; // sixBySixBrain importerer denne filen: INPUT_DIM_6X6 importeres ikke (sirkulær import)
import { MlpValueNetwork, SizedAdamOptimizer, SizedMlpValueNetwork } from './mlpNetwork';
import { SeededRandom } from './prng';
import { State6x6 } from './multiBoardTransferEngine';

export type FeatureSet6x6Id = 'D';

export const FEATURE_SET_6X6_IDS: FeatureSet6x6Id[] = ['D'];

export const FEATURE_SET_6X6_DIMS: Record<FeatureSet6x6Id, number> = {
  D: 1198, // 478 + 72 + 288 + 144 + 216
};

const BASE_DIM_6X6 = 478; // = INPUT_DIM_6X6
const SQ = 36;
const B_GROUPS = ['potential', 'attacked', 'latent', 'mobility'] as const;
const scratchFacts: Facts6x6 = createFacts6x6();

/** Skriver fakta-gruppene for sett D fra `f` til `out` fra indeks 478. */
function writeFactGroups(f: Facts6x6, out: Float32Array): void {
  let o = BASE_DIM_6X6;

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
      for (let sq = 0; sq < SQ; sq++) out[o++] = Math.min(arr[sq], 20) / 20;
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
 * Koder `state` til `out` for sett D. Fyller 0..1197 og rører ikke out[1198] og oppover.
 * Bruker `facts` hvis gitt, ellers beregnes fakta i en modulintern scratch-buffer.
 */
export function encodeWithFeatures6x6(
  state: State6x6,
  set: FeatureSet6x6Id,
  out: Float32Array,
  facts?: Facts6x6
): void {
  if (set !== 'D') throw new Error(`Ukjent inntakssett for 6×6: ${String(set)}`);
  encodeState6x6ToTensor(state, out, 0);
  const f = facts ?? computeFacts6x6(state, scratchFacts);
  writeFactGroups(f, out);
}

/**
 * Koder `state` for nettet `net`: bruker nettets eget inntakssett hvis det er 'D', ellers dagens 478 inntak.
 */
export function encodeStateForNet6x6(state: State6x6, net: MlpValueNetwork, out: Float32Array): void {
  if (net.featureSet === 'D') {
    encodeWithFeatures6x6(state, 'D', out);
  } else {
    encodeState6x6ToTensor(state, out, 0);
  }
}

/** Nett med inntak 1198 for sett D. Har `featureSet` satt til 'D'. */
export function createNetForFeatureSet6x6(set: FeatureSet6x6Id, rng?: SeededRandom): SizedMlpValueNetwork {
  if (set !== 'D') throw new Error(`Ukjent inntakssett for 6×6: ${String(set)}`);
  const net = new SizedMlpValueNetwork(FEATURE_SET_6X6_DIMS[set], rng);
  net.featureSet = set;
  return net;
}

/** Optimizer med inntak 1198 for sett D. Samme standard lr som 6×6-treneren. */
export function createOptimizerForFeatureSet6x6(set: FeatureSet6x6Id, lr = 0.0003): SizedAdamOptimizer {
  if (set !== 'D') throw new Error(`Ukjent inntakssett for 6×6: ${String(set)}`);
  return new SizedAdamOptimizer(FEATURE_SET_6X6_DIMS[set], lr);
}
