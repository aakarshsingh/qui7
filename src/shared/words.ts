/** The words that change with who plays: a team "win", a solo player "wins". */
import type { UnitKind } from './vocab';

type Named = readonly { name: string; kind: UnitKind }[];

const PAIRS = { win: 'wins', lead: 'leads', pick: 'picks', choose: 'chooses', take: 'takes', have: 'has', are: 'is' } as const;

/** "GULLIES win", "ASHA wins": the verb for this name. */
export function verb(word: keyof typeof PAIRS, name: string, units: Named): string {
  return units.find((u) => u.name === name)?.kind === 'solo' ? PAIRS[word] : word;
}
