/**
 * The Test's event log: one JSON line per event, appended as it happens.
 * Replaying it rebuilds the state; undo drops the last line.
 * Lives under data/runs/ (gitignored). Never logs to the console.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { GameEvent } from '../shared/game/events';
import { replaceFile } from './files';

export interface LogEntry {
  /** Server time the event was accepted. */
  at: number;
  event: GameEvent;
  /** Brought over from the Test before (the series, the teams) when the next one began: Undo stops above it (T25). */
  carried?: true;
}

export class EventLog {
  readonly entries: LogEntry[];

  constructor(readonly path: string) {
    mkdirSync(dirname(path), { recursive: true });
    this.entries = existsSync(path) ? EventLog.read(path) : [];
  }

  private static read(path: string): LogEntry[] {
    const entries: LogEntry[] = [];
    const lines = readFileSync(path, 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (line.trim() === '') return;
      try {
        entries.push(JSON.parse(line) as LogEntry);
      } catch {
        // A torn last line (power cut mid-write) is dropped; anything earlier is real damage.
        if (i < lines.length - 2) throw new Error(`event log ${path} is damaged at line ${i + 1}`);
      }
    });
    return entries;
  }

  get events(): GameEvent[] {
    return this.entries.map((e) => e.event);
  }

  append(entry: LogEntry): void {
    appendFileSync(this.path, `${JSON.stringify(entry)}\n`);
    this.entries.push(entry);
  }

  /** Removes the last event, rewriting the file atomically. */
  dropLast(): LogEntry | undefined {
    const last = this.entries.pop();
    if (last) replaceFile(this.path, this.entries.map((e) => `${JSON.stringify(e)}\n`).join(''));
    return last;
  }
}
