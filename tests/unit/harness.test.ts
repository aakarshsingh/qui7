import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

describe('test harness', () => {
  it('runs unit tests', () => {
    expect(1 + 1).toBe(2);
  });
});

describe('data hygiene', () => {
  it('tracks nothing under data/ except data/sample/', () => {
    const tracked = execFileSync('git', ['ls-files', '--', 'data'], {
      cwd: repoRoot,
      encoding: 'utf8',
    })
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    const leaked = tracked.filter((path) => !path.startsWith('data/sample/'));
    expect(leaked).toEqual([]);
  });
});
