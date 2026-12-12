/** The result card's facts: awards, styles, lines and the moment, from made-up Tests. */
import { describe, expect, it } from 'vitest';
import { cardOf } from '../../src/shared/card';
import { CARD_LINES } from '../../src/shared/cardLines';
import type { PastCall, PastDetail } from '../../src/shared/past';
import { runsFor } from '../../src/shared/scoring';

interface Say {
  /** 1 to 11, or more for a Wide that was on the list further down; null for any other Wide. */
  rank: number | null;
  secs?: number;
  drs?: boolean;
}

/** A Test from what each player said, over by over; over 5 is the Powerplay. */
function played(said: Record<string, Say[]>, ordinal = 0): PastDetail {
  const names = Object.keys(said);
  const total = Object.fromEntries(names.map((n) => [n, 0]));
  const thalas = Object.fromEntries(names.map((n) => [n, 0]));
  const overs = said[names[0]!]!.map((_, i) => {
    const powerplay = i === 4;
    const calls = names.map((unit): PastCall => {
      const { rank, secs = 20, drs = false } = said[unit]![i]!;
      const on = rank !== null && rank <= 11;
      const result = on ? ({ kind: 'rank', rank: rank as 1 } as const) : ({ kind: 'wide' } as const);
      const runs = runsFor({ result, drs }, { powerplay });
      const saved = runs - runsFor({ result, drs: false }, { powerplay });
      total[unit]! += runs;
      if (rank === 7) thalas[unit]! += 1;
      return { unit: unit.toUpperCase(), text: `Answer ${rank}`, kind: result.kind, rank: on ? rank : null, runs, drs, secs, ...(saved > 0 ? { saved } : {}), ...(rank !== null && !on ? { near: rank } : {}) };
    });
    return { n: i + 1, theme: `Theme ${i + 1}`, question: 'Made up', powerplay, calls, totals: names.map((n) => ({ unit: n.toUpperCase(), runs: total[n]! })) };
  });
  const order = [...names].sort((a, b) => total[b]! - total[a]! || thalas[b]! - thalas[a]!);
  const [first, second] = order as [string, string | undefined];
  const level = second !== undefined && total[first] === total[second] && thalas[first] === thalas[second];
  const units = names.map((n) => ({ entry: n, name: n.toUpperCase(), players: [n], runs: total[n]!, thalas: thalas[n]! }));
  const outcome = level
    ? ({ kind: 'tied' } as const)
    : ({ kind: 'win', winner: first.toUpperCase(), margin: second === undefined ? 0 : total[first]! - total[second]!, by: 'runs' } as const);
  return { test: { id: 't-1', test: 3, set: 'tests/x', date: '2026-12-31', series: null, units, outcome, log: true }, ordinal, overs };
}
const all = (rank: number | null, more: Partial<Say> = {}): Say[] => Array.from({ length: 7 }, () => ({ rank, ...more }));
const unit = (d: PastDetail, name: string) => cardOf(d).units.find((u) => u.label === name)!;

