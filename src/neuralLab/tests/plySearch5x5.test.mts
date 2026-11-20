/**
 * Tester for src/neuralLab/plySearch5x5.ts.
 * Kjøres med: npx tsx src/neuralLab/tests/plySearch5x5.test.mts
 *
 * (a) Likhet: ply 1 gir samme (uci, score) som D0-velgeren, og ply 2 samme som D1-velgeren,
 *     på 300 stillinger og begge nettene (lab_M0 og lab_M128).
 * (b) Matt: på 200 stillinger med matt i ett trekk velges alltid et matttrekk for ply 1–4 (støy 0.015).
 * (c) Alfa-beta gir samme beste score som brute force (vanlig negamax med samme regler) på ply 3.
 * (d) Tid per trekk for ply 1–4 (og 5 så lenge summen under 30 s), og tidsgrense 200 ms på ply 6.
 * (e) V2-nett (sett A–D, tilfeldige vekter) gir gyldige trekk på ply 1–3.
 *
 * Exit-kode 1 ved avvik. Tid er rapport, ikke feil (unntatt tidsgrensen i (d)).
 */

import process from 'node:process';
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import {
  applyMove5x5,
  createInitial5x5State,
  FiveByFiveState,
  generateLegalMoves,
  Move5x5,
} from '../fiveByFiveEngine';
import { createNetForFeatureSet, encodeStateForNet, FeatureSetId } from '../featureSets5x5';
import { MlpValueNetwork } from '../mlpNetwork';
import { SeededRandom } from '../prng';
import { selectMoveForLabBot5x5 } from '../labTournamentBots';
import { selectMoveForLabBot5x5Depth1 } from '../depthSearch5x5';
import { selectMoveForLabBotPly5x5 } from '../plySearch5x5';

const TRENING = 'C:/OpenZero-trening/kalibrering5/data/';
const failures: string[] = [];
function fail(msg: string): void {
  failures.push(msg);
  console.log('FEIL:', msg);
}

/** Tilfeldig tall i [0, 1) fra en enkel LCG med fast frø. Ikke Math.random. */
function makeLcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Laster et nett fra f32-fil, på samme måte som eval5.mts. */
function loadNet(file: string): MlpValueNetwork {
  const raw = readFileSync(file);
  const ab = new ArrayBuffer(raw.length);
  new Uint8Array(ab).set(raw);
  const f = new Float32Array(ab);
  const net = new MlpValueNetwork();
  if (f.length !== net.totalParams) throw new Error(`${file}: ${f.length} parametre, ventet ${net.totalParams}`);
  net.restore({ params: Array.from(f) });
  return net;
}

/** Tilfeldige selvspillstillinger uten terminal. Stillinger som er terminale hoppes over. */
function randomPositions(seed: number, count: number, maxPlies = 120): FiveByFiveState[] {
  const rnd = makeLcg(seed);
  const out: FiveByFiveState[] = [];
  let guard = 0;
  while (out.length < count && guard < count * 50) {
    guard++;
    let st = createInitial5x5State();
    for (let ply = 0; ply < maxPlies && out.length < count; ply++) {
      if (st.isTerminal) break;
      const legal = generateLegalMoves(st, false);
      if (legal.length === 0) break;
      out.push(st);
      st = applyMove5x5(st, legal[Math.floor(rnd() * legal.length)]);
    }
  }
  return out;
}

function hasMateInOne(s: FiveByFiveState): Move5x5 | null {
  for (const m of generateLegalMoves(s, false)) {
    if (applyMove5x5(s, m).terminalReason === 'checkmate') return m;
  }
  return null;
}

/** Verdi for den som er i trekk i en terminal stilling (samme regel som plySearch5x5). */
function terminalValue(s: FiveByFiveState): number {
  if (s.terminalWinner === 0 || s.terminalWinner === null) return 0;
  return s.terminalWinner === s.turn ? 1 : -1;
}

/**
 * Referanse: vanlig negamax uten alfa-beta, med samme verdiregler og samme mattillegg
 * (seier etter ply 2 fra roten får 1e-4 × gjenstående dybde). Returnerer verdien for s.turn.
 */
function bruteNegamax(
  s: FiveByFiveState,
  d: number,
  ply: number,
  net: MlpValueNetwork,
  tmp: Float32Array
): number {
  if (s.isTerminal) return terminalValue(s);
  if (d === 0) {
    // Samme koding som i plySearch5x5 (encodeStateForNet).
    encodeStateForNet(s, net, tmp);
    return net.forward(tmp, 0, false);
  }
  const moves = generateLegalMoves(s, false);
  if (moves.length === 0) return 0;
  let best = -Infinity;
  for (const m of moves) {
    const child = applyMove5x5(s, m);
    let v = -bruteNegamax(child, d - 1, ply + 1, net, tmp);
    if (child.isTerminal && child.terminalWinner === s.turn && ply >= 2) v += 1e-4 * d;
    if (v > best) best = v;
  }
  return best;
}


