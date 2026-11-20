import { State6x6, generateLegalMoves6x6, applyMove6x6 } from './multiBoardTransferEngine';
import { MlpValueNetwork } from './mlpNetwork';
import { encodeStateForNet6x6 } from './featureSets6x6';

/**
 * Lærerverdi for en 6×6-stilling for 6MV2-nett (inntakssett D, 1198 inntak). Samme logikk og fortegn som
 * teacherTargetD1_6x6 i teacherTarget6x6.ts, som bare koder 478 inntak. Her kodes stillingen for nettet
 * med encodeStateForNet6x6, så faktadelen (478..1197) følger med.
 *
 * `tempInput` er en egen buffer på nettets inntaksstørrelse (1198), som kalleren eier.
 */
export function teacherTargetD1_6x6V2(
  state: State6x6,
  net: MlpValueNetwork,
  tempInput: Float32Array
): number {
  const me = state.turn;
  const legal = generateLegalMoves6x6(state);
  if (legal.length === 0) {
    throw new Error('Ingen lovlige trekk i 6×6-stillingen (lærer, 6MV2)');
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
            encodeStateForNet6x6(after, net, tempInput);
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
