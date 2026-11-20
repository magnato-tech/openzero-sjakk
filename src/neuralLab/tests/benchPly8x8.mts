/**
 * Målebenk for trekkrekkefølgen i ply-søket på 8×8 (plan 040, steg 1).
 * Kjøres med: npx tsx src/neuralLab/tests/benchPly8x8.mts
 *
 * 40 stillinger: 8 kjente åpne/mellomspill, 16 mellomspill (20–40 halvtrekk) og 16 selvspill (0–100 halvtrekk).
 * 842-nett med tilfeldige små vekter (seed 7). Ply 2 og 3 for alle 40, ply 4 for de 8 første.
 * Hver konfigurasjon: summen av noder og tid. Prosent er forhold til dagens rekkefølge (forcedFirst av).
 * Kontroll: valgt trekk og score skal være likt for alle konfigurasjoner (identitet).
 */

import process from 'node:process';
import { Chess } from 'chess.js';
import { performance } from 'node:perf_hooks';
import { SeededRandom } from '../prng';
import { createEightByEightNet, positionKey8x8, TOTAL_PARAMS_8X8 } from '../eightByEightBrain';
import { selectMoveForBotPly8x8 } from '../plySearch8x8';
import type { PlyOptions8x8 } from '../plySearch8x8';
import type { MlpValueNetwork } from '../mlpNetwork';
import type { TrusselModus8x8 } from '../moveOrdering8x8';

function makeLcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function smallRandom842(seed: number): MlpValueNetwork {
  const rnd = makeLcg(seed);
  const params: number[] = new Array(TOTAL_PARAMS_8X8);
  for (let i = 0; i < params.length; i++) params[i] = (rnd() - 0.5) * 0.1;
  return createEightByEightNet({ params });
}

/** Tilfeldig stilling med mellom minPlies og maxPlies halvtrekk fra startstillingen, uten at spillet er slutt. */
function randomFen(rnd: () => number, minPlies: number, maxPlies: number): string {
  for (;;) {
    const c = new Chess();
    const target = minPlies + Math.floor(rnd() * (maxPlies - minPlies + 1));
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

const APNE: string[] = [
  'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4',
  'rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
  'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
  '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1',
  'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1',
  'rnbqkb1r/pppp1ppp/5n2/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3',
  'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQK2R w KQkq - 0 5',
];

const rnd = makeLcg(20261122);
const FENS: string[] = [...APNE];
for (let i = 0; i < 16; i++) FENS.push(randomFen(rnd, 20, 40));
for (let i = 0; i < 16; i++) FENS.push(randomFen(rnd, 0, 100));

const net = smallRandom842(7);

interface Konf {
  navn: string;
  opts: PlyOptions8x8;
}

const KONF: Konf[] = [
  { navn: 'av (dagens)', opts: { forcedFirst: false, mateThreat: 'root', ourThreats: 'root' } },
  { navn: 'på, mate off, våre off', opts: { forcedFirst: true, mateThreat: 'off', ourThreats: 'off' } },
  { navn: 'på, mate root, våre off', opts: { forcedFirst: true, mateThreat: 'root', ourThreats: 'off' } },
  { navn: 'på, mate all, våre off', opts: { forcedFirst: true, mateThreat: 'all', ourThreats: 'off' } },
  { navn: 'på, mate off, våre root', opts: { forcedFirst: true, mateThreat: 'off', ourThreats: 'root' } },
  { navn: 'på, mate off, våre all', opts: { forcedFirst: true, mateThreat: 'off', ourThreats: 'all' } },
  { navn: 'på, mate root, våre root', opts: { forcedFirst: true, mateThreat: 'root', ourThreats: 'root' } },
  { navn: 'på, mate all, våre all', opts: { forcedFirst: true, mateThreat: 'all', ourThreats: 'all' } },
];

interface Maaling {
  noder: number;
  ms: number;
  valgt: string[];
  scorer: number[];
}

function kjor(konf: Konf, ply: number, antall: number): Maaling {
  const m: Maaling = { noder: 0, ms: 0, valgt: [], scorer: [] };
  const temp = new Float32Array(2122);
  for (let i = 0; i < antall; i++) {
    const fen = FENS[i];
    const rep = new Map<string, number>([[positionKey8x8(new Chess(fen)), 1]]);
    const t0 = performance.now();
    const sel = selectMoveForBotPly8x8(new Chess(fen), net, new SeededRandom(100 + i), temp, ply, 0, rep, undefined, undefined, konf.opts);
    m.ms += performance.now() - t0;
    m.noder += sel.nodes;
    m.valgt.push(sel.uci);
    m.scorer.push(sel.score);
  }
  return m;
}

function fmt(n: number): string {
  return n.toLocaleString('nb-NO');
}

const avvik: string[] = [];
for (const [ply, antall] of [
  [2, 40],
  [3, 40],
  [4, 8],
] as [number, number][]) {
  console.log(`\nPly ${ply}, ${antall} stillinger (842-nett)`);
  console.log('| konfigurasjon | noder | ms | noder vs dagens | ms vs dagens | identiske valg |');
  console.log('|---|---:|---:|---:|---:|---:|');
  const base = kjor(KONF[0], ply, antall);
  for (const konf of KONF) {
    const m = konf === KONF[0] ? base : kjor(konf, ply, antall);
    let identiske = 0;
    for (let i = 0; i < antall; i++) {
      if (m.valgt[i] === base.valgt[i] && Math.abs(m.scorer[i] - base.scorer[i]) <= 1e-12) identiske++;
      else avvik.push(`ply ${ply} ${konf.navn} stilling ${i}`);
    }
    const prosNoder = ((m.noder / base.noder - 1) * 100).toFixed(1);
    const prosMs = ((m.ms / base.ms - 1) * 100).toFixed(1);
    console.log(
      `| ${konf.navn} | ${fmt(m.noder)} | ${m.ms.toFixed(0)} | ${prosNoder} % | ${prosMs} % | ${identiske}/${antall} |`
    );
  }
}

if (avvik.length > 0) {
  console.log(`\nADVARSEL: ${avvik.length} avvik i valgt trekk/score (skal være 0):`);
  for (const a of avvik.slice(0, 10)) console.log(' ', a);
  process.exit(1);
}
console.log('\nIdentitet i valgt trekk og score: OK');
process.exit(0);
