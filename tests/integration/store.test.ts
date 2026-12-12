/**
 * The store (Phase 8): the roster, Test history and series on disk in
 * data/store/, kept across restarts; history written at close of play;
 * the repeat warning; the series table by player.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Session } from '../../src/server/session';
import { SetLibrary } from '../../src/server/sets';
import { Store, type HistoryTest } from '../../src/server/store';
import type { Command } from '../../src/shared/game/commands';
import { currentOver } from '../../src/shared/game/reducer';
import { nextAction } from '../../src/shared/game/scenes';
import { OVERS, TEA_AFTER } from '../../src/shared/vocab';

type Body = Command extends infer C ? (C extends Command ? Omit<C, 'seq'> : never) : never;

const SAMPLE_DIR = resolve('data/sample');
const SET_ID = 'sample/test-sample';

let dir: string;
const open: Store[] = [];
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'qui7-store-'));
});
afterEach(() => {
  for (const s of open.splice(0)) s.close();
  rmSync(dir, { recursive: true, force: true });
});

function store(): Store {
  const s = new Store(join(dir, 'store'));
  open.push(s);
  return s;
}

function reopen(s: Store): Store {
  s.close();
  open.splice(open.indexOf(s), 1);
  return store();
}

const ok = (outcome: { ok: boolean; reason?: string }) => {
  if (!outcome.ok) throw new Error(outcome.reason);
};

function test(id: string, series: string | null, units: [string, string[], number][], winner: string | null): HistoryTest {
  return {
    id,
    test: 1,
    set: SET_ID,
    date: '2026-12-31',
    series,
    units: units.map(([name, ps, runs]) => ({ entry: `e-${name}`, name, players: ps, runs, thalas: 0 })),
    outcome: winner ? { kind: 'win', winner, margin: 1, by: 'runs' } : { kind: 'tied' },
  };
}

describe('the roster', () => {
  const teams = (s: Store) =>
    s.roster.entries.map((e) => [e.name, e.kind, e.members.map((m) => s.roster.players.find((p) => p.id === m)!.name)]);

  it('saves teams by their players\' names, a solo player by name alone, and keeps them across a restart', () => {
    let s = store();
    ok(s.edit({ op: 'saveEntry', name: 'the gullies', players: ['Asha', ' Bilal ', 'asha'] }));
    // A solo player needs no team name: the entry takes the player's name.
    ok(s.edit({ op: 'saveEntry', name: '', players: ['Jai'] }));
    ok(s.edit({ op: 'saveEntry', name: 'Sweeper', players: ['Chitra'] }));
    expect(teams(s)).toEqual([
      ['THE GULLIES', 'team', ['Asha', 'Bilal']],
      ['JAI', 'solo', ['Jai']],
      ['SWEEPER', 'solo', ['Chitra']],
    ]);
    // A player in two entries is one player.
    ok(s.edit({ op: 'saveEntry', name: 'YORKERS', players: ['ASHA', 'Dev'] }));
    expect(s.roster.players.map((p) => p.name)).toEqual(['Asha', 'Bilal', 'Jai', 'Chitra', 'Dev']);

    s = reopen(s);
    const gullies = s.roster.entries.find((e) => e.name === 'THE GULLIES')!;
    // Editing: a renamed team, a player renamed (Bilal → Bilal K) and one taken off.
    ok(s.edit({ op: 'saveEntry', id: gullies.id, name: 'GULLIES', players: ['Bilal K'] }));
    ok(s.edit({ op: 'removeEntry', id: s.roster.entries.find((e) => e.name === 'JAI')!.id }));
    s = reopen(s);
    expect(teams(s)).toEqual([
      ['GULLIES', 'solo', ['Bilal K']],
      ['SWEEPER', 'solo', ['Chitra']],
      ['YORKERS', 'team', ['Asha', 'Dev']],
    ]);
    // Players exist through their teams: nobody is left over.
    expect(s.roster.players.map((p) => p.name).sort()).toEqual(['Asha', 'Bilal K', 'Chitra', 'Dev']);
  });

  it('keeps a new spelling of a player when their own entry is edited, capitals alone too', () => {
    const s = store();
    ok(s.edit({ op: 'saveEntry', name: '', players: ['asha'] }));
    const [asha] = s.roster.entries;
    ok(s.edit({ op: 'saveEntry', id: asha!.id, name: '', players: ['Asha'] }));
    expect(teams(s)).toEqual([['ASHA', 'solo', ['Asha']]]);
    // Typed anew in another entry, they stay as they are on file.
    ok(s.edit({ op: 'saveEntry', name: 'YORKERS', players: ['ASHA', 'Dev'] }));
    expect(s.roster.players.map((p) => p.name)).toEqual(['Asha', 'Dev']);
  });

  it('refuses a team without a name, a name over 16 characters, a duplicate, and no players', () => {
    const s = store();
    expect(s.edit({ op: 'saveEntry', name: '', players: ['Asha', 'Bilal'] })).toMatchObject({ ok: false, reason: expect.stringContaining('name') });
    expect(s.edit({ op: 'saveEntry', name: 'A NAME FAR TOO LONG', players: ['Asha'] })).toMatchObject({ ok: false });
    expect(s.edit({ op: 'saveEntry', name: 'GULLIES', players: [] })).toMatchObject({ ok: false });
    expect(s.edit({ op: 'saveEntry', name: 'GULLIES', players: ['  '] })).toMatchObject({ ok: false });
    expect(s.edit({ op: 'saveEntry', id: 'e-nobody', name: 'GULLIES', players: ['Asha'] })).toMatchObject({ ok: false });
    expect(s.edit({ op: 'nonsense' })).toMatchObject({ ok: false });
    ok(s.edit({ op: 'saveEntry', name: 'JAI', players: ['Asha'] }));
    expect(s.edit({ op: 'saveEntry', name: '', players: ['jai'] })).toMatchObject({ ok: false, reason: expect.stringContaining('JAI') });
    expect(s.roster.entries).toHaveLength(1);
  });
});

describe('a picked team follows its roster edit (first-game feedback 1)', () => {
  /** Three solo players picked for the Test, the sample set loaded. */
  function picked() {
    const s = store();
    for (const name of ['Asha', 'Bilal', 'Chitra']) ok(s.edit({ op: 'saveEntry', name: '', players: [name] }));
    const session = new Session({ logPath: join(dir, 'runs', 'current.jsonl'), sets: new SetLibrary([SAMPLE_DIR]), store: s });
    const send = (body: Body) => ok(session.command({ ...body, seq: session.state.seq }, 'admin'));
    send({ type: 'loadSet', setId: SET_ID } as Body);
    send({ type: 'pickUnits', units: s.roster.entries.map((e) => ({ entry: e.id, name: e.name, kind: e.kind, players: ['Asha', 'Bilal', 'Chitra'].filter((n) => n.toUpperCase() === e.name) })) });
    const id = (name: string) => s.roster.entries.find((e) => e.name === name)!.id;
    return { s, session, send, id, edit: (e: unknown) => ok(session.roster(e, 'admin')) };
  }

  it('takes the new name and players, and drops a removed team, while setting up', () => {
    const { session, id, edit } = picked();
    edit({ op: 'saveEntry', id: id('BILAL'), name: '', players: ['Bilaal'] });
    expect(session.state.units.map((u) => [u.name, u.players])).toEqual([['ASHA', ['Asha']], ['BILAAL', ['Bilaal']], ['CHITRA', ['Chitra']]]);
    edit({ op: 'saveEntry', id: id('ASHA'), name: '', players: ['ASHA'] });
    expect(session.state.units[0]!.players, 'capitals alone').toEqual(['ASHA']);
    edit({ op: 'removeEntry', id: id('CHITRA') });
    expect(session.state.units.map((u) => u.name)).toEqual(['ASHA', 'BILAAL']);
    session.close();
  });

  it('makes no step when the edited team is not picked, and changes nothing once the order is set', () => {
    const { session, send, id, edit } = picked();
    const before = session.state.seq;
    edit({ op: 'saveEntry', name: '', players: ['Dev'] });
    expect(session.state.seq).toBe(before);
    send({ type: 'setOrder' });
    const set = session.state.seq;
    edit({ op: 'saveEntry', id: id('BILAL'), name: '', players: ['Bilaal'] });
    expect(session.state.seq).toBe(set);
    expect(session.state.units[1]!.name).toBe('BILAL');
    session.close();
  });
});

