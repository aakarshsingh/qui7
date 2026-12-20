import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { connect as dial, type AddressInfo, type Socket } from 'node:net';
import { networkInterfaces, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import type { Command } from '../../src/shared/game/commands';
import { currentOver } from '../../src/shared/game/reducer';
import { nextAction } from '../../src/shared/game/scenes';
import { adminView, gameView } from '../../src/shared/views';
import { OVERS, TEA_AFTER } from '../../src/shared/vocab';
import { batchBusyMs, CARD_BUSY_MS, DRS_MOMENT_MS, sortMs, superBallMs, tossMs } from '../../src/shared/motion';
import { stageOf } from '../../src/shared/game/scenes';
import { createHttp } from '../../src/server/http';
import { startServer, type RunningServer } from '../../src/server/index';
import { Session } from '../../src/server/session';
import { SetLibrary } from '../../src/server/sets';
import { Store } from '../../src/server/store';

const SAMPLE_DIR = resolve('data/sample');
const SET_ID = 'sample/test-sample';
const sample = JSON.parse(readFileSync(join(SAMPLE_DIR, 'test-sample.json'), 'utf8'));
const answers: string[] = Object.values(sample.questions).flatMap((q: any) =>
  [...q.ranks, ...q.nearMisses].map((r: any) => r.answer),
);
const UNITS = ['GULLIES', 'YORKERS'].map((name) => ({ entry: `e-${name}`, name, kind: 'team', players: [`${name} Player`] }));

type Body = Command extends infer C ? (C extends Command ? Omit<C, 'seq'> : never) : never;

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'qui7-'));
});
afterEach(() => {
  vi.useRealTimers();
  rmSync(dir, { recursive: true, force: true });
});

// ---------------------------------------------------------------- session, no sockets

/** Each session's clock runs this far ahead of the test's, so `toOver` can wait out the toss (16F3). */
const ahead = new WeakMap<Session, { ms: number }>();

function session(now: () => number = () => Date.now()) {
  const skew = { ms: 0 };
  const s = new Session({
    logPath: join(dir, 'runs', 'current.jsonl'),
    sets: new SetLibrary([SAMPLE_DIR]),
    now: () => now() + skew.ms,
  });
  ahead.set(s, skew);
  return s;
}

/** Sends a command from admin at the session's current seq. */
const send = (s: Session, body: Body) => s.command({ ...body, seq: s.state.seq }, 'admin');

function toOver(s: Session) {
  for (const body of [
    { type: 'loadSet', setId: SET_ID },
    { type: 'pickUnits', units: UNITS },
    { type: 'setOrder' },
    { type: 'toss' },
    { type: 'openOver' },
  ] as Body[]) {
    const out = send(s, body);
    if (!out.ok) throw new Error(`${body.type}: ${out.reason}`);
    // The names settle on the flap board after the toss: the clock moves past it.
    if (body.type === 'toss') ahead.get(s)!.ms += tossMs(UNITS.length);
  }
}

