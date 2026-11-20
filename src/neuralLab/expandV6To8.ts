/**
 * Utvider vektene til en 6MV2-bot (6×6, inntakssett D, 1198 inntak) til en 8MV2-bot
 * (8×8, inntakssett D, 2122 inntak). Bare første lag endres. b1, W2, b2, W3 og b3 kopieres uendret.
 *
 * Layout for 6MV2-D (per skjult enhet, 1198 inntak):
 *   0..477     vanlige 6×6-inntak (12 brikkeplan à 36, 5 metaverdier, 36 gjentakelsesruter, 5 summer)
 *   478..1197  20 faktaplan à 36 felt (A: 0..1, B: 2..9, C: 10..13, D: 14..19)
 *
 * Layout for 8MV2-D (per skjult enhet, 2122 inntak):
 *   0..841     vanlige 8×8-inntak (12 brikkeplan à 64, 5 metaverdier, 64 gjentakelsesruter, 5 summer)
 *   842..2121  20 faktaplan à 64 felt, samme rekkefølge
 *
 * Valg som er tatt:
 * 1. Vanlige inntak (kolonne 0..477 -> 0..841) utvides med buildEightFromSixStartWeights, det samme som
 *    6M -> 8M bruker. Første lag pakkes i 6M-layout (478 kolonner per enhet, deretter b1..b3), utvides, og
 *    de 842 første kolonnene per enhet og b1..b3 pakkes ut igjen. Med ref fylles undertrente ruter først.
 *    Standardinnstillingene (speilet linjekart, brikkevekter x pieceScale) kommer fra EIGHT_FROM_SIX_OPTIONS.
 * 2. Faktaplan (20 plan à 36 felt -> 20 plan à 64 felt) bruker samme 6×6 -> 8×8-rutekart som brikkeplanene:
 *    rad fra ROW_MAP_8_TO_6 og linje fra fileMap i EIGHT_FROM_SIX_OPTIONS (standard: speil).
 * 3. Demping: alle faktaplan ganges med samme pieceScale som brikkeplanene (standard 0,6).
 * 4. B-planene (2..9) ganges i tillegg med 27/20 = 1,35, fordi verdien normaliseres med 27 på 8×8 i stedet
 *    for 20 på 6×6. A-, C- og D-planene ganges ikke med dette.
 * 5. Fyll av undertrente ruter gjelder brikkeplanene (som i 6M -> 8M). Faktaplanene fylles ikke.
 *
 * Merk: 8MV2-D er 2122*128 + 16 769 = 288 385 parametere. Brief-tallet 288 257 er en feilregning.
 * Layouten og mlpNetwork (TOTAL_PARAMS for inntak 2122) gir 288 385, og restoreWeights ignorerer stille
 * vekter med feil lengde.
 */

import { HIDDEN_DIM_1, SerializedMlpWeights } from './mlpNetwork';
import { buildEightFromSixStartWeights, EIGHT_FROM_SIX_OPTIONS } from './eightFromSix';

const H = HIDDEN_DIM_1;

/** Inntak per skjult enhet i 6MV2-D (478 vanlige + 720 faktainntak). */
const IN_6MV2 = 1198;
/** Inntak per skjult enhet i 8MV2-D (842 vanlige + 1280 faktainntak). */
const IN_8MV2 = 2122;

/** Vanlige inntak i 6×6 og 8×8. */
const COMMON_6 = 478;
const COMMON_8 = 842;

/** Faktaplan. */
const FACT_PLANES = 20;
const FACT_SQ_6 = 36;
const FACT_SQ_8 = 64;
const FACT_OFFSET_6 = 478;
const FACT_OFFSET_8 = 842;

/** B-planene er plan 2..9. */
const B_PLANE_FIRST = 2;
const B_PLANE_LAST = 9;
/** 27/20: 8×8-verdien normaliseres med 27, 6×6-verdien med 20. */
const B_SCALE = 27 / 20;

/** b1 (128) + W2 (128*128) + b2 (128) + W3 (128) + b3 (1). */
const TAIL_LEN = 16769;

/** Antall parametere i 6M-layout (brukes internt, 478 vanlige inntak). */
const PARAMS_6M = COMMON_6 * H + TAIL_LEN;
/** Antall parametere for 6MV2-D: 1198*128 + 16 769. */
export const PARAMS_6MV2_D = IN_6MV2 * H + TAIL_LEN;
/** Antall parametere for 8MV2-D: 2122*128 + 16 769 = 288 385 (se merknaden i toppen). */
export const PARAMS_8MV2_D = IN_8MV2 * H + TAIL_LEN;

/** 8×8-rad r8 hentes fra 6×6-rad ROW_MAP_8_TO_6[r8]. Samme som eightFromSix.ts. */
const ROW_MAP_8_TO_6 = [0, 1, 2, 2, 3, 3, 4, 5];
/** 8×8-linje c8 hentes fra 6×6-linje FILE_MAP_EDGE/FILE_MAP_MIRROR[c8]. Samme som eightFromSix.ts. */
const FILE_MAP_EDGE = [0, 1, 2, 3, 4, 5, 5, 5];
const FILE_MAP_MIRROR = [0, 1, 2, 3, 4, 5, 1, 0];

