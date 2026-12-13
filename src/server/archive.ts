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
import { pastOvers, type PastCall, type PastDetail, type PastTest } from '../shared/past';
import { XI } from '../shared/vocab';
import { EventLog } from './log';
import type { HistoryTest } from './store';

/** How `newTest` ends the name of a finished Test's log. */
export const CLOSED = '-closed.jsonl';

/** Works out a Test's history record from its replayed log; the session's own, so both always agree. */
export type RecordOf = (log: EventLog) => HistoryTest | null;

/** What only the log knows, by over: its length in whole minutes, how long each team took to answer, and a Wide's place on the list. */
function timings(log: EventLog): { minutes: number | null; calls: Record<string, Pick<PastCall, 'secs' | 'near'>> }[] {
  const out: ReturnType<typeof timings> = [];
  let opened = 0;
  let turn = 0;
  let superBall = false;
  for (const { at, event } of log.entries) {
    const over = out.at(-1);
    if (event.type === 'callCorrected') {
      // Put right later: the place on the list is the new answer's, the time taken is still the first one's.
      const calls = out[event.over - 1]?.calls;
      if (calls) calls[event.unit] = { ...(calls[event.unit]?.secs === undefined ? {} : { secs: calls[event.unit]!.secs }), ...(event.rank !== null && event.rank > XI ? { near: event.rank } : {}) };
      continue;
    }
    // The Super Ball's answers are no over's; a correction may still come after it.
    if (event.type === 'superBallStarted') superBall = true;
    if (superBall) continue;
    if (event.type === 'overOpened') {
      out.push({ minutes: null, calls: {} });
      opened = at;
    } else if (!over) continue;
    else if (event.type === 'overClosed') over.minutes = Math.max(1, Math.round((at - opened) / 60_000));
    else if (event.type === 'timeoutEnded') turn = at;
    else if (event.type === 'answerLocked' || event.type === 'timedOut' || event.type === 'lockFixed') {
      const secs = event.type === 'lockFixed' ? over.calls[event.unit]?.secs : Math.round((at - turn) / 1000);
      const rank = event.type === 'timedOut' ? null : event.rank;
      over.calls[event.unit] = { ...(secs === undefined ? {} : { secs }), ...(rank !== null && rank > XI ? { near: rank } : {}) };
      if (event.type !== 'lockFixed') turn = at;
    }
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

  /** One Test over by over; null when its log isn't here or can't be read. `ordinal`: how many were played before it. */
  open(test: PastTest, ordinal: number, current: { id: string; log: EventLog } | null): PastDetail | null {
    try {
      const path = this.logs().get(test.id);
      const log = test.id === current?.id ? current.log : path ? new EventLog(path) : null;
      if (!log) return null;
      const overs = pastOvers(replay(log.events), { full: true });
      const told = timings(log);
      return {
        test,
        ordinal,
        overs: overs.map((o) => {
          const t = o.n === null ? undefined : told[o.n - 1];
          return t ? { ...o, full: { ...o.full!, minutes: t.minutes }, calls: o.calls.map((c) => ({ ...c, ...t.calls[c.unit] })) } : o;
        }),
      };
    } catch {
      return null;
    }
  }
}