describe('the session', () => {
  it('loads question sets from its library, not from the page', () => {
    const s = session();
    expect(send(s, { type: 'loadSet', setId: '../../package', set: sample } as Body).ok).toBe(false);
    expect(send(s, { type: 'loadSet', setId: SET_ID } as Body).ok).toBe(true);
    expect(s.state.set?.sample).toBe(true);
  });

  it('rejects a stale seq and a double press', () => {
    const s = session();
    toOver(s);
    const seq = s.state.seq;
    expect(s.command({ type: 'timeoutPlay', seq }, 'admin').ok).toBe(true);
    expect(s.command({ type: 'timeoutPlay', seq }, 'admin')).toMatchObject({ ok: false });
    expect(s.command({ type: 'timeoutPause', seq: seq - 3 }, 'admin')).toMatchObject({ ok: false, reason: 'stale press' });
  });

  /** An over where the first unit calls rank 1 and the rest are Timed out (one answer, one team, T22): the card arrives lit, and the batches are 1 · 2–7 · 8–11. */
  const toCard = (t: { now: number }) => {
    const s = session(() => t.now);
    toOver(s);
    send(s, { type: 'timeoutEnd' });
    t.now += 5_000;
    const [first, ...rest] = currentOver(s.state)!.order;
    send(s, { type: 'lockAnswer', unit: first!, text: 'Gappur', rank: 1, drs: false });
    for (const unit of rest) send(s, { type: 'timeOut', unit });
    return s;
  };

  it('holds one press made during a roll, says so to admin, and runs it when the roll ends', () => {
    const t = { now: 1_000 };
    const s = toCard(t);
    expect(currentOver(s.state)!.lit).toBe(true);
    const seq = s.state.seq;
    expect(send(s, { type: 'revealBatch' })).toEqual({ ok: true });
    expect(s.state.seq, 'held, not run').toBe(seq);
    expect(s.heldLabel()).toBe('Reveal 1');
    expect(send(s, { type: 'revealBatch' }), 'a second press while one is held').toMatchObject({ ok: false, reason: 'held' });
    t.now += CARD_BUSY_MS - 1;
    s.tick();
    expect(currentOver(s.state)!.revealed).toBe(0);
    t.now += 1;
    s.tick();
    expect(currentOver(s.state)!.revealed).toBe(1);
    expect(s.heldLabel()).toBeNull();
  });

  it('times each batch by its rows: a press after the window runs at once', () => {
    const t = { now: 1_000 };
    const s = toCard(t);
    t.now += CARD_BUSY_MS;
    expect(send(s, { type: 'revealBatch' }).ok).toBe(true);
    expect(currentOver(s.state)!.revealed).toBe(1);
    t.now += batchBusyMs(1, { marked: 1 }) - 1;
    send(s, { type: 'revealBatch' });
    expect(currentOver(s.state)!.revealed, 'held through the one-row window').toBe(1);
    t.now += 1;
    s.tick();
    expect(currentOver(s.state)!.revealed).toBe(7);
    t.now += batchBusyMs(6);
    expect(send(s, { type: 'revealBatch' }).ok).toBe(true);
    expect(currentOver(s.state)!.revealed).toBe(11);
  });

  it('adds the pause and the tins only when runs change, and the sort only for the boards that move', () => {
    const t = { now: 1_000 };
    const s = session(() => t.now);
    toOver(s);
    send(s, { type: 'timeoutEnd' });
    const order = currentOver(s.state)!.order;
    // The last team in calls 7, the rest are Timed out: the batches are 1–7, then the tail, where every −2 lands.
    for (const unit of order.slice(0, -1)) send(s, { type: 'timeOut', unit });
    send(s, { type: 'lockAnswer', unit: order.at(-1)!, text: 'Seven', rank: 7, drs: false });
    t.now += CARD_BUSY_MS;
    /** Presses `next`, and finds how long the server then holds the press after it. */
    const busyAfter = (press: () => void) => {
      press();
      const from = t.now;
      while (s.busy()) t.now += 10;
      return t.now - from;
    };
    const about = (ms: number) => Math.ceil(ms / 10) * 10;
    expect(busyAfter(() => send(s, { type: 'revealBatch' })), '1 to 7: a score, no sort yet').toBe(about(batchBusyMs(7, { scores: true, marked: 1 })));
    expect(busyAfter(() => send(s, { type: 'revealBatch' })), 'the tail: the −2s at once, then one board to the top').toBe(
      about(batchBusyMs(4, { scores: true, moves: order.length > 1 ? 1 : 0 })),
    );
    expect(batchBusyMs(4, { scores: true, moves: 1 }) - batchBusyMs(4, { scores: true })).toBe(sortMs(1));
    expect(batchBusyMs(4, { scores: false })).toBeLessThan(batchBusyMs(4, { scores: true }));
  });

  it('gives a DRS call its moment, before the card too, and the Super Ball its whole reveal', () => {
    const t = { now: 1_000 };
    const s = session(() => t.now);
    toOver(s);
    send(s, { type: 'timeoutEnd' });
    const [first, ...rest] = currentOver(s.state)!.order;
    const left = () => {
      const from = t.now;
      while (s.busy()) t.now += 10;
      return t.now - from;
    };
    send(s, { type: 'lockAnswer', unit: first!, text: 'One', rank: 9, drs: true });
    expect(left()).toBe(DRS_MOMENT_MS);
    for (const unit of rest.slice(0, -1)) send(s, { type: 'timeOut', unit });
    expect(left(), 'no DRS, nothing to wait for').toBe(0);
    send(s, { type: 'lockAnswer', unit: rest.at(-1)!, text: 'Two', rank: 10, drs: true });
    expect(left()).toBe(Math.ceil((DRS_MOMENT_MS + CARD_BUSY_MS) / 10) * 10);
    expect(superBallMs(11, 2, true)).toBeGreaterThan(superBallMs(11, 1, false));
  });

  it('a pop-up: admin only, while an over is being answered, gone with the card, never in the log', () => {
    const t = { now: 1_000 };
    const s = session(() => (t.now += 60_000));
    expect(s.setPopup({ kind: 'letters' }, 'game')).toMatchObject({ ok: false });
    expect(s.setPopup({ kind: 'letters' }, 'admin'), 'not while setting up').toMatchObject({ ok: false });
    toOver(s);
    expect(s.popupUp(), 'never by itself').toBeNull();
    const seq = s.state.seq;
    expect(s.setPopup({ kind: 'letters' }, 'admin')).toEqual({ ok: true });
    expect([s.popupUp(), s.state.seq]).toEqual([{ kind: 'letters' }, seq]);
    expect(s.setPopup({ kind: 'note', text: '  Acting   mayors count ' }, 'admin')).toEqual({ ok: true });
    expect(s.popupUp(), 'one at a time, tidied').toEqual({ kind: 'note', text: 'Acting mayors count' });
    for (const bad of [{ kind: 'note', text: '  ' }, { kind: 'answers' }, 'ladder', undefined]) expect(s.setPopup(bad, 'admin')).toMatchObject({ ok: false, reason: 'bad message' });
    send(s, { type: 'timeoutEnd' });
    expect(s.popupUp(), 'still up for the answers').not.toBeNull();
    for (const unit of currentOver(s.state)!.order) send(s, { type: 'timeOut', unit });
    expect(s.popupUp()).toBeNull();
  });

  it('the answer sheet: admin only, between overs, closed overs only, gone with the next over, never in the log', () => {
    const t = { now: 1_000 };
    const s = session(() => (t.now += 60_000));
    toOver(s);
    expect(s.setSheet(true, 'admin'), 'nothing closed yet').toMatchObject({ ok: false });
    send(s, { type: 'timeoutEnd' });
    for (const unit of currentOver(s.state)!.order) send(s, { type: 'timeOut', unit });
    while (nextAction(s.state)!.command === 'revealBatch') send(s, { type: 'revealBatch' });
    expect(s.setSheet(true, 'admin'), 'not over a card').toMatchObject({ ok: false });
    send(s, { type: 'closeOver' });
    expect(s.setSheet(true, 'game')).toMatchObject({ ok: false });
    const seq = s.state.seq;
    expect(s.setSheet(true, 'admin')).toEqual({ ok: true });
    expect(s.state.seq).toBe(seq);
    const { sheet } = gameView(s.state, null, true, 60, null, s.sheetUp());
    expect(sheet!.overs.map((o) => o.n)).toEqual([1]);
    expect(JSON.stringify(sheet), 'no family, small print or XI').not.toMatch(/family|smallPrint|"xi"/);
    for (const a of answers) expect(JSON.stringify(sheet)).not.toContain(JSON.stringify(a));
    send(s, { type: 'openOver' });
    expect(s.sheetUp()).toBe(false);
  });

  it('a Fix that takes the last Wide away finishes the scores: Next waits for the sort', () => {
    const t = { now: 1_000 };
    const s = session(() => t.now);
    toOver(s);
    send(s, { type: 'timeoutEnd' });
    const order = currentOver(s.state)!.order;
    order.forEach((unit, i) => send(s, { type: 'lockAnswer', unit, text: `Call ${i}`, rank: i === order.length - 1 ? null : i + 8, drs: false }));
    const last = order.at(-1)!;
    while (currentOver(s.state)!.revealed < 11) {
      t.now += 60_000;
      send(s, { type: 'revealBatch' });
    }
    t.now += 60_000;
    expect(send(s, { type: 'fixLock', unit: last, text: 'Seven', rank: 7, drs: false }).ok).toBe(true);
    t.now += sortMs(1) - 1;
    expect(s.busy()).toBe(true);
    t.now += 60_000;
    expect(s.busy()).toBe(false);
  });

  it('a batch nobody called is as long as its rows', () => {
    const t = { now: 1_000 };
    const s = session(() => t.now);
    toOver(s);
    send(s, { type: 'timeoutEnd' });
    for (const unit of currentOver(s.state)!.order) send(s, { type: 'lockAnswer', unit, text: 'Zzqx', rank: null, drs: false });
    t.now += CARD_BUSY_MS;
    send(s, { type: 'revealBatch' });
    t.now += batchBusyMs(7, { scores: false }) - 1;
    expect(s.busy()).toBe(true);
    t.now += 1;
    expect(s.busy()).toBe(false);
  });

  it('holds Next while the names settle on the toss\'s flap board (16F3)', () => {
    const t = { now: 1_000 };
    const s = session(() => t.now);
    for (const body of [{ type: 'loadSet', setId: SET_ID }, { type: 'pickUnits', units: UNITS }, { type: 'setOrder' }] as Body[]) expect(send(s, body).ok).toBe(true);
    expect(send(s, { type: 'toss' }).ok).toBe(true);
    const seq = s.state.seq;
    t.now += tossMs(UNITS.length) - 1;
    expect(s.busy(), 'the names still settling').toBe(true);
    send(s, { type: 'openOver' });
    expect(s.state.seq, 'Next held, not run').toBe(seq);
    expect(s.heldLabel()).not.toBeNull();
    t.now += 1;
    expect(s.busy()).toBe(false);
    s.close();
  });

  it('lets Undo or Bad light cancel a held press', () => {
    const t = { now: 1_000 };
    const s = toCard(t);
    send(s, { type: 'revealBatch' });
    const seq = s.state.seq;
    expect(s.undo(seq).ok).toBe(true);
    expect(s.state.seq, 'Undo only took back the held press').toBe(seq);
    expect(s.heldLabel()).toBeNull();
    send(s, { type: 'revealBatch' });
    expect(send(s, { type: 'coversOn' }).ok).toBe(true);
    expect(s.heldLabel()).toBeNull();
    t.now += CARD_BUSY_MS;
    s.tick();
    expect(currentOver(s.state)!.revealed).toBe(0);
  });

  it('holds an Undo pressed during a roll, and runs it after', () => {
    const t = { now: 1_000 };
    const s = toCard(t);
    expect(s.undo(s.state.seq).ok).toBe(true);
    expect(s.heldLabel()).toMatch(/^Undo: .+ Timed out$/);
    t.now += CARD_BUSY_MS;
    s.tick();
    expect(stageOf(s.state)).toBe('answers');
  });

  it('lets Bad light put the covers on through a busy window, and take them off', () => {
    let t = 1_000;
    const s = session(() => t);
    toOver(s);
    send(s, { type: 'timeoutEnd' });
    for (const unit of currentOver(s.state)!.order) send(s, { type: 'timeOut', unit });
    expect(send(s, { type: 'coversOn' }).ok).toBe(true);
    expect(send(s, { type: 'coversOff' }).ok).toBe(true);
  });

  it('undoes the last event, in memory and in the log', () => {
    const s = session();
    toOver(s);
    const logPath = join(dir, 'runs', 'current.jsonl');
    const lines = () => readFileSync(logPath, 'utf8').trim().split('\n').length;
    expect(lines()).toBe(5);
    const before = s.state.seq;
    expect(s.undo(s.state.seq).ok).toBe(true);
    expect(s.state.scene).toBe('board');
    expect(s.state.seq).toBe(before - 1);
    expect(lines()).toBe(4);
    expect(s.undo(before).ok).toBe(false); // stale
  });

  it('rebuilds identical state from the same log', () => {
    const s = session();
    toOver(s);
    send(s, { type: 'timeoutPlay' });
    const again = session();
    expect(again.state).toEqual(s.state);
    s.close();
    again.close();
  });

  it('pauses and resumes the strategic timeout, and ends it at 0', () => {
    vi.useFakeTimers({ now: 0 });
    const s = session();
    toOver(s);
    send(s, { type: 'timeoutPlay' });
    vi.advanceTimersByTime(30_000);
    send(s, { type: 'timeoutPause' });
    expect(currentOver(s.state)!.timeout).toMatchObject({ status: 'paused', remainingMs: 47_000 });
    vi.advanceTimersByTime(60_000); // paused: nothing happens
    expect(currentOver(s.state)!.timeout.status).toBe('paused');
    send(s, { type: 'timeoutPlay' });
    vi.advanceTimersByTime(46_999);
    expect(currentOver(s.state)!.timeout.status).toBe('running');
    vi.advanceTimersByTime(1);
    expect(currentOver(s.state)!.timeout.status).toBe('ended');
    s.close();
  });

  it('ends a running timeout on reload if its time ran out while down', () => {
    let t = 0;
    const s = session(() => t);
    toOver(s);
    send(s, { type: 'timeoutPlay' });
    s.close();
    t = 100_000;
    const again = session(() => t);
    expect(currentOver(again.state)!.timeout.status).toBe('ended');
    again.close();
  });
});

