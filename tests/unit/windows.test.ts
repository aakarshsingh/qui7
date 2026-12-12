import { describe, expect, it } from 'vitest';
import { GameWindows, GRACE_MS, LONE_MS } from '../../src/server/windows';

function make(kept: string | null = null) {
  let t = 1_000;
  const box = { id: kept };
  const w = new GameWindows<string>({ get: () => box.id, set: (id) => (box.id = id) }, () => t);
  return { w, box, wait: (ms: number) => (t += ms) };
}

describe('the show window', () => {
  it('is the first to connect, and stays so through a reload while others are open', () => {
    const { w } = make();
    expect(w.show()).toBeNull();
    w.add('s1', 'host');
    w.add('s2', 'player');
    expect(w.show()).toBe('s1');
    w.remove('s1');
    w.add('s3', 'player 2');
    expect(w.show(), 'nobody else plays while it is away').toBeNull();
    w.add('s4', 'host');
    expect(w.show()).toBe('s4');
    expect(w.list().map((x) => [x.n, x.show])).toEqual([[1, true], [2, false], [3, false]]);
  });

  it('comes back after a server restart, whoever connects first', () => {
    const { w } = make('host');
    w.add('s1', 'player');
    w.add('s2', 'host');
    expect(w.show()).toBe('s2');
  });

  it('passes on once it has been gone a minute, and after a moment to the only window there is', () => {
    const { w, wait } = make();
    w.add('s1', 'host');
    w.remove('s1');
    w.add('s2', 'host again');
    expect([w.show(), w.waitMs()], 'the first may only be reloading').toEqual([null, LONE_MS]);
    wait(LONE_MS);
    expect([w.show(), w.waitMs()], 'alone').toEqual(['s2', null]);
    w.add('s3', 'player');
    expect([w.show(), w.waitMs()]).toEqual([null, GRACE_MS - LONE_MS]);
    wait(GRACE_MS);
    expect(w.show()).toBe('s2');
    w.add('s4', 'host');
    expect(w.show(), 'settled now').toBe('s2');
  });

  it('is admin\'s to choose, and only its sound counts', () => {
    const { w } = make();
    w.add('s1', 'player');
    w.add('s2', 'host');
    w.setSound('s1', 'on');
    expect(w.sound()).toBe('on');
    expect(w.choose(2)).toBe(true);
    expect([w.show(), w.sound()]).toEqual(['s2', 'off']);
    expect(w.choose(9)).toBe(false);
    expect(w.setSound('s2', 'off'), 'no news').toBe(false);
  });
});
