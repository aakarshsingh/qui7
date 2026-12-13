/**
 * The store: the roster (teams or solo players, each with its players), and
 * the history of Tests played (which question set, who, when, the
 * result, the series if any), and admin's sound switch (T24). One lowdb JSON file in data/store/
 * (gitignored), rewritten atomically (a temp file, then a rename) on every
 * change and kept across nights. Series are named on each
 * Test in history; the series table is worked out from them.
 *
 * Kept apart from the game's event log, so Undo never touches the roster.
 * Never logs to the console.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { LowSync } from 'lowdb';
import { JSONFileSync } from 'lowdb/node';
import { HistorySchema, RosterSchema, describeIssues, type Entry, type History, type Player, type Roster } from '../shared/schema';
import { seriesTable, type SeriesRow } from '../shared/scoring';
import { alreadyPlayed, type Played, type SetSummary, type StoreView } from '../shared/views';
import { UNIT_NAME_MAX, VOLUME_DEFAULT } from '../shared/vocab';
import type { PastTest } from '../shared/past';
import { replaceFile } from './files';
import { guestEntryPrefix, isGuestSet, type GuestPass } from './guest';

export type HistoryTest = History['tests'][number];
export type Outcome = { ok: true } | { ok: false; reason: string };

interface Data {
  players: Player[];
  entries: Entry[];
  tests: HistoryTest[];
  /** Admin's sound switch (T24); absent in older files, which read as on. */
  sound?: boolean;
  /** The game's volume, 0 to 100; absent reads as VOLUME_DEFAULT. */
  volume?: number;
  /** The show window's id (src/server/windows.ts), so it stays the one through a restart. */
  showWindow?: string;
  /** The guest hosting now, if any (src/server/guest.ts); never the key itself. */
  guest?: GuestPass;
  /** Who hosted each Test a guest began, by Test id. Beside the history, whose records are strict: an older server would refuse a new field there. */
  hosts?: Record<string, string>;
}

/**
 * A change to the roster, as admin sends it. A team is saved with its
 * players' names: a name already on file is that player, a new name joins
 * the roster. One player makes it solo, and a solo player needs no team
 * name (the entry takes the player's). Players exist through their teams:
 * one in no team any more is dropped (past results keep their names).
 */
export type RosterEdit = { op: 'saveEntry'; id?: string; name: string; players: string[] } | { op: 'removeEntry'; id: string };
const fold = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const tidy = (s: string) => s.trim().replace(/\s+/g, ' ');
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
const refuse = (reason: string): Outcome => ({ ok: false, reason });
const copy = <T>(value: T): T => structuredClone(value);

export class Store {
  static readonly FILE = 'qui7.json';
  private readonly db: LowSync<Data>;

  /** Opens the store, creating it empty; a damaged file stops the server rather than being overwritten. */
  constructor(dir: string) {
    mkdirSync(dir, { recursive: true });
    const file = join(dir, Store.FILE);
    try {
      // The file adapter itself: lowdb's preset swaps in memory when NODE_ENV is "test".
      // Its own write gives up if Windows refuses the rename for a moment; ours tries again.
      const adapter = new JSONFileSync<Data>(file);
      const write = (data: Data) => replaceFile(file, JSON.stringify(data, null, 2));
      this.db = new LowSync<Data>({ read: () => adapter.read(), write }, { players: [], entries: [], tests: [] });
      this.db.read();
    } catch (err) {
      throw new Error(`the store ${file} can't be read: ${err instanceof Error ? err.message : String(err)}`);
    }
    const data = this.db.data;
    const roster = RosterSchema.safeParse({ players: data.players, entries: data.entries });
    const history = HistorySchema.safeParse({ tests: data.tests });
    if (!roster.success || !history.success) {
      const issues = [...(roster.error?.issues ?? []), ...(history.error?.issues ?? [])];
      throw new Error(`the store ${file} is damaged: ${describeIssues(issues).join('; ')}`);
    }
  }

  get roster(): Roster {
    return copy<Roster>({ players: this.db.data.players, entries: this.db.data.entries });
  }

  get tests(): HistoryTest[] {
    return copy<HistoryTest[]>(this.db.data.tests);
  }