describe('history', () => {
  /** Plays the sample Test to close of play with a clock that never leaves anything busy. */
  function playToClose(s: Store, series: string | null) {
    let t = Date.now();
    const session = new Session({
      logPath: join(dir, 'runs', 'current.jsonl'),
      sets: new SetLibrary([SAMPLE_DIR]),
      store: s,
      now: () => (t += 60_000),
    });
    /** The clock jumps on. */
    const later = (ms: number) => void (t += ms);
    const send = (body: Body) => ok(session.command({ ...body, seq: session.state.seq }, 'admin'));
    ok(s.edit({ op: 'saveEntry', name: 'GULLIES', players: ['Asha', 'Bilal'] }));
    ok(s.edit({ op: 'saveEntry', name: 'YORKERS', players: ['Chitra'] }));
    const units = s.roster.entries.map((e) => ({ entry: e.id, name: e.name, kind: e.kind, players: e.members }));
    send({ type: 'loadSet', setId: SET_ID } as Body);
    send({ type: 'pickUnits', units });
    if (series) send({ type: 'setSeries', on: true, name: series });
    send({ type: 'setOrder' });
    send({ type: 'toss' });
    for (let n = 1; n <= OVERS; n += 1) {
      if (n === TEA_AFTER + 1) {
        if (session.state.powerplay!.leader === null) send({ type: 'teaToss' });
        send({ type: 'pickPowerplay', over: 6 });
        send({ type: 'confirmPowerplay' });
      }
      send({ type: 'openOver' });
      send({ type: 'timeoutEnd' });
      for (const unit of currentOver(session.state)!.order) {
        const q = session.state.set!.questions[currentOver(session.state)!.theme]!;
        const rank = unit === 'GULLIES' ? 1 : 2;
        send({ type: 'lockAnswer', unit, text: q.ranks[rank - 1]!.answer, rank, drs: false });
      }
      // Next through the reveal: the batches, the Wides if any, then close.
      while (nextAction(session.state)!.command === 'revealBatch') send({ type: 'revealBatch' });
      if (nextAction(session.state)!.command === 'showWides') send({ type: 'showWides' });
      send({ type: 'closeOver' });
    }
    return { session, send, later };
  }

  it('is written at close of play, survives a restart, and an undo of close of play takes it back', () => {
    let s = store();
    const { session, send } = playToClose(s, null);
    expect(session.state.scene).toBe('final');
    expect(s.tests).toHaveLength(0);
    send({ type: 'closePlay' });
    expect(s.tests).toHaveLength(1);
    const [t] = s.tests;
    expect(t).toMatchObject({ set: SET_ID, test: 1, series: null, outcome: { kind: 'win', winner: 'YORKERS' } });
    expect(t!.units.find((u) => u.name === 'GULLIES')!.players).toEqual(['Asha', 'Bilal']);
    expect(t!.date).toMatch(/^\d{4}-\d\d-\d\d$/);

    ok(session.undo(session.state.seq));
    expect(s.tests).toHaveLength(0);
    send({ type: 'closePlay' });
    expect(s.tests).toHaveLength(1);
    session.close();
    s = reopen(s);
    expect(s.tests).toHaveLength(1);
  });

  it('Past Tests: a closed Test is listed and opens over by over, before and after its log moves to the backups, and after a restart', () => {
    let s = store();
    const { session, send } = playToClose(s, null);
    send({ type: 'closePlay' });
    const inPast = (x: Session) => x.storeView()!.past;
    const now = inPast(session);
    expect(now).toHaveLength(1);
    expect(now[0]).toMatchObject({ test: 1, log: true, units: [{ name: 'GULLIES', players: ['Asha', 'Bilal'] }, { name: 'YORKERS' }] });
    const open = (x: Session) => {
      const outcome = x.pastTest(inPast(x)[0]!.id, 'admin');
      if (!outcome.ok) throw new Error(outcome.reason);
      return outcome.past;
    };
    const before = open(session);
    expect(before.overs).toHaveLength(OVERS);
    // The last over's totals are the result.
    expect(before.overs.at(-1)!.totals).toEqual(now[0]!.units.map((u) => ({ unit: u.name, runs: u.runs })));
    expect(session.pastTest(now[0]!.id, 'game')).toMatchObject({ ok: false });

    ok(session.newTest(session.state.seq, 'admin'));
    expect(inPast(session)).toEqual(now);
    expect(open(session)).toEqual(before);
    session.close();

    s = reopen(s);
    const again = new Session({ logPath: join(dir, 'runs', 'current.jsonl'), sets: new SetLibrary([SAMPLE_DIR]), store: s });
    expect(inPast(again)).toEqual(now);
    // Its result lost from history: the log alone still counts, with the same record.
    s.dropTest(now[0]!.id);
    expect(inPast(again)).toEqual(now);
    expect(open(again)).toEqual(before);
    // Its log gone: the result is still listed, only not opened.
    s.recordTest((({ log: _, ...t }) => t)(now[0]!));
    rmSync(join(dir, 'backups'), { recursive: true });
    expect(inPast(again)).toEqual([{ ...now[0]!, log: false }]);
    expect(again.pastTest(now[0]!.id, 'admin')).toMatchObject({ ok: false });
    again.close();
  });

  it('counts a past Test towards a series after the event, and takes it out again (game 2)', () => {
    let s = store();
    const { session, send } = playToClose(s, null);
    send({ type: 'closePlay' });
    s.recordTest(test('t-1', 'Winter Series', [['YORKERS', ['Chitra'], 40], ['SWEEPER', ['Dev'], 5]], 'YORKERS'));
    const id = s.tests.find((t) => t.id !== 't-1')!.id;
    const runs = () => Object.fromEntries(s.seriesRows('Winter Series').map((r) => [r.player, r.runs]));
    const before = runs();
    expect(session.setTestSeries(id, 'Winter Series', 'game')).toMatchObject({ ok: false });
    for (const bad of ['', '   ', 'x'.repeat(41), 7, undefined]) expect(session.setTestSeries(id, bad, 'admin')).toMatchObject({ ok: false });
    expect(session.setTestSeries('t-nobody', 'Winter Series', 'admin')).toMatchObject({ ok: false });

    const seq = session.state.seq;
    ok(session.setTestSeries(id, '  winter   series ', 'admin'));
    expect(session.state.seq, 'outside the log').toBe(seq);
    const record = s.tests.find((t) => t.id === id)!;
    expect(record.series, 'the series already known by that name').toBe('Winter Series');
    const after = runs();
    for (const u of record.units) for (const p of u.players) expect(after[p], p).toBe((before[p] ?? 0) + u.runs);
    expect(session.storeView()!.past.find((t) => t.id === id)!.series).toBe('Winter Series');
    session.close();

    s = reopen(s);
    expect(s.tests.find((t) => t.id === id)!.series, 'kept across a restart').toBe('Winter Series');
    s.setTestSeries(s.tests.find((t) => t.id === id)!, null);
    expect(runs()).toEqual(before);
  });

  it('dates a Test by the day it was played, though Close of play comes the next morning (game 2)', () => {
    const s = store();
    vi.useFakeTimers({ now: new Date(2026, 11, 12, 20, 0) });
    try {
      const { send, later } = playToClose(s, null);
      later(13 * 3_600_000);
      send({ type: 'closePlay' });
      expect(s.tests[0]!.date).toBe('2026-12-12');
    } finally {
      vi.useRealTimers();
    }
  });

  it('warns about the players who already played a question set', () => {
    const s = store();
    s.recordTest(test('t1', null, [['GULLIES', ['Asha', 'Bilal'], 10], ['YORKERS', ['Chitra'], 5]], 'GULLIES'));
    s.recordTest({ ...test('t2', null, [['BOUNCER', ['Dev'], 1]], 'BOUNCER'), set: 'tests/test-2' });
    expect(s.alreadyPlayed(SET_ID, ['Bilal', 'Dev', 'Esha', 'chitra'])).toEqual([
      { player: 'Bilal', date: '2026-12-31' },
      { player: 'chitra', date: '2026-12-31' },
    ]);
    expect(s.alreadyPlayed('tests/test-2', ['Bilal', 'Dev'])).toEqual([{ player: 'Dev', date: '2026-12-31' }]);
    expect(s.alreadyPlayed('tests/test-3', ['Bilal', 'Dev'])).toEqual([]);
  });
});