const TMP = new Float32Array(835);
const netM0 = loadNet(TRENING + 'lab_M0.f32');
const netM128 = loadNet(TRENING + 'lab_M128.f32');
const nets: [string, MlpValueNetwork][] = [
  ['lab_M0', netM0],
  ['lab_M128', netM128],
];

// Stillingspool for (a), (c), (d).
const positions = randomPositions(20261119, 300);
console.log(`Stillinger hentet: ${positions.length}`);

// (a) Likhet med D0 (ply 1) og D1 (ply 2).
{
  let mismatch1 = 0;
  let mismatch2 = 0;
  let count = 0;
  for (const [name, net] of nets) {
    for (let i = 0; i < positions.length; i++) {
      const s = positions[i];
      const d0 = selectMoveForLabBot5x5(s, net, new SeededRandom(1), TMP, 0);
      const d1 = selectMoveForLabBot5x5Depth1(s, net, new SeededRandom(1), TMP, 0);
      const p1 = selectMoveForLabBotPly5x5(s, net, new SeededRandom(1), TMP, 1, 0);
      const p2 = selectMoveForLabBotPly5x5(s, net, new SeededRandom(1), TMP, 2, 0);
      count++;
      if (!sameEvaluations(d0.allEvaluations, p1.allEvaluations)) {
        mismatch1++;
        if (mismatch1 <= 3) fail(`(a) ${name} stilling ${i}: ply 1 avviker fra D0`);
      }
      if (!sameEvaluations(d1.allEvaluations, p2.allEvaluations)) {
        mismatch2++;
        if (mismatch2 <= 3) fail(`(a) ${name} stilling ${i}: ply 2 avviker fra D1`);
      }
    }
  }
  console.log(`(a) Likhet: ${count} sammenligninger par, avvik ply1=${mismatch1}, ply2=${mismatch2}`);
  if (mismatch1 > 0 || mismatch2 > 0) fail(`(a) avvik: ply1=${mismatch1}, ply2=${mismatch2}`);
}

function sameEvaluations(
  a: { uci: string; score: number; isTerminal: boolean }[],
  b: { uci: string; score: number; isTerminal: boolean }[]
): boolean {
  if (a.length !== b.length) return false;
  const map = new Map(a.map((e) => [e.uci, e] as const));
  for (const e of b) {
    const o = map.get(e.uci);
    if (!o) return false;
    if (Math.abs(o.score - e.score) > 1e-6) return false;
    if (o.isTerminal !== e.isTerminal) return false;
  }
  return true;
}

// (b) Matt i ett trekk: alltid matttrekk for ply 1–4 med M128 og støy 0.015.
{
  const mateStates: FiveByFiveState[] = [];
  const pool = randomPositions(777, 60000, 150);
  for (const s of pool) {
    if (mateStates.length >= 200) break;
    if (hasMateInOne(s)) mateStates.push(s);
  }
  console.log(`(b) Fant ${mateStates.length} stillinger med matt i ett trekk (av ${pool.length} stillinger)`);
  if (mateStates.length < 200) fail(`(b) bare ${mateStates.length} matt-stillinger funnet`);
  let feil = 0;
  let tid = 0;
  for (let ply = 1; ply <= 4; ply++) {
    let feilPly = 0;
    const t0 = performance.now();
    for (let i = 0; i < mateStates.length; i++) {
      const sel = selectMoveForLabBotPly5x5(
        mateStates[i], netM128, new SeededRandom(5000 + i * 7 + ply), TMP, ply, 0.015
      );
      if (sel.nextState.terminalReason !== 'checkmate') feilPly++;
    }
    tid = performance.now() - t0;
    console.log(`(b) ply ${ply}: feil ${feilPly} av ${mateStates.length} (${(tid / 1000).toFixed(1)} s)`);
    feil += feilPly;
  }
  if (feil > 0) fail(`(b) ${feil} trekk var ikke matt`);
}

// (c) Alfa-beta mot brute force på ply 3 (40 stillinger).
{
  let avvik = 0;
  let matt = 0;
  const t0 = performance.now();
  for (let i = 0; i < 40; i++) {
    const s = positions[(i * 7) % positions.length];
    const net = netM128;
    const sel = selectMoveForLabBotPly5x5(s, net, new SeededRandom(9000 + i), TMP, 3, 0);
    const mateMove = hasMateInOne(s);
    if (mateMove) {
      // Matt i ett velges først (samme regel som D1), derfor ikke sammenlignbart med ren minimax.
      matt++;
      if (sel.nextState.terminalReason !== 'checkmate') fail(`(c) stilling ${i}: matt i ett ikke valgt`);
      continue;
    }
    let refBest = -Infinity;
    const refScores = new Map<string, number>();
    for (const m of generateLegalMoves(s, false)) {
      const child = applyMove5x5(s, m);
      const v = -bruteNegamax(child, 2, 1, net, TMP);
      refScores.set(m.uci, v);
      if (v > refBest) refBest = v;
    }
    if (Math.abs(sel.score - refBest) > 1e-9) {
      avvik++;
      fail(`(c) stilling ${i}: score ${sel.score} mot brute force ${refBest}`);
    }
    const chosenRef = refScores.get(sel.move.uci);
    if (chosenRef === undefined || Math.abs(chosenRef - refBest) > 1e-9) {
      avvik++;
      fail(`(c) stilling ${i}: valgt trekk ${sel.move.uci} er ikke beste trekk`);
    }
  }
  console.log(`(c) Alfa-beta mot brute force: 40 stillinger (${matt} med matt i ett, hoppet over), avvik ${avvik}, ${((performance.now() - t0) / 1000).toFixed(1)} s`);
}

