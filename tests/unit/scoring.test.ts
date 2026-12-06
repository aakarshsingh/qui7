import { describe, expect, it } from 'vitest';
import {
  canCallDrs,
  powerplayLeader,
  runsFor,
  seriesTable,
  standings,
  tally,
  testResult,
  type Call,
} from '../../src/shared/scoring';
import type { TestResult } from '../../src/shared/schema';
import type { Rank } from '../../src/shared/vocab';

const hit = (rank: Rank, drs = false): Call => ({ result: { kind: 'rank', rank }, drs });
const wide = (drs = false): Call => ({ result: { kind: 'wide' }, drs });
const timedOut: Call = { result: { kind: 'timedOut' }, drs: false };

describe('runs per answer', () => {
  it('scores ranks 1–7 as 1/2/3/5/6/8/10', () => {
    const ranks = [1, 2, 3, 4, 5, 6, 7] as const;
    expect(ranks.map((r) => runsFor(hit(r)))).toEqual([1, 2, 3, 5, 6, 8, 10]);
  });

  it('scores the tail, ranks 8–11, as −5/−5/−3/−3', () => {
    const ranks = [8, 9, 10, 11] as const;
    expect(ranks.map((r) => runsFor(hit(r)))).toEqual([-5, -5, -3, -3]);
  });

  it('scores a Wide and Timed out as −2', () => {
    expect(runsFor(wide())).toBe(-2);
    expect(runsFor(timedOut)).toBe(-2);
  });

  it('doubles everything in the Powerplay over', () => {
    expect(runsFor(hit(7), { powerplay: true })).toBe(20);
    expect(runsFor(hit(1), { powerplay: true })).toBe(2);
    expect(runsFor(hit(8), { powerplay: true })).toBe(-10);
    expect(runsFor(wide(), { powerplay: true })).toBe(-4);
    expect(runsFor(timedOut, { powerplay: true })).toBe(-4);
  });

  it('DRS turns any negative into 0, doubled or not', () => {
    expect(runsFor(hit(8, true))).toBe(0);
    expect(runsFor(hit(11, true))).toBe(0);
    expect(runsFor(wide(true))).toBe(0);
    expect(runsFor(hit(9, true), { powerplay: true })).toBe(0);
    expect(runsFor(wide(true), { powerplay: true })).toBe(0);
  });

  it('DRS on a positive answer scores it normally', () => {
    expect(runsFor(hit(4, true))).toBe(5);
    expect(runsFor(hit(7, true), { powerplay: true })).toBe(20);
  });
});

describe('DRS', () => {
  it('is spent once called, even on a positive answer', () => {
    expect(canCallDrs([])).toBe(true);
    expect(canCallDrs([hit(2), wide()])).toBe(true);
    expect(canCallDrs([hit(2, true)])).toBe(false);
  });

  it('allows only one per unit per Test', () => {
    expect(canCallDrs([hit(8, true), hit(3)])).toBe(false);
  });
});

describe('a unit across a Test', () => {
  it('adds runs over every over, doubling the Powerplay', () => {
    const t = tally([
      { call: hit(7) },
      { call: hit(9, true) },
      { call: wide() },
      { call: hit(7), powerplay: true },
      { call: timedOut },
    ]);
    expect(t.runs).toBe(10 + 0 - 2 + 20 - 2);
  });

  it('counts one Thala per rank-7 hit', () => {
    expect(tally([{ call: hit(7) }, { call: hit(6) }, { call: hit(7, true), powerplay: true }]).thalas).toBe(2);
    expect(tally([{ call: hit(8) }, { call: wide() }]).thalas).toBe(0);
  });
});

describe('standings', () => {
  it('sort by runs, then Thalas, and share positions when level', () => {
    const rows = standings([
      { name: 'GULLIES', runs: 12, thalas: 0 },
      { name: 'YORKERS', runs: 20, thalas: 1 },
      { name: 'BOUNCER', runs: 12, thalas: 1 },
      { name: 'SWEEPER', runs: 12, thalas: 0 },
    ]);
    expect(rows.map((r) => [r.name, r.position])).toEqual([
      ['YORKERS', 1],
      ['BOUNCER', 2],
      ['GULLIES', 3],
      ['SWEEPER', 3],
    ]);
  });

  it('put a Super Ball winner first, alone on 1, ahead of the units level with it', () => {
    const rows = standings(
      [
        { name: 'JAI', runs: 18, thalas: 1 },
        { name: 'YJ', runs: 18, thalas: 1 },
        { name: 'SAIKI', runs: 12, thalas: 1 },
        { name: 'FRANCE', runs: 18, thalas: 1 },
      ],
      'YJ',
    );
    expect(rows.map((r) => [r.name, r.position])).toEqual([
      ['YJ', 1],
      ['JAI', 2],
      ['FRANCE', 2],
      ['SAIKI', 4],
    ]);
  });
});

describe('the Powerplay leader at Tea', () => {
  it('is the unit with most runs', () => {
    const lead = powerplayLeader([
      { name: 'GULLIES', runs: 9, thalas: 0 },
      { name: 'YORKERS', runs: 14, thalas: 0 },
    ]);
    expect(lead).toEqual({ leader: 'YORKERS', settledBy: 'runs', contenders: ['YORKERS'] });
  });

  it('goes to most Thalas when level on runs', () => {
    const lead = powerplayLeader([
      { name: 'GULLIES', runs: 14, thalas: 0 },
      { name: 'YORKERS', runs: 14, thalas: 1 },
      { name: 'BOUNCER', runs: 3, thalas: 2 },
    ]);
    expect(lead).toEqual({ leader: 'YORKERS', settledBy: 'thalas', contenders: ['GULLIES', 'YORKERS'] });
  });

  it('needs a toss when level on runs and Thalas', () => {
    const tallies = [
      { name: 'GULLIES', runs: 14, thalas: 1 },
      { name: 'YORKERS', runs: 14, thalas: 1 },
    ];
    expect(powerplayLeader(tallies)).toEqual({
      leader: null,
      settledBy: 'toss',
      contenders: ['GULLIES', 'YORKERS'],
    });
    expect(powerplayLeader(tallies, 'YORKERS').leader).toBe('YORKERS');
  });

  it('ignores a toss winner who was not level at the top', () => {
    const tallies = [
      { name: 'GULLIES', runs: 14, thalas: 1 },
      { name: 'YORKERS', runs: 14, thalas: 1 },
      { name: 'BOUNCER', runs: 2, thalas: 0 },
    ];
    expect(() => powerplayLeader(tallies, 'BOUNCER')).toThrow();
  });
});

