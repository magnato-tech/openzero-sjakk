/**
 * Tester for src/neuralLab/moveOrdering8x8.ts og trekkrekkefølgen i plySearch8x8.ts (plan 040, steg 1).
 * Kjøres med: npx tsx src/neuralLab/tests/moveOrdering8x8.test.mts
 *
 * (a) Klassifisering på håndlagde stillinger: mattrekk, sjakk før slag, slag av uforsvart brikke før
 *     forsvart, rang for sortering, svar på slagtrussel, svar på sjakk, svar på mattrussel, våre trusler,
 *     og forrige beste trekk ved roten.
 * (b) Identitet: for 100 stillinger fra selvspill med hvert nett (842 og 2122, inntakssett D) er
 *     allEvaluations (uci, score) for alle rottrekk ved fast ply 3 NØYAKTIG lik med forcedFirst på og av,
 *     og valgt trekk er likt. Også med alle trusseldeteksjoner på (50 stillinger, 842).
 * (c) Søket endrer ikke chess, og D0/D1-likhet ved ply 1 og 2 gjelder også med forcedFirst på.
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
import type { PlyOptions8x8 } from '../plySearch8x8';
import { classifyMoves8x8, orderMovesForcedFirst, KLASSE_8X8 } from '../moveOrdering8x8';
import type { OrderOptions8x8 } from '../moveOrdering8x8';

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

function freshRep(fen: string): Map<string, number> {
  return new Map<string, number>([[positionKey8x8(new Chess(fen)), 1]]);
}

const AV: OrderOptions8x8 = { mateThreat: 'off', ourThreats: 'off', isRoot: true };

/** Klassifiserer og kontrollerer at stillingen ikke endres. */
function klassifiser(fen: string, opts: OrderOptions8x8) {
  const c = new Chess(fen);
  const foer = c.fen();
  const cl = classifyMoves8x8(c, opts);
  if (c.fen() !== foer) fail(`stillingen endret seg under klassifisering av ${fen}`);
  return cl;
}

function klasseTil(cl: { san: string; klasse: number }[], san: string): number {
  const m = cl.find((x) => x.san === san);
  if (!m) throw new Error(`fant ikke ${san}`);
  return m.klasse;
}

function indeksAv(seq: string[], san: string): number {
  const i = seq.indexOf(san);
  if (i < 0) throw new Error(`fant ikke ${san} i rekkefølgen`);
  return i;
}

