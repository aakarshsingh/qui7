/**
 * Starts the local server: npm run serve (or npm run serve:dev, which also
 * lets the pages from Vite's dev server connect).
 * Host, port and folders are set here in one place (Phase 11 may read them
 * from the environment). Prints only the page addresses, never game data.
 */
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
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
}

export interface RunningServer {
  host: string;
  port: number;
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
  const setDirs = options.setDirs ?? [join(dataDir, 'tests'), resolve('data/sample')];
  const store = new Store(join(dataDir, 'store'));
  const session = new Session({ logPath: join(dataDir, 'runs', 'current.jsonl'), sets: new SetLibrary(setDirs), store });
  const { server, dropSockets } = createHttp({
    session,
    staticRoot: options.staticRoot ?? DEFAULTS.staticRoot,
    extraOrigins: options.extraOrigins,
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
  const url = `http://${host}:${port}`;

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

// Run directly: start with the defaults and print where the pages are.
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const dev = process.argv.includes('--dev');
  startServer({ extraOrigins: dev ? DEV_ORIGINS : [] }).then(
    (s) => {
      console.log(`QUI7 is running on this laptop only.`);
      if (dev) console.log('  With `npm run dev`, open the pages from Vite instead (http://127.0.0.1:5173/admin/).');
      console.log(`  Admin: ${s.url}/admin   (keep this window private)`);
      console.log(`  Game:  ${s.url}/game    (share this window)`);
      console.log(`  Rules: ${s.url}/rules`);
    },
    (err: unknown) => {
      console.error(`Could not start: ${err instanceof Error ? err.message : String(err)}`);
      process.exit(1);
    },
  );
}
