/**
 * The Test's event log: one JSON line per event, appended as it happens.
 * Replaying it rebuilds the state; undo drops the last line. A last line left
 * half written by a crash is dropped, and the file put right before the next
 * event goes in; opening a log only ever reads it.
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
  readonly entries: LogEntry[] = [];
  /** The file doesn't end cleanly after the last entry: an event added now would join a broken line. */
  private mend = false;

  constructor(readonly path: string) {
    mkdirSync(dirname(path), { recursive: true });
    if (existsSync(path)) this.read();
  }

  private read(): void {
    const { entries, path } = this;
    const text = readFileSync(path, 'utf8');
    const lines = text.split('\n');
    this.mend = text !== '' && !text.endsWith('\n');
    lines.forEach((line, i) => {
      if (line.trim() === '') return;
      try {
        entries.push(JSON.parse(line) as LogEntry);
      } catch {
        // A torn last line (power cut mid-write) is dropped; anything earlier is real damage.
        if (i < lines.length - 2) throw new Error(`event log ${path} is damaged at line ${i + 1}`);
        this.mend = true;
      }
    });
  }

  get events(): GameEvent[] {
    return this.entries.map((e) => e.event);
  }

  append(entry: LogEntry): void {
    if (this.mend) this.rewrite();
    // If the write fails part way, the next one starts by putting the file right.
    this.mend = true;
    appendFileSync(this.path, `${JSON.stringify(entry)}\n`);
    this.mend = false;
    this.entries.push(entry);
  }

  /** The whole file again, as the entries stand. */
  private rewrite(): void {
    replaceFile(this.path, this.entries.map((e) => `${JSON.stringify(e)}\n`).join(''));
    this.mend = false;
  }

  /** Removes the last event, rewriting the file atomically. */
  dropLast(): LogEntry | undefined {
    const last = this.entries.pop();
    if (last) this.rewrite();
    return last;
  }
}
