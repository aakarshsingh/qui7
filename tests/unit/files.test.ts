import { mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { replaceFile, RETRY_MS } from '../../src/server/files';

let dir: string;
beforeEach(() => (dir = mkdtempSync(join(tmpdir(), 'qui7-files-'))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const refusal = (code: string) => Object.assign(new Error(code), { code });

describe('replaceFile', () => {
  it.each(['EPERM', 'EACCES', 'EBUSY'])('tries again while another program holds the file (%s)', (code) => {
    const path = join(dir, 'a.json');
    writeFileSync(path, 'old');
    let tries = 0;
    replaceFile(path, 'new', (from, to) => {
      tries += 1;
      if (tries < 4) throw refusal(code);
      renameSync(from, to);
    });
    expect(tries).toBe(4);
    expect(readFileSync(path, 'utf8')).toBe('new');
    expect(readdirSync(dir), 'no temp file left').toEqual(['a.json']);
  });

  it('gives up after about a second, with the old file whole', () => {
    const path = join(dir, 'a.json');
    writeFileSync(path, 'old');
    const start = performance.now();
    expect(() => replaceFile(path, 'new', () => { throw refusal('EPERM'); })).toThrow('EPERM');
    const took = performance.now() - start;
    expect(took).toBeGreaterThanOrEqual(RETRY_MS - 50);
    expect(took).toBeLessThan(RETRY_MS + 1_000);
    expect(readFileSync(path, 'utf8')).toBe('old');
  });

  it('any other failure is reported at once', () => {
    let tries = 0;
    expect(() => replaceFile(join(dir, 'a.json'), 'new', () => { tries += 1; throw refusal('ENOSPC'); })).toThrow('ENOSPC');
    expect(tries).toBe(1);
  });
});