// (a) Klassifisering
{
  // Mattrekk først: Ra8# er mattrekket, og det står først.
  const mattFen = '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1';
  const mattSeq = orderMovesForcedFirst(new Chess(mattFen), AV);
  const mattCl = klassifiser(mattFen, AV);
  if (klasseTil(mattCl, 'Ra8#') !== KLASSE_8X8.MATT) fail('(a) Ra8# er ikke mattrekk (klasse 0)');
  if (mattSeq[0] !== 'Ra8#') fail(`(a) mattrekk står ikke først: ${mattSeq[0]}`);
  console.log(`(a) mattrekk først: ${mattSeq[0]}`);

  // Sjakk før slag: Bxb2+ er både sjakk og slag, og må gi klasse 2 (sjakk). Kxe2 er et vanlig slag.
  const sjakkFen = '7k/8/8/8/8/8/1p2p3/B3K3 w - - 0 1';
  const sjakkCl = klassifiser(sjakkFen, AV);
  const sjakkSeq = orderMovesForcedFirst(new Chess(sjakkFen), AV);
  if (klasseTil(sjakkCl, 'Bxb2+') !== KLASSE_8X8.SJAKK) fail(`(a) Bxb2+ er ikke klasse sjakk (${klasseTil(sjakkCl, 'Bxb2+')})`);
  if (klasseTil(sjakkCl, 'Kxe2') !== KLASSE_8X8.SLAG) fail(`(a) Kxe2 er ikke klasse slag (${klasseTil(sjakkCl, 'Kxe2')})`);
  if (indeksAv(sjakkSeq, 'Bxb2+') > indeksAv(sjakkSeq, 'Kxe2')) fail('(a) sjakk står ikke før slag');
  console.log(`(a) sjakk før slag: ${sjakkSeq.join(' ')}`);

  // Slag av uforsvart brikke før slag av forsvart. Rxa5 tar uforsvart bonde, Nxd5 tar forsvart springer (e6).
  const forsvartFen = '7k/8/4p3/p2n4/8/2N5/8/R3K3 w - - 0 1';
  const forsvartSeq = orderMovesForcedFirst(new Chess(forsvartFen), AV);
  if (indeksAv(forsvartSeq, 'Rxa5') > indeksAv(forsvartSeq, 'Nxd5')) {
    fail(`(a) slag av forsvart brikke (Nxd5) står før uforsvart (Rxa5): ${forsvartSeq.join(' ')}`);
  }
  console.log(`(a) uforsvart før forsvart: ${forsvartSeq.join(' ')}`);

  // Rang for sortering: Q før R før B/N (like) før P, og ved lik slått rang: lavest rang på slagbrikken først.
  // Hvit: Ra1, Re1, Kb1, Nc4, Bd3, Pg4. Svart: Qa7, Re8, Bd6, Pf5, Kh3. Alle svarte brikker er uforsvarte.
  const rangFen = '4r3/q7/3b4/5p2/2N3P1/3B3k/8/RK2R3 w - - 0 1';
  const rangCl = klassifiser(rangFen, AV);
  const rangSeq = orderMovesForcedFirst(new Chess(rangFen), AV);
  const forventet = ['Rxa7', 'Rxe8', 'Nxd6', 'gxf5', 'Bxf5'];
  const rangSlag = rangSeq.filter((s) => forventet.includes(s));
  if (rangSlag.join(' ') !== forventet.join(' ')) {
    fail(`(a) rang for sortering: fikk ${rangSlag.join(' ')}, forventet ${forventet.join(' ')}`);
  }
  for (const s of forventet) {
    if (klasseTil(rangCl, s) !== KLASSE_8X8.SLAG) fail(`(a) ${s} er ikke klasse slag`);
  }
  console.log(`(a) rang for sortering: ${rangSlag.join(' ')}`);

  // Svar på slagtrussel: svart Ra8 truer vår uforsvarte Ra1. Rb1 flytter den truede brikken (klasse 4).
  // Kf2 flytter kongen og er ikke et svar (klasse 6).
  const trusselFen = 'r6k/8/8/8/8/8/8/R5K1 w - - 0 1';
  const trusselCl = klassifiser(trusselFen, AV);
  if (klasseTil(trusselCl, 'Rb1') !== KLASSE_8X8.SVAR_TRUSSEL) fail(`(a) Rb1 er ikke svar på slagtrussel (${klasseTil(trusselCl, 'Rb1')})`);
  if (klasseTil(trusselCl, 'Kf2') !== KLASSE_8X8.RESTEN) fail(`(a) Kf2 er ikke resten (${klasseTil(trusselCl, 'Kf2')})`);
  console.log('(a) svar på slagtrussel: Rb1 er klasse 4, Kf2 er klasse 6');

  // Svar på sjakk: svart tårn på e8 gir sjakk. Alle kongetrekk er svar (klasse 4).
  const sjakkMotOssFen = '4r2k/8/8/8/8/8/8/4K3 w - - 0 1';
  const sjakkMotOssCl = klassifiser(sjakkMotOssFen, AV);
  const kongeTrekk = sjakkMotOssCl.filter((x) => x.san.startsWith('K'));
  if (kongeTrekk.length === 0 || sjakkMotOssCl.length !== kongeTrekk.length) fail('(a) forventet bare kongetrekk');
  for (const x of sjakkMotOssCl) {
    if (x.klasse !== KLASSE_8X8.SVAR_TRUSSEL) fail(`(a) ${x.san} står i sjakk, men er ikke svar (klasse ${x.klasse})`);
  }
  console.log(`(a) svar på sjakk: ${sjakkMotOssCl.map((x) => `${x.san}:${x.klasse}`).join(' ')}`);

  // Svar på mattrussel: hvit Kg1 med bønder f2 g2 h2, svart Ra8 truer Ra1#. Kongetrekk er svar (klasse 4).
  // Uten mattrusseldeteksjon er Kf1 bare resten (klasse 6).
  const mattTrusselFen = 'r5k1/8/8/8/8/8/5PPP/6K1 w - - 0 1';
  const mattTrusselPaa = klassifiser(mattTrusselFen, { mateThreat: 'root', ourThreats: 'off', isRoot: true });
  const mattTrusselAv = klassifiser(mattTrusselFen, { mateThreat: 'off', ourThreats: 'off', isRoot: true });
  const mattTrusselInne = klassifiser(mattTrusselFen, { mateThreat: 'all', ourThreats: 'off', isRoot: false });
  if (klasseTil(mattTrusselPaa, 'Kf1') !== KLASSE_8X8.SVAR_TRUSSEL) fail(`(a) Kf1 er ikke svar på mattrussel (${klasseTil(mattTrusselPaa, 'Kf1')})`);
  if (klasseTil(mattTrusselAv, 'Kf1') !== KLASSE_8X8.RESTEN) fail('(a) Kf1 skal være resten når mattrusseldeteksjon er av');
  if (klasseTil(mattTrusselInne, 'Kf1') !== KLASSE_8X8.SVAR_TRUSSEL) fail('(a) mattrussel med all: Kf1 er ikke svar i en indre node');
  if (klasseTil(mattTrusselPaa, 'f3') !== KLASSE_8X8.RESTEN) fail(`(a) f3 er ikke resten under mattrussel (${klasseTil(mattTrusselPaa, 'f3')})`);
  console.log(`(a) svar på mattrussel: Kf1 er klasse ${klasseTil(mattTrusselPaa, 'Kf1')} (root), ${klasseTil(mattTrusselAv, 'Kf1')} (av), f3 klasse ${klasseTil(mattTrusselPaa, 'f3')}`);

  // Våre trusler: Ra4 angriper uforsvart svart løper på f4 (klasse 5). Ra2 angriper ingenting (klasse 6).
  const vaarFen = '7k/8/8/8/5b2/8/8/R5K1 w - - 0 1';
  const vaarPaa = klassifiser(vaarFen, { mateThreat: 'off', ourThreats: 'root', isRoot: true });
  const vaarAv = klassifiser(vaarFen, { mateThreat: 'off', ourThreats: 'off', isRoot: true });
  if (klasseTil(vaarPaa, 'Ra4') !== KLASSE_8X8.VAAR_TRUSSEL) fail(`(a) Ra4 er ikke vår trussel (${klasseTil(vaarPaa, 'Ra4')})`);
  if (klasseTil(vaarAv, 'Ra4') !== KLASSE_8X8.RESTEN) fail('(a) Ra4 skal være resten når våre trusler er av');
  if (klasseTil(vaarPaa, 'Ra2') !== KLASSE_8X8.RESTEN) fail('(a) Ra2 skal være resten');
  console.log(`(a) vår trussel: Ra4 klasse ${klasseTil(vaarPaa, 'Ra4')} (root), ${klasseTil(vaarAv, 'Ra4')} (av)`);

  // Forrige beste trekk ved roten: Kf2 settes først. Ikke ved andre noder.
  const prevSeq = orderMovesForcedFirst(new Chess(vaarFen), { prevBestSan: 'Kf2', mateThreat: 'off', ourThreats: 'off', isRoot: true });
  if (prevSeq[0] !== 'Kf2') fail(`(a) forrige beste trekk står ikke først ved roten: ${prevSeq[0]}`);
  const ikkeRot = klassifiser(vaarFen, { prevBestSan: 'Kf2', mateThreat: 'off', ourThreats: 'off', isRoot: false });
  if (klasseTil(ikkeRot, 'Kf2') === KLASSE_8X8.FORRIGE_BESTE) fail('(a) forrige beste trekk brukes utenfor roten');
  console.log(`(a) forrige beste ved roten først: ${prevSeq[0]}`);
}