// Sjekk at konstantene stemmer med layouten over (feiler ved import hvis ikke).
if (COMMON_6 + FACT_PLANES * FACT_SQ_6 !== IN_6MV2 || COMMON_8 + FACT_PLANES * FACT_SQ_8 !== IN_8MV2) {
  throw new Error('expandV6To8: inkonsistente inntaksstørrelser');
}

/**
 * Leses ved kall, ikke ved oppstart: eightFromSix.ts og sixBySixBrain.ts kan importere hverandre.
 * Returnerer pieceScale (demping av brikke- og faktaplan) og linjekartet fra EIGHT_FROM_SIX_OPTIONS.
 */
function currentOptions(): { pieceScale: number; colMap: number[] } {
  const pieceScale = EIGHT_FROM_SIX_OPTIONS.pieceScale ?? 1;
  const colMap = (EIGHT_FROM_SIX_OPTIONS.fileMap ?? 'edge') === 'mirror' ? FILE_MAP_MIRROR : FILE_MAP_EDGE;
  return { pieceScale, colMap };
}

/**
 * Pakker 6MV2-vekter til 6M-layout (478 kolonner per enhet, deretter b1..b3). Faktakolonnene forkastes.
 */
function packTo6M(p: ArrayLike<number>): number[] {
  const out: number[] = new Array(PARAMS_6M).fill(0.0);
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < COMMON_6; i++) {
      out[j * COMMON_6 + i] = p[j * IN_6MV2 + i];
    }
  }
  const tailSrc = IN_6MV2 * H;
  const tailDst = COMMON_6 * H;
  for (let k = 0; k < TAIL_LEN; k++) {
    out[tailDst + k] = p[tailSrc + k];
  }
  return out;
}

/**
 * Utvider første vektmatrise fra 6MV2 (1198 inntak) til 8MV2 (2122 inntak). Resten kopieres uendret.
 * Kaster hvis lengden på src.params ikke er PARAMS_6MV2_D, eller hvis ref har ulik lengde.
 * Uten ref (null eller utelatt) fylles ingen undertrente ruter.
 */
export function expandWeights6MV2To8MV2(
  src: SerializedMlpWeights,
  ref?: SerializedMlpWeights | null
): SerializedMlpWeights {
  if (src.params.length !== PARAMS_6MV2_D) {
    throw new Error(`6MV2-vekter må ha ${PARAMS_6MV2_D} verdier, fikk ${src.params.length}`);
  }
  if (ref && ref.params.length !== PARAMS_6MV2_D) {
    throw new Error(`Referansevekter for 6MV2 må ha ${PARAMS_6MV2_D} verdier, fikk ${ref.params.length}`);
  }

  const { pieceScale, colMap } = currentOptions();
  const s = src.params;
  const out: number[] = new Array(PARAMS_8MV2_D).fill(0.0);

  // 1. Vanlige inntak og b1..b3 via 6M -> 8M-utvidelsen (samme logikk som eksisterende kode).
  const packedSrc = packTo6M(s);
  const packedRef = ref ? packTo6M(ref.params) : null;
  const common = buildEightFromSixStartWeights(
    { params: packedSrc },
    packedRef ? { params: packedRef } : null
  ).weights.params;

  for (let j = 0; j < H; j++) {
    for (let i = 0; i < COMMON_8; i++) {
      out[j * IN_8MV2 + i] = common[j * COMMON_8 + i];
    }
  }
  const tailDst = IN_8MV2 * H;
  const tailSrc8 = COMMON_8 * H;
  for (let k = 0; k < TAIL_LEN; k++) {
    out[tailDst + k] = common[tailSrc8 + k];
  }

  // 2. Faktaplan: 20 plan à 36 felt -> 20 plan à 64 felt, med demping og B-skalering.
  for (let j = 0; j < H; j++) {
    const sb = j * IN_6MV2;
    const ob = j * IN_8MV2;
    for (let p = 0; p < FACT_PLANES; p++) {
      const isB = p >= B_PLANE_FIRST && p <= B_PLANE_LAST;
      const scale = pieceScale * (isB ? B_SCALE : 1);
      const from6 = sb + FACT_OFFSET_6 + p * FACT_SQ_6;
      const to8 = ob + FACT_OFFSET_8 + p * FACT_SQ_8;
      for (let r8 = 0; r8 < 8; r8++) {
        for (let c8 = 0; c8 < 8; c8++) {
          out[to8 + r8 * 8 + c8] = scale * s[from6 + ROW_MAP_8_TO_6[r8] * 6 + colMap[c8]];
        }
      }
    }
  }

  return { params: out };
}
