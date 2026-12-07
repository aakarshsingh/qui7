/**
 * Replaces a file in one go: a temp file beside it, then a rename, so a crash
 * never leaves half a file. Windows refuses the rename while another program,
 * such as antivirus, has either file open; that passes in a moment, so it is
 * tried again for up to RETRY_MS.
 */
import { renameSync, writeFileSync } from 'node:fs';

export const RETRY_MS = 1_000;
const WAIT_MS = 20;
const HELD = new Set(['EPERM', 'EACCES', 'EBUSY']);

/** Waits in place: the callers are synchronous, and nothing may run between an event and its file. */
const pause = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

export function replaceFile(path: string, text: string, rename: (from: string, to: string) => void = renameSync): void {
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, text);
  const until = performance.now() + RETRY_MS;
  for (;;) {
    try {
      return rename(temp, path);
    } catch (err) {
      if (!HELD.has((err as NodeJS.ErrnoException).code ?? '') || performance.now() >= until) throw err;
      pause(WAIT_MS);
    }
  }
}
