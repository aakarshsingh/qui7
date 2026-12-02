import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { networkInterfaces, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import type { Command } from '../../src/shared/game/commands';
import { currentOver } from '../../src/shared/game/reducer';
import { CARD_BUSY_MS, waveBusyMs } from '../../src/shared/motion';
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

function session(now: () => number = () => Date.now()) {
  return new Session({
    logPath: join(dir, 'runs', 'current.jsonl'),
    sets: new SetLibrary([SAMPLE_DIR]),
    now,
  });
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

  it('rejects a press during a roll, and accepts it once the roll is done', () => {
    let t = 1_000;
    const s = session(() => t);
    toOver(s);
    send(s, { type: 'timeoutEnd' });
    t += 5_000;
    for (const unit of currentOver(s.state)!.order) send(s, { type: 'lockAnswer', unit, text: 'Gappur', rank: 1, drs: false });
    t += CARD_BUSY_MS;
    expect(send(s, { type: 'lightUp' }).ok).toBe(true);
    t += 5_000;
    expect(send(s, { type: 'revealWave', wave: 1 }).ok).toBe(true);
    expect(send(s, { type: 'revealWave', wave: 2 })).toMatchObject({ ok: false, reason: 'busy' });
    t += waveBusyMs(1);
    expect(send(s, { type: 'revealWave', wave: 2 }).ok).toBe(true);
  });

  it('rejects Light up during the card beat and morph', () => {
    let t = 1_000;
    const s = session(() => t);
    toOver(s);
    send(s, { type: 'timeoutEnd' });
    t += 5_000;
    const [a, b] = currentOver(s.state)!.order;
    send(s, { type: 'lockAnswer', unit: a!, text: 'x', rank: 2, drs: false });
    send(s, { type: 'lockAnswer', unit: b!, text: 'y', rank: 5, drs: false });
    expect(send(s, { type: 'lightUp' })).toMatchObject({ ok: false, reason: 'busy' });
    t += CARD_BUSY_MS - 1;
    expect(send(s, { type: 'lightUp' })).toMatchObject({ ok: false, reason: 'busy' });
    t += 1;
    expect(send(s, { type: 'lightUp' }).ok).toBe(true);
  });

  it('lets Rain stops play through a busy window', () => {
    let t = 1_000;
    const s = session(() => t);
    toOver(s);
    send(s, { type: 'timeoutEnd' });
    for (const unit of currentOver(s.state)!.order) send(s, { type: 'timeOut', unit });
    expect(send(s, { type: 'rainStart' }).ok).toBe(true);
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

  it('drives a Test from admin; the game gets only the redacted view', async () => {
    const admin = await connect(server, 'admin');
    const game = await connect(server, 'game');
    const first = await admin.next((m) => m.type === 'view');
    await game.next((m) => m.type === 'view');
    let seq = first.view.seq;
    const press = async (body: Body) => {
      admin.ws.send(JSON.stringify({ type: 'command', command: { ...body, seq } }));
      const m = await admin.next((x) => x.type === 'view' || x.type === 'rejected');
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