// (b) Identitet: forcedFirst på og av gir nøyaktig samme score for alle rottrekk ved ply 3.
type Sel = ReturnType<typeof selectMoveForBotPly8x8>;
function identisk(a: Sel, b: Sel): string | null {
  if (a.uci !== b.uci) return `valgt trekk ${a.uci} mot ${b.uci}`;
  if (a.score !== b.score) return `valgt score ${a.score} mot ${b.score}`;
  if (a.allEvaluations.length !== b.allEvaluations.length) return 'ulikt antall vurderinger';
  for (let i = 0; i < a.allEvaluations.length; i++) {
    const x = a.allEvaluations[i];
    const y = b.allEvaluations[i];
    if (x.uci !== y.uci || x.score !== y.score) return `rottrekk ${i}: ${x.uci} ${x.score} mot ${y.uci} ${y.score}`;
  }
  return null;
}

/** Samme sammenligning som plySearch8x8.test.mts (D0/D1 kan avvike i flyttall i 1e-9). */
function ulikDD(
  a: { uci: string; score: number; allEvaluations: { uci: string; score: number; isTerminal: boolean }[] },
  b: { uci: string; score: number; allEvaluations: { uci: string; score: number; isTerminal: boolean }[] }
): string | null {
  if (a.uci !== b.uci) return `trekk ${a.uci} mot ${b.uci}`;
  if (Math.abs(a.score - b.score) > 1e-9) return `score ${a.score} mot ${b.score}`;
  const map = new Map(a.allEvaluations.map((e) => [e.uci, e] as const));
  for (const e of b.allEvaluations) {
    const o = map.get(e.uci);
    if (!o) return `mangler ${e.uci}`;
    if (Math.abs(o.score - e.score) > 1e-9) return `score for ${e.uci}`;
  }
  return null;
}

