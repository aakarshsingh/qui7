/**
 * Where the server runs, in one place. Three modes:
 * - `local` (the default): this laptop only, on 127.0.0.1; admin needs no key.
 * - `lan` (`--lan`): every network interface, so a phone in the room can
 *   join; a fresh admin key each start, printed with its pairing link
 *   (`QUI7_ADMIN_KEY`, when set, is kept instead: the run wrapper's restarts).
 * - `hosted` (`QUI7_MODE=hosted`, e.g. Railway): every interface, with
 *   `PORT`, `QUI7_DATA_DIR` and `QUI7_ADMIN_KEY` from the environment. It
 *   won't start without a key of at least 16 characters.
 * Errors here never print the key.
 */
import { resolve } from 'node:path';
import { newAdminKey } from './access';

export type Mode = 'local' | 'lan' | 'hosted';

export interface Config {
  mode: Mode;
  host: string;
  port: number;
  dataDir: string;
  /** Needed on every admin socket when set; null on the laptop alone. */
  adminKey: string | null;
}

export const LOCAL_HOST = '127.0.0.1';
export const ALL_INTERFACES = '0.0.0.0';
export const DEFAULT_PORT = 7777;
export const MIN_KEY_LENGTH = 16;

type Env = Record<string, string | undefined>;

function modeOf(argv: readonly string[], env: Env): Mode {
  const named = env.QUI7_MODE?.trim();
  if (named) {
    if (named !== 'local' && named !== 'lan' && named !== 'hosted') {
      throw new Error(`QUI7_MODE must be local, lan or hosted (got "${named}").`);
    }
    return named;
  }
  return argv.includes('--lan') ? 'lan' : 'local';
}

function portOf(value: string | undefined): number {
  if (value === undefined || value.trim() === '') return DEFAULT_PORT;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65_535) throw new Error(`PORT must be a port number (got "${value}").`);
  return port;
}

/** Reads the mode and its settings from the command line and the environment. */
export function loadConfig(argv: readonly string[] = process.argv.slice(2), env: Env = process.env): Config {
  const mode = modeOf(argv, env);
  if (mode === 'local') {
    return { mode, host: LOCAL_HOST, port: DEFAULT_PORT, dataDir: resolve('data'), adminKey: null };
  }
  if (mode === 'lan') {
    // A key handed in is kept: `scripts/run.ts` restarts a crashed server with the same one.
    const kept = env.QUI7_ADMIN_KEY?.trim();
    if (kept && kept.length < MIN_KEY_LENGTH) throw new Error(`QUI7_ADMIN_KEY must be at least ${MIN_KEY_LENGTH} characters.`);
    return { mode, host: ALL_INTERFACES, port: DEFAULT_PORT, dataDir: resolve('data'), adminKey: kept || newAdminKey() };
  }
  const key = env.QUI7_ADMIN_KEY?.trim() ?? '';
  if (!key) throw new Error('Hosted mode needs QUI7_ADMIN_KEY set.');
  if (key.length < MIN_KEY_LENGTH) throw new Error(`QUI7_ADMIN_KEY must be at least ${MIN_KEY_LENGTH} characters.`);
  return {
    mode,
    host: ALL_INTERFACES,
    port: portOf(env.PORT),
    dataDir: resolve(env.QUI7_DATA_DIR?.trim() || 'data'),
    adminKey: key,
  };
}