// (d) Tid per trekk, og tidsgrense.
{
  const timingSet = positions.slice(100, 120);
  const net = netM128;
  let sumPly4 = 0;
  let totalFor5 = 0;
  let count5 = 0;
  for (let ply = 1; ply <= 4; ply++) {
    let sum = 0;
    let max = 0;
    for (let i = 0; i < timingSet.length; i++) {
      const t0 = performance.now();
      selectMoveForLabBotPly5x5(timingSet[i], net, new SeededRandom(100 + i), TMP, ply, 0.015);
      const dt = performance.now() - t0;
      sum += dt;
      if (dt > max) max = dt;
    }
    if (ply === 4) sumPly4 = sum;
    console.log(`(d) ply ${ply}: snitt ${(sum / timingSet.length).toFixed(1)} ms, maks ${max.toFixed(1)} ms`);
  }
  // Ply 5 så lenge summen av tidene holder seg under 30 s.
  for (let i = 0; i < timingSet.length; i++) {
    const t0 = performance.now();
    selectMoveForLabBotPly5x5(timingSet[i], net, new SeededRandom(200 + i), TMP, 5, 0.015);
    totalFor5 += performance.now() - t0;
    count5++;
    if (totalFor5 > 30000) break;
  }
  console.log(`(d) ply 5: ${count5} av ${timingSet.length} stillinger målt, sum ${(totalFor5 / 1000).toFixed(1)} s (ply 4 sum ${(sumPly4 / 1000).toFixed(1)} s)`);

  // Tidsgrense: 200 ms på ply 6.
  let worst = 0;
  for (let i = 0; i < 10; i++) {
    const s = timingSet[i];
    const t0 = performance.now();
    const sel = selectMoveForLabBotPly5x5(s, net, new SeededRandom(300 + i), TMP, 6, 0.015, 200);
    const dt = performance.now() - t0;
    if (dt > worst) worst = dt;
    const legal = generateLegalMoves(s, false).map((m) => m.uci);
    if (!legal.includes(sel.move.uci)) fail(`(d) tidsgrense: ulovlig trekk ${sel.move.uci}`);
    if (!(sel.timedOut || sel.depthReached < 6)) fail(`(d) tidsgrense: ply 6 fullført på 200 ms (dybde ${sel.depthReached})`);
    if (dt > 2000) fail(`(d) tidsgrense: ${dt.toFixed(0)} ms for 200 ms grense`);
    console.log(`(d) tidsgrense 200 ms, stilling ${i}: ${dt.toFixed(0)} ms, dybde ${sel.depthReached}, timedOut ${sel.timedOut}`);
  }
  console.log(`(d) tidsgrense: lengste tid ${worst.toFixed(0)} ms`);
}

// (e) V2-nett A–D, tilfeldige vekter.
{
  const sets: FeatureSetId[] = ['A', 'B', 'C', 'D'];
  const sample = positions.slice(0, 5);
  for (const set of sets) {
    const net = createNetForFeatureSet(set, new SeededRandom(42));
    for (let ply = 1; ply <= 3; ply++) {
      for (let i = 0; i < sample.length; i++) {
        const s = sample[i];
        try {
          const sel = selectMoveForLabBotPly5x5(s, net, new SeededRandom(i), new Float32Array(835), ply, 0.015);
          const legal = generateLegalMoves(s, false).map((m) => m.uci);
          if (!legal.includes(sel.move.uci)) fail(`(e) ${set} ply ${ply}: ulovlig trekk`);
          if (!Number.isFinite(sel.score)) fail(`(e) ${set} ply ${ply}: score ikke endelig`);
        } catch (err) {
          fail(`(e) ${set} ply ${ply}: kastet feil ${(err as Error).message}`);
        }
      }
    }
    console.log(`(e) sett ${set}: ply 1–3 kjørt uten feil`);
  }
}

if (failures.length === 0) {
  console.log('OK');
  process.exit(0);
} else {
  console.log(`FEIL: ${failures.length} avvik`);
  process.exit(1);
}
