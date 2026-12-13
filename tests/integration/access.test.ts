/**
 * Phase 10: the server's three modes and the admin key. Local stays on the
 * laptop with no key; LAN and hosted listen on every interface and refuse
 * an admin socket without the key (close 4401, nothing sent). The game
 * socket and /rules never need a key. Every view message carries the
 * server's time.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { keyMatches, lanAddresses, newAdminKey, pairingLink } from '../../src/server/access';
import { loadConfig, type Config } from '../../src/server/config';
import { startServer, type RunningServer } from '../../src/server/index';

const SAMPLE_DIR = resolve('data/sample');

let dir: string;
const running: RunningServer[] = [];
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'qui7-access-'));
});
afterEach(async () => {
  for (const s of running.splice(0)) await s.close();
  rmSync(dir, { recursive: true, force: true });
});

async function start(config: Config, port = 0): Promise<RunningServer> {
  const server = await startServer({
    host: config.host,
    port,
    dataDir: config.dataDir,
    adminKey: config.adminKey,
    setDirs: [SAMPLE_DIR],
    staticRoot: resolve('src'),
  });
  running.push(server);
  return server;
}

interface Outcome {
  messages: any[];
  /** Close code, or null if the socket stayed open. */
  code: number | null;
  /** The HTTP status if the upgrade itself was refused. */
  status: number | null;
}

/** Longest wait for an answer; a busy machine can take far longer than a quiet one. */
const PATIENCE_MS = 4_000;
/** After the first message, time for a close that would follow it. */
const SETTLE_MS = 50;

/** Opens a socket and reports what came back: a refusal, a close, or the first message and what follows at once. */
function probe(url: string, headers: Record<string, string> = {}): Promise<Outcome> {
  return new Promise((done) => {
    const out: Outcome = { messages: [], code: null, status: null };
    const ws = new WebSocket(url, { headers });
    const finish = () => {
      clearTimeout(timer);
      ws.removeAllListeners();
      ws.on('error', () => {});
      ws.terminate();
      done(out);
    };
    let timer = setTimeout(finish, PATIENCE_MS);
    ws.on('message', (data) => {
      out.messages.push(JSON.parse(String(data)));
      if (out.messages.length > 1) return;
      clearTimeout(timer);
      timer = setTimeout(finish, SETTLE_MS);
    });
    ws.on('close', (code) => {
      out.code = code;
      finish();
    });
    ws.on('unexpected-response', (_req, res) => {
      out.status = res.statusCode ?? null;
      finish();
    });
    ws.on('error', () => {});
  });
}

const wsUrl = (server: RunningServer, role: string, key?: string) =>
  `${server.url.replace('http', 'ws')}/ws?role=${role}${key === undefined ? '' : `&key=${encodeURIComponent(key)}`}`;

const freePort = () =>
  new Promise<number>((ok) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => {
      const port = (s.address() as { port: number }).port;
      s.close(() => ok(port));
    });
  });

