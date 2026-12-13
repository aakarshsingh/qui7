/**
 * Phase 12: the server as Railway runs it, from the environment alone, with
 * a temp folder standing in for the volume. Admin needs the key on its socket
 * and on uploads; the game needs none and holds no admin data. Question sets
 * are uploaded through POST /api/sets, checked by the shared schema, and kept
 * in the data folder with the roster and the event log across a restart.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { loadConfig } from '../../src/server/config';
import { startServer, type RunningServer } from '../../src/server/index';

const KEY = 'hosted-test-key-0123456789';
const sample = JSON.parse(readFileSync(resolve('data/sample/test-sample.json'), 'utf8'));
const ANSWERS: string[] = Object.values(sample.questions).flatMap((q: any) =>
  [...q.ranks, ...q.nearMisses].map((r: any) => r.answer),
);
const FIRST_THEME = Object.keys(sample.questions)[0]!;

let dir: string;
const running: RunningServer[] = [];
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'qui7-hosted-'));
});
afterEach(async () => {
  for (const s of running.splice(0)) await s.close();
  rmSync(dir, { recursive: true, force: true });
});

/** Starts the server as `npm start` does on Railway: everything from the environment. */
async function startHosted(): Promise<RunningServer> {
  const config = loadConfig([], { QUI7_MODE: 'hosted', PORT: '0', QUI7_DATA_DIR: dir, QUI7_ADMIN_KEY: KEY });
  const server = await startServer({
    host: config.host,
    port: config.port,
    dataDir: config.dataDir,
    adminKey: config.adminKey,
    staticRoot: resolve('src'),
  });
  running.push(server);
  return server;
}

async function stop(server: RunningServer) {
  running.splice(running.indexOf(server), 1);
  await server.close();
}

interface Client {
  ws: WebSocket;
  messages: any[];
  code: () => number | null;
  next: (match: (m: any) => boolean) => Promise<any>;
}

/** Opens a socket and collects what it receives; resolves once it opens. */
function open(server: RunningServer, role: string, key?: string): Promise<Client> {
  return new Promise((ok, fail) => {
    const query = key === undefined ? '' : `&key=${encodeURIComponent(key)}`;
    const ws = new WebSocket(`${server.url.replace('http', 'ws')}/ws?role=${role}${query}`);
    const messages: any[] = [];
    const waiters: { match: (m: any) => boolean; done: (m: any) => void; from: number }[] = [];
    let code: number | null = null;
    ws.on('message', (data) => {
      const m = JSON.parse(String(data));
      messages.push(m);
      for (const w of [...waiters]) {
        if (w.match(m)) {
          waiters.splice(waiters.indexOf(w), 1);
          w.done(m);
        }
      }
    });
    ws.on('close', (c) => (code = c));
    ws.on('error', fail);
    ws.on('open', () =>
      ok({
        ws,
        messages,
        code: () => code,
        next: (match) =>
          new Promise((done) => {
            const seen = messages.find(match);
            if (seen) done(seen);
            else waiters.push({ match, done, from: messages.length });
          }),
      }),
    );
  });
}

const closed = (c: Client) =>
  new Promise<number | null>((done) => {
    if (c.code() !== null) return done(c.code());
    c.ws.on('close', (code) => done(code));
  });