describe('the result', () => {
  it('reads as a win by N runs', () => {
    const out = testResult([
      { name: 'GULLIES', runs: 30, thalas: 0 },
      { name: 'YORKERS', runs: 18, thalas: 2 },
      { name: 'BOUNCER', runs: 25, thalas: 0 },
    ]);
    expect(out).toEqual({ kind: 'win', winner: 'GULLIES', margin: 5, by: 'runs' });
  });

  it('goes to most Thalas when level on runs', () => {
    const out = testResult([
      { name: 'GULLIES', runs: 30, thalas: 0 },
      { name: 'YORKERS', runs: 30, thalas: 1 },
    ]);
    expect(out).toEqual({ kind: 'win', winner: 'YORKERS', margin: 0, by: 'thalas' });
  });

  const level = [
    { name: 'GULLIES', runs: 30, thalas: 1 },
    { name: 'YORKERS', runs: 30, thalas: 1 },
    { name: 'BOUNCER', runs: 10, thalas: 0 },
  ];

  it('calls for the Super Ball when level on runs and Thalas', () => {
    expect(testResult(level, { superBallList: true })).toEqual({
      kind: 'superBall',
      contenders: ['GULLIES', 'YORKERS'],
    });
  });

  it('is decided by the Super Ball when played', () => {
    const out = testResult(level, { superBallList: true, superBallRuns: { GULLIES: 3, YORKERS: 8 } });
    expect(out).toEqual({ kind: 'win', winner: 'YORKERS', margin: 0, by: 'superBall' });
  });

  it('is a Tied Test when the Super Ball is level too', () => {
    const out = testResult(level, { superBallList: true, superBallRuns: { GULLIES: 5, YORKERS: 5 } });
    expect(out).toEqual({ kind: 'tied' });
  });

  it('is a Tied Test when there is no Super Ball list', () => {
    expect(testResult(level, { superBallList: false })).toEqual({ kind: 'tied' });
  });

  it('works with a single unit', () => {
    expect(testResult([{ name: 'SWEEPER', runs: -4, thalas: 0 }])).toEqual({
      kind: 'win',
      winner: 'SWEEPER',
      margin: 0,
      by: 'runs',
    });
  });
});

describe('the series table', () => {
  const unit = (entry: string, name: string, players: string[], runs: number) => ({
    entry,
    name,
    players,
    runs,
    thalas: 0,
  });
  // Two Tests of 4 units: 8 players in all; Asha and Bilal play both.
  const tests: TestResult[] = [
    {
      test: 1,
      set: 'test-1',
      date: '2026-12-20',
      units: [
        unit('e1', 'GULLIES', ['Asha', 'Bilal'], 40),
        unit('e2', 'YORKERS', ['Chitra'], 25),
        unit('e3', 'BOUNCER', ['Dev'], 10),
        unit('e4', 'SWEEPER', ['Esha'], 5),
      ],
      outcome: { kind: 'win', winner: 'GULLIES', margin: 15, by: 'runs' },
    },
    {
      test: 2,
      set: 'test-1',
      date: '2026-12-27',
      units: [
        unit('e5', 'FLIPPER', ['Farhan'], 50),
        unit('e6', 'DOOSRAS', ['Gita'], 30),
        unit('e7', 'SPINNER', ['Hari'], 20),
        unit('e8', 'BATTERS', ['Asha'], 12),
      ],
      outcome: { kind: 'win', winner: 'FLIPPER', margin: 20, by: 'runs' },
    },
  ];

  it('ranks players by runs across Tests, then Tests won', () => {
    const rows = seriesTable(tests);
    expect(rows).toHaveLength(8);
    expect(rows.map((r) => [r.player, r.runs, r.won, r.position])).toEqual([
      ['Asha', 52, 1, 1],
      ['Farhan', 50, 1, 2],
      ['Bilal', 40, 1, 3],
      ['Gita', 30, 0, 4],
      ['Chitra', 25, 0, 5],
      ['Hari', 20, 0, 6],
      ['Dev', 10, 0, 7],
      ['Esha', 5, 0, 8],
    ]);
  });

  it('carries each player\'s team names for the light label', () => {
    const asha = seriesTable(tests).find((r) => r.player === 'Asha')!;
    expect(asha.teams).toEqual(['GULLIES', 'BATTERS']);
    expect(asha.tests).toBe(2);
  });

  it('breaks a runs tie on Tests won', () => {
    const t2 = structuredClone(tests);
    t2[1]!.units[0]!.runs = 40; // Farhan now level with Bilal on 40, both won once
    t2[0]!.units[1]!.runs = 40; // Chitra level on 40 too, but won nothing
    const rows = seriesTable(t2).filter((r) => r.runs === 40);
    expect(rows.map((r) => [r.player, r.position])).toEqual([
      ['Bilal', 2],
      ['Farhan', 2],
      ['Chitra', 4],
    ]);
  });
});
