/**
 * Trekkrekkefølge «tvungne trekk først» for ply-søket på 8×8 (plan 040, steg 1).
 *
 * VIKTIG: Rangene og klassene i denne fila er rene sorteringsnøkler. De er IKKE brikkeverdier, og de
 * brukes aldri i en score. Nettet er eneste vurdering. Rekkefølgen påvirker bare hvor raskt alfa-beta
 * kutter, ikke hvilken score et trekk får (identitet testes i moveOrdering8x8.test.mts).
 *
 * Klasser, lavest først (søkes først):
 *   0 mattrekk (SAN slutter på #)
 *   1 beste trekk fra forrige dybde (bare ved roten)
 *   2 sjakk (SAN slutter på +)
 *   3 slag, i tre undergrupper: 0 uforsvart brikke, 1 felt med flere angripere enn forsvarere, 2 andre
 *     (inkl. en passant)
 *   4 svar på motpartens trusler: slagtrussel, sjakk mot oss, mattrussel
 *   5 våre trusler: trekk som etter at de er spilt angriper en uforsvart motstanderbrikke
 *   6 resten
 * Innenfor slag: høyest rang på den slåtte brikken først, og ved lik rang lavest rang på slagbrikken først.
 * Rang for sortering: dronning 4, tårn 3, løper og hest 2 (like), bonde 1. Konge 0 (slås aldri).
 *
 * Sortering er stabil: trekk i samme klasse beholder rekkefølgen fra chess.moves().
 */

import { Chess } from 'chess.js';
import type { Color, Move, Square } from 'chess.js';

/** Av, bare ved roten, eller i alle noder. */
export type TrusselModus8x8 = 'off' | 'root' | 'all';

export interface OrderOptions8x8 {
  /** Beste trekk fra forrige iterasjon (bare brukt når isRoot er true). */
  prevBestSan?: string | null;
  mateThreat: TrusselModus8x8;
  ourThreats: TrusselModus8x8;
  isRoot: boolean;
}

export interface ClassifiedMove8x8 {
  san: string;
  klasse: number;
  undergruppe: number;
  /** Rang på den slåtte brikken (0 for trekk som ikke er slag). */
  slagRang: number;
  /** Rang på slagbrikken (0 for trekk som ikke er slag). */
  slaaendeRang: number;
}

export const KLASSE_8X8 = {
  MATT: 0,
  FORRIGE_BESTE: 1,
  SJAKK: 2,
  SLAG: 3,
  SVAR_TRUSSEL: 4,
  VAAR_TRUSSEL: 5,
  RESTEN: 6,
} as const;

/** Rang som bare brukes til sortering. Ikke verdier. */
export const SORTERINGSRANG_8X8: Record<string, number> = { q: 4, r: 3, b: 2, n: 2, p: 1, k: 0 };

const FILER = 'abcdefgh';

function aktiv(modus: TrusselModus8x8, isRoot: boolean): boolean {
  return modus === 'all' || (modus === 'root' && isRoot);
}

function motsatt(farge: Color): Color {
  return farge === 'w' ? 'b' : 'w';
}

/** Alle felt med brikker av en farge. Med ikkeKonge utelates kongen. */
function feltMed(chess: Chess, farge: Color, ikkeKonge: boolean): Square[] {
  const ut: Square[] = [];
  const brett = chess.board();
  for (let rad = 0; rad < 8; rad++) {
    for (let fil = 0; fil < 8; fil++) {
      const brikke = brett[rad][fil];
      if (!brikke || brikke.color !== farge) continue;
      if (ikkeKonge && brikke.type === 'k') continue;
      ut.push((FILER[fil] + (8 - rad)) as Square);
    }
  }
  return ut;
}

/** Våre brikker (ikke konge) som er angrepet og er uforsvart eller har flere angripere enn forsvarere. */
function truedeEgneBrikker(chess: Chess, us: Color, them: Color): Set<string> {
  const truet = new Set<string>();
  for (const felt of feltMed(chess, us, true)) {
    const angrep = chess.attackers(felt, them).length;
    if (angrep === 0) continue;
    const forsvar = chess.attackers(felt, us).length;
    if (forsvar === 0 || angrep > forsvar) truet.add(felt);
  }
  return truet;
}

/** Koordinater 0..7 for et felt. */
function koordinat(felt: string): [number, number] {
  return [FILER.indexOf(felt[0]), Number(felt[1]) - 1];
}

/**
 * Felt strengt mellom to felt på samme linje (rett eller diagonal), for en glidende brikke.
 * Tom mengde hvis linjen ikke er tydelig (ikke rett eller diagonal, eller brikken ikke glir).
 */
function feltMellom(fra: string, til: string, brikke: string): Set<string> {
  const ut = new Set<string>();
  if (brikke !== 'r' && brikke !== 'b' && brikke !== 'q') return ut;
  const [fx, fy] = koordinat(fra);
  const [tx, ty] = koordinat(til);
  const dx = tx - fx;
  const dy = ty - fy;
  const linjeOk = dx === 0 || dy === 0 || Math.abs(dx) === Math.abs(dy);
  if (!linjeOk) return ut;
  const lengde2 = dx * dx + dy * dy;
  for (let f = 0; f < 8; f++) {
    for (let r = 0; r < 8; r++) {
      const ax = f - fx;
      const ay = r - fy;
      const kryss = ax * dy - ay * dx;
      const prikk = ax * dx + ay * dy;
      if (kryss === 0 && prikk > 0 && prikk < lengde2) ut.add(FILER[f] + (r + 1));
    }
  }
  return ut;
}