describe('the result card', () => {
  it('tells a whole night: the slow winner, the comeback, the quick one, and the DRS that decided second', () => {
    const night = played({
      // Two Thalas, one of them doubled, and two Wides; slowest.
      Asha: [13, 7, 2, 3, 7, 1, 21].map((rank) => ({ rank, secs: 50 })),
      // Deep in five overs of seven, down to -7, and a tail saved by DRS.
      Bina: [{ rank: null }, { rank: 8 }, { rank: 1 }, { rank: 4 }, { rank: 5 }, { rank: 9, drs: true }, { rank: 5 }],
      Chitra: [1, 10, 3, 1, 3, 15, 7].map((rank) => ({ rank, secs: 12 })),
    });
    const card = cardOf(night);
    expect(card.headline).toBe('Asha wins by 15 runs');
    expect(card.units.map((u) => [u.label, u.runs, u.award, u.style])).toEqual([
      ['Asha', 32, 'Captain Cool', 'All or nothing'],
      ['Bina', 17, 'Comeback Star', 'The risk-taker'],
      ['Chitra', 16, 'Quickest Draw', 'Safe hands'],
    ]);
    expect(card.units.map((u) => u.line)).toEqual([CARD_LINES.cool[0], CARD_LINES.risky[0], CARD_LINES.quick[0]]);
    expect(card.units.map((u) => u.best)).toEqual(['Answer 7, +20', 'Answer 5, +12', 'Answer 7, +10']);
    expect(card.moment).toBe('The only DRS of the Test saved Bina 5 runs. Second place came down to a single run.');
    expect(card.honours.map((h) => [h.label, h.runs, h.powerplay])).toEqual([['Asha', 20, true], ['Asha', 10, false], ['Chitra', 10, false]]);
  });

  it('gives everyone an award and a line of their own, and never the same award twice', () => {
    const five = played({ Asha: all(1), Bina: all(2), Chitra: all(3), Dev: all(9), Esha: all(null) });
    const { units } = cardOf(five);
    expect(new Set(units.map((u) => u.award)).size).toBe(5);
    expect(new Set(units.map((u) => u.line)).size).toBe(5);
    expect(units.at(-1)!.best, 'nothing scored, nothing claimed').toBeNull();
  });

  it('never gives two the same style, and says who led early and who never lost a run (game 2)', () => {
    const ranks = (list: (number | null)[]): Say[] => list.map((rank) => ({ rank }));
    const card = cardOf(
      played({
        Asha: ranks([3, 2, 6, 4, 4, 5, 3]),
        Bina: ranks([6, 5, 9, null, 7, 2, 2]),
        Chitra: ranks([8, null, 5, 8, 7, 7, 4]),
        Dev: ranks([null, 11, 10, 9, 6, 6, 5]),
      }),
    );
    const styles = Object.fromEntries(card.units.map((u) => [u.label, u.style]));
    expect(styles).toMatchObject({ Asha: 'Never in the red', Bina: 'The fast starter' });
    expect(new Set(Object.values(styles)).size).toBe(4);
    for (const same of [5, 2, null]) {
      const alike = cardOf(played({ Asha: all(same), Bina: all(same), Chitra: all(same), Dev: all(same), Esha: all(same) }));
      expect(new Set(alike.units.map((u) => u.style)).size, `all ${same}`).toBe(5);
    }
  });

  it('turns the lines round from one Test to the next', () => {
    const said = { Asha: all(5), Bina: all(2) };
    const lines = [0, 1, 2, 3].map((n) => unit(played(said, n), 'Bina').line);
    expect(new Set(lines).size).toBe(4);
    expect(cardOf(played(said, 2)), 'the same Test always has the same card').toEqual(cardOf(played(said, 2)));
  });

  it('only says what is true: no DRS line without a save, no Thala line without one', () => {
    const said = { Asha: all(2), Bina: all(1) };
    const lines = Array.from({ length: 40 }, (_, n) => cardOf(played(said, n)).units.map((u) => u.line)).flat();
    for (const tag of ['thala', 'twoThalas', 'ppThala', 'drsSaved', 'comeback', 'near', 'wides', 'risky', 'allIn'] as const) {
      for (const line of CARD_LINES[tag]) expect(lines, line).not.toContain(line);
    }
  });

  it('copes with one player, a tie, a minus and a log with no times', () => {
    expect(cardOf(played({ Asha: all(2) })).headline).toBe('Asha wins');
    expect(cardOf(played({ Asha: all(2), Bina: all(2) }))).toMatchObject({ headline: 'Tied Test', winner: null });
    const bad = played({ Asha: all(9), Bina: all(10) });
    expect(cardOf(bad).moment).toContain('nobody got the ball');
    for (const o of bad.overs) for (const c of o.calls) delete c.secs;
    expect(cardOf(bad).units.map((u) => u.award)).not.toContain('Captain Cool');
  });
});
