/**
 * Tester for src/neuralLab/plySearch8x8.ts.
 * Kjøres med: npx tsx src/neuralLab/tests/plySearch8x8.test.mts
 *
 * (a) Likhet: ply 1 gir samme (uci, score, isTerminal) som D0 (selectMoveNative8x8), og ply 2 samme
 *     som D1 (selectMoveNative8x8Depth1), ved roten, på 50 stillinger og begge nettene: et 842-nett
 *     med tilfeldige små vekter og et 2122-nett (inntakssett D). Støy 0 og lik rng-seed.
 * (b) Matt i to: på stillinger uten matt i ett, men med tvungen matt i to (kjent fra søk over tilfeldige
 *     K+D mot K-stillinger), finner ply 3 et trekk som tvinger matt i to.
 * (c) Tidsgrense: ply 6 med 200 ms på 2122-nettet returnerer timedOut og et lovlig trekk.
 * (d) Søket endrer ikke chess utover det valgte trekket, og repetisjonsmappen er uendret.
 *
 * Exit-kode 1 ved avvik.
 */

import process from 'node:process';
import { Chess } from 'chess.js';
import type { Move } from 'chess.js';
import { performance } from 'node:perf_hooks';
import { SeededRandom } from '../prng';
import {
  createEightByEightNet,
  positionKey8x8,
  selectMoveNative8x8,
  selectMoveNative8x8Depth1,
  TOTAL_PARAMS_8X8,
} from '../eightByEightBrain';
import { createNetForFeatureSet8x8, encodeStateForNet8x8 } from '../featureSets8x8';
import type { MlpValueNetwork } from '../mlpNetwork';
import { selectMoveForBotPly8x8 } from '../plySearch8x8';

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

/** 842-nett med tilfeldige små vekter. */
function smallRandom842(seed: number): MlpValueNetwork {
  const rnd = makeLcg(seed);
  const params: number[] = new Array(TOTAL_PARAMS_8X8);
  for (let i = 0; i < params.length; i++) params[i] = (rnd() - 0.5) * 0.1;
  return createEightByEightNet({ params });
}

/** Tilfeldig stilling fra startstillingen, uten at spillet er slutt. */
function randomFen(rnd: () => number, maxPlies: number): string {
  for (;;) {
    const c = new Chess();
    const target = Math.floor(rnd() * maxPlies);
    let ok = true;
    for (let i = 0; i < target; i++) {
      const legal = c.moves();
      if (legal.length === 0 || c.isGameOver()) {
        ok = false;
        break;
      }
      c.move(legal[Math.floor(rnd() * legal.length)]);
    }
    if (ok && !c.isGameOver()) return c.fen();
  }
}

function sameSelection(
  a: { uci: string; score: number; allEvaluations: { uci: string; score: number; isTerminal: boolean }[] },
  b: { uci: string; score: number; allEvaluations: { uci: string; score: number; isTerminal: boolean }[] }
): string | null {
  if (a.uci !== b.uci) return `trekk ${a.uci} mot ${b.uci}`;
  if (Math.abs(a.score - b.score) > 1e-9) return `score ${a.score} mot ${b.score}`;
  if (a.allEvaluations.length !== b.allEvaluations.length) return 'ulikt antall vurderinger';
  const map = new Map(a.allEvaluations.map((e) => [e.uci, e] as const));
  for (const e of b.allEvaluations) {
    const o = map.get(e.uci);
    if (!o) return `mangler ${e.uci}`;
    if (Math.abs(o.score - e.score) > 1e-9) return `score for ${e.uci}: ${o.score} mot ${e.score}`;
    if (o.isTerminal !== e.isTerminal) return `terminal for ${e.uci}`;
  }
  return null;
}

function freshRep(fen: string): Map<string, number> {
  return new Map<string, number>([[positionKey8x8(new Chess(fen)), 1]]);
}