// ---------------------------------------------------------------- the next Test, no restart (T25)

describe('the next Test, or this one discarded (T25)', () => {
  const LOG = () => join(dir, 'runs', 'current.jsonl');
  const BACKUPS = () => join(dir, 'backups');
  const lines = (path: string) => readFileSync(path, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const open: { session: Session; store: Store }[] = [];
  afterEach(() => {
    for (const o of open.splice(0)) {
      o.session.close();
      o.store.close();
    }
  });

  /** A session with a store, on a clock that leaves nothing busy unless the test holds it still. */
  function withStore(clock = { t: Date.now(), step: 60_000 }) {
    const store = new Store(join(dir, 'store'));
    const session = new Session({ logPath: LOG(), sets: new SetLibrary([SAMPLE_DIR]), store, now: () => (clock.t += clock.step) });
    open.push({ session, store });
    const go = (body: Body) => {
      const out = session.command({ ...body, seq: session.state.seq }, 'admin');
      if (!out.ok) throw new Error(`${body.type}: ${out.reason}`);
    };
    return { session, store, go, clock };
  }

  /** Setup with the series on, then the first over open. */
  function start(go: (b: Body) => void, series: string | null = 'Winter') {
    go({ type: 'loadSet', setId: SET_ID } as Body);
    go({ type: 'pickUnits', units: UNITS } as Body);
    if (series) go({ type: 'setSeries', on: true, name: series });
    go({ type: 'setOrder' });
    go({ type: 'toss' });
  }

  /** Every over to the result, GULLIES on rank 1 and YORKERS on rank 2. */
  function playOut(session: Session, go: (b: Body) => void) {
    for (let n = 1; n <= OVERS; n += 1) {
      if (n === TEA_AFTER + 1) {
        if (session.state.powerplay!.leader === null) go({ type: 'teaToss' });
        go({ type: 'pickPowerplay', over: 6 });
        go({ type: 'confirmPowerplay' });
      }
      go({ type: 'openOver' });
      go({ type: 'timeoutEnd' });
      for (const unit of currentOver(session.state)!.order) {
        const q = session.state.set!.questions[currentOver(session.state)!.theme]!;
        const rank = unit === 'GULLIES' ? 1 : 2;
        go({ type: 'lockAnswer', unit, text: q.ranks[rank - 1]!.answer, rank, drs: false } as Body);
      }
      while (nextAction(session.state)!.command === 'revealBatch') go({ type: 'revealBatch' });
      if (nextAction(session.state)!.command === 'showWides') go({ type: 'showWides' });
      go({ type: 'closeOver' });
    }
  }

  it('is admin\'s alone, at the current seq, and only once a question set is loaded', () => {
    const { session, go } = withStore();
    expect(session.newTest(session.state.seq, 'admin')).toEqual({ ok: false, reason: 'no Test to discard' });
    go({ type: 'loadSet', setId: SET_ID } as Body);
    expect(session.newTest(session.state.seq, 'game')).toEqual({ ok: false, reason: 'only admin starts a Test' });
    expect(session.newTest(session.state.seq - 1, 'admin')).toEqual({ ok: false, reason: 'stale press' });
    expect(session.state.set).not.toBeNull();
  });

  it('a discard mid-over: the log moved into backups whole, a fresh setup with the series and teams, no history, nothing to undo, old presses refused', () => {
    const { session, store, go } = withStore();
    start(go);
    go({ type: 'openOver' });
    const before = readFileSync(LOG(), 'utf8');
    const old = session.state.seq;
    expect(session.newTest(old, 'admin')).toEqual({ ok: true });

    const moved = readdirSync(BACKUPS());
    expect(moved).toHaveLength(1);
    expect(moved[0]).toMatch(/^\d{4}-\d\d-\d\d-\d{6}-test-1-discarded\.jsonl$/);
    expect(readFileSync(join(BACKUPS(), moved[0]!), 'utf8'), 'moved whole, nothing deleted').toBe(before);

    expect(session.state).toMatchObject({ scene: 'setup', set: null, units: UNITS, series: { on: true, name: 'Winter' } });
    expect(lines(LOG()).map((e) => [e.event.type, e.carried])).toEqual([
      ['seriesSet', true],
      ['unitsPicked', true],
    ]);
    expect(store.tests, 'a discarded Test is no history').toHaveLength(0);
    expect(nextAction(session.state)).toMatchObject({ command: 'loadSet' });

    // Neither undoable: Undo names nothing and takes nothing back.
    expect(session.undoable()).toBe(false);
    expect(adminView(session.state, null, null, null, 'none', true, session.undoable()).undoLabel).toBeNull();
    expect(session.undo(session.state.seq)).toEqual({ ok: false, reason: 'nothing to undo' });
    expect(session.state.units).toEqual(UNITS);
    expect(session.command({ type: 'timeoutPlay', seq: old }, 'admin')).toEqual({ ok: false, reason: 'stale press' });

    // The host's own steps after it undo as ever, down to the carried ones.
    go({ type: 'loadSet', setId: SET_ID } as Body);
    expect(session.undoable()).toBe(true);
    expect(session.undo(session.state.seq)).toEqual({ ok: true });
    expect(session.undoable()).toBe(false);
  });

  it('drops a held press and the busy window; with no series on, only the teams carry', () => {
    const clock = { t: Date.now(), step: 0 };
    const { session, go } = withStore(clock);
    start(go, null);
    clock.t += 60_000;
    go({ type: 'openOver' });
    go({ type: 'timeoutPlay' });
    expect(currentOver(session.state)!.timeout.status).toBe('running');
    go({ type: 'timeoutEnd' });
    for (const unit of currentOver(session.state)!.order) go({ type: 'lockAnswer', unit, text: `Call ${unit}`, rank: unit === 'GULLIES' ? 1 : 2, drs: false } as Body);
    expect(session.busy()).toBe(true);
    go({ type: 'revealBatch' });
    expect(session.heldLabel()).not.toBeNull();
    expect(session.newTest(session.state.seq, 'admin')).toEqual({ ok: true });
    expect(session.heldLabel()).toBeNull();
    expect(session.busy()).toBe(false);
    expect(session.state).toMatchObject({ scene: 'setup', series: { on: false, name: null } });
    expect(lines(LOG()).map((e) => e.event.type), 'no series to carry').toEqual(['unitsPicked']);
  });

  it('at Close of play: Next is "Start the next Test"; the log moved as closed, history kept, the series and teams carried; a restart loads the new Test', () => {
    const { session, store, go } = withStore();
    start(go);
    playOut(session, go);
    go({ type: 'closePlay' });
    expect(store.tests).toHaveLength(1);
    expect(nextAction(session.state)).toEqual({ command: 'newTest', label: 'Start the next Test' });
    expect(session.newTest(session.state.seq, 'admin')).toEqual({ ok: true });
    const moved = readdirSync(BACKUPS());
    expect(moved).toEqual([expect.stringMatching(/^\d{4}-\d\d-\d\d-\d{6}-test-1-closed\.jsonl$/)]);
    expect(store.tests, 'already in history, and stays').toHaveLength(1);
    expect(session.state).toMatchObject({ scene: 'setup', set: null, units: UNITS, series: { on: true, name: 'Winter' } });

    // A second Test, closed too: the series counts both.
    go({ type: 'loadSet', setId: SET_ID } as Body);
    go({ type: 'setOrder' });
    go({ type: 'toss' });
    playOut(session, go);
    go({ type: 'closePlay' });
    expect(store.tests).toHaveLength(2);
    expect(store.tests.map((t) => t.series)).toEqual(['Winter', 'Winter']);
    expect(session.newTest(session.state.seq, 'admin')).toEqual({ ok: true });
    expect(readdirSync(BACKUPS())).toHaveLength(2);

    session.close();
    const again = new Session({ logPath: LOG(), sets: new SetLibrary([SAMPLE_DIR]), store });
    expect(again.state).toMatchObject({ scene: 'setup', set: null, units: UNITS, series: { on: true, name: 'Winter' } });
    expect(again.undoable(), 'still nothing to undo after a restart').toBe(false);
    expect(existsSync(LOG())).toBe(true);
    again.close();
  });
});

// ---------------------------------------------------------------- over the wire

interface Client {
  ws: WebSocket;
  messages: any[];
  next: (match: (m: any) => boolean) => Promise<any>;
}

function connect(server: RunningServer, role: string): Promise<Client> {
  return new Promise((resolveClient, rejectClient) => {
    const ws = new WebSocket(`${server.url.replace('http', 'ws')}/ws?role=${role}`);
    const messages: any[] = []; // everything received, for scanning
    const queue: any[] = []; // received and not yet handed out by next()
    const waiters: { match: (m: any) => boolean; done: (m: any) => void }[] = [];
    ws.on('message', (data) => {
      const m = JSON.parse(String(data));
      messages.push(m);
      const w = waiters.find((x) => x.match(m));
      if (w) {
        waiters.splice(waiters.indexOf(w), 1);
        w.done(m);
      } else queue.push(m);
    });
    const next = (match: (m: any) => boolean) =>
      new Promise<any>((done) => {
        const seen = queue.find(match);
        if (seen) {
          queue.splice(queue.indexOf(seen), 1);
          done(seen);
        } else waiters.push({ match, done });
      });
    ws.on('open', () => resolveClient({ ws, messages, next }));
    ws.on('error', rejectClient);
    ws.on('unexpected-response', (_req, res) => rejectClient(new Error(`HTTP ${res.statusCode}`)));
  });
}

describe('the server', () => {
  let server: RunningServer;
  beforeEach(async () => {
    server = await startServer({ port: 0, dataDir: dir, setDirs: [SAMPLE_DIR], staticRoot: resolve('src') });
  });
  afterEach(async () => {
    await server.close();
  });

  it('binds to 127.0.0.1 only', async () => {
    expect(server.host).toBe('127.0.0.1');
    const outside = Object.values(networkInterfaces())
      .flat()
      .find((i) => i && i.family === 'IPv4' && !i.internal);
    if (!outside) return; // no other address on this machine to try
    await expect(fetch(`http://${outside.address}:${server.port}/rules`)).rejects.toThrow();
  });

  it('serves the rules page', async () => {
    const res = await fetch(`${server.url}/rules`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('QUI7');
    expect((await fetch(`${server.url}/nothing-here`)).status).toBe(404);
  });

  it('takes no upload from a page opened as a file when the server has no admin key', async () => {
    const res = await fetch(`${server.url}/api/sets`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'null' }, body: '{}' });
    expect(res.status).toBe(403);
    const pre = await fetch(`${server.url}/api/sets`, { method: 'OPTIONS', headers: { origin: 'null', 'access-control-request-method': 'POST' } });
    expect(pre.status).toBe(403);
  });

  it('refuses a socket without a known role, or from another site', async () => {
    await expect(connect(server, 'player')).rejects.toThrow();
    const foreign = new WebSocket(`${server.url.replace('http', 'ws')}/ws?role=admin`, {
      headers: { origin: 'https://example.com' },
    });
    await expect(
      new Promise((ok, fail) => {
        foreign.on('open', ok);
        foreign.on('error', fail);
      }),
    ).rejects.toThrow();
  });

  it('takes the sound switch from admin only, outside the log, keeps it across a restart, and puts it on both views (T24)', async () => {
    const admin = await connect(server, 'admin');
    const game = await connect(server, 'game');
    const first = await admin.next((m) => m.type === 'view');
    expect(first.view.soundWanted, 'on to begin with').toBe(true);
    expect((await game.next((m) => m.type === 'view')).view.sound).toBe(true);
    game.ws.send(JSON.stringify({ type: 'setSound', on: false }));
    expect(await game.next((m) => m.type === 'rejected')).toMatchObject({ reason: 'only admin switches the sound' });
    admin.ws.send(JSON.stringify({ type: 'setSound', on: 'loud' }));
    expect(await admin.next((m) => m.type === 'rejected')).toMatchObject({ reason: 'bad message' });
    admin.ws.send(JSON.stringify({ type: 'setSound', on: false }));
    expect((await game.next((m) => m.type === 'view' && m.view.sound === false)).view.seq, 'not an event: Undo never reaches it').toBe(first.view.seq);
    await admin.next((m) => m.type === 'view' && m.view.soundWanted === false);
    admin.ws.close();
    game.ws.close();
    await server.close();
    server = await startServer({ port: 0, dataDir: dir, setDirs: [SAMPLE_DIR], staticRoot: resolve('src') });
    const again = await connect(server, 'game');
    expect((await again.next((m) => m.type === 'view')).view.sound, 'kept across a restart').toBe(false);
    again.ws.close();
  });

  it('gives the sound to one game window, and takes the choice, the volume and Test sound from admin only', async () => {
    const admin = await connect(server, 'admin');
    const host = await connect(server, 'game');
    expect((await host.next((m) => m.type === 'view')).view.sound).toBe(true);
    const player = await connect(server, 'game');
    expect((await player.next((m) => m.type === 'view')).view.sound).toBe(false);
    // A player's window can say what it likes: the show window's word counts.
    player.ws.send(JSON.stringify({ type: 'sound', state: 'on' }));
    host.ws.send(JSON.stringify({ type: 'sound', state: 'blocked' }));
    const v = await admin.next((m) => m.type === 'view' && m.view.gameSound === 'blocked');
    expect(v.view.gameWindows.map((w: any) => [w.n, w.show])).toEqual([[1, true], [2, false]]);
    for (const body of [{ type: 'testSound' }, { type: 'setShowWindow', n: 2 }, { type: 'setVolume', volume: 5 }]) {
      player.ws.send(JSON.stringify(body));
      expect((await player.next((m) => m.type === 'rejected')).reason).toContain('only admin');
    }
    admin.ws.send(JSON.stringify({ type: 'testSound' }));
    await host.next((m) => m.type === 'testSound');
    expect(player.messages.some((m: any) => m.type === 'testSound')).toBe(false);
    admin.ws.send(JSON.stringify({ type: 'setShowWindow', n: 2 }));
    await player.next((m) => m.type === 'view' && m.view.sound === true);
    await host.next((m) => m.type === 'view' && m.view.sound === false);
    admin.ws.send(JSON.stringify({ type: 'setVolume', volume: 300 }));
    expect(await admin.next((m) => m.type === 'rejected')).toMatchObject({ reason: 'bad message' });
    admin.ws.send(JSON.stringify({ type: 'setVolume', volume: 85 }));
    await player.next((m) => m.type === 'view' && m.view.volume === 85);
    for (const p of [admin, host, player]) p.ws.close();
  });

  it('drives a Test from admin; the game gets only the redacted view', async () => {
    const admin = await connect(server, 'admin');
    const game = await connect(server, 'game');
    const first = await admin.next((m) => m.type === 'view');
    await game.next((m) => m.type === 'view');
    // T13: admin hears of the game window and its sound, off until S is pressed there.
    await admin.next((m) => m.type === 'view' && m.view.gameSound === 'off');
    let seq = first.view.seq;
    const press = async (body: Body) => {
      admin.ws.send(JSON.stringify({ type: 'command', command: { ...body, seq } }));
      // The view this press made: a newer seq (a view about the game window's sound carries the same one).
      const m = await admin.next((x) => (x.type === 'view' && x.view.seq > seq) || x.type === 'rejected');
      if (m.type === 'rejected') throw new Error(`${body.type}: ${m.reason}`);
      seq = m.view.seq;
      return m.view;
    };
    await press({ type: 'loadSet', setId: SET_ID } as Body);
    await press({ type: 'pickUnits', units: UNITS } as Body);
    await press({ type: 'setOrder' });
    await press({ type: 'toss' });
    const view = await press({ type: 'openOver' });
    expect(view.overStage).toBe('question');
    expect(view.set.questions).toBeDefined(); // admin has the key

    // The game page can't send commands.
    game.ws.send(JSON.stringify({ type: 'command', command: { type: 'timeoutEnd', seq } }));
    expect(await game.next((m) => m.type === 'rejected')).toMatchObject({ reason: 'only admin sends commands' });

    // Undo over the wire.
    admin.ws.send(JSON.stringify({ type: 'undo', seq }));
    const undone = await admin.next((m) => m.type === 'view');
    expect(undone.view.scene).toBe('board');

    await new Promise((r) => setTimeout(r, 50));
    const gameText = JSON.stringify(game.messages);
    expect(game.messages.every((m) => m.type !== 'view' || !('set' in m.view))).toBe(true);
    for (const a of answers) expect(gameText).not.toContain(JSON.stringify(a));
    expect(gameText).not.toContain('Player');
    admin.ws.close();
    game.ws.close();
  });

  it('takes newTest from admin only: both pages get a fresh setup (T25)', async () => {
    const admin = await connect(server, 'admin');
    const game = await connect(server, 'game');
    const first = await admin.next((m) => m.type === 'view');
    await game.next((m) => m.type === 'view');
    admin.ws.send(JSON.stringify({ type: 'command', command: { type: 'loadSet', setId: SET_ID, seq: first.view.seq } }));
    const loaded = await admin.next((m) => m.type === 'view' && m.view.set !== null);
    game.ws.send(JSON.stringify({ type: 'newTest', seq: loaded.view.seq }));
    expect(await game.next((m) => m.type === 'rejected')).toMatchObject({ reason: 'only admin starts a Test' });
    admin.ws.send(JSON.stringify({ type: 'newTest', seq: loaded.view.seq + 5 }));
    expect(await admin.next((m) => m.type === 'rejected')).toMatchObject({ reason: 'stale press' });
    admin.ws.send(JSON.stringify({ type: 'newTest', seq: loaded.view.seq }));
    const fresh = await admin.next((m) => m.type === 'view' && m.view.set === null);
    expect(fresh.view).toMatchObject({ scene: 'setup', undoLabel: null, next: { command: 'loadSet' } });
    expect((await game.next((m) => m.type === 'view' && m.view.seq === fresh.view.seq)).view.scene).toBe('setup');
    expect(readdirSync(join(dir, 'backups'))).toEqual([expect.stringMatching(/-test-1-discarded\.jsonl$/)]);
    admin.ws.close();
    game.ws.close();
  });

  it('deletes an uploaded set from admin only, while setting up, never a sample or the loaded set; the file moves to backups', async () => {
    await server.close();
    const tests = join(dir, 'tests');
    server = await startServer({ port: 0, dataDir: dir, setDirs: [tests, SAMPLE_DIR], staticRoot: resolve('src') });
    const upload = (name: string) =>
      fetch(`${server.url}/api/sets`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, set: sample }) });
    expect((await upload('night-1')).status).toBe(200);
    expect((await upload('night-2')).status).toBe(200);
    const admin = await connect(server, 'admin');
    const game = await connect(server, 'game');
    await game.next((m) => m.type === 'view');
    const listed = await admin.next((m) => m.type === 'view' && m.view.store.sets.length === 3);
    expect(listed.view.store.sets.map((s: any) => [s.id, s.removable === true])).toEqual([
      ['tests/night-1', true],
      ['tests/night-2', true],
      [SET_ID, false],
    ]);
    const refused = async (c: Client, setId: unknown) => {
      c.ws.send(JSON.stringify({ type: 'removeSet', setId }));
      return (await c.next((m) => m.type === 'rejected')).reason;
    };
    expect(await refused(game, 'tests/night-1')).toBe('only admin deletes question sets');
    expect(await refused(admin, SET_ID)).toBe('no such uploaded question set');
    expect(await refused(admin, 'tests/../sample/test-sample')).toBe('no such uploaded question set');
    expect(await refused(admin, 'tests/nothing')).toBe('no such uploaded question set');
    expect(await refused(admin, 7)).toBe('bad message');

    admin.ws.send(JSON.stringify({ type: 'command', command: { type: 'loadSet', setId: 'tests/night-2', seq: listed.view.seq } }));
    const loaded = await admin.next((m) => m.type === 'view' && m.view.setId === 'tests/night-2');
    expect(await refused(admin, 'tests/night-2')).toBe('that set is loaded: pick another first');

    admin.ws.send(JSON.stringify({ type: 'removeSet', setId: 'tests/night-1' }));
    const after = await admin.next((m) => m.type === 'view' && m.view.store.sets.length === 2);
    expect(after.view.seq, 'outside the log').toBe(loaded.view.seq);
    expect(after.view.store.sets.map((s: any) => s.id)).toEqual(['tests/night-2', SET_ID]);
    expect(readdirSync(tests)).toEqual(['night-2.json']);
    expect(readdirSync(join(dir, 'backups', 'sets'))).toEqual([expect.stringMatching(/^\d{4}-\d\d-\d\d-\d{6}-night-1\.json$/)]);

    // Past setup, nothing is deleted.
    let seq = after.view.seq;
    for (const body of [{ type: 'pickUnits', units: UNITS }, { type: 'setOrder' }]) {
      admin.ws.send(JSON.stringify({ type: 'command', command: { ...body, seq } }));
      seq = (await admin.next((m) => m.type === 'view' && m.view.seq > seq)).view.seq;
    }
    expect(await refused(admin, SET_ID)).toBe('question sets are deleted only while setting up');
    admin.ws.close();
    game.ws.close();
  });

  it('previews any set and edits an uploaded one from admin only, while setting up; a loaded set is loaded again', async () => {
    await server.close();
    const tests = join(dir, 'tests');
    server = await startServer({ port: 0, dataDir: dir, setDirs: [tests, SAMPLE_DIR], staticRoot: resolve('src') });
    const up = await fetch(`${server.url}/api/sets`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'night-1', set: sample }) });
    expect(up.status).toBe(200);
    const admin = await connect(server, 'admin');
    const game = await connect(server, 'game');
    await game.next((m) => m.type === 'view');
    const listed = await admin.next((m) => m.type === 'view' && m.view.store.sets.length === 2);
    const refused = async (c: Client, message: object) => {
      c.ws.send(JSON.stringify(message));
      return (await c.next((m) => m.type === 'rejected')).reason;
    };
    const theme = Object.keys(sample.questions)[0]!;

    admin.ws.send(JSON.stringify({ type: 'previewSet', setId: SET_ID }));
    const shown = await admin.next((m) => m.type === 'setPreview');
    expect(shown).toMatchObject({ setId: SET_ID, editable: false, set: { questions: { [theme]: { text: sample.questions[theme].text } } } });
    expect(await refused(game, { type: 'previewSet', setId: SET_ID })).toBe('only admin previews question sets');
    expect(await refused(admin, { type: 'previewSet', setId: 'tests/nothing' })).toBe('no such question set');
    expect(await refused(admin, { type: 'editSet', setId: SET_ID, part: theme, text: 'x', smallPrint: 'y' })).toBe('no such uploaded question set');
    expect(await refused(game, { type: 'editSet', setId: 'tests/night-1', part: theme, text: 'x', smallPrint: 'y' })).toBe('only admin edits question sets');
    expect(await refused(admin, { type: 'editSet', setId: 'tests/night-1', part: 'No such theme', text: 'x', smallPrint: 'y' })).toBe('no such over in that set');
    expect(await refused(admin, { type: 'editSet', setId: 'tests/night-1', part: theme, text: '  ', smallPrint: 'y' })).toBe('the question and the small print must not be empty');
    const same = sample.questions[theme];
    const other = Object.keys(sample.questions)[1]!;
    const rename = (to: unknown) => ({ type: 'editSet', setId: 'tests/night-1', part: theme, text: same.text, smallPrint: same.smallPrint, theme: to });
    expect(await refused(admin, rename('  '))).toBe('the theme needs a name');
    expect(await refused(admin, rename('x'.repeat(21)))).toBe("a theme's name is at most 20 letters");
    expect(await refused(admin, rename(` ${other.toLowerCase()}! `)), 'the same name to the eye').toBe('another over has that name');
    expect(await refused(admin, rename(7))).toBe('bad message');
    expect(await refused(admin, rename(theme))).toBe('nothing changed');
    expect(await refused(admin, { type: 'editSet', setId: 'tests/night-1', part: theme, text: same.text, smallPrint: same.smallPrint })).toBe('nothing changed');
    expect(existsSync(join(dir, 'backups')), 'no backup for a refusal').toBe(false);

    // An over and the Super Ball, on a set that isn't loaded: the file changes, the log doesn't.
    admin.ws.send(JSON.stringify({ type: 'editSet', setId: 'tests/night-1', part: theme, text: ' Edited question ', smallPrint: 'Edited small print' }));
    const edited = await admin.next((m) => m.type === 'setPreview');
    expect(edited).toMatchObject({ setId: 'tests/night-1', editable: true, set: { questions: { [theme]: { text: 'Edited question', smallPrint: 'Edited small print' } } } });
    admin.ws.send(JSON.stringify({ type: 'editSet', setId: 'tests/night-1', part: 'superBall', text: 'Edited Super Ball', smallPrint: sample.superBall.smallPrint }));
    await admin.next((m) => m.type === 'setPreview' && m.set.superBall.text === 'Edited Super Ball');
    const onDisk = JSON.parse(readFileSync(join(tests, 'night-1.json'), 'utf8'));
    expect(onDisk.questions[theme]).toEqual({ ...sample.questions[theme], text: 'Edited question', smallPrint: 'Edited small print' });
    expect(onDisk.superBall).toEqual({ ...sample.superBall, text: 'Edited Super Ball' });
    expect({ ...onDisk, questions: { ...onDisk.questions, [theme]: sample.questions[theme] }, superBall: sample.superBall }, 'the rest untouched').toEqual(sample);
    const backups = readdirSync(join(dir, 'backups', 'sets'));
    expect(backups).toEqual([expect.stringMatching(/^\d{4}-\d\d-\d\d-\d{6}-night-1(-2)?\.json$/), expect.stringMatching(/-night-1(-2)?\.json$/)]);
    expect(admin.messages.filter((m) => m.type === 'view' && m.view.seq !== listed.view.seq), 'outside the log').toEqual([]);

    // The loaded set is loaded again, so this Test plays the new words.
    admin.ws.send(JSON.stringify({ type: 'command', command: { type: 'loadSet', setId: 'tests/night-1', seq: listed.view.seq } }));
    const loaded = await admin.next((m) => m.type === 'view' && m.view.setId === 'tests/night-1');
    admin.ws.send(JSON.stringify({ type: 'editSet', setId: 'tests/night-1', part: theme, text: 'Edited again', smallPrint: 'Edited small print' }));
    const again = await admin.next((m) => m.type === 'view' && m.view.seq > loaded.view.seq);
    expect(again.view.set.questions[theme].text).toBe('Edited again');
    await admin.next((m) => m.type === 'setPreview');

    // Past setup, nothing is previewed or edited.
    let seq = again.view.seq;
    for (const body of [{ type: 'pickUnits', units: UNITS }, { type: 'setOrder' }]) {
      admin.ws.send(JSON.stringify({ type: 'command', command: { ...body, seq } }));
      seq = (await admin.next((m) => m.type === 'view' && m.view.seq > seq)).view.seq;
    }
    expect(await refused(admin, { type: 'previewSet', setId: SET_ID })).toBe('question sets are previewed only while setting up');
    expect(await refused(admin, { type: 'editSet', setId: 'tests/night-1', part: theme, text: 'x', smallPrint: 'y' })).toBe('question sets are edited only while setting up');
    admin.ws.close();
    game.ws.close();
  });

  it('survives a bad message from any page: one too big, or not a WebSocket frame at all (pentest 2026-12-10)', async () => {
    const closed = (c: Client) => new Promise((done) => c.ws.on('close', done));
    const big = await connect(server, 'game');
    big.ws.on('error', () => {});
    await big.next((m) => m.type === 'view');
    big.ws.send('x'.repeat(70 * 1024));
    await closed(big);
    const raw = await connect(server, 'game');
    raw.ws.on('error', () => {});
    await raw.next((m) => m.type === 'view');
    // A masked text frame with a reserved opcode: no WebSocket library sends it, a hand-made one can.
    (raw.ws as unknown as { _socket: { write: (b: Buffer) => void } })._socket.write(Buffer.from([0x83, 0x80, 1, 2, 3, 4]));
    await closed(raw);
    const after = await connect(server, 'game');
    expect((await after.next((m) => m.type === 'view')).view.scene, 'still serving').toBe('setup');
    after.ws.close();
  });

  /** Sends a request as typed, which no browser or library would, and gives back the first line of the answer. */
  const raw = (head: string) =>
    new Promise<string>((done) => {
      let text = '';
      const socket: Socket = dial(server.port, '127.0.0.1', () => socket.write(head));
      socket.on('data', (d) => (text += String(d)));
      socket.on('error', () => {});
      socket.on('close', () => done(text.split('\r\n')[0]!));
    });
  const UPGRADE = 'Host: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n';

  it('answers an address it can\'t read with a 400, for a page or a socket, and keeps serving', async () => {
    for (const address of ['//', '///', 'http://', '//?role=admin']) {
      expect(await raw(`GET ${address} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`), address).toBe('HTTP/1.1 400 Bad Request');
      expect(await raw(`GET ${address} HTTP/1.1\r\n${UPGRADE}`), `${address} as a socket`).toBe('HTTP/1.1 400 Bad Request');
    }
    expect((await fetch(`${server.url}/rules`)).status, 'still serving').toBe(200);
  });

  it('survives a page that hangs up while its socket is being refused', async () => {
    const { server: http, dropSockets } = createHttp({ session: server.session, staticRoot: resolve('src') });
    await new Promise<void>((done) => http.listen(0, '127.0.0.1', done));
    const reached = new Promise<Socket>((done) => http.once('upgrade', (_req, socket) => done(socket as Socket)));
    const page = dial((http.address() as AddressInfo).port, '127.0.0.1', () => page.write(`GET /ws?role=player HTTP/1.1\r\n${UPGRADE}`));
    page.on('error', () => {}).resume();
    const refused = await reached;
    expect(refused.listenerCount('error'), 'an error on it would end the process').toBeGreaterThan(0);
    refused.destroy(new Error('read ECONNRESET'));
    if (!page.closed) await new Promise((done) => page.on('close', done));
    dropSockets();
    await new Promise((done) => http.close(done));
  });

  it('answers a ping from either page with a pong, and nothing else', async () => {
    for (const role of ['admin', 'game']) {
      const page = await connect(server, role);
      await page.next((m) => m.type === 'view');
      page.ws.send(JSON.stringify({ type: 'ping' }));
      expect(await page.next((m) => m.type !== 'view')).toEqual({ type: 'pong' });
      page.ws.close();
    }
  });

  it('ignores a message that is not JSON or not a command', async () => {
    const admin = await connect(server, 'admin');
    await admin.next((m) => m.type === 'view');
    admin.ws.send('not json');
    expect(await admin.next((m) => m.type === 'rejected')).toMatchObject({ reason: 'bad message' });
    admin.ws.send(JSON.stringify({ type: 'command', command: { type: 42 } }));
    expect(await admin.next((m) => m.type === 'rejected')).toMatchObject({ reason: 'bad message' });
    admin.ws.close();
  });
});