function kjorPly(fen: string, net: MlpValueNetwork, seed: number, ply: number, v2: boolean, opts?: PlyOptions8x8): Sel {
  const temp = new Float32Array(2122);
  return selectMoveForBotPly8x8(
    new Chess(fen),
    net,
    new SeededRandom(seed),
    temp,
    ply,
    0,
    freshRep(fen),
    v2 ? encodeStateForNet8x8 : undefined,
    undefined,
    opts
  );
}

{
  const N = 100;
  const rnd = makeLcg(20261121);
  const fens: string[] = [];
  for (let i = 0; i < N; i++) fens.push(randomFen(rnd, 80));

  const net842 = smallRandom842(7);
  const net2122 = createNetForFeatureSet8x8('D', new SeededRandom(11));
  const nets: [string, MlpValueNetwork, boolean][] = [
    ['842', net842, false],
    ['2122 (D)', net2122, true],
  ];
  const av: PlyOptions8x8 = { forcedFirst: false, mateThreat: 'root', ourThreats: 'root' };
  const pa: PlyOptions8x8 = { forcedFirst: true, mateThreat: 'root', ourThreats: 'root' };

  for (const [name, net, v2] of nets) {
    let avvik = 0;
    const t0 = performance.now();
    for (let i = 0; i < N; i++) {
      const fen = fens[i];
      const seed = 500 + i;
      const a = kjorPly(fen, net, seed, 3, v2, av);
      const b = kjorPly(fen, net, seed, 3, v2, pa);
      const why = identisk(a, b);
      if (why) {
        avvik++;
        if (avvik <= 3) fail(`(b) ${name} stilling ${i} (${fen}): ${why}`);
      }
    }
    console.log(`(b) ${name}: ${N} stillinger, ply 3, forcedFirst av/på identiske: ${N - avvik}/${N} (${((performance.now() - t0) / 1000).toFixed(1)} s)`);
  }

  // Alle trusseldeteksjoner på i alle noder, 842-nett.
  {
    const M = 50;
    const all: PlyOptions8x8 = { forcedFirst: true, mateThreat: 'all', ourThreats: 'all' };
    let avvik = 0;
    const t0 = performance.now();
    for (let i = 0; i < M; i++) {
      const fen = fens[i];
      const seed = 900 + i;
      const a = kjorPly(fen, net842, seed, 3, false, av);
      const b = kjorPly(fen, net842, seed, 3, false, all);
      const why = identisk(a, b);
      if (why) {
        avvik++;
        if (avvik <= 3) fail(`(b) all/all stilling ${i}: ${why}`);
      }
    }
    console.log(`(b) 842 med mateThreat/ourThreats all: ${M} stillinger, identiske: ${M - avvik}/${M} (${((performance.now() - t0) / 1000).toFixed(1)} s)`);
  }
}

