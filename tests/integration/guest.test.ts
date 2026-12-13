/**
 * A guest host (v3): the host hands the quiz over from admin and takes it back.
 * Everything of the host's here is marked HOSTONLY (a set's answers, a team, its
 * player, a series, a played Test), and no message a guest gets may hold the mark.
 */
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { GUEST_DAYS } from '../../src/server/guest';
import { startServer, type RunningServer } from '../../src/server/index';
import { nextAction } from '../../src/shared/game/scenes';
import { HistorySchema } from '../../src/shared/schema';

const KEY = 'host-key-0123456789';
const MARK = 'HOSTONLY';
const sample = JSON.parse(readFileSync(resolve('data/sample/test-sample.json'), 'utf8'));
const THEME = Object.keys(sample.questions)[0]!;

/** The sample with every answer, question and small print marked. */
function marked(mark: string) {
  const set = structuredClone(sample);
  for (const q of [...Object.values<any>(set.questions), set.superBall]) {
    q.text = `${mark} ${q.text}`;
    for (const r of [...q.ranks, ...q.nearMisses]) r.answer = `${mark} ${r.answer}`;
  }
  return set;
}

let dir: string;
let server: RunningServer;
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'qui7-guest-'));
  server = await startServer({ port: 0, dataDir: dir, adminKey: KEY, staticRoot: resolve('src') });
});
afterEach(async () => {
  await server.close();
  rmSync(dir, { recursive: true, force: true });
});

