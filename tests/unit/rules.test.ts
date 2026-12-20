import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { battingOrder, tossOrder } from '../../src/shared/game/batting';
import { isLocked, setOrderOfPlay, stillToPlay } from '../../src/shared/game/order';
import { completes, fold, suggest } from '../../src/shared/match';
import { QuestionSetSchema } from '../../src/shared/schema';

const set = QuestionSetSchema.parse(JSON.parse(readFileSync('data/sample/test-sample.json', 'utf8')));
const geography = set.questions['SAMPLE Geography']!;
const sports = set.questions['SAMPLE Sports']!;
const films = set.questions['SAMPLE Pop Culture']!;
const top = (query: string, q = geography) => suggest(query, q)[0]!;

describe('answer matching', () => {
  it('folds case, accents, punctuation and spacing', () => {
    expect(fold('  Śrī-Nagar  & Co. ')).toBe('sri nagar and co');
  });

  it('"jabal" suggests rank 9 first', () => {
    expect(top('jabal')).toMatchObject({ kind: 'rank', rank: 9, answer: 'Jabalkot' });
  });

  it('matches an exact answer regardless of case', () => {
    expect(top('IDLEPUR')).toMatchObject({ kind: 'rank', rank: 4 });
  });

  it('matches an alias', () => {
    expect(top('rohan', sports)).toMatchObject({ kind: 'rank', rank: 3, answer: 'Rohan Placeholder' });
    expect(top('2 dummy', films)).toMatchObject({ kind: 'rank', rank: 2, answer: 'Do Dummy' });
  });

  it('matches a typo', () => {
    expect(top('Kabeer Fixture', sports)).toMatchObject({ kind: 'rank', rank: 2 });
    expect(top('hollowpett')).toMatchObject({ kind: 'rank', rank: 3 });
    expect(top('Jhootpur')).toMatchObject({ kind: 'rank', rank: 10 });
  });

  it('matches a later word of the answer', () => {
    expect(top('placeholder', sports)).toMatchObject({ kind: 'rank', rank: 3 });
  });

  it('tells an answer begun from one that is only close (Test 4: "Bat" was taken for Cat)', () => {
    const is = (answer: string, ...aliases: string[]) => ({ answer, aliases });
    for (const [said, entry] of [['Manmohan', is('Manmohan Singh')], ['singh', is('Manmohan Singh')], ['Cat', is('Cat')], ['MSD', is('Dhoni', 'MSD')]] as const) {
      expect(completes(said, entry), said).toBe(true);
    }
    for (const [said, entry] of [['Bat', is('Cat')], ['Ant', is('Elephant')], ['Therasa May', is('Theresa May')], ['', is('Cat')]] as const) {
      expect(completes(said, entry), said).toBe(false);
    }
  });

  it('flags a near miss as a Wide', () => {
    expect(top('kalpitpur')).toMatchObject({ kind: 'nearMiss', rank: 12, wide: true });
  });

  it('always offers "not on the list" last', () => {
    for (const query of ['', 'jabal', 'zzzzzz']) {
      const out = suggest(query, geography);
      expect(out.at(-1)).toEqual({ kind: 'wide', wide: true, label: 'Not on the list (Wide)' });
    }
    expect(suggest('zzzzzz', geography)).toHaveLength(1);
  });

  it('puts every rank on the list before a near miss: "S" gives 1 and 4 before 14 (F1)', () => {
    const history = set.questions['SAMPLE History & Politics']!;
    const ranks = suggest('s', history).flatMap((s) => (s.kind === 'wide' ? [] : [s.rank]));
    expect(ranks).toContain(14);
    expect(ranks.indexOf(1)).toBeLessThan(ranks.indexOf(14));
    expect(ranks.indexOf(4)).toBeLessThan(ranks.indexOf(14));
    // Among the ranks, the order is as before: a name that starts with "s" first.
    expect(ranks.slice(0, 2)).toEqual([4, 1]);
  });

  it('lets an exact near miss lead, so a fully typed near miss is still picked', () => {
    const history = set.questions['SAMPLE History & Politics']!;
    expect(top('Sunil Sketch', history)).toMatchObject({ kind: 'nearMiss', rank: 14 });
  });

  it('never puts a near miss above a rank unless it matches exactly', () => {
    for (const [theme, q] of Object.entries(set.questions)) {
      for (const entry of [...q.ranks, ...q.nearMisses]) {
        for (const query of [entry.answer.slice(0, 1), entry.answer.slice(0, 2), entry.answer.slice(0, 4), entry.answer]) {
          const out = suggest(query, q).filter((s) => s.kind !== 'wide');
          const exact = (s: (typeof out)[number]) =>
            [...q.ranks, ...q.nearMisses].find((e) => 'rank' in s && e.rank === s.rank)!
              .answer.toLowerCase() === query.toLowerCase();
          const firstNear = out.findIndex((s) => s.kind === 'nearMiss' && !exact(s));
          if (firstNear === -1) continue;
          expect(out.slice(firstNear).some((s) => s.kind === 'rank'), `${theme} "${query}"`).toBe(false);
        }
      }
    }
  });

  it('caps the suggestions and keeps rank order among equals', () => {
    const out = suggest('i', geography, 3);
    expect(out).toHaveLength(4); // 3 + the Wide option
    expect(out.slice(0, 3).map((s) => ('rank' in s ? s.rank : 0))).toEqual([4, 5, 6]);
  });
});

