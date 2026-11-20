import {
  State5x5,
  Move5x5,
  generateLegalMoves,
  applyMove5x5,
} from './fiveByFiveEngine';
import { encodeStateForNet } from './featureSets5x5';
import { MlpValueNetwork } from './mlpNetwork';
import { SeededRandom } from './prng';
import { selectMoveForLabBot5x5 } from './labTournamentBots';

/** Samme returtype som D0-velgeren i labTournamentBots.ts. */
export interface LabBot5x5MoveSelection {
  move: Move5x5;
  nextState: State5x5;
  score: number;
  allEvaluations: { uci: string; score: number; isTerminal: boolean }[];
}

/**
 * D1: 2-ply trekkvelger (dybde 1 for motstanderen) for 5×5-bottene.
 *
 * For hvert eget lovlig trekk m beregnes minimax-verdien etter ett svartrekk:
 * - Er m-stillingen terminal, gis 1 ved egen seier, 0 ved remis.
 * - Ellers velger motstanderen det svar r som er dårligst for oss (min over svar).
 *   Er svaret terminalt, gis +1 (egen seier), 0 (remis) eller -1 (egen matt).
 *   Ellers brukes nettverkets verdi V(etter r) fra vårt perspektiv (vi er i trekk igjen).
 *
 * Mattforsvar garanteres: finnes det et trekk som gir umiddelbar matt, velges
 * et slikt trekk tilfeldig (via rng) uten tie-break-støy.
 * Ellers brukes samme støy og uniform tie-break som i D0.
 *
 * Scorene er fra den bevegendes (state.turn) perspektiv.
 */
export function selectMoveForLabBot5x5Depth1(
  state: State5x5,
  net: MlpValueNetwork,
  rng: SeededRandom,
  tempInput: Float32Array,
  tieBreakNoise: number = 0.0
): LabBot5x5MoveSelection {
  const me = state.turn;
  const legalMoves = generateLegalMoves(state);
  if (legalMoves.length === 0) {
    throw new Error('Ingen lovlige trekk i 5x5-stillingen');
  }

  const scored: {
    move: Move5x5;
    nextState: State5x5;
    rawScore: number;
    isTerminal: boolean;
    mateForMe: boolean;
  }[] = [];

  for (const m of legalMoves) {
    const next = applyMove5x5(state, m);
    let rawScore: number;

    if (next.isTerminal) {
      rawScore = next.terminalWinner === me ? 1.0 : 0.0;
    } else {
      const replies = generateLegalMoves(next, false);
      if (replies.length === 0) {
        rawScore = 0.0;
      } else {
        let worst = Infinity;
        for (const r of replies) {
          const after = applyMove5x5(next, r);
          let value: number;
          if (after.isTerminal) {
            value =
              after.terminalWinner === me
                ? 1.0
                : after.terminalWinner === 0
                  ? 0.0
                  : -1.0;
          } else {
            encodeStateForNet(after, net, tempInput);
            // `after` er i trekk for oss igjen, så verdien er allerede fra vårt perspektiv.
            value = net.forward(tempInput, 0, false);
          }
          if (value < worst) worst = value;
        }
        rawScore = worst;
      }
    }

    scored.push({
      move: m,
      nextState: next,
      rawScore,
      isTerminal: next.isTerminal,
      mateForMe: next.isTerminal && next.terminalWinner === me,
    });
  }

  let chosen: (typeof scored)[number];
  const mateMoves = scored.filter((s) => s.mateForMe);

  if (mateMoves.length > 0) {
    // Mattforsvar/mattangrep: ingen støy, uniform blant matttrekkene.
    chosen = mateMoves[rng.nextInt(mateMoves.length)];
  } else {
    // Samme tie-break som D0: støy kun på ikke-terminale egne trekk.
    const noisy = scored.map((s) => {
      const jitter =
        tieBreakNoise > 0 && !s.isTerminal
          ? (rng.nextFloat() - 0.5) * 2 * tieBreakNoise
          : 0;
      return { s, noisyScore: s.rawScore + jitter };
    });

    let bestScore = -Infinity;
    for (const n of noisy) {
      if (n.noisyScore > bestScore) bestScore = n.noisyScore;
    }
    const bestCandidates = noisy
      .filter((n) => Math.abs(n.noisyScore - bestScore) <= 1e-6)
      .map((n) => n.s);
    chosen = bestCandidates[rng.nextInt(bestCandidates.length)];
  }

  const allEvaluations = scored
    .map((s) => ({
      uci: s.move.uci,
      score: s.rawScore,
      isTerminal: s.isTerminal,
    }))
    .sort((a, b) => b.score - a.score);

  return {
    move: chosen.move,
    nextState: chosen.nextState,
    score: chosen.rawScore,
    allEvaluations,
  };
}

/**
 * Velger søkedybde: depth <= 0 gir eksisterende D0-velger, depth >= 1 gir D1.
 */
export function selectMoveForLabBot5x5WithDepth(
  depth: number,
  state: State5x5,
  net: MlpValueNetwork,
  rng: SeededRandom,
  tempInput: Float32Array,
  tieBreakNoise: number = 0.0
): LabBot5x5MoveSelection {
  if (depth <= 0) {
    return selectMoveForLabBot5x5(state, net, rng, tempInput, tieBreakNoise);
  }
  return selectMoveForLabBot5x5Depth1(state, net, rng, tempInput, tieBreakNoise);
}