// (a) Likhet med D0 og D1 ved roten.
{
  const N = 50;
  const rnd = makeLcg(20261120);
  const fens: string[] = [];
  for (let i = 0; i < N; i++) fens.push(randomFen(rnd, 80));

  const net842 = smallRandom842(7);
  const net2122 = createNetForFeatureSet8x8('D', new SeededRandom(11));
  const nets: [string, MlpValueNetwork, boolean][] = [
    ['842', net842, false],
    ['2122 (D)', net2122, true],
  ];

  for (const [name, net, v2] of nets) {
    const temp = new Float32Array(2122);
    const enc = v2 ? encodeStateForNet8x8 : undefined;
    let mis1 = 0;
    let mis2 = 0;
    const t0 = performance.now();
    for (let i = 0; i < N; i++) {
      const fen = fens[i];
      const seed = 1000 + i;
      const d0 = selectMoveNative8x8(new Chess(fen), net, new SeededRandom(seed), temp, 0, freshRep(fen), enc);
      const p1 = selectMoveForBotPly8x8(new Chess(fen), net, new SeededRandom(seed), temp, 1, 0, freshRep(fen), enc);
      const why1 = sameSelection(d0, p1);
      if (why1) {
        mis1++;
        if (mis1 <= 3) fail(`(a) ${name} stilling ${i}: ply 1 avviker fra D0 (${why1})`);
      }
      const d1 = selectMoveNative8x8Depth1(new Chess(fen), net, new SeededRandom(seed), temp, 0, freshRep(fen), enc);
      const p2 = selectMoveForBotPly8x8(new Chess(fen), net, new SeededRandom(seed), temp, 2, 0, freshRep(fen), enc);
      const why2 = sameSelection(d1, p2);
      if (why2) {
        mis2++;
        if (mis2 <= 3) fail(`(a) ${name} stilling ${i}: ply 2 avviker fra D1 (${why2})`);
      }
    }
    console.log(
      `(a) ${name}: ${N} stillinger, avvik ply1=${mis1}, ply2=${mis2} (${((performance.now() - t0) / 1000).toFixed(1)} s)`
    );
    if (mis1 > 0 || mis2 > 0) fail(`(a) ${name}: avvik ply1=${mis1}, ply2=${mis2}`);
  }
}

// (b) Tvungen matt i to: ply 3 må finne et trekk etter hvilket alle svar har matt i ett.
function mateInOne(c: Chess): boolean {
  for (const m of c.moves({ verbose: true }) as Move[]) {
    c.move(m);
    const mate = c.isCheckmate();
    c.undo();
    if (mate) return true;
  }
  return false;
}

/** Den som er i trekk har matt i to: ett trekk etter hvilket hvert svar gir matt i ett. */
function forcedMateAfterMove(c: Chess, mv: { from: string; to: string; promotion?: string }): boolean {
  c.move(mv);
  const replies = c.moves({ verbose: true }) as Move[];
  let ok = !c.isGameOver() && replies.length > 0;
  if (ok) {
    for (const r of replies) {
      c.move(r);
      const hit = mateInOne(c);
      c.undo();
      if (!hit) {
        ok = false;
        break;
      }
    }
  }
  c.undo();
  return ok;
}

function hasMateInTwo(c: Chess): { from: string; to: string; promotion?: string } | null {
  for (const m of c.moves({ verbose: true }) as Move[]) {
    if (forcedMateAfterMove(c, m)) return { from: m.from, to: m.to, promotion: m.promotion };
  }
  return null;
}