// (c) Søket endrer ikke chess, og D0/D1 ved ply 1 og 2 gjelder også med forcedFirst på.
{
  const net842 = smallRandom842(7);
  const rnd = makeLcg(777);
  let avvik = 0;
  for (let i = 0; i < 20; i++) {
    const fen = randomFen(rnd, 80);
    const pa: PlyOptions8x8 = { forcedFirst: true, mateThreat: 'root', ourThreats: 'root' };
    const chess = new Chess(fen);
    const rep = freshRep(fen);
    const repSize = rep.size;
    const temp = new Float32Array(2122);
    const d0 = selectMoveNative8x8(new Chess(fen), net842, new SeededRandom(i), temp, 0, freshRep(fen));
    const p1 = selectMoveForBotPly8x8(new Chess(fen), net842, new SeededRandom(i), temp, 1, 0, freshRep(fen), undefined, undefined, pa);
    const d1 = selectMoveNative8x8Depth1(new Chess(fen), net842, new SeededRandom(i), temp, 0, freshRep(fen));
    const p2 = selectMoveForBotPly8x8(new Chess(fen), net842, new SeededRandom(i), temp, 2, 0, freshRep(fen), undefined, undefined, pa);
    if (ulikDD(d0, p1) !== null) {
      avvik++;
      fail(`(c) stilling ${i}: ply 1 med forcedFirst avviker fra D0 (${ulikDD(d0, p1)})`);
    }
    if (ulikDD(d1, p2) !== null) {
      avvik++;
      fail(`(c) stilling ${i}: ply 2 med forcedFirst avviker fra D1`);
    }
    // Søket skal ikke endre chess utover valgt trekk.
    const sel = selectMoveForBotPly8x8(chess, net842, new SeededRandom(i), temp, 3, 0.015, rep, undefined, undefined, pa);
    const expected = new Chess(fen);
    expected.move({ from: sel.uci.slice(0, 2), to: sel.uci.slice(2, 4), promotion: sel.uci.slice(4) || undefined });
    if (chess.fen() !== expected.fen()) fail(`(c) stilling ${i}: chess endret utover valgt trekk`);
    if (rep.size !== repSize) fail(`(c) stilling ${i}: repetisjonsmappen endret`);
  }
  console.log(`(c) forcedFirst: ply 1 og 2 lik D0/D1 og chess uendret: 20 stillinger, avvik ${avvik}`);
}

if (failures.length === 0) {
  console.log('OK');
  process.exit(0);
} else {
  console.log(`FEIL: ${failures.length} avvik`);
  process.exit(1);
}