describe('config', () => {
  it('local is the default: 127.0.0.1, port 7777, no key', () => {
    const c = loadConfig([], {});
    expect(c).toMatchObject({ mode: 'local', host: '127.0.0.1', port: 7777, adminKey: null });
    expect(c.dataDir).toBe(resolve('data'));
  });

  it('LAN mode listens on every interface with a fresh key each start', () => {
    const a = loadConfig(['--lan'], {});
    const b = loadConfig(['--lan'], {});
    expect(a).toMatchObject({ mode: 'lan', host: '0.0.0.0', port: 7777 });
    expect(a.adminKey).toMatch(/^[A-Za-z0-9_-]{24}$/);
    expect(b.adminKey).not.toBe(a.adminKey);
  });

  it('LAN mode keeps a key it is handed (an automatic restart), but never a short one', () => {
    const key = 'kept-across-a-restart-123';
    expect(loadConfig(['--lan'], { QUI7_ADMIN_KEY: key }).adminKey).toBe(key);
    expect(loadConfig(['--lan'], { QUI7_ADMIN_KEY: '  ' }).adminKey).toHaveLength(24);
    expect(() => loadConfig(['--lan'], { QUI7_ADMIN_KEY: 'short' })).toThrow(/QUI7_ADMIN_KEY/);
  });

  it('hosted refuses to start without QUI7_ADMIN_KEY, or with a short one, and never echoes it', () => {
    expect(() => loadConfig([], { QUI7_MODE: 'hosted' })).toThrow(/QUI7_ADMIN_KEY/);
    expect(() => loadConfig([], { QUI7_MODE: 'hosted', QUI7_ADMIN_KEY: '   ' })).toThrow(/QUI7_ADMIN_KEY/);
    let message = '';
    try {
      loadConfig([], { QUI7_MODE: 'hosted', QUI7_ADMIN_KEY: 'short-key-123' });
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toMatch(/at least 16/);
    expect(message).not.toContain('short-key-123');
    expect(() => loadConfig([], { QUI7_MODE: 'elsewhere' })).toThrow(/QUI7_MODE/);
  });

  it('hosted honours PORT, QUI7_DATA_DIR and QUI7_ADMIN_KEY', () => {
    const c = loadConfig([], { QUI7_MODE: 'hosted', PORT: '8123', QUI7_DATA_DIR: dir, QUI7_ADMIN_KEY: 'a-long-enough-key-1234' });
    expect(c).toEqual({ mode: 'hosted', host: '0.0.0.0', port: 8123, dataDir: resolve(dir), adminKey: 'a-long-enough-key-1234' });
    expect(() => loadConfig([], { QUI7_MODE: 'hosted', PORT: 'eighty', QUI7_ADMIN_KEY: 'a-long-enough-key-1234' })).toThrow(/PORT/);
  });
});

describe('access helpers', () => {
  it('matches only the exact key', () => {
    const key = newAdminKey();
    expect(keyMatches(key, key)).toBe(true);
    expect(keyMatches(key, `${key}x`)).toBe(false);
    expect(keyMatches(key, '')).toBe(false);
    expect(keyMatches(key, null)).toBe(false);
  });

  it('builds the pairing link with the key in the fragment', () => {
    expect(pairingLink('192.168.1.5', 7777, 'abc_DEF-1')).toBe('http://192.168.1.5:7777/admin/#key=abc_DEF-1');
  });
});

describe('local mode', () => {
  it('binds 127.0.0.1 and admin needs no key', async () => {
    const server = await start({ ...loadConfig([], {}), dataDir: dir });
    expect(server.host).toBe('127.0.0.1');
    const admin = await probe(wsUrl(server, 'admin'));
    expect(admin.code).toBeNull();
    expect(admin.messages[0]).toMatchObject({ type: 'view', role: 'admin' });
  });
});

describe('LAN mode', () => {
  let server: RunningServer;
  let key: string;
  beforeEach(async () => {
    const config = { ...loadConfig(['--lan'], {}), dataDir: dir };
    key = config.adminKey!;
    server = await start(config);
  });

  it('binds every interface and is reachable on the LAN address', async () => {
    expect(server.host).toBe('0.0.0.0');
    const lan = lanAddresses()[0];
    if (!lan) return; // no network address on this machine to try
    const res = await fetch(`http://${lan}:${server.port}/rules`);
    expect(res.status).toBe(200);
  });

  it('refuses an admin socket with no key or a wrong one: 4401 and no view', async () => {
    for (const given of [undefined, '', 'wrong', `${key}x`]) {
      const out = await probe(wsUrl(server, 'admin', given));
      expect(out.code).toBe(4401);
      expect(out.messages).toEqual([]);
    }
  });

  it('accepts the right key', async () => {
    const out = await probe(wsUrl(server, 'admin', key));
    expect(out.code).toBeNull();
    expect(out.messages[0]).toMatchObject({ type: 'view', role: 'admin' });
  });

  it('the game socket and /rules need no key', async () => {
    const game = await probe(wsUrl(server, 'game'));
    expect(game.code).toBeNull();
    expect(game.messages[0]).toMatchObject({ type: 'view', role: 'game' });
    expect((await fetch(`${server.url}/rules`)).status).toBe(200);
  });

  it('accepts an origin on its own LAN address and refuses another site', async () => {
    const lan = lanAddresses()[0];
    const host = lan ? `${lan}:${server.port}` : `192.168.77.7:${server.port}`;
    const url = lan ? `ws://${host}/ws?role=game` : wsUrl(server, 'game');
    const own = await probe(url, { host, origin: `http://${host}` });
    expect(own.status).toBeNull();
    expect(own.messages[0]).toMatchObject({ type: 'view' });
    const foreign = await probe(url, { host, origin: 'http://evil.example' });
    expect(foreign.status).toBe(403);
    expect(foreign.messages).toEqual([]);
  });

  it('every view message carries the server time', async () => {
    const before = Date.now();
    const admin = await probe(wsUrl(server, 'admin', key));
    const game = await probe(wsUrl(server, 'game'));
    for (const m of [...admin.messages, ...game.messages].filter((x) => x.type === 'view')) {
      expect(m.now).toBeGreaterThanOrEqual(before);
      expect(m.now).toBeLessThanOrEqual(Date.now());
    }
    expect(admin.messages.length + game.messages.length).toBeGreaterThan(0);
  });
});

describe('local mode origins', () => {
  it('still refuses another hostname pointed at the laptop', async () => {
    const server = await start({ ...loadConfig([], {}), dataDir: dir });
    const host = `rebind.example:${server.port}`;
    const out = await probe(wsUrl(server, 'admin'), { host, origin: `http://${host}` });
    expect(out.status).toBe(403);
  });
});

describe('hosted mode', () => {
  it('honours PORT and QUI7_DATA_DIR, and needs the key', async () => {
    const port = await freePort();
    const config = loadConfig([], { QUI7_MODE: 'hosted', PORT: String(port), QUI7_DATA_DIR: dir, QUI7_ADMIN_KEY: 'hosted-key-0123456789' });
    const server = await start(config, config.port);
    expect(server.port).toBe(port);
    expect(server.host).toBe('0.0.0.0');
    expect((await probe(wsUrl(server, 'admin'))).code).toBe(4401);
    expect((await probe(wsUrl(server, 'admin', 'hosted-key-0123456789'))).messages[0]).toMatchObject({ type: 'view', role: 'admin' });
    expect((await probe(wsUrl(server, 'game'))).messages[0]).toMatchObject({ type: 'view', role: 'game' });
    // The event log and the store live in QUI7_DATA_DIR.
    const { existsSync } = await import('node:fs');
    expect(existsSync(join(dir, 'store'))).toBe(true);
  });
});
