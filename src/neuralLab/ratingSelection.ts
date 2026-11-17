/**
 * Utvalg av botter per kategori i ratingløpet (plan 021). Ren logikk, ingen React og ingen lagring.
 *
 * pickSample velger hvilke botter i én kategori som er med i karusellen. Botter som ikke er valgt
 * får fortsatt anslått rating, men trekkes ikke til turneringer.
 */
import type { SeededRandom } from './prng';

/** Hvordan utvalget plukkes: jevnt over generasjon, nyeste først, eller tilfeldig. */
export type SelectionMode = 'jevnt' | 'nyeste' | 'tilfeldig';

export const SELECTION_MODES: SelectionMode[] = ['jevnt', 'nyeste', 'tilfeldig'];

export const SELECTION_MODE_LABELS: Record<SelectionMode, string> = {
  jevnt: 'Jevnt over generasjon',
  nyeste: 'Nyeste',
  tilfeldig: 'Tilfeldig',
};

export interface SelectionCandidate {
  id: string;
  generation: number;
}

function cmpId(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Velger inntil n botter blant kandidatene.
 *
 * - n >= antall kandidater (eller Infinity) gir alle.
 * - mustKeep tas først. Er det flere enn n, beholdes de n med flest partier hvis gamesOf er gitt,
 *   ellers alle mustKeep (da blir resultatet lengre enn n).
 * - Resten fylles etter modus:
 *   - 'jevnt': indeks round(i·(len-1)/(k-1)) over generasjon sortert stigende. Eldste og nyeste
 *     er med når det er plass. Ved k = 1 velges den nyeste.
 *   - 'nyeste': høyest generasjon først.
 *   - 'tilfeldig': stokket med rng, så resultatet er stabilt gitt samme frø.
 *
 * Resultatet har unike id-er, og lengden er min(n, antall kandidater), med mindre mustKeep er større.
 */
export function pickSample(
  candidates: SelectionCandidate[],
  n: number,
  mode: SelectionMode,
  mustKeep: Set<string>,
  rng: SeededRandom,
  gamesOf?: (id: string) => number,
): string[] {
  // Unike id-er, sortert stabilt (generasjon, så id)
  const seen = new Set<string>();
  const uniq: SelectionCandidate[] = [];
  for (const c of candidates) {
    if (seen.has(c.id)) continue;
    seen.add(c.id);
    uniq.push(c);
  }
  uniq.sort((a, b) => a.generation - b.generation || cmpId(a.id, b.id));

  if (!(n < uniq.length)) return uniq.map((c) => c.id);
  const target = Math.max(0, Math.floor(n));

  // mustKeep først
  let kept = uniq.filter((c) => mustKeep.has(c.id));
  if (kept.length > target && gamesOf) {
    kept = [...kept].sort((a, b) => gamesOf(b.id) - gamesOf(a.id) || cmpId(a.id, b.id)).slice(0, target);
  }
  // Ved kept.length > target uten gamesOf beholdes alle mustKeep (remaining blir 0)
  const out: string[] = kept.map((c) => c.id);
  const keptSet = new Set(out);

  const remaining = Math.max(0, target - out.length);
  if (remaining === 0) return out;

  const pool = uniq.filter((c) => !keptSet.has(c.id));
  if (remaining >= pool.length) {
    out.push(...pool.map((c) => c.id));
    return out;
  }

  if (mode === 'nyeste') {
    const byNewest = [...pool].sort((a, b) => b.generation - a.generation || cmpId(a.id, b.id));
    out.push(...byNewest.slice(0, remaining).map((c) => c.id));
    return out;
  }

  if (mode === 'tilfeldig') {
    const shuffled = rng.shuffle([...pool]);
    out.push(...shuffled.slice(0, remaining).map((c) => c.id));
    return out;
  }

  // jevnt: pool er allerede sortert stigende på generasjon
  const len = pool.length;
  if (remaining === 1) {
    out.push(pool[len - 1].id);
    return out;
  }
  const picked = new Set<number>();
  for (let i = 0; i < remaining; i++) {
    picked.add(Math.round((i * (len - 1)) / (remaining - 1)));
  }
  for (const idx of [...picked].sort((a, b) => a - b)) out.push(pool[idx].id);
  return out;
}
