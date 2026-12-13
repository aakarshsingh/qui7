/**
 * The event log after a crash or a power cut mid-write: the half-written last
 * line is dropped, and play goes on from there without harming what follows.
 */
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EventLog, type LogEntry } from '../../src/server/log';

let dir: string;
let path: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'qui7-log-'));
  path = join(dir, 'runs', 'current.jsonl');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const entry = (at: number): LogEntry => ({ at, event: { type: 'conditionsShown' } });
const times = (log: EventLog) => log.entries.map((e) => e.at);
const reopened = () => times(new EventLog(path));

/** A log of events 1 and 2, then `tail` as the crash left it. */
function crashed(tail: string): EventLog {
  const log = new EventLog(path);
  log.append(entry(1));
  log.append(entry(2));
  appendFileSync(path, tail);
  return new EventLog(path);
}

describe('the event log', () => {
  it('plays on after a half-written last line: every later event survives every later restart', () => {
    const log = crashed('{"at":3,"eve');
    expect(times(log)).toEqual([1, 2]);
    log.append(entry(4));
    expect(reopened()).toEqual([1, 2, 4]);
    log.append(entry(5));
    log.append(entry(6));
    expect(reopened()).toEqual([1, 2, 4, 5, 6]);
  });

  it('plays on when only the last line break was lost: that event counts', () => {
    const log = crashed(JSON.stringify(entry(3)));
    expect(times(log)).toEqual([1, 2, 3]);
    log.append(entry(4));
    expect(reopened()).toEqual([1, 2, 3, 4]);
  });

  it('plays on after a last line that is damaged but ended', () => {
    const log = crashed('{"at":3,"eve{"at":4}\n');
    log.append(entry(5));
    log.append(entry(6));
    expect(reopened()).toEqual([1, 2, 5, 6]);
  });

  it('only reads until something is added: opening a past Test never changes its file', () => {
    crashed('{"at":3,"eve');
    const before = readFileSync(path, 'utf8');
    new EventLog(path);
    expect(readFileSync(path, 'utf8')).toBe(before);
  });

  it('still refuses a log damaged before its last line', () => {
    crashed('');
    const lines = readFileSync(path, 'utf8').split('\n');
    writeFileSync(path, ['{"at":1,"eve', ...lines.slice(1), JSON.stringify(entry(3)), ''].join('\n'));
    expect(() => new EventLog(path)).toThrow(/damaged at line 1/);
  });
});
