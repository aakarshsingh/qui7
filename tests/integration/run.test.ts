/**
 * Phase 13B: `npm run show` / `show:lan` run the server under `scripts/run.ts`,
 * which restarts a crashed server a few times, never in an endless loop, and
 * not when the host stopped it.
 */
import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { supervise, type Child } from '../../scripts/run';

class FakeChild extends EventEmitter implements Child {
  killed = false;
  kill() {
    this.killed = true;
    this.emit('exit', null, 'SIGTERM');
    return true;
  }
  crash(code = 1) {
    this.emit('exit', code, null);
  }
}

/** A supervisor with fake children and a clock the test moves by hand. */
function harness(options: { maxRestarts?: number; windowMs?: number } = {}) {
  const children: FakeChild[] = [];
  const timers: { at: number; fn: () => void }[] = [];
  const lines: string[] = [];
  let now = 0;
  const run = supervise({
    start: () => {
      const c = new FakeChild();
      children.push(c);
      return c;
    },
    delayMs: 1_000,
    now: () => now,
    wait: (ms, fn) => timers.push({ at: now + ms, fn }),
    log: (line) => lines.push(line),
    ...options,
  });
  const advance = (ms: number) => {
    now += ms;
    for (const t of timers.splice(0).filter((x) => x.at <= now)) t.fn();
  };
  return { run, children, lines, advance };
}

describe('the run wrapper', () => {
  it('restarts a crashed server up to 3 times, then stops and says so', async () => {
    const h = harness();
    for (let i = 0; i < 3; i++) {
      h.children.at(-1)!.crash();
      h.advance(1_000);
    }
    expect(h.children).toHaveLength(4);
    h.children.at(-1)!.crash();
    h.advance(1_000);
    expect(h.children).toHaveLength(4);
    expect(await h.run.done).toBe('gave up');
    expect(h.lines.at(-1)).toMatch(/crashed 4 times|gave up|stopped/i);
  });

  it('counts only crashes within the window', async () => {
    const h = harness({ windowMs: 60_000 });
    for (let i = 0; i < 5; i++) {
      h.children.at(-1)!.crash();
      h.advance(61_000);
    }
    expect(h.children).toHaveLength(6);
  });

  it('does not restart when the host stops it, even if the server exits first', async () => {
    const h = harness();
    // Ctrl+C reaches the server and the wrapper together; the server may exit first.
    h.children[0]!.crash(130);
    h.run.stop();
    h.advance(1_000);
    expect(h.children).toHaveLength(1);
    expect(await h.run.done).toBe('stopped');
  });

  it('stops a running server when asked', async () => {
    const h = harness();
    h.run.stop();
    expect(h.children[0]!.killed).toBe(true);
    expect(await h.run.done).toBe('stopped');
  });

  it('ends quietly when the server exits cleanly', async () => {
    const h = harness();
    h.children[0]!.crash(0);
    expect(await h.run.done).toBe('ended');
    expect(h.children).toHaveLength(1);
  });
});