describe('setting the order of play', () => {
  const themes = Object.keys(set.questions);

  it('puts all 7 themes into overs 1–7', () => {
    const order = setOrderOfPlay(themes, 42);
    expect(order.overs).toHaveLength(7);
    expect([...order.overs].sort()).toEqual([...themes].sort());
  });

  it('gives the same order for the same seed', () => {
    expect(setOrderOfPlay(themes, 7)).toEqual(setOrderOfPlay(themes, 7));
  });

  it('gives different orders for different seeds', () => {
    const seen = new Set(Array.from({ length: 20 }, (_, i) => setOrderOfPlay(themes, i).overs.join('|')));
    expect(seen.size).toBeGreaterThan(10);
  });

  it('locks overs 5–7 only', () => {
    expect([1, 2, 3, 4, 5, 6, 7].map(isLocked)).toEqual([false, false, false, false, true, true, true]);
  });

  it('lists the still-to-play themes alphabetically, the same whatever the over order, so it gives nothing away (pentest 2026-12-10)', () => {
    for (let seed = 0; seed < 200; seed++) {
      const { overs, stillToPlay: atSet } = setOrderOfPlay(themes, seed);
      const locked = overs.slice(4);
      const list = stillToPlay(locked);
      expect(list).toEqual([...locked].sort((a, b) => a.localeCompare(b)));
      expect(atSet).toEqual(list);
      expect(stillToPlay([...locked].reverse()), 'another order of the same three: the same list').toEqual(list);
    }
  });
});

describe('batting order', () => {
  it('comes from the toss in over 1, the same for the same seed', () => {
    const units = ['GULLIES', 'YORKERS', 'BOUNCER', 'SWEEPER'];
    const toss = tossOrder(units, 11);
    expect([...toss].sort()).toEqual([...units].sort());
    expect(tossOrder(units, 11)).toEqual(toss);
    expect(battingOrder(toss, 1)).toEqual(toss);
  });

  it('rotates by one each over with 4 units', () => {
    const toss = ['A', 'B', 'C', 'D'];
    expect(battingOrder(toss, 2)).toEqual(['B', 'C', 'D', 'A']);
    expect(battingOrder(toss, 4)).toEqual(['D', 'A', 'B', 'C']);
    expect(battingOrder(toss, 5)).toEqual(['A', 'B', 'C', 'D']);
    const leaders = [1, 2, 3, 4, 5, 6, 7].map((over) => battingOrder(toss, over)[0]);
    expect(leaders).toEqual(['A', 'B', 'C', 'D', 'A', 'B', 'C']);
  });

  it('rotates by one each over with 5 units', () => {
    const toss = ['A', 'B', 'C', 'D', 'E'];
    const leaders = [1, 2, 3, 4, 5, 6, 7].map((over) => battingOrder(toss, over)[0]);
    expect(leaders).toEqual(['A', 'B', 'C', 'D', 'E', 'A', 'B']);
    expect(battingOrder(toss, 7)).toEqual(['B', 'C', 'D', 'E', 'A']);
  });

  it('keeps a single unit batting every over', () => {
    expect([1, 4, 7].map((over) => battingOrder(['SWEEPER'], over))).toEqual([['SWEEPER'], ['SWEEPER'], ['SWEEPER']]);
  });

  it('rejects an over outside 1–7', () => {
    expect(() => battingOrder(['A', 'B'], 0)).toThrow();
    expect(() => battingOrder(['A', 'B'], 8)).toThrow();
  });
});
