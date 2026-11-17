import { LabTournamentBot, getBotBrainFormat, getBotSearchDepth } from './labTournamentBots';

/** En rad i "Hva dybde er verdt": D0-referansen og de like trente D>0-versjonene. */
export interface DepthComparisonRow {
  baseBot: LabTournamentBot;
  byDepth: Map<number, LabTournamentBot>;
}

export interface DepthComparisonResult {
  rows: DepthComparisonRow[];
  depths: number[];
  excluded: { bot: LabTournamentBot; reason: string }[];
}

/** Id uten trailing __D<n>, slik at alle dybder for samme bot havner i samme gruppe. */
function baseIdOf(bot: LabTournamentBot): string {
  return bot.id.replace(/__D\d+$/, '');
}

/** Samme treningsgrunnlag: samme vektlengde og alle parametre identiske. */
function hasSameTrainingBasis(a: LabTournamentBot, b: LabTournamentBot): boolean {
  if (a.weightsChecksum !== b.weightsChecksum) return false;
  const pa = a.weights.params;
  const pb = b.weights.params;
  if (pa.length !== pb.length) return false;
  for (let i = 0; i < pa.length; i++) {
    if (pa[i] !== pb[i]) return false;
  }
  return true;
}

export function buildDepthComparisonRows(bots: LabTournamentBot[]): DepthComparisonResult {
  const groups = new Map<string, LabTournamentBot[]>();
  for (const bot of bots) {
    // 6×6- og 8×8-hjerner hører ikke til dybdesammenligningen (bare 5×5-hjerner har D1)
    if (getBotBrainFormat(bot) !== '5x5') continue;
    const key = baseIdOf(bot);
    const list = groups.get(key);
    if (list) list.push(bot);
    else groups.set(key, [bot]);
  }

  const rows: DepthComparisonRow[] = [];
  const excluded: { bot: LabTournamentBot; reason: string }[] = [];

  for (const group of groups.values()) {
    const reference = group.find((b) => getBotSearchDepth(b) === 0);
    if (!reference) {
      for (const bot of group) excluded.push({ bot, reason: 'Mangler D0-versjon' });
      continue;
    }

    const byDepth = new Map<number, LabTournamentBot>();
    byDepth.set(0, reference);

    for (const bot of group) {
      if (bot === reference) continue;
      const depth = getBotSearchDepth(bot);

      if (!hasSameTrainingBasis(reference, bot)) {
        excluded.push({ bot, reason: 'Annen trening enn D0-versjonen (ulike vekter)' });
        continue;
      }
      if (byDepth.has(depth)) {
        excluded.push({ bot, reason: 'Flere versjoner med samme D' });
        continue;
      }
      byDepth.set(depth, bot);
    }

    if (byDepth.size > 1) {
      rows.push({ baseBot: reference, byDepth });
    }
  }

  rows.sort((a, b) => a.baseBot.generationIndex - b.baseBot.generationIndex);

  const depthSet = new Set<number>([0]);
  for (const row of rows) {
    for (const d of row.byDepth.keys()) depthSet.add(d);
  }
  const depths = Array.from(depthSet).sort((a, b) => a - b);

  return { rows, depths, excluded };
}