class Page {
  messages: any[] = [];
  code: number | null = null;
  private waiting: (() => void)[] = [];
  private constructor(readonly ws: WebSocket) {
    ws.on('message', (d) => (this.messages.push(JSON.parse(String(d))), this.wake()));
    ws.on('close', (c) => ((this.code = c), this.wake()));
    ws.on('error', () => {});
  }
  private wake() {
    for (const w of this.waiting.splice(0)) w();
  }
  static async open(key: string, role = 'admin') {
    const page = new Page(new WebSocket(`${server.url.replace('http', 'ws')}/ws?role=${role}&key=${encodeURIComponent(key)}`));
    await page.until(() => page.messages.length > 0 || page.code !== null);
    return page;
  }
  async until(done: () => boolean) {
    const end = Date.now() + 4_000;
    while (!done()) {
      if (Date.now() > end) throw new Error('nothing came');
      await Promise.race([new Promise<void>((ok) => this.waiting.push(ok)), new Promise((ok) => setTimeout(ok, 100))]);
    }
  }
  get view() {
    return this.messages.findLast((m) => m.type === 'view')?.view;
  }
  /** Sends a message and gives back all that came of it. */
  async send(message: object): Promise<any[]> {
    const from = this.messages.length;
    this.ws.send(JSON.stringify(message));
    this.ws.send(JSON.stringify({ type: 'ping' }));
    await this.until(() => this.code !== null || this.messages.slice(from).some((m) => m.type === 'pong'));
    return this.messages.slice(from).filter((m) => m.type !== 'pong');
  }
  press = (body: object) => this.send({ type: 'command', command: { ...body, seq: this.view.seq } });
  seen = () => JSON.stringify(this.messages);
}
const refusal = (messages: any[]) => messages.find((m) => m.type === 'rejected')?.reason;
const upload = async (key: string, name: string, set: object) => {
  const res = await fetch(`${server.url}/api/sets`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-qui7-admin-key': key }, body: JSON.stringify({ name, set }) });
  return { status: res.status, body: (await res.json()) as any };
};
const units = (page: Page) => page.view.store.roster.entries.map((e: any) => ({ entry: e.id, name: e.name, kind: e.kind, players: e.members.map((m: string) => page.view.store.roster.players.find((p: any) => p.id === m).name) }));

/** A host with a set, a team, a series and a played Test, all marked; then the quiz handed over. */
async function handedOver() {
  const host = await Page.open(KEY);
  expect((await upload(KEY, 'night-1', marked(MARK))).status).toBe(200);
  await host.send({ type: 'roster', edit: { op: 'saveEntry', name: MARK, players: [`${MARK} Asha`] } });
  await host.press({ type: 'pickUnits', units: units(host) });
  await host.press({ type: 'setSeries', on: true, name: `${MARK} Series` });
  server.session['options'].store!.recordTest({ id: 't-1', test: 1, set: 'tests/night-1', date: '2026-12-12', series: `${MARK} Series`, units: [{ entry: 'e-1', name: MARK, players: [`${MARK} Asha`], runs: 9, thalas: 1 }], outcome: { kind: 'win', winner: MARK, margin: 0 } });
  const key = (await host.send({ type: 'openGuest', name: 'Rohan' })).find((m) => m.type === 'guestKey')?.key as string;
  expect(key).toMatch(/^[A-Za-z0-9_-]{24}$/);
  return { host, key, guest: await Page.open(key) };
}

describe('a guest host', () => {
  it('starts from nothing: no sets but the sample, no teams, no past Tests, nothing to undo, and the host is told', async () => {
    const { host, guest } = await handedOver();
    const { store, units: picked, series, undoLabel, guest: told } = guest.view;
    expect(store.sets.map((s: any) => s.id)).toEqual(['sample/test-sample']);
    expect([store.roster.entries, store.roster.players, store.played, store.past, store.seriesNames, picked]).toEqual([[], [], [], [], [], []]);
    expect(series).toEqual({ on: false, name: null });
    expect(undoLabel).toBeNull();
    expect(told).toMatchObject({ you: true });
    expect(host.view.guest).toMatchObject({ you: false, can: true });
    expect(refusal(await guest.send({ type: 'undo', seq: guest.view.seq }))).toBe('nothing to undo');
    expect(guest.seen()).not.toContain(MARK);
    // The host's log is kept, not lost.
    expect(readdirSync(join(dir, 'backups')).some((f) => f.endsWith('-setup-discarded.jsonl'))).toBe(true);
  });

  it('can\'t reach anything of the host\'s by asking for it', async () => {
    const { guest, key } = await handedOver();
    const set = 'tests/night-1';
    for (const message of [
      { type: 'previewSet', setId: set },
      { type: 'editSet', setId: set, part: THEME, text: 'x', smallPrint: 'x' },
      { type: 'removeSet', setId: set },
      { type: 'command', command: { type: 'loadSet', setId: set, seq: guest.view.seq } },
      { type: 'command', command: { type: 'setSeries', on: true, name: `${MARK} Series`, seq: guest.view.seq } },
      { type: 'pastTest', id: 't-1' },
      { type: 'setTestSeries', id: 't-1', name: null },
      { type: 'openGuest', name: 'Rohan' },
      { type: 'closeGuest' },
      { type: 'relinkGuest' },
      { type: 'roster', edit: { op: 'removeEntry', id: server.session['options'].store!.roster.entries[0]!.id } },
      { type: 'nonsense' },
    ]) {
      expect(refusal(await guest.send(message)), JSON.stringify(message)).toBeTruthy();
    }
    expect(guest.seen()).not.toContain(`${MARK} `);
    expect((await fetch(`${server.url}/api/backup`, { method: 'POST', headers: { 'x-qui7-admin-key': key } })).status).toBe(401);
    expect(JSON.parse(readFileSync(join(dir, 'tests', 'night-1.json'), 'utf8'))).toEqual(marked(MARK));
  });

  it('runs a night on his own set and teams, with a name the host uses too, and neither touches the other\'s', async () => {
    const { host, guest, key } = await handedOver();
    const { body } = await upload(key, 'night-1', marked('GUESTS'));
    expect(body).toMatchObject({ ok: true, id: expect.stringMatching(/^tests\/guest-[0-9a-f]{8}-night-1$/) });
    expect(JSON.parse(readFileSync(join(dir, 'tests', 'night-1.json'), 'utf8')), 'the host\'s set of that name').toEqual(marked(MARK));
    await guest.send({ type: 'roster', edit: { op: 'saveEntry', name: MARK, players: [`${MARK.toLowerCase()} asha`] } });
    await guest.until(() => guest.view.store.roster.entries.length === 1);
    await guest.press({ type: 'loadSet', setId: body.id });
    await guest.press({ type: 'pickUnits', units: units(guest) });
    await guest.press({ type: 'setOrder' });
    expect(guest.view).toMatchObject({ scene: 'order', setId: body.id });
    // The host's own player keeps their spelling: the guest's is another player.
    expect(host.view.store.roster.players.map((p: any) => p.name).sort()).toEqual([`${MARK} Asha`, `${MARK.toLowerCase()} asha`].sort());
    expect(host.view.store.roster.entries).toHaveLength(2);
    // Preview and edit work on his own.
    await guest.send({ type: 'newTest', seq: guest.view.seq });
    expect((await guest.send({ type: 'previewSet', setId: body.id })).find((m) => m.type === 'setPreview')).toMatchObject({ editable: true });
  });

  it('ends at once when the host takes it back: his pages close, his key stops, and a new guest finds nothing of his', async () => {
    const { host, guest, key } = await handedOver();
    const { body } = await upload(key, 'mine', marked('GUESTS'));
    await guest.press({ type: 'loadSet', setId: body.id });
    await host.send({ type: 'closeGuest' });
    await guest.until(() => guest.code !== null);
    expect(guest.code).toBe(4401);
    expect((await Page.open(key)).code).toBe(4401);
    expect((await upload(key, 'mine', marked('GUESTS'))).status).toBe(401);
    expect(host.view).toMatchObject({ setId: null, units: [], guest: { until: null } });
    const next = (await host.send({ type: 'openGuest', name: 'Rohan' })).find((m) => m.type === 'guestKey').key;
    const second = await Page.open(next);
    expect(second.view.store.sets.map((s: any) => s.id)).toEqual(['sample/test-sample']);
    expect(second.seen()).not.toMatch(/GUESTS|HOSTONLY/);
  });

  it('a night he hosts is kept in the host\'s Past Tests under his name; the guest sees only the one he just closed', async () => {
    const { host, guest, key } = await handedOver();
    const { body } = await upload(key, 'mine', marked('GUESTS'));
    await guest.send({ type: 'roster', edit: { op: 'saveEntry', name: '', players: ['Ed'] } });
    await guest.press({ type: 'loadSet', setId: body.id });
    await guest.press({ type: 'pickUnits', units: units(guest) });
    // To the end, through the server's own session: each step's animation is waited out by moving its clock.
    const { session } = server;
    let ahead = 0;
    Object.assign(session, { now: () => Date.now() + ahead });
    for (let n = 0; n < 200 && session.state.scene !== 'closed'; n += 1) {
      ahead += 60_000;
      const { seq } = session.state;
      const next = nextAction(session.state)!;
      const did =
        next.command === 'lockAnswer' ? { type: 'timeOut', unit: next.unit }
        : next.command === 'pickPowerplay' ? { type: 'pickPowerplay', over: 5 }
        : { type: next.command };
      expect(session.command({ ...did, seq }, 'admin'), next.command).toEqual({ ok: true });
    }
    await guest.until(() => guest.view.scene === 'closed');
    expect(guest.view.store.past).toHaveLength(1);
    const [mine] = guest.view.store.past;
    expect((await guest.send({ type: 'pastTest', id: mine.id })).some((m) => m.type === 'pastTest')).toBe(true);
    await guest.send({ type: 'newTest', seq: guest.view.seq });
    expect(guest.view.store.past, 'no Past Tests while setting up').toEqual([]);
    expect(refusal(await guest.send({ type: 'pastTest', id: mine.id }))).toBeTruthy();
    expect(guest.seen()).not.toContain(MARK);

    const labels = () => Object.fromEntries(host.view.store.past.map((t: any) => [t.id, t.guestHost ?? null]));
    expect(labels()).toEqual({ [mine.id]: 'Rohan', 't-1': null });
    await host.send({ type: 'closeGuest' });
    expect(labels(), 'kept after he has gone').toEqual({ [mine.id]: 'Rohan', 't-1': null });
    // The history's own records are as they were: an older server still reads them.
    expect(await host.send({ type: 'setTestSeries', id: mine.id, name: 'Guests' })).not.toContainEqual(expect.objectContaining({ type: 'rejected' }));
    const file = JSON.parse(readFileSync(join(dir, 'store', 'qui7.json'), 'utf8'));
    expect(HistorySchema.safeParse({ tests: file.tests }).success).toBe(true);
  });

  it('a lost link is replaced: the old one stops and its pages close, and the guest finds everything where it was', async () => {
    const { host, guest, key } = await handedOver();
    const { body } = await upload(key, 'mine', marked('GUESTS'));
    await guest.send({ type: 'roster', edit: { op: 'saveEntry', name: '', players: ['Ed'] } });
    await guest.press({ type: 'loadSet', setId: body.id });
    await guest.press({ type: 'pickUnits', units: units(guest) });
    await guest.press({ type: 'setOrder' });
    const { until, link } = host.view.guest;
    const made = await host.send({ type: 'relinkGuest' });
    const fresh = made.find((m) => m.type === 'guestKey')?.key as string;
    expect(fresh).toMatch(/^[A-Za-z0-9_-]{24}$/);
    expect(fresh).not.toBe(key);
    await guest.until(() => guest.code !== null);
    expect(guest.code).toBe(4401);
    expect((await Page.open(key)).code).toBe(4401);
    expect((await upload(key, 'mine', marked('GUESTS'))).status).toBe(401);
    expect(host.view.guest).toMatchObject({ name: 'Rohan', until, here: false });
    expect(host.view.guest.link, 'a page holding the old link can tell').not.toBe(link);
    const back = await Page.open(fresh);
    expect(back.view).toMatchObject({ scene: 'order', setId: body.id, guest: { you: true } });
    expect(back.view.store.roster.players.map((p: any) => p.name)).toEqual(['Ed']);
    await back.send({ type: 'newTest', seq: back.view.seq });
    expect(back.view.store.sets.map((s: any) => s.id)).toContain(body.id);
    expect(back.seen()).not.toContain(MARK);
    expect(readFileSync(join(dir, 'store', 'qui7.json'), 'utf8')).not.toContain(fresh);
    await host.send({ type: 'closeGuest' });
    expect(refusal(await host.send({ type: 'relinkGuest' }))).toBe('no guest is hosting');
  });

  it('the host is told whether the guest has admin open', async () => {
    const { host, guest, key } = await handedOver();
    await host.until(() => host.view.guest.here);
    const second = await Page.open(key);
    guest.ws.close();
    await guest.until(() => guest.code !== null);
    await host.send({ type: 'ping' });
    expect(host.view.guest.here, 'another of his pages is open').toBe(true);
    second.ws.close();
    await host.until(() => !host.view.guest.here);
    expect(host.view.guest.name).toBe('Rohan');
  });

  it('leaves a Test under way to the host when taken back', async () => {
    const { host, guest } = await handedOver();
    await guest.send({ type: 'roster', edit: { op: 'saveEntry', name: '', players: ['Ed'] } });
    await guest.press({ type: 'loadSet', setId: 'sample/test-sample' });
    await guest.press({ type: 'pickUnits', units: units(guest) });
    await guest.press({ type: 'setOrder' });
    await host.send({ type: 'closeGuest' });
    expect(host.view).toMatchObject({ scene: 'order', setId: 'sample/test-sample' });
    // It was begun by the guest, so his name stays on it, whoever closes it.
    const store = server.session['options'].store!;
    const id = server.session['testId']()!;
    expect(store.hostOf(id)).toBe('Rohan');
    await host.send({ type: 'newTest', seq: host.view.seq });
    await host.press({ type: 'loadSet', setId: 'sample/test-sample' });
    await host.press({ type: 'pickUnits', units: units(host) });
    await host.press({ type: 'setOrder' });
    expect(store.hostOf(server.session['testId']()!), 'the host\'s own next Test').toBeUndefined();
  });

  it('is handed over only between Tests, one at a time, by the host, on a server with a key', async () => {
    const host = await Page.open(KEY);
    await host.press({ type: 'loadSet', setId: 'sample/test-sample' });
    expect(refusal(await host.send({ type: 'openGuest', name: 'Rohan' }))).toBe('finish or discard this Test first');
    expect(host.view.setId).toBe('sample/test-sample');
    await host.send({ type: 'newTest', seq: host.view.seq });
    expect(refusal(await host.send({ type: 'openGuest', name: '  ' }))).toMatch(/name/);
    await host.send({ type: 'openGuest', name: 'Rohan' });
    expect(refusal(await host.send({ type: 'openGuest', name: 'Rohan' }))).toMatch(/already/);
    const game = await Page.open('', 'game');
    expect(refusal(await game.send({ type: 'openGuest', name: 'Rohan' }))).toBeTruthy();
    expect(refusal(await game.send({ type: 'closeGuest' }))).toBeTruthy();
    expect(refusal(await game.send({ type: 'relinkGuest' }))).toBeTruthy();

    const keyless = await startServer({ port: 0, dataDir: join(dir, 'keyless'), staticRoot: resolve('src') });
    const was = server;
    server = keyless;
    const local = await Page.open('');
    expect(local.view.guest.can).toBe(false);
    expect(refusal(await local.send({ type: 'openGuest', name: 'Rohan' }))).toMatch(/admin key/);
    server = was;
    await keyless.close();
  });

  it('keeps only the key\'s hash, lives through a restart, and ends by itself after its days', async () => {
    const { key } = await handedOver();
    const file = join(dir, 'store', 'qui7.json');
    expect(readFileSync(file, 'utf8')).not.toContain(key);
    await server.close();
    server = await startServer({ port: 0, dataDir: dir, adminKey: KEY, staticRoot: resolve('src') });
    expect((await Page.open(key)).view.guest.you).toBe(true);
    const store = server.session['options'].store!;
    const pass = store.guest(Date.now())!;
    expect(pass.until - Date.now()).toBeGreaterThan((GUEST_DAYS - 0.01) * 86_400_000);
    const open = await Page.open(key);
    store.setGuest({ ...pass, until: Date.now() - 1 });
    expect(await open.send({ type: 'setSound', on: false })).toEqual([]);
    expect(open.code).toBe(4401);
    expect(server.session.soundOn(), 'his last press did nothing').toBe(true);
    expect((await Page.open(key)).code).toBe(4401);
    expect(existsSync(file)).toBe(true);
  });
});