/**
 * Svar på mattrussel. Lager en kopi der motparten har tur og en passant er fjernet (FEN-trikset).
 * Finnes et mattrekk der, returneres en funksjon som sier om et av våre trekk er et svar:
 * slår mattrekkets brikke, er et kongetrekk, eller flytter til et felt mellom den og vår konge.
 * Returnerer null hvis det ikke finnes mattrussel, eller kopien er ulovlig (for eksempel når vi står i sjakk).
 */
function mattrusselSvar(chess: Chess, us: Color, them: Color): ((m: Move) => boolean) | null {
  const deler = chess.fen().split(' ');
  deler[1] = them;
  deler[3] = '-';
  let kopi: Chess;
  try {
    kopi = new Chess(deler.join(' '));
  } catch {
    return null;
  }
  const mattrekk = (kopi.moves({ verbose: true }) as Move[]).filter((m) => m.san.endsWith('#'));
  if (mattrekk.length === 0) return null;

  const kongeFelt = feltMed(chess, us, false).find((f) => chess.get(f)?.type === 'k');
  if (!kongeFelt) return null;

  const mattFra = new Set<string>();
  const blokk = new Set<string>();
  for (const mm of mattrekk) {
    mattFra.add(mm.from);
    for (const f of feltMellom(mm.from, kongeFelt, mm.piece)) blokk.add(f);
  }
  return (m: Move) => m.piece === 'k' || mattFra.has(m.to) || blokk.has(m.to);
}

/**
 * Våre trusler: etter trekket angriper den flyttede brikken en motstanderbrikke (ikke konge) som er uforsvart.
 * Spiller trekket og tar det tilbake, så stillingen er uendret.
 */
function girVaarTrussel(chess: Chess, m: Move, us: Color, them: Color): boolean {
  chess.move({ from: m.from, to: m.to, promotion: m.promotion });
  try {
    for (const felt of feltMed(chess, them, true)) {
      if (chess.attackers(felt, them).length > 0) continue;
      if (chess.attackers(felt, us).includes(m.to)) return true;
    }
    return false;
  } finally {
    chess.undo();
  }
}

/**
 * Klassifiserer alle lovlige trekk og sorterer dem. Returnerer klassen og undergruppen for hvert trekk,
 * i sorteringsrekkefølge. Lar stillingen i `chess` være uendret.
 */
export function classifyMoves8x8(chess: Chess, opts: OrderOptions8x8): ClassifiedMove8x8[] {
  const moves = chess.moves({ verbose: true }) as Move[];
  const us = chess.turn();
  const them = motsatt(us);
  const iSjakk = chess.inCheck();
  const truet = truedeEgneBrikker(chess, us, them);
  const mattSvar = aktiv(opts.mateThreat, opts.isRoot) ? mattrusselSvar(chess, us, them) : null;
  const vaarTrusselPaa = aktiv(opts.ourThreats, opts.isRoot);

  const ut: ClassifiedMove8x8[] = moves.map((m) => {
    let klasse: number;
    let undergruppe = 0;
    let slagRang = 0;
    let slaaendeRang = 0;

    if (m.san.endsWith('#')) {
      klasse = KLASSE_8X8.MATT;
    } else if (opts.isRoot && opts.prevBestSan && m.san === opts.prevBestSan) {
      klasse = KLASSE_8X8.FORRIGE_BESTE;
    } else if (m.san.endsWith('+')) {
      klasse = KLASSE_8X8.SJAKK;
    } else if (m.captured) {
      klasse = KLASSE_8X8.SLAG;
      slagRang = SORTERINGSRANG_8X8[m.captured] ?? 0;
      slaaendeRang = SORTERINGSRANG_8X8[m.piece] ?? 0;
      if (m.flags.includes('e')) {
        // En passant: ingen forsvarstelling for målfeltet, så det havner i «andre».
        undergruppe = 2;
      } else {
        const forsvar = chess.attackers(m.to, them).length;
        const angrep = chess.attackers(m.to, us).length;
        if (forsvar === 0) undergruppe = 0;
        else if (angrep > forsvar) undergruppe = 1;
        else undergruppe = 2;
      }
    } else if (iSjakk || truet.has(m.from) || (mattSvar !== null && mattSvar(m))) {
      klasse = KLASSE_8X8.SVAR_TRUSSEL;
    } else if (vaarTrusselPaa && girVaarTrussel(chess, m, us, them)) {
      klasse = KLASSE_8X8.VAAR_TRUSSEL;
    } else {
      klasse = KLASSE_8X8.RESTEN;
    }

    return { san: m.san, klasse, undergruppe, slagRang, slaaendeRang };
  });

  // Array.sort er stabil: samme klasse beholder rekkefølgen fra chess.moves().
  ut.sort(
    (a, b) =>
      a.klasse - b.klasse ||
      a.undergruppe - b.undergruppe ||
      b.slagRang - a.slagRang ||
      a.slaaendeRang - b.slaaendeRang
  );
  return ut;
}

/** Lovlige trekk som SAN-strenger i tvungne-først-rekkefølge. Lar `chess` være uendret. */
export function orderMovesForcedFirst(chess: Chess, opts: OrderOptions8x8): string[] {
  return classifyMoves8x8(chess, opts).map((c) => c.san);
}
