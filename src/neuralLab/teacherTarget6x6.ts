import { State6x6, generateLegalMoves6x6, applyMove6x6 } from './multiBoardTransferEngine';
import { encodeState6x6ToTensor } from './sixBySixBrain';
import { MlpValueNetwork } from './mlpNetwork';

/**
 * Lærerverdi for en 6×6-stilling (plan 033): D1 av den frosne motstanderen.
 *
 * Samme logikk og fortegn som selectMoveForLabBot5x5Depth1 (depthSearch5x5.ts), men for 6×6-hjernen (478 inntak):
 * - Terminal etter eget trekk: 1 ved egen seier, 0 ellers.
 * - Ellers velger motstanderen det svaret som er dårligst for oss (min over svar). Terminalt svar gir
 *   +1 (egen seier), 0 (remis) eller -1 (egen tap). Ikke-terminalt: nettets V etter svaret, som er fra
 *   vårt perspektiv fordi vi er i trekk igjen.
 * - Verdien er maks over egne trekk. Ingen tie-break-støy, og ingen PRNG trengs (verdien er den samme
 *   uansett hvilket likeverdig trekk som velges).
 *
 * `tempInput` er en egen buffer (478 tall) som kalleren eier. Stillingen og trenerens tilstand røres ikke.
 * Fortegnet er fra synspunktet til den som er i trekk i `state` (state.turn), i [-1, +1].
 */
export function teacherTargetD1_6x6(
  state: State6x6,
  net: MlpValueNetwork,
  tempInput: Float32Array
): number {
  const me = state.turn;
  const legal = generateLegalMoves6x6(state);
  if (legal.length === 0) {
    throw new Error('Ingen lovlige trekk i 6×6-stillingen (lærer)');
  }

  let best = -Infinity;
  for (const m of legal) {
    const next = applyMove6x6(state, m);
    let raw: number;
    if (next.isTerminal) {
      raw = next.terminalWinner === me ? 1.0 : 0.0;
    } else {
      const replies = generateLegalMoves6x6(next);
      if (replies.length === 0) {
        raw = 0.0;
      } else {
        let worst = Infinity;
        for (const r of replies) {
          const after = applyMove6x6(next, r);
          let value: number;
          if (after.isTerminal) {
            value = after.terminalWinner === me ? 1.0 : after.terminalWinner === 0 ? 0.0 : -1.0;
          } else {
            encodeState6x6ToTensor(after, tempInput, 0);
            value = net.forward(tempInput, 0, false);
          }
          if (value < worst) worst = value;
        }
        raw = worst;
      }
    }
    if (raw > best) best = raw;
  }
  return best;
}
