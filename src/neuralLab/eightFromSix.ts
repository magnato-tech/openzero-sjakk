/**
 * Utvidelse fra 6×6-hjerne (478 inntak) til 8×8-hjerne (842 inntak). Plan 013, oppdrag A.
 *
 * Som ved 5×5 -> 6×6 endres bare første vektmatrise (W1). Tankene (b1, W2, b2, W3, b3) kopieres uendret.
 *
 * Rad-kart (8×8-rad, 0-indeks -> 6×6-rad): [0,1,2,2,3,3,4,5].
 * Linje-kart (8×8-linje -> 6×6-linje): 'edge' [0,1,2,3,4,5,5,5], 'mirror' [0,1,2,3,4,5,1,0].
 */

import { HIDDEN_DIM_1, SerializedMlpWeights } from './mlpNetwork';
import {
  FillResult,
  INPUT_DIM_6X6,
  META_OFFSET_6X6,
  REP_SQ_OFFSET_6X6,
  REP_SUMMARY_OFFSET_6X6,
  TOTAL_PARAMS_6X6,
} from './sixBySixBrain';
import {
  EightExpandOptions,
  INPUT_DIM_8X8,
  META_OFFSET_8X8,
  REP_SQ_OFFSET_8X8,
  REP_SUMMARY_OFFSET_8X8,
  TOTAL_PARAMS_8X8,
} from './eightByEightBrain';

const H = HIDDEN_DIM_1;
// Leses som funksjon, ikke ved oppstart: sixBySixBrain og labTournamentBots importerer hverandre.
const IN6 = (): number => INPUT_DIM_6X6;
const IN8 = (): number => INPUT_DIM_8X8;

// Rad- og linjekart fra 8×8 til 6×6 (0-indeks)
const ROW_MAP_8_TO_6 = [0, 1, 2, 2, 3, 3, 4, 5];
const FILE_MAP_EDGE = [0, 1, 2, 3, 4, 5, 5, 5];
const FILE_MAP_MIRROR = [0, 1, 2, 3, 4, 5, 1, 0];

/** Ortogonale og diagonale naboer på 6×6-brettet for en rute. */
function neighboursOf6x6(sq: number): number[] {
  const row = Math.floor(sq / 6);
  const col = sq % 6;
  const out: number[] = [];
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const r = row + dr;
      const c = col + dc;
      if (r < 0 || r >= 6 || c < 0 || c >= 6) continue;
      out.push(r * 6 + c);
    }
  }
  return out;
}

function medianOf(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const n = s.length;
  return n % 2 === 1 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
}

/**
 * Fyller «undertrente» kolonner i W1 på en 6×6-hjerne (478 inntak) med gjennomsnittet av naboer.
 *
 * Med referanse: for hvert plan avgjøres undertrente mulige ruter ut fra avstanden mellom src- og
 * referansekolonnen. Undertrent er avstand < 0,5 × median for planet. Bondeplan (0 og 6) kan ikke stå
 * på rad 0 og rad 5. Undertrente ruter erstattes med snittet av trente, mulige naboer (diagonale med),
 * lest fra original src.
 *
 * Uten referanse (null) returneres vektene uendret, og filled er tom.
 */
