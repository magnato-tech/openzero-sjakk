/**
 * Utvider vektene til en 5MV2-bot (5×5, inntakssett D, 835 inntak) til en 6MV2-bot
 * (6×6, inntakssett D, 1198 inntak).
 *
 * Bare første lag endres. Det utvides på samme måte som expandWeights5x5To6x6 i
 * sixBySixBrain.ts med alternativene a = 0, b = 0 og pieceScale = 1: 6×6-rad r6 hentes fra
 * 5×5-rad ROW_MAP[r6], 6×6-kolonne c6 fra 5×5-kolonne COL_MAP[c6], uten blanding.
 *
 * Layout for 5MV2-D (per skjult enhet, 835 inntak):
 *   0..334    vanlige 5×5-inntak (12 brikkeplan à 25, 5 metaverdier, 25 gjentakelsesruter, 5 summer)
 *   335..834  20 faktaplan à 25 felt (A: 0..1, B: 2..9, C: 10..13, D: 14..19)
 *
 * Layout for 6MV2-D (per skjult enhet, 1198 inntak):
 *   0..477    vanlige 6×6-inntak (12 brikkeplan à 36, 5 metaverdier, 36 gjentakelsesruter, 5 summer)
 *   478..1197 20 faktaplan à 36 felt, samme rekkefølge
 *
 * B-planene (plan 2..9) ganges med 20/16 = 1,25, fordi 6×6-verdien normaliseres med 20 i stedet
 * for 16. b1, W2, b2, W3 og b3 kopieres uendret.
 */

import { HIDDEN_DIM_1, SerializedMlpWeights } from './mlpNetwork';

/** Inntak per skjult enhet i 5MV2-D (335 vanlige + 500 faktainntak). */
const IN_5MV2_D = 835;
/** Inntak per skjult enhet i 6MV2-D (478 vanlige + 720 faktainntak). */
const IN_6MV2_D = 1198;

/** Vanlige inntak i 5×5 og 6×6. */
const COMMON_5 = 335;
const COMMON_6 = 478;

/** Faktaplan. */
const FACT_PLANES = 20;
const FACT_SQ_5 = 25;
const FACT_SQ_6 = 36;
const FACT_OFFSET_5 = 335;
const FACT_OFFSET_6 = 478;

/** B-planene (potensial, angrepet, latent, mobilitet for begge sider) er plan 2..9. */
const B_PLANE_FIRST = 2;
const B_PLANE_LAST = 9;
const B_SCALE = 20 / 16;

/** 6×6-rad r6 hentes fra 5×5-rad ROW_MAP[r6]. */
const ROW_MAP = [0, 1, 2, 2, 3, 4];
/** 6×6-kolonne c6 hentes fra 5×5-kolonne COL_MAP[c6]. */
const COL_MAP = [0, 1, 2, 3, 4, 4];

/** Antall parametere for 5MV2-D: 835*128 + 128 + 128*128 + 128 + 128 + 1. */
export const PARAMS_5MV2_D = 123649;
/** Antall parametere for 6MV2-D: 1198*128 + 128 + 128*128 + 128 + 128 + 1. */
export const PARAMS_6MV2_D = 170113;

/**
 * Utvider første lag fra 835 til 1198 inntak for hver skjulte enhet. Resten av vektene kopieres.
 * Kaster hvis lengden på src.params ikke er PARAMS_5MV2_D.
 */
export function expandWeights5MV2To6MV2(src: SerializedMlpWeights): SerializedMlpWeights {
  if (src.params.length !== PARAMS_5MV2_D) {
    throw new Error(`5MV2-vekter må ha ${PARAMS_5MV2_D} verdier, fikk ${src.params.length}`);
  }

  const s = src.params;
  const H = HIDDEN_DIM_1;
  const out: number[] = new Array(PARAMS_6MV2_D).fill(0.0);

  for (let j = 0; j < H; j++) {
    const sb = j * IN_5MV2_D;
    const ob = j * IN_6MV2_D;

    // Brikkeplan: 12 plan à 36 ruter, fra 12 plan à 25 ruter i 5×5.
    for (let plane = 0; plane < 12; plane++) {
      for (let r6 = 0; r6 < 6; r6++) {
        for (let c6 = 0; c6 < 6; c6++) {
          out[ob + plane * 36 + r6 * 6 + c6] =
            s[sb + plane * 25 + ROW_MAP[r6] * 5 + COL_MAP[c6]];
        }
      }
    }

    // Metaverdier: 5 verdier, 5×5-indeks 300..304 til 6×6-indeks 432..436.
    for (let k = 0; k < 5; k++) {
      out[ob + 432 + k] = s[sb + 300 + k];
    }

    // Gjentakelsesruter: 5×5-indeks 305..329 til 6×6-indeks 437..472.
    for (let r6 = 0; r6 < 6; r6++) {
      for (let c6 = 0; c6 < 6; c6++) {
        out[ob + 437 + r6 * 6 + c6] = s[sb + 305 + ROW_MAP[r6] * 5 + COL_MAP[c6]];
      }
    }

    // Gjentakelsessummer: 5×5-indeks 330..334 til 6×6-indeks 473..477.
    for (let k = 0; k < 5; k++) {
      out[ob + 473 + k] = s[sb + 330 + k];
    }

    // Faktaplan: 20 plan, 5×5 fra 335 + p*25, 6×6 fra 478 + p*36.
    for (let p = 0; p < FACT_PLANES; p++) {
      const scale = p >= B_PLANE_FIRST && p <= B_PLANE_LAST ? B_SCALE : 1;
      const from5 = sb + FACT_OFFSET_5 + p * FACT_SQ_5;
      const to6 = ob + FACT_OFFSET_6 + p * FACT_SQ_6;
      for (let r6 = 0; r6 < 6; r6++) {
        for (let c6 = 0; c6 < 6; c6++) {
          out[to6 + r6 * 6 + c6] = scale * s[from5 + ROW_MAP[r6] * 5 + COL_MAP[c6]];
        }
      }
    }
  }

  // b1, W2, b2, W3, b3 kopieres uendret.
  const tailStart5 = IN_5MV2_D * H;
  const tailStart6 = IN_6MV2_D * H;
  for (let i = tailStart5; i < PARAMS_5MV2_D; i++) {
    out[tailStart6 + (i - tailStart5)] = s[i];
  }

  return { params: out };
}

// Sjekk at konstantene stemmer med layouten over (feiler ved import hvis ikke).
if (COMMON_5 + FACT_PLANES * FACT_SQ_5 !== IN_5MV2_D || COMMON_6 + FACT_PLANES * FACT_SQ_6 !== IN_6MV2_D) {
  throw new Error('expandV2To6x6: inkonsistente inntaksstørrelser');
}
