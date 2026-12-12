/**
 * Every Test played, kept in two places that check each other: its result in
 * the store's history, and its full event log, which `newTest` moves whole
 * into `data/backups/` as `…-closed.jsonl`. They are matched by the Test's id
 * (`t-` and the time of its log's first line), so neither file names the
 * other and neither format changes. A closed log that history has lost still
 * counts as played; a result whose log is gone is still listed, but can't be
 * opened. Read only: nothing here writes, moves or deletes.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { replay } from '../shared/game/reducer';
import { pastOvers, type PastDetail, type PastTest } from '../shared/past';
import { EventLog } from './log';
import type { HistoryTest } from './store';

/** How `newTest` ends the name of a finished Test's log. */
export const CLOSED = '-closed.jsonl';

/** Works out a Test's history record from its replayed log; the session's own, so both always agree. */
export type RecordOf = (log: EventLog) => HistoryTest | null;

/** How long each over took, from its opening to its close, in whole minutes. */
function overMinutes(log: EventLog): number[] {
  const out: number[] = [];
  let opened = 0;
  for (const { at, event } of log.entries) {
    if (event.type === 'overOpened') opened = at;
    else if (event.type === 'overClosed') out.push(Math.max(1, Math.round((at - opened) / 60_000)));
  }
  return out;
}

export class Archive {
  /** Each closed log's Test id, or null if it can't be read; these files never change once there. */
  private readonly ids = new Map<string, string | null>();
  private readonly records = new Map<string, HistoryTest | null>();

  constructor(
    private readonly dir: string,
    private readonly recordOf: RecordOf,
  ) {}

  private idOf(file: string): string | null {
    let id = this.ids.get(file);
    if (id === undefined) {
      try {
        const text = readFileSync(join(this.dir, file), 'utf8');
        const { at } = JSON.parse(text.slice(0, text.indexOf('\n'))) as { at?: unknown };
        id = typeof at === 'number' ? `t-${at}` : null;
      } catch {
        id = null;
      }
      this.ids.set(file, id);
    }
    return id;
  }

  /** Test id → its closed log's path. */
  private logs(): Map<string, string> {
    const out = new Map<string, string>();
    if (!existsSync(this.dir)) return out;
    for (const file of readdirSync(this.dir)) {
      if (!file.endsWith(CLOSED)) continue;
      const id = this.idOf(file);
      if (id) out.set(id, join(this.dir, file));
    }
    return out;
  }

  private rebuilt(id: string, path: string): HistoryTest | null {
    if (!this.records.has(id)) {
      try {
        this.records.set(id, this.recordOf(new EventLog(path)));
      } catch {
        this.records.set(id, null);
      }
    }
    return this.records.get(id)!;
  }

  /** Every played Test, the newest first. `current`: the live log, when its Test is closed. */
  list(history: readonly HistoryTest[], current: { id: string } | null): PastTest[] {
    const logs = this.logs();
    const known = new Set(history.map((t) => t.id));
    const lost = [...logs].flatMap(([id, path]) => (known.has(id) ? [] : (this.rebuilt(id, path) ?? [])));
    const when = (t: HistoryTest) => Number(t.id.slice(2)) || Date.parse(t.date);
    return [...history, ...lost].map((t) => ({ ...t, log: logs.has(t.id) || t.id === current?.id })).sort((a, b) => when(b) - when(a));
  }

  /** One Test over by over; null when its log isn't here or can't be read. */
  open(test: PastTest, current: { id: string; log: EventLog } | null): PastDetail | null {
    try {
      const path = this.logs().get(test.id);
      const log = test.id === current?.id ? current.log : path ? new EventLog(path) : null;
      if (!log) return null;
      const overs = pastOvers(replay(log.events), { full: true });
      const minutes = overMinutes(log);
      return { test, overs: overs.map((o) => (o.full && o.n ? { ...o, full: { ...o.full, minutes: minutes[o.n - 1] ?? null } } : o)) };
    } catch {
      return null;
    }
  }
}
