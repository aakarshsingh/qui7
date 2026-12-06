/**
 * npm run show / show:lan: runs the server and brings it back if it crashes,
 * a few times only, never in an endless loop.
 *
 *   tsx scripts/run.ts          this laptop only
 *   tsx scripts/run.ts --lan    LAN mode
 *
 * In LAN mode the wrapper makes the admin key once and hands the same key to
 * every restart (`QUI7_ADMIN_KEY`), so a phone paired before a crash stays
 * paired. A restart the host makes by hand (Ctrl+C, then run again) still
 * makes a new key. Restarts don't print the pairing link and QR code again;
 * the key and addresses haven't changed. Hosted servers don't use this:
 * Railway restarts them itself.
 */
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { newAdminKey } from '../src/server/access';

/** The few things the wrapper needs from a server process. */
export interface Child {
  on(event: 'exit', listener: (code: number | null, signal: NodeJS.Signals | null) => void): unknown;
  kill(): boolean;
}

export interface SuperviseOptions {
  /** Starts the server; `restart` is 0 for the first start, then 1, 2… */
  start: (restart: number) => Child;
  /** Most restarts within `windowMs` before giving up. */
  maxRestarts?: number;
  windowMs?: number;
  /** The pause before a restart; a Ctrl+C that lands in it stops everything. */
  delayMs?: number;
  now?: () => number;
  wait?: (ms: number, fn: () => void) => void;
  log?: (line: string) => void;
}

export type Ending = 'stopped' | 'ended' | 'gave up';

export const MAX_RESTARTS = 3;
export const RESTART_WINDOW_MS = 5 * 60_000;
export const RESTART_DELAY_MS = 1_000;

export function supervise({
  start,
  maxRestarts = MAX_RESTARTS,
  windowMs = RESTART_WINDOW_MS,
  delayMs = RESTART_DELAY_MS,
  now = Date.now,
  wait = (ms, fn) => void setTimeout(fn, ms),
  log = (line) => console.log(line),
}: SuperviseOptions): { stop: () => void; done: Promise<Ending> } {
  let stopping = false;
  let current: Child | null = null;
  let finish!: (ending: Ending) => void;
  const done = new Promise<Ending>((resolve) => (finish = resolve));
  const restarts: number[] = [];

  const run = (n: number) => {
    const child = start(n);
    current = child;
    child.on('exit', (code) => {
      current = null;
      if (stopping) return finish('stopped');
      if (code === 0) return finish('ended');
      wait(delayMs, () => {
        if (stopping) return finish('stopped');
        const t = now();
        while (restarts.length && t - restarts[0]! > windowMs) restarts.shift();
        if (restarts.length >= maxRestarts) {
          log(`The server crashed ${restarts.length + 1} times in a few minutes, so it was not restarted again. Start it with npm run show (or show:lan): that makes a new key.`);
          return finish('gave up');
        }
        restarts.push(t);
        log(`The server stopped unexpectedly (exit ${code ?? 'signal'}). Restarting it (${restarts.length} of ${maxRestarts}): same key, same addresses.`);
        run(n + 1);
      });
    });
  };

  run(0);
  return {
    stop() {
      if (stopping) return;
      stopping = true;
      if (current) current.kill();
    },
    done,
  };
}

// Run directly: start the server in the mode asked for, and look after it.
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const lan = args.includes('--lan');
  const env = { ...process.env };
  if (lan && !env.QUI7_ADMIN_KEY?.trim()) env.QUI7_ADMIN_KEY = newAdminKey();
  const supervisor = supervise({
    start: (restart) =>
      spawn(process.execPath, ['--import', 'tsx', 'src/server/index.ts', ...args], {
        env,
        // A restart keeps quiet on stdout: the pairing link and QR code above still hold.
        stdio: restart === 0 ? 'inherit' : ['inherit', 'ignore', 'inherit'],
      }),
  });
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => supervisor.stop());
  supervisor.done.then((ending) => process.exit(ending === 'gave up' ? 1 : 0));
}