describe('the series', () => {
  it('ranks the players of two Tests of 4 by runs, then Tests won, with their team names', () => {
    const s = store();
    s.recordTest(
      test('t1', 'Winter', [
        ['GULLIES', ['Asha'], 30],
        ['YORKERS', ['Bilal'], 20],
        ['BOUNCER', ['Chitra'], 20],
        ['SWEEPER', ['Dev'], 5],
      ], 'GULLIES'),
    );
    s.recordTest(
      test('t2', 'Winter', [
        ['FLIPPER', ['Esha'], 30],
        ['GOOGLYS', ['Farhan'], 25],
        ['DOOSRAS', ['Gita'], 12],
        ['CHINAMN', ['Hari'], 5],
      ], 'FLIPPER'),
    );
    s.recordTest(test('t3', 'Another', [['OUTSIDE', ['Ivan'], 99]], 'OUTSIDE'));
    s.recordTest(test('t4', null, [['NOSERIE', ['Jaya'], 99]], 'NOSERIE'));

    const rows = s.seriesRows('Winter');
    expect(rows.map((r) => r.player)).toEqual(['Asha', 'Esha', 'Farhan', 'Bilal', 'Chitra', 'Gita', 'Dev', 'Hari']);
    expect(rows.slice(0, 2).map((r) => [r.position, r.won])).toEqual([
      [1, 1],
      [1, 1],
    ]);
    expect(rows.find((r) => r.player === 'Farhan')).toMatchObject({ teams: ['GOOGLYS'], runs: 25, won: 0, position: 3 });
    expect(s.seriesNames()).toEqual(['Another', 'Winter']);
  });

  it('adds a player who plays twice, counts the Test on screen, and keeps removed players', () => {
    const s = store();
    ok(s.edit({ op: 'saveEntry', name: '', players: ['Asha'] }));
    s.recordTest(test('t1', 'Winter', [['GULLIES', ['Asha'], 30], ['YORKERS', ['Bilal'], 10]], 'GULLIES'));
    ok(s.edit({ op: 'removeEntry', id: s.roster.entries[0]!.id }));
    expect(s.roster.players).toEqual([]);
    const current = test('t2', 'Winter', [['SWEEPER', ['Asha'], 4], ['YORKERS', ['Bilal'], 8]], 'YORKERS');
    const rows = s.seriesRows('Winter', current);
    expect(rows.map((r) => [r.player, r.teams, r.tests, r.runs, r.won])).toEqual([
      ['Asha', ['GULLIES', 'SWEEPER'], 2, 34, 1],
      ['Bilal', ['YORKERS'], 2, 18, 1],
    ]);
    // The Test on screen replaces its own record, never counts twice.
    s.recordTest(current);
    expect(s.seriesRows('Winter', current).find((r) => r.player === 'Asha')!.tests).toBe(2);
  });

  it('refuses a damaged store file rather than overwrite it', () => {
    const s = store();
    ok(s.edit({ op: 'saveEntry', name: '', players: ['Asha'] }));
    s.close();
    open.splice(0);
    const file = join(dir, 'store', Store.FILE);
    writeFileSync(file, '{"players":[{"id":"p1"}],"entries":[],"tests":[]}\n');
    expect(() => new Store(join(dir, 'store'))).toThrow(/store/);
  });
});

describe('the sound (T24)', () => {
  it('starts on, keeps what admin set across a restart, and reads an older store file as on', () => {
    let s = store();
    expect(s.soundOn).toBe(true);
    s.setSound(false);
    s = reopen(s);
    expect(s.soundOn).toBe(false);
    s.setSound(true);
    expect(reopen(s).soundOn).toBe(true);
    for (const o of open.splice(0)) o.close();
    writeFileSync(join(dir, 'store', Store.FILE), '{"players":[],"entries":[],"tests":[]}\n');
    expect(store().soundOn).toBe(true);
  });
});