export function fillUndertrainedColumns6x6(
  src: SerializedMlpWeights,
  reference: SerializedMlpWeights | null
): FillResult {
  if (src.params.length !== TOTAL_PARAMS_6X6) {
    throw new Error(`Kildevekter må ha ${TOTAL_PARAMS_6X6} verdier, fikk ${src.params.length}`);
  }
  if (reference && reference.params.length !== src.params.length) {
    throw new Error('Referansevekter har ulik lengde enn kildevekter');
  }

  const srcParams = src.params;
  if (reference === null) {
    return { weights: { params: [...srcParams] }, filled: [] };
  }

  const refParams = reference.params;
  const out = [...srcParams];
  const filled: { plane: number; sq: number }[] = [];

  const columnOf = (params: ArrayLike<number>, inputIdx: number): number[] => {
    const col: number[] = new Array(H);
    for (let j = 0; j < H; j++) {
      col[j] = params[j * IN6() + inputIdx];
    }
    return col;
  };

  // Gjennomsnittet av kolonnene for alle inputIdxs (leses fra original src)
  const meanOfColumns = (inputIdxs: number[]): number[] => {
    const acc: number[] = new Array(H).fill(0.0);
    for (const idx of inputIdxs) {
      for (let j = 0; j < H; j++) {
        acc[j] += srcParams[j * IN6() + idx];
      }
    }
    for (let j = 0; j < H; j++) {
      acc[j] /= inputIdxs.length;
    }
    return acc;
  };

  for (let plane = 0; plane < 12; plane++) {
    const isPawnPlane = plane === 0 || plane === 6;
    const possible: boolean[] = [];
    for (let sq = 0; sq < 36; sq++) {
      const row = Math.floor(sq / 6);
      possible[sq] = !(isPawnPlane && (row === 0 || row === 5));
    }

    // Avstand mellom src- og referansekolonne for hver mulig rute
    const d: number[] = new Array(36).fill(0.0);
    const possibleDists: number[] = [];
    for (let sq = 0; sq < 36; sq++) {
      if (!possible[sq]) continue;
      const idx = plane * 36 + sq;
      const a = columnOf(srcParams, idx);
      const b = columnOf(refParams, idx);
      let sumSq = 0.0;
      for (let j = 0; j < H; j++) {
        const diff = a[j] - b[j];
        sumSq += diff * diff;
      }
      d[sq] = Math.sqrt(sumSq);
      possibleDists.push(d[sq]);
    }

    const med = medianOf(possibleDists);
    if (med < 1e-9) continue;

    const undertrained: boolean[] = [];
    for (let sq = 0; sq < 36; sq++) {
      undertrained[sq] = possible[sq] && d[sq] < 0.5 * med;
    }

    for (let sq = 0; sq < 36; sq++) {
      if (!undertrained[sq]) continue;
      const nbrs = neighboursOf6x6(sq).filter((n) => possible[n] && !undertrained[n]);
      if (nbrs.length === 0) continue;
      const mean = meanOfColumns(nbrs.map((n) => plane * 36 + n));
      for (let j = 0; j < H; j++) {
        out[j * IN6() + plane * 36 + sq] = mean[j];
      }
      filled.push({ plane, sq });
    }
  }

  return { weights: { params: out }, filled };
}

/**
 * Utvider første vektmatrise fra 6×6 (478 inntak) til 8×8 (842 inntak). Resten kopieres uendret.
 * Brikkevektene (plan 0..767) ganges med pieceScale. Metaverdier, gjentakelsesruter og summer ganges ikke.
 *
 * midBlend = a gir en glidende overgang i de fire midtradene (8×8-rad 2..5):
 *   rad 2 = (1-a)*s2 + a*s1; rad 3 = (1-a/3)*s2 + (a/3)*s3;
 *   rad 4 = (1-a/3)*s3 + (a/3)*s2; rad 5 = (1-a)*s3 + a*s4.
 */