function upload(server: RunningServer, body: unknown, headers: Record<string, string> = {}) {
  return fetch(`${server.url}/api/sets`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

const withKey = { 'x-qui7-admin-key': KEY };

describe('hosted, as Railway starts it', () => {
  it('will not start without a key', () => {
    expect(() => loadConfig([], { QUI7_MODE: 'hosted', QUI7_DATA_DIR: dir })).toThrow(/QUI7_ADMIN_KEY/);
  });

  it('admin needs the key; the game needs none and holds no admin data', async () => {
    const server = await startHosted();
    expect(server.host).toBe('0.0.0.0');

    const refused = await open(server, 'admin');
    expect(await closed(refused)).toBe(4401);
    expect(refused.messages).toEqual([]);

    const admin = await open(server, 'admin', KEY);
    expect(await admin.next((m) => m.type === 'view')).toMatchObject({ role: 'admin' });
    const game = await open(server, 'game');
    await game.next((m) => m.type === 'view');

    // Load the sample set from admin; the game hears about it but gets no answers.
    let seq = admin.messages.at(-1).view.seq;
    admin.ws.send(JSON.stringify({ type: 'command', command: { type: 'loadSet', setId: 'sample/test-sample', seq } }));
    await game.next((m) => m.type === 'view' && m.view.seq > seq);
    const seen = JSON.stringify(game.messages);
    for (const answer of ANSWERS) expect(seen).not.toContain(answer);
    expect(seen).not.toContain(KEY);
    expect((await fetch(`${server.url}/rules`)).status).toBe(200);
  });

  it('uploads need the key; a valid set is saved and listed', async () => {
    const server = await startHosted();
    const admin = await open(server, 'admin', KEY);
    await admin.next((m) => m.type === 'view');

    for (const headers of [{}, { 'x-qui7-admin-key': 'wrong' }] as Record<string, string>[]) {
      const res = await upload(server, { name: 'night-1', set: sample }, headers);
      expect(res.status).toBe(401);
    }
    expect(existsSync(join(dir, 'tests', 'night-1.json'))).toBe(false);

    const res = await upload(server, { name: 'night-1', set: sample }, withKey);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, id: 'tests/night-1' });
    expect(JSON.parse(readFileSync(join(dir, 'tests', 'night-1.json'), 'utf8'))).toEqual(sample);

    // Admin is told at once: the new set is in its list, valid.
    const listed = await admin.next((m) => m.type === 'view' && m.view.store?.sets.some((s: any) => s.id === 'tests/night-1'));
    expect(listed.view.store.sets.find((s: any) => s.id === 'tests/night-1')).toMatchObject({ ok: true });
  });

  it('refuses an invalid set, naming the over and field and never an answer', async () => {
    const server = await startHosted();
    const broken = structuredClone(sample);
    broken.questions[FIRST_THEME].ranks.pop();
    const res = await upload(server, { name: 'broken', set: broken }, withKey);
    expect(res.status).toBe(400);
    const text = await res.text();
    const body = JSON.parse(text);
    expect(body.ok).toBe(false);
    expect(body.problems.join(' ')).toContain(FIRST_THEME);
    expect(body.problems.join(' ')).toMatch(/ranks/);
    for (const answer of ANSWERS) expect(text).not.toContain(answer);
    expect(existsSync(join(dir, 'tests', 'broken.json'))).toBe(false);
  });

  it('refuses bad names, other content types, bad JSON and anything over 1 MB', async () => {
    const server = await startHosted();
    for (const name of ['../escape', 'roster', '', 'has space', 'x'.repeat(65)]) {
      expect((await upload(server, { name, set: sample }, withKey)).status, name).toBe(400);
    }
    expect((await upload(server, '{not json', withKey)).status).toBe(400);
    expect((await upload(server, JSON.stringify({ name: 'a', set: sample }), { ...withKey, 'content-type': 'text/plain' })).status).toBe(415);
    for (const mb of [1, 3]) {
      const big = JSON.stringify({ name: 'big', set: { pad: 'x'.repeat(mb * 1024 * 1024) } });
      expect((await upload(server, big, withKey)).status, `${mb} MB: the refusal arrives`).toBe(413);
    }
    expect((await fetch(`${server.url}/api/sets`)).status).toBe(405);
    expect(existsSync(join(dir, 'tests', 'big.json'))).toBe(false);
  });

  it('takes a set from a page opened as a file (the corpus selector), only with the key, and lets that page read the answer', async () => {
    const server = await startHosted();
    const asked = { origin: 'null', 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type,x-qui7-admin-key' };
    const pre = await fetch(`${server.url}/api/sets`, { method: 'OPTIONS', headers: asked });
    expect(pre.status).toBe(204);
    expect(pre.headers.get('access-control-allow-origin')).toBe('null');
    expect(pre.headers.get('access-control-allow-methods')).toBe('POST');
    expect(pre.headers.get('access-control-allow-headers')).toContain('x-qui7-admin-key');
    const noKey = await upload(server, { name: 'night-3', set: sample }, { origin: 'null' });
    expect(noKey.status).toBe(401);
    expect(noKey.headers.get('access-control-allow-origin'), 'the page can say the key was refused').toBe('null');
    const res = await upload(server, { name: 'night-3', set: sample }, { ...withKey, origin: 'null' });
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('null');
    expect(existsSync(join(dir, 'tests', 'night-3.json'))).toBe(true);
    // Another site still gets nothing, the preflight included.
    const evil = await fetch(`${server.url}/api/sets`, { method: 'OPTIONS', headers: { ...asked, origin: 'https://evil.example' } });
    expect(evil.status).toBe(403);
    expect(evil.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('refuses an upload from another site', async () => {
    const server = await startHosted();
    const res = await upload(server, { name: 'night-2', set: sample }, { ...withKey, origin: 'https://evil.example' });
    expect(res.status).toBe(403);
    expect(existsSync(join(dir, 'tests', 'night-2.json'))).toBe(false);
  });

  it('a repeated family is answered 409 until the set allows it; then it reads, edits and loads, after a restart too', async () => {
    const repeat = structuredClone(sample);
    const [a, b] = Object.keys(repeat.questions) as [string, string];
    repeat.questions[b].family = repeat.questions[a].family;
    repeat.questions[b].shape = repeat.questions[a].shape;
    const file = join(dir, 'tests', 'twice.json');
    const first = await startHosted();

    const asked = await upload(first, { name: 'twice', set: repeat }, withKey);
    expect(asked.status).toBe(409);
    const text = await asked.text();
    expect(JSON.parse(text)).toEqual({ ok: false, repeat: true, problems: [expect.stringContaining(repeat.questions[a].family)] });
    for (const part of [a, b]) expect(JSON.parse(text).problems[0]).toContain(part);
    for (const answer of ANSWERS) expect(text).not.toContain(answer);
    expect(existsSync(file)).toBe(false);

    // Anything else wrong is refused as ever, the field or not.
    const broken = structuredClone(repeat);
    broken.questions[b].ranks.pop();
    for (const set of [broken, { ...broken, allowRepeats: true }]) {
      const res = await upload(first, { name: 'twice', set }, withKey);
      expect(res.status).toBe(400);
      expect(await res.json()).not.toHaveProperty('repeat');
    }
    expect(existsSync(file)).toBe(false);

    expect((await upload(first, { name: 'twice', set: { ...repeat, allowRepeats: true } }, withKey)).status).toBe(200);
    await stop(first);

    const second = await startHosted();
    const { session } = second;
    const row = () => session.storeView()!.sets.find((s) => s.id === 'tests/twice');
    expect(row()).toMatchObject({ ok: true, repeatAllowed: true });
    const edited = session.editSet({ setId: 'tests/twice', part: b, text: 'SAMPLE: new words', smallPrint: 'Made up.' }, 'admin');
    expect(edited).toMatchObject({ ok: true });
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ allowRepeats: true, questions: { [b]: { text: 'SAMPLE: new words' } } });
    expect(session.command({ type: 'loadSet', setId: 'tests/twice', seq: session.state.seq }, 'admin')).toEqual({ ok: true });
    await stop(second);

    const third = await startHosted();
    expect(third.session.state.setId).toBe('tests/twice');
    expect(third.session.state.set!.questions[b]!.text).toBe('SAMPLE: new words');
    const game = await open(third, 'game');
    const view = JSON.stringify(await game.next((m) => m.type === 'view'));
    expect(view, 'the game hears nothing of it').not.toMatch(/allowRepeats|repeatAllowed|family/);
  });

  it('an upload over a set of that name keeps the old file; the loaded set is loaded again while setting up, never mid-Test', async () => {
    const server = await startHosted();
    const { session } = server;
    const file = join(dir, 'tests', 'night-1.json');
    const kept = () => (existsSync(join(dir, 'backups', 'sets')) ? readdirSync(join(dir, 'backups', 'sets')) : []);
    const worded = (text: string) => {
      const set = structuredClone(sample);
      set.questions[FIRST_THEME].text = text;
      return set;
    };
    const send = async (text: string, name = 'night-1') => (await upload(server, { name, set: worded(text) }, withKey)).json();
    const press = (body: object) => session.command({ ...body, seq: session.state.seq }, 'admin');
    const playing = () => session.state.set!.questions[FIRST_THEME]!.text;

    expect(await send('SAMPLE: one')).toEqual({ ok: true, id: 'tests/night-1' });
    expect(kept(), 'nothing replaced, nothing to keep').toEqual([]);
    expect(press({ type: 'loadSet', setId: 'tests/night-1' })).toEqual({ ok: true });

    // Another set's upload, or the same one again, leaves the Test alone.
    const { seq } = session.state;
    expect(await send('SAMPLE: other', 'night-2')).toEqual({ ok: true, id: 'tests/night-2' });
    expect(await send('SAMPLE: one')).toEqual({ ok: true, id: 'tests/night-1' });
    expect(session.state.seq).toBe(seq);
    expect(kept(), 'the same file again is no change').toEqual([]);

    // A correction before the start: the Test has it, and the words it replaced are kept.
    expect(await send('SAMPLE: two')).toEqual({ ok: true, id: 'tests/night-1', loaded: 'again' });
    expect(playing()).toBe('SAMPLE: two');
    expect(kept()).toHaveLength(1);
    expect(JSON.parse(readFileSync(join(dir, 'backups', 'sets', kept()[0]!), 'utf8')).questions[FIRST_THEME].text).toBe('SAMPLE: one');

    // Under way: the file changes, the Test doesn't, and the host is told.
    expect(press({ type: 'pickUnits', units: [{ entry: 'e-1', name: 'GULLIES', kind: 'solo', players: ['Someone'] }] })).toEqual({ ok: true });
    expect(press({ type: 'setOrder' })).toEqual({ ok: true });
    expect(await send('SAMPLE: three')).toEqual({ ok: true, id: 'tests/night-1', loaded: 'old' });
    expect(playing()).toBe('SAMPLE: two');
    expect(JSON.parse(readFileSync(file, 'utf8')).questions[FIRST_THEME].text).toBe('SAMPLE: three');
    expect(kept()).toHaveLength(2);
  });

  it('Download backup: the key and this site only; unpacked into an empty folder, it is the same server again', async () => {
    const first = await startHosted();
    expect((await upload(first, { name: 'night-1', set: sample }, withKey)).status).toBe(200);
    expect(first.session.roster({ op: 'saveEntry', name: '', players: ['Asha'] }, 'admin').ok).toBe(true);
    expect(first.session.command({ type: 'loadSet', setId: 'tests/night-1', seq: first.session.state.seq }, 'admin')).toEqual({ ok: true });
    const ask = (headers: Record<string, string>, method = 'POST') => fetch(`${first.url}/api/backup`, { method, headers });
    expect((await ask({})).status).toBe(401);
    expect((await ask({ ...withKey, origin: 'https://evil.example' })).status).toBe(403);
    expect((await ask(withKey, 'GET')).status).toBe(405);
    const res = await ask(withKey);
    expect(res.status).toBe(200);
    const pack = join(dir, 'pack.tar.gz');
    writeFileSync(pack, Buffer.from(await res.arrayBuffer()));
    const before = first.session.state;
    await stop(first);

    const old = dir;
    dir = join(old, 'again');
    mkdirSync(dir);
    execFileSync('tar', ['-xzf', '../pack.tar.gz'], { cwd: dir });
    const second = await startHosted();
    expect(second.session.state).toEqual(before);
    expect(second.session.storeView()!.roster.entries.map((e) => e.name)).toEqual(['ASHA']);
    expect(second.session.storeView()!.sets.find((s) => s.id === 'tests/night-1')).toMatchObject({ ok: true });
    await stop(second);
    dir = old;
  });

  it('a restart on the same data folder keeps the roster, the log and the uploaded set', async () => {
    const first = await startHosted();
    expect((await upload(first, { name: 'night-1', set: sample }, withKey)).status).toBe(200);
    const admin = await open(first, 'admin', KEY);
    await admin.next((m) => m.type === 'view');
    admin.ws.send(JSON.stringify({ type: 'roster', edit: { op: 'saveEntry', name: 'GULLIES', players: ['Asha', 'Bilal'] } }));
    await admin.next((m) => m.type === 'view' && m.view.store?.roster.entries.length === 1);
    const seq = admin.messages.at(-1).view.seq;
    admin.ws.send(JSON.stringify({ type: 'command', command: { type: 'loadSet', setId: 'tests/night-1', seq } }));
    await admin.next((m) => m.type === 'view' && m.view.seq > seq);
    const before = first.session.state;
    admin.ws.close();
    await stop(first);

    const second = await startHosted();
    expect(second.session.state.seq).toBe(before.seq);
    expect(second.session.state.setId).toBe('tests/night-1');
    const again = await open(second, 'admin', KEY);
    const view = (await again.next((m) => m.type === 'view')).view;
    expect(view.store.roster.entries.map((e: any) => e.name)).toEqual(['GULLIES']);
    expect(view.store.sets.map((s: any) => s.id)).toContain('tests/night-1');
  });
});