  /** A player's name by id, if they're still on the roster. */
  playerName(id: string): string | undefined {
    return this.db.data.players.find((p) => p.id === id)?.name;
  }

  /** The teams a guest made, with their players: a roster of his own inside this one. */
  private guestRoster(guest: string): Roster {
    const { players, entries } = this.roster;
    const mine = entries.filter((e) => e.id.startsWith(guestEntryPrefix(guest)));
    const ids = new Set(mine.flatMap((e) => e.members));
    return { entries: mine, players: players.filter((p) => ids.has(p.id)) };
  }

  /** Applies one roster edit, or refuses it with a reason the host can act on. `guest`: his id, when a guest sends it; he only reaches his own teams. */
  edit(raw: unknown, guest: string | null = null): Outcome {
    const edit = raw as Partial<RosterEdit> & Record<string, unknown>;
    if (typeof edit !== 'object' || edit === null) return refuse('bad roster edit');
    let next = guest === null ? this.roster : this.guestRoster(guest);
    const problem = this.change(next, edit, guest === null ? 'e-' : guestEntryPrefix(guest));
    if (problem) return refuse(problem);
    if (guest !== null) {
      // His part put back among the rest, which it never touches.
      const rest = this.roster.entries.filter((e) => !e.id.startsWith(guestEntryPrefix(guest)));
      const theirs = new Set(rest.flatMap((e) => e.members));
      next = {
        entries: [...rest, ...next.entries],
        players: [...this.roster.players.filter((p) => theirs.has(p.id)), ...next.players.filter((p) => !theirs.has(p.id))],
      };
    }
    const parsed = RosterSchema.safeParse(next);
    if (!parsed.success) return refuse(describeIssues(parsed.error.issues)[0] ?? 'the roster is not valid');
    this.db.update((data) => {
      data.players = parsed.data.players;
      data.entries = parsed.data.entries;
    });
    return { ok: true };
  }

  /** Changes `roster` in place; returns a reason if the edit can't be made. */
  private change(roster: Roster, edit: Partial<RosterEdit> & Record<string, unknown>, prefix: string): string | null {
    const entry = (id: unknown) => roster.entries.find((e) => e.id === id);
    switch (edit.op) {
      case 'saveEntry': {
        const id = typeof edit.id === 'string' ? edit.id : undefined;
        if (id !== undefined && !entry(id)) return 'no such team';
        const names: string[] = [];
        for (const raw of Array.isArray(edit.players) ? edit.players : []) {
          if (isText(raw) && !names.some((n) => fold(n) === fold(raw))) names.push(tidy(raw));
        }
        if (names.length === 0) return 'add at least 1 player';
        const typed = typeof edit.name === 'string' ? tidy(edit.name) : '';
        if (!typed && names.length > 1) return 'a team of more than one needs a name';
        const name = (typed || names[0]!).toUpperCase();
        if (name.length > UNIT_NAME_MAX) return `${name} is longer than ${UNIT_NAME_MAX} characters`;
        if (roster.entries.some((e) => e.id !== id && e.name === name)) return `${name} is already on the roster`;
        const members = names.map((n) => {
          const known = roster.players.find((p) => fold(p.name) === fold(n));
          if (known) {
            // Spelled anew in one of their own entries ("asha" → "Asha"): the new spelling is kept.
            if (id !== undefined && entry(id)!.members.includes(known.id)) known.name = n;
            return known.id;
          }
          const added = { id: `p-${randomUUID().slice(0, 8)}`, name: n };
          roster.players.push(added);
          return added.id;
        });
        const value: Entry = { id: id ?? `${prefix}${randomUUID().slice(0, 8)}`, kind: members.length === 1 ? 'solo' : 'team', name, members };
        if (id) roster.entries[roster.entries.indexOf(entry(id)!)] = value;
        else roster.entries.push(value);
        break;
      }
      case 'removeEntry': {
        const e = entry(edit.id);
        if (!e) return 'no such team';
        roster.entries.splice(roster.entries.indexOf(e), 1);
        break;
      }
      default:
        return 'bad roster edit';
    }
    // Players exist through their teams.
    const playing = new Set(roster.entries.flatMap((e) => e.members));
    roster.players = roster.players.filter((p) => playing.has(p.id));
    return null;
  }

