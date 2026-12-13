import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  HistorySchema,
  QuestionSetSchema,
  RosterSchema,
  SeriesSchema,
  describeIssues,
  onlyRepeats,
  type QuestionSet,
} from '../../src/shared/schema';
import { FAMILIES } from '../../src/shared/vocab';

const loadJson = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));
const sampleSet = () => loadJson('data/sample/test-sample.json') as QuestionSet;
const firstTheme = (set: QuestionSet) => Object.keys(set.questions)[0]!;

/** Parse a set and return the validator's messages (empty when valid). */
const problems = (input: unknown): string[] => {
  const result = QuestionSetSchema.safeParse(input);
  return result.success ? [] : describeIssues(result.error.issues);
};

describe('question set schema', () => {
  it('accepts the sample Test', () => {
    expect(problems(sampleSet())).toEqual([]);
  });

  it('marks the sample as test data', () => {
    const set = sampleSet();
    expect(set.sample).toBe(true);
    for (const theme of Object.keys(set.questions)) expect(theme).toMatch(/SAMPLE/);
    expect(set.superBall?.theme).toMatch(/SAMPLE/);
  });

  it('refuses two rows the answer box reads as one: accents, punctuation and "&" make no difference', () => {
    for (const [one, two] of [['Saint-Étienne', 'saint  etienne'], ['Marks & Spencer', 'Marks and Spencer'], ['A.B. Sample', 'A B Sample']] as const) {
      const set = sampleSet();
      const q = set.questions[firstTheme(set)]!;
      Object.assign(q.ranks[0]!, { answer: one, aliases: [] });
      Object.assign(q.ranks[1]!, { answer: two, aliases: [] });
      expect(problems(set), `${one} / ${two}`).toEqual([expect.stringContaining('repeats the answer at rank 1')]);
      Object.assign(q.ranks[1]!, { answer: 'SAMPLE Someone Else', aliases: [two] });
      expect(problems(set), `${two} as an alias`).toEqual([expect.stringContaining('a name here is also on rank 1')]);
    }
  });

  it('still tells apart two answers made only of signs', () => {
    const set = sampleSet();
    const q = set.questions[firstTheme(set)]!;
    Object.assign(q.ranks[0]!, { answer: '+', aliases: [] });
    Object.assign(q.ranks[1]!, { answer: '÷', aliases: [] });
    expect(problems(set)).toEqual([]);
  });

  it('rejects a scorecard of 10 ranks, naming the over and ranks', () => {
    const set = sampleSet();
    const theme = firstTheme(set);
    set.questions[theme]!.ranks.pop();
    const out = problems(set);
    expect(out).toHaveLength(1);
    expect(out[0]).toContain(theme);
    expect(out[0]).toContain('ranks');
  });

  it('rejects ranks out of order', () => {
    const set = sampleSet();
    const q = set.questions[firstTheme(set)]!;
    q.ranks[0]!.rank = 2;
    expect(problems(set).join('\n')).toContain('ranks.0.rank');
  });

  it('rejects fewer than 3 near misses', () => {
    const set = sampleSet();
    const theme = firstTheme(set);
    set.questions[theme]!.nearMisses = set.questions[theme]!.nearMisses.slice(0, 2);
    const out = problems(set);
    expect(out).toHaveLength(1);
    expect(out[0]).toContain(theme);
    expect(out[0]).toContain('nearMisses');
  });

  it('rejects a missing source line', () => {
    const set = sampleSet();
    const theme = firstTheme(set);
    delete (set.questions[theme] as Partial<QuestionSet['questions'][string]>).source;
    const out = problems(set);
    expect(out).toHaveLength(1);
    expect(out[0]).toContain(theme);
    expect(out[0]).toContain('source');
    expect(out[0]).toContain('missing');
  });

  it('rejects a missing as-of date', () => {
    const set = sampleSet();
    delete (set.questions[firstTheme(set)] as Partial<QuestionSet['questions'][string]>).asOf;
    expect(problems(set).join('\n')).toContain('asOf');
  });

  it('rejects a set without exactly 7 overs', () => {
    const set = sampleSet();
    delete set.questions[firstTheme(set)];
    expect(problems(set).join('\n')).toContain('questions');
  });

  it('rejects a family used twice in one Test', () => {
    const set = sampleSet();
    const [a, b] = Object.values(set.questions);
    b!.family = a!.family;
    b!.shape = a!.shape;
    expect(problems(set).join('\n')).toMatch(/family/);
  });

  describe('a family used twice', () => {
    const repeat = () => {
      const set = sampleSet();
      const [a, b] = Object.values(set.questions);
      b!.family = a!.family;
      b!.shape = a!.shape;
      return set;
    };

    it('is accepted only with allowRepeats: true', () => {
      expect(problems({ ...repeat(), allowRepeats: true })).toEqual([]);
      expect(problems({ ...repeat(), allowRepeats: false })).toHaveLength(1);
      expect(problems({ ...repeat(), allowRepeats: 'yes' }).join()).toContain('allowRepeats');
      const [first, second] = Object.keys(repeat().questions);
      const [line] = problems(repeat());
      expect(line).toContain(first);
      expect(line).toContain(second);
    });

    it('is the host\'s call only when nothing else is wrong', () => {
      expect(onlyRepeats(repeat())).toBe(true);
      expect(onlyRepeats(sampleSet()), 'a clean set').toBe(false);
      expect(onlyRepeats({ ...repeat(), allowRepeats: 'yes' })).toBe(false);
      for (const spoil of [
        (q: QuestionSet['questions'][string]) => q.ranks.pop(),
        (q: QuestionSet['questions'][string]) => (q.shape = 'Z9'),
        (q: QuestionSet['questions'][string]) => q.ranks[0]!.aliases.push(q.ranks[1]!.answer),
      ]) {
        const set = repeat();
        spoil(Object.values(set.questions)[3]!);
        expect(onlyRepeats(set)).toBe(false);
        expect(problems({ ...set, allowRepeats: true }), 'the field excuses nothing else').not.toEqual([]);
      }
    });
  });

  it('rejects a shape code from another family', () => {
    const set = sampleSet();
    const q = set.questions[firstTheme(set)]!;
    q.shape = q.family === 'Measure' ? 'K1' : 'M1';
    expect(problems(set).join('\n')).toContain('shape');
  });

  it('rejects the same answer twice in one over', () => {
    const set = sampleSet();
    const q = set.questions[firstTheme(set)]!;
    q.nearMisses[0]!.answer = q.ranks[0]!.answer.toUpperCase();
    expect(problems(set).join('\n')).toContain('nearMisses.0.answer');
  });

  it('rejects a name on two rows: an alias that is another row\'s answer or alias, so Lock and Fix always find one row (T22)', () => {
    const set = sampleSet();
    const q = set.questions[firstTheme(set)]!;
    q.ranks[2]!.aliases = [...q.ranks[2]!.aliases, ` ${q.ranks[0]!.answer.toLowerCase()} `];
    let out = problems(set).join('\n');
    expect(out).toContain('ranks.2.aliases');
    expect(out).toContain('rank 1');
    expect(out, 'never the answer itself').not.toContain(q.ranks[0]!.answer);
    const again = sampleSet();
    const r = again.questions[firstTheme(again)]!;
    r.ranks[4]!.aliases = ['Shared name'];
    r.nearMisses[0]!.aliases = ['shared  NAME'];
    out = problems(again).join('\n');
    expect(out).toContain('nearMisses.0.aliases');
    const fine = sampleSet();
    fine.questions[firstTheme(fine)]!.ranks[3]!.aliases = ['twice', 'Twice'];
    expect(problems(fine), 'the same name twice on one row is no clash').toEqual([]);
  });

  it('allows a Test with no Super Ball list', () => {
    const set = sampleSet();
    delete set.superBall;
    expect(problems(set)).toEqual([]);
  });
});