export function expandWeights6x6To8x8(
  src: SerializedMlpWeights,
  opts: EightExpandOptions = {}
): SerializedMlpWeights {
  if (src.params.length !== TOTAL_PARAMS_6X6) {
    throw new Error(`Kildevekter må ha ${TOTAL_PARAMS_6X6} verdier, fikk ${src.params.length}`);
  }

  const a = opts.midBlend ?? 0;
  const pieceScale = opts.pieceScale ?? 1;
  const colMap = (opts.fileMap ?? 'edge') === 'mirror' ? FILE_MAP_MIRROR : FILE_MAP_EDGE;

  // [6×6-rad, vekt]-lister for hver 8×8-rad
  const rowSources: [number, number][][] = ROW_MAP_8_TO_6.map((r) => [[r, 1]]);
  if (a !== 0) {
    rowSources[2] = [
      [2, 1 - a],
      [1, a],
    ];
    rowSources[3] = [
      [2, 1 - a / 3],
      [3, a / 3],
    ];
    rowSources[4] = [
      [3, 1 - a / 3],
      [2, a / 3],
    ];
    rowSources[5] = [
      [3, 1 - a],
      [4, a],
    ];
  }

  const src6 = src.params;
  const out: number[] = new Array(TOTAL_PARAMS_8X8).fill(0.0);

  // Summerer vektede kildeverdier for én 8×8-rute i ett plan (offset base6 i 6×6-input)
  const sumFor = (j: number, r8: number, c8: number, base6: number): number => {
    const c6 = colMap[c8];
    let sum = 0.0;
    for (const [r6, wr] of rowSources[r8]) {
      if (wr === 0) continue;
      sum += wr * src6[j * IN6() + base6 + r6 * 6 + c6];
    }
    return sum;
  };

  for (let j = 0; j < H; j++) {
    // Brikkeplan (12 plan à 64 ruter), skalert med pieceScale
    for (let plane = 0; plane < 12; plane++) {
      for (let r8 = 0; r8 < 8; r8++) {
        for (let c8 = 0; c8 < 8; c8++) {
          out[j * IN8() + plane * 64 + r8 * 8 + c8] = pieceScale * sumFor(j, r8, c8, plane * 36);
        }
      }
    }

    // Metaverdier (5 verdier, kopieres direkte)
    for (let k = 0; k < 5; k++) {
      out[j * IN8() + META_OFFSET_8X8 + k] = src6[j * IN6() + META_OFFSET_6X6 + k];
    }

    // Gjentakelsesruter (64 ruter, uten pieceScale)
    for (let r8 = 0; r8 < 8; r8++) {
      for (let c8 = 0; c8 < 8; c8++) {
        out[j * IN8() + REP_SQ_OFFSET_8X8 + r8 * 8 + c8] = sumFor(j, r8, c8, REP_SQ_OFFSET_6X6);
      }
    }

    // Gjentakelsessummer (5 verdier, kopieres direkte)
    for (let k = 0; k < 5; k++) {
      out[j * IN8() + REP_SUMMARY_OFFSET_8X8 + k] = src6[j * IN6() + REP_SUMMARY_OFFSET_6X6 + k];
    }
  }

  // b1, W2, b2, W3, b3 kopieres uendret
  for (let i = IN6() * H; i < TOTAL_PARAMS_6X6; i++) {
    out[IN8() * H + (i - IN6() * H)] = src6[i];
  }

  return { params: out };
}

/**
 * Standardinnstillinger for utvidelsen fra 6×6 til 8×8. Foreløpig verdi (speilet linjekart, brikkevekter
 * ×0,6). Endres etter måling. Options i buildEightFromSixStartWeights overstyrer.
 */
export const EIGHT_FROM_SIX_OPTIONS: EightExpandOptions = { fileMap: 'mirror', pieceScale: 0.6 };

export interface EightFromSixBuildOptions extends EightExpandOptions {
  /** Fyll lite trente ruter før utvidelsen (standard true, krever referanse). */
  fill?: boolean;
}

/**
 * Lager vektene til en ny 8×8-hjerne fra en 6×6-bot: først fylles lite trente ruter (mot referansen,
 * hvis den finnes), så utvides brettet. Innstillinger fra EIGHT_FROM_SIX_OPTIONS, overstyrt av options.
 */
export function buildEightFromSixStartWeights(
  sourceWeights: SerializedMlpWeights,
  referenceWeights: SerializedMlpWeights | null,
  options: EightFromSixBuildOptions = {}
): { weights: SerializedMlpWeights; filledCount: number } {
  const doFill = options.fill !== false && referenceWeights !== null;

  const base: { weights: SerializedMlpWeights; filled: { plane: number; sq: number }[] } = doFill
    ? fillUndertrainedColumns6x6(sourceWeights, referenceWeights)
    : { weights: sourceWeights, filled: [] };

  const merged: EightExpandOptions = {
    fileMap: options.fileMap ?? EIGHT_FROM_SIX_OPTIONS.fileMap,
    midBlend: options.midBlend ?? 0,
    pieceScale: options.pieceScale ?? EIGHT_FROM_SIX_OPTIONS.pieceScale,
  };

  return {
    weights: expandWeights6x6To8x8(base.weights, merged),
    filledCount: base.filled.length,
  };
}
