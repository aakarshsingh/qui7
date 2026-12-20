/**
 * Answer suggestions for the host's entry box: ranks 1–11 and near misses,
 * by answer or alias, lenient on case, accents, punctuation and small typos.
 * Pure; runs in admin, which already holds the key.
 */
import type { ListEntry } from './schema';
import { XI } from './vocab';

/** Lower case, no accents or punctuation, "&" as "and", single spaces. */
export function fold(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export type Suggestion =
  | { kind: 'rank'; rank: number; answer: string; wide: false }
  | { kind: 'nearMiss'; rank: number; answer: string; wide: true }
  | { kind: 'wide'; wide: true; label: string };

export const WIDE_OPTION: Suggestion = { kind: 'wide', wide: true, label: 'Not on the list (Wide)' };

/** Levenshtein distance with a cut-off: returns max + 1 once it can't be within max. */
function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const d = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + cost);
      row.push(d);
      best = Math.min(best, d);
    }
    if (best > max) return max + 1;
    prev = row;
  }
  return prev[b.length]!;
}

/** Typos allowed for a query of this length. */
const allowance = (length: number) => (length <= 2 ? 0 : length <= 4 ? 1 : length <= 8 ? 2 : 3);

/**
 * How well a folded query matches a folded name; lower is better,
 * undefined is no match. 0 exact · 1 starts with · 2 a word starts with ·
 * 3 contains · 4+ typos in the whole name · 6+ typos in its start.
 */
function closeness(query: string, name: string): number | undefined {
  if (name === query) return 0;
  if (name.startsWith(query)) return 1;
  if (name.split(' ').some((word) => word.startsWith(query))) return 2;
  if (query.length >= 3 && name.includes(query)) return 3;
  const max = allowance(query.length);
  if (max === 0) return undefined;
  const whole = Math.min(
    distance(query, name, max),
    distance(query.replace(/ /g, ''), name.replace(/ /g, ''), max),
  );
  if (whole <= max) return 4 + whole;
  if (query.length >= 4 && name.length > query.length) {
    const start = distance(query, name.slice(0, query.length), max);
    if (start <= max) return 6 + start;
  }
  return undefined;
}

/**
 * Whether the words typed are this answer as far as they go: all of it, its
 * start, or the start of a word in it, by answer or alias. A name that is only
 * close ("Bat" to Cat) or has the letters inside a word ("Ant" in Elephant) is
 * worth offering, but it isn't what was said, so it is never picked by itself.
 */
export function completes(query: string, entry: Pick<ListEntry, 'answer' | 'aliases'>): boolean {
  const q = fold(query);
  return q !== '' && [entry.answer, ...entry.aliases].some((name) => (closeness(q, fold(name)) ?? Infinity) <= 2);
}

/**
 * Up to `limit` suggestions, best first (ties in rank order), always
 * followed by the "Not on the list (Wide)" option. An exact match leads;
 * after it, ranks 1–11 come before near misses, so a near miss never sits
 * above a real rank.
 */
export function suggest(
  query: string,
  list: { ranks: readonly ListEntry[]; nearMisses: readonly ListEntry[] },
  limit = 5,
): Suggestion[] {
  const q = fold(query);
  if (q === '') return [WIDE_OPTION];
  const scored: { score: number; entry: ListEntry }[] = [];
  for (const entry of [...list.ranks, ...list.nearMisses]) {
    let best: number | undefined;
    for (const name of [entry.answer, ...entry.aliases]) {
      const score = closeness(q, fold(name));
      if (score !== undefined && (best === undefined || score < best)) best = score;
    }
    if (best !== undefined) scored.push({ score: best, entry });
  }
  // An exact match leads; otherwise every rank on the list comes before any near miss (F1).
  const group = ({ score, entry }: { score: number; entry: ListEntry }) => (score === 0 ? 0 : entry.rank <= XI ? 1 : 2);
  scored.sort((a, b) => group(a) - group(b) || a.score - b.score || a.entry.rank - b.entry.rank);
  const out: Suggestion[] = scored.slice(0, limit).map(({ entry }) =>
    entry.rank <= XI
      ? { kind: 'rank', rank: entry.rank, answer: entry.answer, wide: false }
      : { kind: 'nearMiss', rank: entry.rank, answer: entry.answer, wide: true },
  );
  out.push(WIDE_OPTION);
  return out;
}