describe('roster schema', () => {
  const sampleRoster = () =>
    loadJson('data/sample/roster-sample.json') as {
      players: { id: string; name: string }[];
      entries: { id: string; kind: string; name: string; members: string[] }[];
    };

  it('accepts the sample roster', () => {
    const result = RosterSchema.safeParse(sampleRoster());
    expect(result.success).toBe(true);
  });

  it('takes a team name of any length up to 16 characters, but not an empty or longer one', () => {
    const roster = sampleRoster();
    roster.entries[0]!.name = 'JAI';
    expect(RosterSchema.safeParse(roster).success).toBe(true);
    roster.entries[0]!.name = 'THE GOOGLY GANG';
    expect(RosterSchema.safeParse(roster).success).toBe(true);
    for (const name of ['   ', 'A NAME FAR TOO LONG']) {
      roster.entries[0]!.name = name;
      const result = RosterSchema.safeParse(roster);
      expect(result.success, name).toBe(false);
      if (!result.success) expect(describeIssues(result.error.issues).join('\n')).toContain('entries.0.name');
    }
  });

  it('rejects a solo entry with two members', () => {
    const roster = sampleRoster();
    const solo = roster.entries.find((e) => e.kind === 'solo')!;
    solo.members = roster.players.slice(0, 2).map((p) => p.id);
    expect(RosterSchema.safeParse(roster).success).toBe(false);
  });

  it('rejects a member who is not on the roster', () => {
    const roster = sampleRoster();
    roster.entries[0]!.members = ['nobody'];
    expect(RosterSchema.safeParse(roster).success).toBe(false);
  });
});

describe('series and history schemas', () => {
  const themes = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
  // Cyclic Latin square: theme i plays family (i + t) in Test t.
  const grid = Object.fromEntries(
    themes.map((theme, i) => [theme, FAMILIES.map((_, t) => FAMILIES[(i + t) % 7]!)]),
  );
  const result = {
    test: 1,
    set: 'test-1',
    date: '2026-12-31',
    units: [
      { entry: 'e1', name: 'GULLIES', players: ['Asha', 'Bilal'], runs: 30, thalas: 1 },
      { entry: 'e2', name: 'YORKERS', players: ['Chitra'], runs: 12, thalas: 0 },
    ],
    outcome: { kind: 'win', winner: 'GULLIES', margin: 18 },
  };

  it('accepts a 7 × 7 grid with results', () => {
    expect(SeriesSchema.safeParse({ name: 'Year-end', themes, grid, results: [result] }).success).toBe(true);
  });

  it('rejects a grid where a theme meets a family twice', () => {
    const bad = { ...grid, A: [...grid.A!.slice(0, 6), grid.A![0]!] };
    expect(SeriesSchema.safeParse({ name: 'Year-end', themes, grid: bad, results: [] }).success).toBe(false);
  });

  it('accepts history entries in or out of a series', () => {
    const history = {
      tests: [
        { ...result, id: 'h1', series: 'Year-end' },
        { ...result, id: 'h2', series: null, outcome: { kind: 'tied' } },
      ],
    };
    expect(HistorySchema.safeParse(history).success).toBe(true);
  });

  it('rejects a Test with 6 units', () => {
    const units = Array.from({ length: 6 }, (_, i) => ({ ...result.units[0]!, entry: `e${i}` }));
    const history = { tests: [{ ...result, units, id: 'h1', series: null }] };
    expect(HistorySchema.safeParse(history).success).toBe(false);
  });
});
