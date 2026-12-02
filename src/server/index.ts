/**
 * Starts the local server: npm run serve.
 * Host, port and folders are set here in one place (Phase 11 may read them
 * from the environment). Prints only the page addresses, never game data.
 */
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHttp } from './http';
import { Session } from './session';
import { SetLibrary } from './sets';

export interface ServerOptions {
  /** Loopback only by default, so nothing outside this laptop can connect. */
  host?: string;
  /** 0 picks a free port. */
  port?: number;
  /** Private data: question sets in tests/, the event log in runs/. */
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

export async function startServer(options: ServerOptions = {}): Promise<RunningServer> {
  const host = options.host ?? DEFAULTS.host;
  const dataDir = options.dataDir ?? DEFAULTS.dataDir;
  const setDirs = options.setDirs ?? [join(dataDir, 'tests'), resolve('data/sample')];
  const session = new Session({ logPath: join(dataDir, 'runs', 'current.jsonl'), sets: new SetLibrary(setDirs) });
  const { server, dropSockets } = createHttp({
    session,
    staticRoot: options.staticRoot ?? DEFAULTS.staticRoot,
    extraOrigins: options.extraOrigins,
  });

  await new Promise<void>((ok, fail) => {
    server.once('error', fail);
    server.listen(options.port ?? DEFAULTS.port, host, () => ok());
  });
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
        dropSockets();
        server.closeAllConnections();
        server.close(() => ok());
      }),
  };
}

// Run directly: start with the defaults and print where the pages are.
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  startServer().then(
    (s) => {
      console.log(`QUI7 is running on this laptop only.`);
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
