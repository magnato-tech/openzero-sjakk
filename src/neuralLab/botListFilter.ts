// Filter og sortering av botlisten i Duell («Meg mot bot» og «Bot mot bot»).
// Ren logikk uten React. Spillet, dybde-logikken og botdataene endres ikke her.

import { prefix5M } from './botDisplayName';

export type BotBoard = '5x5' | '6x6' | '8x8';
export type BotBrainFormat = '5x5' | '6x6' | '8x8';
export type BrainFilterTag = '5M' | '5MV2' | '6M' | '6MV2' | '8M' | '8MV2' | 'Mine' | 'T2';
export type DepthFilter = 0 | 1;

export const BRAIN_FILTER_TAGS: BrainFilterTag[] = ['5M', '5MV2', '6M', '6MV2', '8M', '8MV2', 'Mine', 'T2'];

/** Minimum av feltene en bot-rad må ha for å kunne filtreres og sorteres. */
export interface BotListRow {
  key: string; // f.eks. "lab:<id>" eller "lab:<id>__D1" for D1-variant
  label: string; // f.eks. "M21-D1 · Navn", "6M0-D0 · Navn" eller "★ Barnebot"
  isKids: boolean;
  brainFormat: BotBrainFormat;
  searchDepth: number;
  featureSet?: string; // satt for 5MV2-, 6MV2- og 8MV2-botter (inntakssett A–D)
}

const NATURAL_LOCALE = 'nb';

/** Naturlig sortering med norske regler: 6M2 før 6M10, M9 før M10. */
export function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, NATURAL_LOCALE, { numeric: true, sensitivity: 'base' });
}

/**
 * Sorteringsnøkkel for en bot: visningsnavnet (5×5-botter med «5» foran) uten «-D0»/«-D1»
 * og uten det som kommer etter « · » (f.eks. "M21-D1 · Navn" gir "5M21"). Stjernen på barnebotter fjernes.
 */
export function sortKeyForParticipant(label: string): string {
  const head = label.split(' · ')[0].trim();
  return prefix5M(head.replace(/^★\s*/, '').replace(/-D\d+$/, ''));
}

/** Alfabetisk sortering med naturlige tall. Ved lik nøkkel brukes hele navnet som tie-break. */
export function sortParticipants<T>(list: T[], getName: (item: T) => string): T[] {
  return [...list].sort((x, y) => {
    const a = getName(x);
    const b = getName(y);
    const c = naturalCompare(sortKeyForParticipant(a), sortKeyForParticipant(b));
    return c !== 0 ? c : naturalCompare(a, b);
  });
}

/** Test 2-bot (6M…T2, natt-løpet 19.11.2026): navnet, uten «-D0» og tekst etter « · », slutter på T2. */
export function isTest2Row(p: Pick<BotListRow, 'label'>): boolean {
  return /^6M\d+T2$/.test(sortKeyForParticipant(p.label));
}

/** Hjernetagg for filteret: barnebotter er «Mine», ellers brettet hjernen er laget for. T2 er et eget tillegg. */
export function brainTagOf(
  p: Pick<BotListRow, 'isKids' | 'brainFormat' | 'featureSet'>
): Exclude<BrainFilterTag, 'T2'> {
  if (p.isKids) return 'Mine';
  if (p.featureSet !== undefined) {
    if (p.brainFormat === '6x6') return '6MV2';
    return p.brainFormat === '8x8' ? '8MV2' : '5MV2';
  }
  if (p.brainFormat === '6x6') return '6M';
  if (p.brainFormat === '8x8') return '8M';
  return '5M';
}

/**
 * D1 finnes for 5×5-hjerner (ikke barnebotter) på 5×5 og 8×8, og for 6M- og 8M-hjerner bare på 8×8.
 * Barnebotter er alltid D0. Samme regel som canBotPlayOnBoard i labTournamentBots.ts.
 */
export function canPlayD1(p: Pick<BotListRow, 'isKids' | 'brainFormat' | 'featureSet'>, board?: BotBoard): boolean {
  if (p.isKids) return false;
  if (p.brainFormat === '6x6' && p.featureSet !== undefined) return false; // 6MV2 spiller bare D0
  if (p.brainFormat === '5x5') return board !== '6x6';
  return board === '8x8';
}

/** Identitet for en bot uten D-suffiks i nøkkelen (lab:<id> og lab:<id>__D1 er samme bot). */
function botIdentity(key: string): string {
  return key.replace(/__D\d+$/, '');
}

/**
 * D0: alle rader med søkedybde 0 (alle botter kan spille D0).
 * D1: rader som kan spille D1, pluss D0-rader for 5×5-modeller som ikke har egen D1-rad
 * (de spilles med D1 via knappen). En bot vises bare én gang per modus.
 */
export function filterByDepth<T extends BotListRow>(list: T[], depth: DepthFilter, board?: BotBoard): T[] {
  if (depth === 0) return list.filter((p) => p.searchDepth === 0);
  const ownD1 = new Set(
    list.filter((p) => p.searchDepth >= 1 && canPlayD1(p, board)).map((p) => botIdentity(p.key))
  );
  return list.filter((p) => {
    if (!canPlayD1(p, board)) return false;
    if (p.searchDepth >= 1) return true;
    return p.searchDepth === 0 && !ownD1.has(botIdentity(p.key));
  });
}

/** Tom liste = alle. Flere valgte hjernetagger betyr «eller». */
export function filterByBrain<T extends BotListRow>(list: T[], selected: Set<string>): T[] {
  if (selected.size === 0) return list;
  return list.filter((p) => selected.has(brainTagOf(p)) || (selected.has('T2') && isTest2Row(p)));
}

export function countByBrain(list: BotListRow[]): Record<BrainFilterTag, number> {
  const counts: Record<BrainFilterTag, number> = { '5M': 0, '5MV2': 0, '6M': 0, '6MV2': 0, '8M': 0, '8MV2': 0, Mine: 0, T2: 0 };
  for (const p of list) {
    counts[brainTagOf(p)]++;
    if (isTest2Row(p)) counts.T2++;
  }
  return counts;
}

export function countByDepth(list: BotListRow[], board: BotBoard): { D0: number; D1: number } {
  return {
    D0: filterByDepth(list, 0, board).length,
    D1: filterByDepth(list, 1, board).length,
  };
}

/** D1 gjelder bare hvis minst én bot på brettet kan spille D1. Ellers gjelder D0. */
export function effectiveDepth(list: BotListRow[], depth: DepthFilter, board: BotBoard): DepthFilter {
  return depth === 1 && filterByDepth(list, 1, board).length > 0 ? 1 : 0;
}

/** Listen som vises i select-boksen: dybdefilter, hjernefilter og alfabetisk sortering. */
export function visibleBots<T extends BotListRow>(
  list: T[],
  depth: DepthFilter,
  brain: Set<string>,
  board: BotBoard
): T[] {
  const byDepth = filterByDepth(list, effectiveDepth(list, depth, board), board);
  return sortParticipants(filterByBrain(byDepth, brain), (p) => p.label);
}