{
  const rnd = makeLcg(4242);
  const found: string[] = [];
  const squares: string[] = [];
  for (let f = 0; f < 8; f++) for (let r = 1; r <= 8; r++) squares.push(String.fromCharCode(97 + f) + r);
  const pickSq = (): string => squares[Math.floor(rnd() * squares.length)];
  let tries = 0;
  while (found.length < 3 && tries < 20000) {
    tries++;
    const wk = pickSq();
    const wq = pickSq();
    const bk = pickSq();
    if (new Set([wk, wq, bk]).size < 3) continue;
    const c = new Chess('4k3/8/8/8/8/8/8/4K3 w - - 0 1');
    c.clear();
    c.put({ type: 'k', color: 'w' }, wk as never);
    c.put({ type: 'q', color: 'w' }, wq as never);
    c.put({ type: 'k', color: 'b' }, bk as never);
    let fen: string;
    try {
      fen = c.fen();
      new Chess(fen);
    } catch {
      continue;
    }
    const probe = new Chess(fen);
    if (probe.inCheck() && probe.turn() === 'w') continue;
    if (mateInOne(new Chess(fen))) continue;
    if (!hasMateInTwo(new Chess(fen))) continue;
    found.push(fen);
  }
  console.log(`(b) Fant ${found.length} K+D mot K-stillinger med tvungen matt i to uten matt i ett (${tries} forsøk)`);
  if (found.length === 0) fail('(b) fant ingen stillinger med tvungen matt i to');

  // Nettet er tilfeldig, så den vurderer ikke stillingen. Mattforsvaret og matt-tillegget må gjøre jobben.
  const net = createNetForFeatureSet8x8('D', new SeededRandom(3));
  const temp = new Float32Array(2122);
  for (let i = 0; i < found.length; i++) {
    const fen = found[i];
    const sel = selectMoveForBotPly8x8(new Chess(fen), net, new SeededRandom(50 + i), temp, 3, 0.015, freshRep(fen), encodeStateForNet8x8);
    const c = new Chess(fen);
    const mv = { from: sel.uci.slice(0, 2), to: sel.uci.slice(2, 4), promotion: sel.uci.slice(4) || undefined };
    if (!forcedMateAfterMove(c, mv)) fail(`(b) stilling ${i}: ply 3 valgte ikke et trekk som tvinger matt i to (${sel.uci})`);
    console.log(`(b) stilling ${i}: valgt ${sel.uci}, dybde ${sel.depthReached}, noder ${sel.nodes}`);
  }
}

// (c) Tidsgrense: ply 6 med 200 ms på 2122-nettet.
{
  const net = createNetForFeatureSet8x8('D', new SeededRandom(5));
  const temp = new Float32Array(2122);
  const fen = new Chess().fen();
  const t0 = performance.now();
  const sel = selectMoveForBotPly8x8(new Chess(fen), net, new SeededRandom(8), temp, 6, 0.015, freshRep(fen), encodeStateForNet8x8, 200);
  const dt = performance.now() - t0;
  const legal = new Chess(fen).moves();
  const legalUci = new Chess(fen).moves({ verbose: true }).map((m) => `${m.from}${m.to}${m.promotion || ''}`);
  if (!legalUci.includes(sel.uci)) fail(`(c) ulovlig trekk ${sel.uci}`);
  if (!sel.timedOut) fail(`(c) ply 6 ble ikke avbrutt på 200 ms (dybde ${sel.depthReached})`);
  if (sel.depthReached < 1) fail('(c) dybde 1 er ikke fullført');
  if (dt > 3000) fail(`(c) ${dt.toFixed(0)} ms for 200 ms grense`);
  console.log(`(c) tidsgrense 200 ms, ply 6: ${dt.toFixed(0)} ms, dybde ${sel.depthReached}, timedOut ${sel.timedOut}, lovlige ${legal.length}`);
}

// (d) Søket endrer ikke chess utover det valgte trekket, og repetisjonsmappen er uendret.
{
  const net = smallRandom842(99);
  const temp = new Float32Array(2122);
  const rnd = makeLcg(77);
  let avvik = 0;
  for (let i = 0; i < 10; i++) {
    const fen = randomFen(rnd, 60);
    const chess = new Chess(fen);
    const rep = freshRep(fen);
    const repSize = rep.size;
    const sel = selectMoveForBotPly8x8(chess, net, new SeededRandom(i), temp, 3, 0.015, rep);
    const expected = new Chess(fen);
    expected.move({ from: sel.uci.slice(0, 2), to: sel.uci.slice(2, 4), promotion: sel.uci.slice(4) || undefined });
    if (chess.fen() !== expected.fen()) {
      avvik++;
      fail(`(d) stilling ${i}: chess endret utover valgt trekk`);
    }
    if (rep.size !== repSize) {
      avvik++;
      fail(`(d) stilling ${i}: repetisjonsmappen endret`);
    }
  }
  console.log(`(d) søk endrer ikke chess utover valgt trekk: 10 stillinger, avvik ${avvik}`);
}

if (failures.length === 0) {
  console.log('OK');
  process.exit(0);
} else {
  console.log(`FEIL: ${failures.length} avvik`);
  process.exit(1);
}
