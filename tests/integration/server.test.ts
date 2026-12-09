import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { networkInterfaces, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import type { Command } from '../../src/shared/game/commands';
import { currentOver } from '../../src/shared/game/reducer';
import { batchBusyMs, CARD_BUSY_MS, sortMs, tossMs } from '../../src/shared/motion';
import { stageOf } from '../../src/shared/game/scenes';
import { startServer, type RunningServer } from '../../src/server/index';
import { Session } from '../../src/server/session';
import { SetLibrary } from '../../src/server/sets';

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
    t.now += batchBusyMs(1) - 1;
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
    expect(busyAfter(() => send(s, { type: 'revealBatch' })), '1 to 7: a score, no sort yet').toBe(about(batchBusyMs(7, { scores: true })));
    expect(busyAfter(() => send(s, { type: 'revealBatch' })), 'the tail: the −2s at once, then one board to the top').toBe(
      about(batchBusyMs(4, { scores: true, moves: order.length > 1 ? 1 : 0 })),
    );
    expect(batchBusyMs(4, { scores: true, moves: 1 }) - batchBusyMs(4, { scores: true })).toBe(sortMs(1));
    expect(batchBusyMs(4, { scores: false })).toBeLessThan(batchBusyMs(4, { scores: true }));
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