  /** Writes a finished Test, replacing an earlier record with the same id. */
  recordTest(test: HistoryTest): void {
    const parsed = HistorySchema.safeParse({ tests: [test] });
    if (!parsed.success) throw new Error(`a Test record is not valid: ${describeIssues(parsed.error.issues).join('; ')}`);
    const record = parsed.data.tests[0]!;
    this.db.update((data) => {
      const at = data.tests.findIndex((t) => t.id === record.id);
      if (at >= 0) data.tests[at] = record;
      else data.tests.push(record);
    });
  }

  /**
   * Counts a played Test towards a series after the event, or with null takes it out. A series
   * already known by that name, however typed, is that series.
   */
  setTestSeries(test: HistoryTest, name: string | null): void {
    const known = name === null ? undefined : this.seriesNames().find((s) => fold(s) === fold(name));
    this.recordTest({ ...test, series: name === null ? null : (known ?? tidy(name)) });
  }

  /** Takes a Test back out of history (its close of play was undone). */
  dropTest(id: string): void {
    if (!this.db.data.tests.some((t) => t.id === id)) return;
    this.db.update((data) => {
      data.tests = data.tests.filter((t) => t.id !== id);
    });
  }

  /** Marks a Test as a guest's, as it begins: so it stays theirs if the host takes the quiz back part way. */
  setHost(id: string, name: string): void {
    if (this.hostOf(id) === name) return;
    this.db.update((data) => {
      data.hosts = { ...data.hosts, [id]: name };
    });
  }

  /** The guest who hosted a Test; undefined when it was the host. */
  hostOf(id: string): string | undefined {
    const { hosts } = this.db.data;
    return hosts && Object.hasOwn(hosts, id) ? hosts[id] : undefined;
  }

  private played(): Played[] {
    return this.db.data.tests.map((t) => ({ set: t.set, date: t.date, players: t.units.flatMap((u) => [...u.players]) }));
  }

  /** Which of these players already played this question set, and when. */
  alreadyPlayed(setId: string, players: readonly string[]) {
    return alreadyPlayed(this.played(), setId, players);
  }

  seriesNames(): string[] {
    return [...new Set(this.db.data.tests.flatMap((t) => (t.series ? [t.series] : [])))].sort();
  }

  /** The series table by player; `current` is the Test on screen, counted once even if already recorded. */
  seriesRows(name: string, current?: HistoryTest): SeriesRow[] {
    const tests = this.tests.filter((t) => t.series === name && t.id !== current?.id);
    return seriesTable(current ? [...tests, current] : tests);
  }

  /** The guest hosting now, until his time is up. */
  guest(now: number): GuestPass | null {
    const { guest } = this.db.data;
    return guest && now < guest.until ? { ...guest } : null;
  }

  setGuest(guest: GuestPass | null): void {
    this.db.update((data) => {
      if (guest) data.guest = guest;
      else delete data.guest;
    });
  }

  /** What a guest's admin is told: his teams, his sets and the sample, and who played them. No series. */
  guestView(guest: string, sets: SetSummary[], past: PastTest[] = []): StoreView {
    const played = this.db.data.tests.filter((t) => isGuestSet(guest, t.set)).map((t) => ({ set: t.set, date: t.date, players: t.units.flatMap((u) => [...u.players]) }));
    return { roster: this.guestRoster(guest), sets, played, seriesNames: [], past };
  }

  view(sets: SetSummary[], past: PastTest[] = []): StoreView {
    return { roster: this.roster, sets, played: this.played(), seriesNames: this.seriesNames(), past };
  }

  /** Admin's sound switch: on to begin with (T24). */
  get soundOn(): boolean {
    return this.db.data.sound ?? true;
  }

  setSound(on: boolean): void {
    this.db.update((data) => {
      data.sound = on;
    });
  }

  get volume(): number {
    return this.db.data.volume ?? VOLUME_DEFAULT;
  }

  setVolume(volume: number): void {
    this.db.update((data) => {
      data.volume = volume;
    });
  }

  get showWindow(): string | null {
    return this.db.data.showWindow ?? null;
  }

  setShowWindow(id: string): void {
    this.db.update((data) => {
      data.showWindow = id;
    });
  }

  /** Every change is already on disk; nothing to flush. Kept so the server's shutdown reads plainly. */
  close(): void {}
}
