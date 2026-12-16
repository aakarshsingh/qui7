/**
 * Starts the server: npm run serve (this laptop only), npm run serve:lan (a
 * phone in the room can join, with a new admin key each start), or hosted
 * with QUI7_MODE=hosted (src/server/config.ts). npm run serve:dev also lets
 * the pages from Vite's dev server connect.
 * Prints the page addresses, and in LAN mode the admin pairing link with its
 * key and QR code; never game data.
 */
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { lanAddresses, pairingLink, terminalQr } from './access';
import { ALL_INTERFACES, loadConfig, type Config } from './config';
import { createHttp } from './http';
import { Session } from './session';
import { SetLibrary } from './sets';
import { Store } from './store';

export interface ServerOptions {
  /** Loopback only by default, so nothing outside this laptop can connect. */
  host?: string;
  /** 0 picks a free port. */
  port?: number;
  /** Private data: question sets in tests/, the event log in runs/, the roster and history in store/. */
  dataDir?: string;
  /** Where question sets are listed from. */
  setDirs?: string[];
  /** Built pages. */
  staticRoot?: string;
  extraOrigins?: string[];
  /** Needed on admin sockets when set (LAN mode or hosted); null on the laptop alone. */
  adminKey?: string | null;
}

export interface RunningServer {
  host: string;
  port: number;
  /** Where to reach it from this machine (127.0.0.1 when it listens on every interface). */
  url: string;
  session: Session;
  close: () => Promise<void>;
}

export const DEFAULTS = {
  host: '127.0.0.1',
  port: 7777,
  dataDir: resolve('data'),
  staticRoot: resolve('dist'),
} as const;

/** Vite's dev server picks the first free port from 5173; these may connect under serve:dev. */
export const DEV_ORIGINS = ['127.0.0.1', 'localhost'].flatMap((host) =>
  Array.from({ length: 8 }, (_, i) => `http://${host}:${5173 + i}`),
);

export async function startServer(options: ServerOptions = {}): Promise<RunningServer> {
  const host = options.host ?? DEFAULTS.host;
  const dataDir = options.dataDir ?? DEFAULTS.dataDir;
  const uploadDir = join(dataDir, 'tests');
  const setDirs = options.setDirs ?? [uploadDir, resolve('data/sample')];
  const store = new Store(join(dataDir, 'store'));
  const session = new Session({ logPath: join(dataDir, 'runs', 'current.jsonl'), sets: new SetLibrary(setDirs, { uploadDir }), store });
  const { server, dropSockets } = createHttp({
    session,
    staticRoot: options.staticRoot ?? DEFAULTS.staticRoot,
    extraOrigins: options.extraOrigins,
    adminKey: options.adminKey ?? null,
    uploadDir,
    dataDir,
  });

  try {
    await new Promise<void>((ok, fail) => {
      server.once('error', fail);
      server.listen(options.port ?? DEFAULTS.port, host, () => ok());
    });
  } catch (err) {
    session.close();
    store.close();
    throw err;
  }
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : (options.port ?? DEFAULTS.port);
  const url = `http://${host === ALL_INTERFACES ? DEFAULTS.host : host}:${port}`;

  return {
    host,
    port,
    url,
    session,
    close: () =>
      new Promise<void>((ok) => {
        session.close();
        store.close();
        dropSockets();
        server.closeAllConnections();
        server.close(() => ok());
      }),
  };
}

/** What the terminal says once the server is up. Only LAN mode shows the key, as the host asked. */
async function announce(s: RunningServer, config: Config, dev: boolean): Promise<string[]> {
  if (config.mode === 'hosted') return [`QUI7 is running hosted on port ${s.port}.`];
  const lines: string[] = [];
  if (config.mode === 'local') lines.push('QUI7 is running on this laptop only.');
  else lines.push('QUI7 is running in LAN mode: phones on this network can reach it.');
  if (dev) lines.push('  With `npm run dev`, open the pages from Vite instead (http://127.0.0.1:5173/admin/).');
  if (config.mode === 'local') {
    lines.push(`  Admin: ${s.url}/admin   (keep this window private)`);
  } else {
    const key = config.adminKey!;
    const [first, ...others] = lanAddresses();
    const link = pairingLink(first ?? DEFAULTS.host, s.port, key);
    lines.push(`  Admin: ${link}`);
    for (const address of others) lines.push(`     or: ${pairingLink(address, s.port, key)}`);
    if (!first) lines.push('  No network address found: join the phone and the laptop to the same Wi-Fi or hotspot, then restart.');
    lines.push('  Scan this on the phone to open admin with its key:');
    lines.push(await terminalQr(link));
    lines.push('  This terminal shows the admin key: keep it off the shared screen. A restart makes a new key.');
  }
  lines.push(`  Game:  ${s.url}/game    (share this window)`);
  lines.push(`  Rules: ${s.url}/rules`);
  return lines;
}

/** Longest wait for the session and store to close before exiting anyway. */
export const STOP_GRACE_MS = 3_000;

/**
 * Railway stops the old deployment with SIGTERM whenever a new one goes live.
 * Left to the default, the process dies by the signal (exit 143) and Railway
 * reports the old deployment as crashed. Close the session and store instead,
 * so the event log is flushed, and exit 0. Ctrl+C (SIGINT) does the same.
 */
function closeOnStop(s: RunningServer): void {
  let stopping = false;
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.on(signal, () => {
      if (stopping) return;
      stopping = true;
      console.log(`Stopping (${signal}).`);
      setTimeout(() => process.exit(0), STOP_GRACE_MS).unref();
      s.close().then(
        () => process.exit(0),
        (err: unknown) => {
          console.error(`Could not close cleanly: ${err instanceof Error ? err.message : String(err)}`);
          process.exit(1);
        },
      );
    });
  }
}

// Run directly: start in the mode the command line and environment ask for.
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const dev = process.argv.includes('--dev');
  Promise.resolve()
    .then(async () => {
      const config = loadConfig();
      const s = await startServer({
        host: config.host,
        port: config.port,
        dataDir: config.dataDir,
        adminKey: config.adminKey,
        extraOrigins: dev ? DEV_ORIGINS : [],
      });
      for (const line of await announce(s, config, dev)) console.log(line);
      closeOnStop(s);
    })
    .catch((err: unknown) => {
      console.error(`Could not start: ${err instanceof Error ? err.message : String(err)}`);
      process.exit(1);
    });
}
