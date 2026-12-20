/**
 * The one live Test. Takes commands from admin, checks them (stale seq,
 * double press, busy window, game rules), turns each into one event,
 * appends it to the log, and tells listeners the state changed. Undo drops
 * the last event and replays. Seeds and times are supplied here, so the
 * engine stays pure.
 *
 * With a store, it also takes roster edits (outside the event log, so Undo
 * never touches them; a team already picked follows its edit while setting up), writes the Test to history at close of play (and takes
 * it back if close of play is undone), and works out the series table.
 *
 * `newTest` moves this Test's log into `data/backups/` and opens the next one,
 * with no restart (T25).
 */
import { existsSync, mkdirSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { decide, type Command, type Env } from '../shared/game/commands';
import type { GameEvent, UnitInfo } from '../shared/game/events';
import { boardMoves, everyScoreIn, sortBoard } from '../shared/board';
import { currentOver, hasWides, reduce, replay, tallies, type GameState, type LockedCall } from '../shared/game/reducer';
import { nextAction, stageOf, undoLabel, unitIn } from '../shared/game/scenes';
import { batchBusyMs, CARD_BUSY_MS, DRS_MOMENT_MS, FLIP_MS, LAMP_WARM_MS, superBallMs, tossMs, waveBusyMs } from '../shared/motion';
import type { QuestionSet } from '../shared/schema';
import type { SeriesRow } from '../shared/scoring';
import type { Popup, StoreView } from '../shared/views';
import { GUEST_NAME_MAX, noteLine, SERIES_NAME_MAX, VOLUME_DEFAULT, XI } from '../shared/vocab';
import type { PastDetail, PastTest } from '../shared/past';
import { newAdminKey } from './access';
import { Archive } from './archive';
import { TimeoutClock } from './clock';
import { guestSees, guestSetName, isGuestSet, newPass, rekeyed, type GuestPass } from './guest';
import { EventLog } from './log';
import { saveSet, type SaveOutcome, type SetLibrary } from './sets';
import type { HistoryTest, Store } from './store';

export type Role = 'admin' | 'game';
export type Outcome = { ok: true } | { ok: false; reason: string };

/** A question set as admin's preview shows it; only ever sent to the admin page that asked. */
export interface SetPreview {
  setId: string;
  set: QuestionSet;
  /** An uploaded set (data/tests/), whose words admin may edit; never a sample. */
  editable: boolean;
}
export type PreviewOutcome = { ok: true; preview: SetPreview } | { ok: false; reason: string };

export type PastOutcome = { ok: true; past: PastDetail } | { ok: false; reason: string };

export interface SessionOptions {
  logPath: string;
  sets: SetLibrary;
  now?: () => number;
  /** Source of seeds for the order of play and tosses. */
  random?: () => number;
  /** The roster and history; without one, roster edits are refused and no history is kept. */
  store?: Store;
}

/** `storeOnly`: only the roster or history changed, so only admin needs telling. */
export type Listener = (state: GameState, change: { storeOnly: boolean }) => void;

/** YYYY-MM-DD in the laptop's own time zone. */
const localDate = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** YYYY-MM-DD-HHMMSS in the laptop's own time zone, for a backup's name. */
const localStamp = (ms: number) => {
  const d = new Date(ms);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${localDate(ms)}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;
};

/** Commands that must work even mid-roll: Bad light's covers, on and off. */
const ALWAYS = new Set(['coversOn', 'coversOff']);

/** Every score of the over on now is on show. */
function allIn(state: GameState): boolean {
  const over = currentOver(state)!;
  return everyScoreIn({ hasWides: hasWides(over), widesShown: over.wides, revealed: over.revealed });
}

/** A reveal step's time on screen: its rows, then the totals if anyone's runs change, then the sort if that was the last score. */
function revealMs(before: GameState, after: GameState, rows: number, { quiet = false, marked = 0 } = {}): number {
  const was = new Map(tallies(before, { shownOnly: true }).map((t) => [t.name, t.runs]));
  const now = tallies(after, { shownOnly: true });
  const over = currentOver(after)!;
  const runs = Object.fromEntries(now.map((t) => [t.name, t.runs]));
  const thalas = Object.fromEntries(now.map((t) => [t.name, t.thalas]));
  const done = allIn(after) && !allIn(before);
  return batchBusyMs(rows, {
    marked,
    scores: !quiet && now.some((t) => t.runs !== was.get(t.name)),
    moves: done ? boardMoves(over.order, sortBoard(over.order, runs, thalas)).length : 0,
  });
}

/** How many of these calls are on rows `from` to `to`. */
const markedIn = (calls: Record<string, LockedCall>, from: number, to: number) =>
  Object.values(calls).filter((c) => c.result.kind === 'rank' && c.result.rank >= from && c.result.rank <= to).length;

/** How long the room is watching something move after this event; presses wait it out. */
export function busyMs(before: GameState, after: GameState, event: GameEvent): number {
  switch (event.type) {
    case 'litUp':
      return LAMP_WARM_MS;
    case 'rowsRevealed':
      return revealMs(before, after, event.to - event.from + 1, { marked: markedIn(currentOver(after)!.calls, event.from, event.to) });
    case 'waveRevealed':
      return waveBusyMs(event.wave);
    case 'widesShown':
      return revealMs(before, after, 1);
    case 'lockFixed':
      // Totals are put right quietly; but with the last Wide fixed away, every score is in and the board sorts.
      return revealMs(before, after, 0, { quiet: true });
    case 'superBallRevealed': {
      const { calls } = after.superBall!;
      return superBallMs(XI, markedIn(calls, 1, XI), Object.values(calls).some((c) => c.result.kind === 'wide'));
    }
    case 'powerplayConfirmed':
      return FLIP_MS;
    case 'tossed':
      // The names settle on the flap board in batting order (16F3).
      return tossMs(after.units.length);
    case 'answerLocked':
    case 'timedOut':
      // A DRS call has its moment; the last lock of an over: the beat, the card morphs in, and its lamps light.
      return (
        (event.type === 'answerLocked' && event.drs ? DRS_MOMENT_MS : 0) +
        (stageOf(before) === 'answers' && stageOf(after) === 'card' ? CARD_BUSY_MS : 0)
      );
    default:
      return 0;
  }
}

/**
 * A press made while the room watches something move (pivot 4): held, one at
 * a time, and run as soon as the roll ends, so a slow animation never slows
 * the host down.
 */
type Held = { kind: 'command'; command: Command; label: string } | { kind: 'undo'; seq: number; label: string };

export class Session {
  state: GameState;
  private busyUntil = 0;
  private held: Held | null = null;
  private heldTimer: ReturnType<typeof setTimeout> | null = null;
  private soundWithoutStore = true;
  private volumeWithoutStore: number = VOLUME_DEFAULT;
  private showWithoutStore: string | null = null;
  /** The pop-up admin has on the game (first-game feedback 4); never by itself, and gone once the card comes. */
  private popup: Popup | null = null;
  /** Admin has the answer sheet up on the game; gone with the next over, or an over's review. */
  private sheet = false;
  private log: EventLog;
  private readonly now: () => number;
  private readonly random: () => number;
  private readonly clock: TimeoutClock;
  private readonly listeners = new Set<Listener>();
  private readonly archive: Archive;

  constructor(private readonly options: SessionOptions) {
    this.now = options.now ?? Date.now;
    this.random = options.random ?? Math.random;
    this.log = new EventLog(options.logPath);
    this.archive = new Archive(join(dirname(dirname(options.logPath)), 'backups'), (log) => this.testRecord(log.entries.at(-1)!.at, replay(log.events), log));
    this.state = replay(this.log.events);
    this.clock = new TimeoutClock(this.now, () => this.endTimeout());
    this.clock.sync(this.state);
  }

  onChange(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** A command from a page. Only admin may send them. */
  command(raw: unknown, role: Role): Outcome {
    if (role !== 'admin') return { ok: false, reason: 'only admin sends commands' };
    if (!isCommandShape(raw)) return { ok: false, reason: 'bad message' };
    let command = raw as Command;
    if (command.seq !== this.state.seq) return { ok: false, reason: 'stale press' };
    if (ALWAYS.has(command.type)) this.dropHeld();
    else if (this.now() < this.busyUntil) {
      if (this.held) return { ok: false, reason: 'held' };
      const next = nextAction(this.state);
      return this.hold({ kind: 'command', command, label: next?.command === command.type ? next.label : 'Your press' });
    }
    if (command.type === 'loadSet') {
      // The server reads the set from disk; a page never supplies one.
      const set = typeof command.setId === 'string' ? this.options.sets.load(command.setId) : null;
      if (!set) return { ok: false, reason: 'no such question set' };
      command = { ...command, set };
    }
    const decision = decide(this.state, command, this.env());
    if (!decision.ok) return decision;
    this.apply(decision.event);
    return { ok: true };
  }

  /**
   * Drops the last event, if the press is current. With a press held, Undo only
   * takes that back; during a roll, the Undo itself is held.
   */
  undo(seq: unknown): Outcome {
    if (seq !== this.state.seq) return { ok: false, reason: 'stale press' };
    if (this.held) {
      this.dropHeld();
      return { ok: true };
    }
    if (this.now() < this.busyUntil) {
      const what = undoLabel(this.state);
      return this.hold({ kind: 'undo', seq, label: what ? `Undo: ${what}` : 'Undo' });
    }
    const wasClosed = this.state.scene === 'closed';
    const id = this.testId();
    if (!this.undoable() || !this.log.dropLast()) return { ok: false, reason: 'nothing to undo' };
    this.state = replay(this.log.events);
    this.busyUntil = 0;
    if (wasClosed && this.state.scene !== 'closed' && id) this.options.store?.dropTest(id);
    this.changed();
    return { ok: true };
  }

  /** Whether Undo has a step to take back: never one carried over from the Test before (T25). */
  undoable(): boolean {
    const last = this.log.entries.at(-1);
    return !!last && !last.carried;
  }

  /**
   * The next Test, or this one discarded (T25), from admin: Next at Close of
   * play, or Discard Test before it. The log is moved whole into
   * `data/backups/` (`-closed` or `-discarded`), never deleted; a closed Test is
   * already in history and a discarded one never goes there. An empty log
   * follows, the series (if on) and the teams carried into it, so the host only
   * loads the next set. The held press, the busy window and the clock go. Not
   * undoable: it is outside the log.
   */
  newTest(seq: unknown, role: Role): Outcome {
    if (role !== 'admin') return { ok: false, reason: 'only admin starts a Test' };
    if (seq !== this.state.seq) return { ok: false, reason: 'stale press' };
    const { scene, set, series, units } = this.state;
    if (!set) return { ok: false, reason: 'no Test to discard' };
    this.fresh(`test-${set.test}-${scene === 'closed' ? 'closed' : 'discarded'}`, { series, units });
    return { ok: true };
  }

  /** Moves the log into `data/backups/` under `<stamp>-<ending>` and opens an empty one, with what is carried into it. */
  private fresh(ending: string, { series, units }: Pick<GameState, 'series' | 'units'>): void {
    const at = this.now();
    const path = this.log.path;
    if (existsSync(path)) {
      const backups = join(dirname(dirname(path)), 'backups');
      mkdirSync(backups, { recursive: true });
      const name = `${localStamp(at)}-${ending}`;
      let to = join(backups, `${name}.jsonl`);
      for (let n = 2; existsSync(to); n += 1) to = join(backups, `${name}-${n}.jsonl`);
      renameSync(path, to);
    }
    this.held = null;
    this.clearHeldTimer();
    this.busyUntil = 0;
    this.log = new EventLog(path);
    this.state = replay([]);
    const carried: GameEvent[] = [
      ...(series.on ? [{ type: 'seriesSet' as const, on: true, name: series.name }] : []),
      ...(units.length > 0 ? [{ type: 'unitsPicked' as const, units }] : []),
    ];
    for (const event of carried) {
      this.log.append({ at, event, carried: true });
      this.state = reduce(this.state, event);
    }
    this.changed();
  }

  /** The guest hosting now, or null (src/server/guest.ts). */
  guest(): GuestPass | null {
    return this.options.store?.guest(this.now()) ?? null;
  }

  /**
   * Hands the quiz to a guest: a new key, given back once, and an empty log with nothing of the
   * host's in it. Only between Tests, so nothing under way is lost or shown.
   */
  openGuest(name: unknown, role: Role): { ok: true; key: string } | { ok: false; reason: string } {
    if (role !== 'admin') return { ok: false, reason: 'only the host hands over' };
    const store = this.options.store;
    if (!store) return { ok: false, reason: 'this server can\'t have a guest' };
    if (typeof name !== 'string' || !name.trim() || name.trim().length > GUEST_NAME_MAX) return { ok: false, reason: 'the guest needs a name' };
    if (this.guest()) return { ok: false, reason: 'a guest is hosting already: take it back first' };
    const { scene, set } = this.state;
    if (scene !== 'closed' && (scene !== 'setup' || set)) return { ok: false, reason: 'finish or discard this Test first' };
    const key = newAdminKey();
    store.setGuest(newPass(key, name.trim().replace(/\s+/g, ' '), this.now()));
    this.clearTable();
    return { ok: true, key };
  }

  /** A new link for the guest hosting now, for one that was lost: the old key stops at once, and the quiz goes on as it was. */
  relinkGuest(role: Role): { ok: true; key: string } | { ok: false; reason: string } {
    if (role !== 'admin') return { ok: false, reason: 'only the host makes the link' };
    const pass = this.guest();
    if (!pass) return { ok: false, reason: 'no guest is hosting' };
    const key = newAdminKey();
    this.options.store!.setGuest(rekeyed(pass, key));
    this.changed(true);
    return { ok: true, key };
  }

  /** Takes the quiz back: the key stops at once. A Test under way goes on, for the host to finish or discard, and keeps the guest's name. */
  closeGuest(role: Role): Outcome {
    if (role !== 'admin') return { ok: false, reason: 'only the host takes it back' };
    if (!this.guest()) return { ok: false, reason: 'no guest is hosting' };
    this.options.store!.setGuest(null);
    const { scene } = this.state;
    if (scene === 'setup' || scene === 'closed') this.clearTable();
    else this.changed();
    return { ok: true };
  }

  /** A fresh setup between host and guest, with nothing carried either way. */
  private clearTable(): void {
    const { scene, set } = this.state;
    this.fresh(set ? `test-${set.test}-${scene === 'closed' ? 'closed' : 'discarded'}` : 'setup-discarded', { series: { on: false, name: null }, units: [] });
  }

  /**
   * A roster edit from admin. While setting up, a picked team follows it: renamed, its new name
   * and players go into this Test; removed, it leaves.
   */
  roster(edit: unknown, role: Role, guest: string | null = null): Outcome {
    if (role !== 'admin') return { ok: false, reason: 'only admin sends commands' };
    const store = this.options.store;
    if (!store) return { ok: false, reason: 'no roster on this server' };
    const outcome = store.edit(edit, guest);
    if (!outcome.ok) return outcome;
    const units = this.state.scene === 'setup' ? this.unitsNow(store) : this.state.units;
    if (JSON.stringify(units) === JSON.stringify(this.state.units)) this.changed(true);
    else this.apply({ type: 'unitsPicked', units });
    return outcome;
  }

  /** The teams picked for this Test as the roster has them now, without any that have left it. */
  private unitsNow(store: Store): UnitInfo[] {
    const { players, entries } = store.roster;
    const names = new Map(players.map((p) => [p.id, p.name]));
    return this.state.units.flatMap((u): UnitInfo[] => {
      const e = entries.find((x) => x.id === u.entry);
      return e ? [{ entry: e.id, name: e.name, kind: e.kind, players: e.members.map((m) => names.get(m) ?? m) }] : [];
    });
  }

  /** Where a question set's file goes before it is deleted, edited or replaced. */
  private setBackups(): string {
    return join(dirname(dirname(this.log.path)), 'backups', 'sets');
  }

  /**
   * Saves an uploaded question set (POST /api/sets, which checks the site and the key). A changed
   * copy of the loaded set is loaded again while setting up, so this Test plays it (`loaded:
   * 'again'`); once the order is set the Test keeps the copy it began with (`'old'`).
   */
  saveSet(dir: string, name: unknown, raw: unknown, guest: string | null = null): SaveOutcome & { loaded?: 'again' | 'old' } {
    // A guest's set carries his mark in its name, so it can't replace one of the host's.
    const as = guest !== null && typeof name === 'string' ? guestSetName(guest, name) : name;
    const outcome = saveSet(dir, as, raw, this.setBackups(), localStamp(this.now()));
    const { setId, set, scene, seq } = this.state;
    if (!outcome.ok || outcome.id !== setId || scene === 'closed') return outcome;
    if (JSON.stringify(this.options.sets.load(setId)) === JSON.stringify(set)) return outcome;
    const again = scene === 'setup' && this.command({ type: 'loadSet', setId, seq }, 'admin').ok;
    return { ...outcome, loaded: again ? 'again' : 'old' };
  }

  /**
   * Deletes an uploaded question set from admin, while setting up and never the
   * loaded one. The file moves into `data/backups/sets/`, so a wrong delete can be
   * put back by hand. Outside the event log: Undo never reaches it.
   */
  removeSet(setId: unknown, role: Role): Outcome {
    if (role !== 'admin') return { ok: false, reason: 'only admin deletes question sets' };
    if (typeof setId !== 'string') return { ok: false, reason: 'bad message' };
    if (this.state.scene !== 'setup') return { ok: false, reason: 'question sets are deleted only while setting up' };
    if (setId === this.state.setId) return { ok: false, reason: 'that set is loaded: pick another first' };
    if (!this.options.sets.remove(setId, this.setBackups(), localStamp(this.now()))) return { ok: false, reason: 'no such uploaded question set' };
    this.changed(true);
    return { ok: true };
  }

  /**
   * A question set for admin's preview, loaded or not: its overs and Super Ball
   * as the set file holds them, and whether admin may edit it. Setup only.
   */
  previewSet(setId: unknown, role: Role): PreviewOutcome {
    if (role !== 'admin') return { ok: false, reason: 'only admin previews question sets' };
    if (typeof setId !== 'string') return { ok: false, reason: 'bad message' };
    if (this.state.scene !== 'setup') return { ok: false, reason: 'question sets are previewed only while setting up' };
    const set = this.options.sets.load(setId);
    if (!set) return { ok: false, reason: 'no such question set' };
    return { ok: true, preview: { setId, set, editable: this.options.sets.editable(setId) } };
  }

  /**
   * An edit from admin's preview: one over's (or the Super Ball's) question text,
   * small print and theme name, written to the uploaded set's file, while setting up. The
   * old file is copied into `data/backups/sets/`. Outside the event log, so Undo
   * never reaches it; when the set is the one loaded, it is loaded again so
   * this Test plays the new words. Answers with the set as it now stands.
   */
  editSet(message: { setId?: unknown; part?: unknown; text?: unknown; smallPrint?: unknown; theme?: unknown }, role: Role): PreviewOutcome {
    if (role !== 'admin') return { ok: false, reason: 'only admin edits question sets' };
    const { setId, part, text, smallPrint, theme } = message;
    if (typeof setId !== 'string' || typeof part !== 'string') return { ok: false, reason: 'bad message' };
    if (this.state.scene !== 'setup') return { ok: false, reason: 'question sets are edited only while setting up' };
    const outcome = this.options.sets.edit(setId, part, { text, smallPrint, theme }, this.setBackups(), localStamp(this.now()));
    if (!outcome.ok) return outcome;
    if (setId === this.state.setId) {
      const reloaded = this.command({ type: 'loadSet', setId, seq: this.state.seq }, 'admin');
      if (!reloaded.ok) return { ok: false, reason: `saved, but not loaded again: ${reloaded.reason}` };
    }
    return this.previewSet(setId, role);
  }

  /** Admin's sound switch (T24): kept in the store, on to begin with; in memory on a server without one. */
  soundOn(): boolean {
    return this.options.store?.soundOn ?? this.soundWithoutStore;
  }

  /** The sound switched from admin: outside the event log, so Undo never reaches it; every page hears. */
  setSound(on: unknown, role: Role): Outcome {
    if (role !== 'admin') return { ok: false, reason: 'only admin switches the sound' };
    if (typeof on !== 'boolean') return { ok: false, reason: 'bad message' };
    if (this.options.store) this.options.store.setSound(on);
    else this.soundWithoutStore = on;
    this.changed();
    return { ok: true };
  }

  /** The game's volume, 0 to 100, kept as the switch is. */
  volume(): number {
    return this.options.store?.volume ?? this.volumeWithoutStore;
  }

  setVolume(volume: unknown, role: Role): Outcome {
    if (role !== 'admin') return { ok: false, reason: 'only admin sets the volume' };
    if (typeof volume !== 'number' || !(volume >= 0 && volume <= 100)) return { ok: false, reason: 'bad message' };
    if (this.options.store) this.options.store.setVolume(Math.round(volume));
    else this.volumeWithoutStore = Math.round(volume);
    this.changed();
    return { ok: true };
  }

  /** Whether the answer sheet may go up now: between overs, once one is closed, with no over on review. */
  private sheetAllowed(): boolean {
    const { scene, review, overs } = this.state;
    return review === null && overs.some((o) => o.closed) && SHEET_SCENES.has(scene);
  }

  sheetUp(): boolean {
    return this.sheet;
  }

  /** The answer sheet on the game, put up or taken down by admin: outside the event log, like the pop-ups. */
  setSheet(on: unknown, role: Role): Outcome {
    if (role !== 'admin') return { ok: false, reason: 'only admin shows the answer sheet' };
    if (typeof on !== 'boolean') return { ok: false, reason: 'bad message' };
    if (on && !this.sheetAllowed()) return { ok: false, reason: 'the answer sheet goes up between overs' };
    this.sheet = on;
    this.changed();
    return { ok: true };
  }

  /** Whether a pop-up may go up now: while an over's question or answers are on. */
  private popupAllowed(): boolean {
    const stage = stageOf(this.state);
    return this.state.scene === 'over' && (stage === 'question' || stage === 'answers');
  }

  popupUp(): Popup | null {
    return this.popup;
  }

  /** A pop-up on the game, put up, or with null taken down, by admin: outside the event log, like the sound. */
  setPopup(raw: unknown, role: Role): Outcome {
    if (role !== 'admin') return { ok: false, reason: 'only admin shows a pop-up' };
    const popup = raw === null ? null : popupOf(raw);
    if (popup === undefined) return { ok: false, reason: 'bad message' };
    if (popup && !this.popupAllowed()) return { ok: false, reason: 'pop-ups go up only while an over is being answered' };
    this.popup = popup;
    this.changed();
    return { ok: true };
  }

  /** The show window's id (src/server/windows.ts), kept through a restart. */
  readonly showWindow = {
    get: (): string | null => this.options.store?.showWindow ?? this.showWithoutStore,
    set: (id: string): void => {
      if (this.options.store) this.options.store.setShowWindow(id);
      else this.showWithoutStore = id;
    },
  };

  /** The roster, question sets (listed only while setting up) and past Tests, for admin; null without a store. */
  storeView(guest: string | null = null): StoreView | null {
    const store = this.options.store;
    if (!store) return null;
    const sets = this.state.scene === 'setup' ? this.options.sets.list() : [];
    if (guest === null) return store.view(sets, this.pastTests());
    return store.guestView(guest, sets.filter((s) => guestSees(guest, s.id)), this.pastTests(guest));
  }

  /** The live Test, once it is closed: it counts as played before its log moves to the backups. */
  private closedNow(): { id: string; log: EventLog } | null {
    const id = this.testId();
    return this.state.scene === 'closed' && id ? { id, log: this.log } : null;
  }

  /** Every Test played (src/server/archive.ts), while setting up and at Close of play. */
  private pastTests(guest: string | null = null): PastTest[] {
    const store = this.options.store;
    if (!store || (this.state.scene !== 'setup' && this.state.scene !== 'closed')) return [];
    const all = this.archive.list(store.tests, this.closedNow()).map((t): PastTest => {
      const guestHost = store.hostOf(t.id);
      return guestHost === undefined ? t : { ...t, guestHost };
    });
    // A guest has no Past Tests; only the one just closed, for its result card.
    return guest === null ? all : all.filter((t) => this.state.scene === 'closed' && t.id === this.testId() && isGuestSet(guest, t.set));
  }

  /**
   * Counts a played Test towards a series after the event, or with null takes it out (game 2 feedback).
   * Only its history record changes, outside the log, so Undo never reaches it; the next Test of that
   * series adds it up with the rest.
   */
  setTestSeries(id: unknown, name: unknown, role: Role): Outcome {
    if (role !== 'admin') return { ok: false, reason: 'only admin changes a series' };
    if (name !== null && (typeof name !== 'string' || !name.trim() || name.trim().length > SERIES_NAME_MAX)) return { ok: false, reason: 'the series needs a name' };
    const test = this.pastTests().find((t) => t.id === id);
    if (!test || !this.options.store) return { ok: false, reason: 'no such past Test' };
    const { log: _, guestHost: __, ...record } = test;
    this.options.store.setTestSeries(record, name);
    this.changed(true);
    return { ok: true };
  }

  /** One played Test over by over, for the admin page that asked. It holds answers. */
  pastTest(id: unknown, role: Role, guest: string | null = null): PastOutcome {
    if (role !== 'admin') return { ok: false, reason: 'only admin opens past Tests' };
    const tests = this.pastTests(guest);
    const at = tests.findIndex((t) => t.id === id);
    const past = at < 0 ? null : this.archive.open(tests[at]!, tests.length - 1 - at, this.closedNow());
    return past ? { ok: true, past } : { ok: false, reason: 'that Test can\'t be opened' };
  }

  /** The series table for the final, counting this Test; null unless it's on and the Test is over. */
  seriesRows(): SeriesRow[] | null {
    const { series, scene } = this.state;
    const store = this.options.store;
    if (!store || !series.on || !series.name || (scene !== 'final' && scene !== 'closed')) return null;
    const current = this.testRecord(this.log.entries.at(-1)?.at ?? this.now());
    return store.seriesRows(series.name, current ?? undefined);
  }

  /** One Test's history id: when its log began. */
  private testId(log: EventLog = this.log): string | null {
    const first = log.entries[0];
    return first ? `t-${first.at}` : null;
  }

  /** This Test (or one from the backups, replayed) as history keeps it; null before it has a set and units. */
  private testRecord(at: number, state: GameState = this.state, log: EventLog = this.log): HistoryTest | null {
    const { set, setId, units, result, series } = state;
    const id = this.testId(log);
    if (!set || !setId || units.length === 0 || !id) return null;
    const store = this.options.store;
    const byName = new Map(tallies(state).map((t) => [t.name, t]));
    return {
      id,
      test: set.test,
      set: setId,
      // The day it was played, not the day Close of play was pressed: that may be the morning after.
      date: localDate(log.entries.find((e) => e.event.type === 'overOpened')?.at ?? at),
      series: series.on ? series.name : null,
      units: units.map((u) => ({
        entry: u.entry,
        name: u.name,
        // Names are copied, so past results outlive the roster.
        players: u.players.map((p) => store?.playerName(p) ?? p),
        runs: byName.get(u.name)?.runs ?? 0,
        thalas: byName.get(u.name)?.thalas ?? 0,
      })),
      // Before the Super Ball is played there is no winner yet.
      outcome: result && result.kind !== 'superBall' ? result : { kind: 'tied' },
    };
  }

  /** The held press in the host's words ("Reveal 2 to 7"), or null. */
  heldLabel(): string | null {
    return this.held?.label ?? null;
  }

  /**
   * When the unit in began its turn, on the server's clock (admin's time at the crease):
   * the timeout's end for the first, the last lock or Timed out for the rest, the
   * Super Ball's start there. Read from the log, so Undo and a reload keep it. Null
   * when nobody is in.
   */
  turnSince(): number | null {
    const s = this.state;
    const turn = s.scene === 'superBall' ? s.superBall : stageOf(s) === 'answers' ? currentOver(s) : null;
    if (!turn || !unitIn(turn.order, turn.calls)) return null;
    for (let i = this.log.entries.length - 1; i >= 0; i -= 1) {
      const { at, event } = this.log.entries[i]!;
      if (TURN_STARTS.has(event.type)) return at;
    }
    return null;
  }

  /** Whether the room is still watching something move. */
  busy(): boolean {
    return this.now() < this.busyUntil;
  }

  /** Runs a held press whose roll has ended. Its timer calls this; so may a test with its own clock. */
  tick(): void {
    const h = this.held;
    if (!h) return;
    if (this.now() < this.busyUntil) return this.schedule();
    this.held = null;
    this.clearHeldTimer();
    // Pressed from this state: if anything moved since, the press is stale and simply goes.
    const outcome = h.kind === 'command' ? this.command(h.command, 'admin') : this.undo(h.seq);
    if (!outcome.ok) this.changed();
  }

  close(): void {
    this.clock.stop();
    this.clearHeldTimer();
    this.listeners.clear();
  }

  private hold(held: Held): Outcome {
    this.held = held;
    this.schedule();
    this.changed();
    return { ok: true };
  }

  private schedule(): void {
    this.clearHeldTimer();
    this.heldTimer = setTimeout(() => this.tick(), Math.max(0, this.busyUntil - this.now()));
  }

  private dropHeld(): void {
    if (!this.held) return;
    this.held = null;
    this.clearHeldTimer();
    this.changed();
  }

  private clearHeldTimer(): void {
    if (this.heldTimer) clearTimeout(this.heldTimer);
    this.heldTimer = null;
  }

  private env(): Env {
    return { seed: Math.floor(this.random() * 2 ** 32), at: this.now() };
  }

  private apply(event: GameEvent): void {
    const before = this.state;
    const at = this.now();
    this.log.append({ at, event });
    this.state = reduce(before, event);
    this.busyUntil = Math.max(this.busyUntil, at + busyMs(before, this.state, event));
    const guest = event.type === 'orderSet' ? this.guest() : null;
    if (guest) this.options.store!.setHost(this.testId()!, guest.name);
    if (event.type === 'playClosed') {
      const record = this.testRecord(at);
      if (record) this.options.store?.recordTest(record);
    }
    this.changed();
  }

  /** The clock hit 0: end the timeout as if the host had pressed it. */
  private endTimeout(): void {
    const over = currentOver(this.state);
    if (this.state.scene !== 'over' || over?.timeout.status !== 'running') return;
    const decision = decide(this.state, { type: 'timeoutEnd', seq: this.state.seq }, this.env());
    if (decision.ok) this.apply(decision.event);
  }

  private changed(storeOnly = false): void {
    if (!this.popupAllowed()) this.popup = null;
    if (!this.sheetAllowed()) this.sheet = false;
    if (!storeOnly) this.clock.sync(this.state);
    for (const listener of this.listeners) listener(this.state, { storeOnly });
  }
}

/** A pop-up as a page may send it; undefined for anything else. */
function popupOf(raw: unknown): Popup | undefined {
  const { kind, text } = (raw ?? {}) as { kind?: unknown; text?: unknown };
  if (kind === 'letters' || kind === 'ladder' || kind === 'alphabet') return { kind };
  if (kind !== 'note' || typeof text !== 'string') return undefined;
  const line = noteLine(text);
  return line ? { kind, text: line } : undefined;
}

/** The scenes the answer sheet may cover: the ones between overs. */
const SHEET_SCENES: ReadonlySet<GameState['scene']> = new Set(['board', 'tea', 'final', 'closed']);

/** Events after which the next unit is in. */
const TURN_STARTS: ReadonlySet<GameEvent['type']> = new Set(['timeoutEnded', 'answerLocked', 'timedOut', 'superBallStarted']);

function isCommandShape(raw: unknown): raw is { type: string; seq: number } {
  return (
    typeof raw === 'object' &&
    raw !== null &&
    typeof (raw as { type?: unknown }).type === 'string' &&
    typeof (raw as { seq?: unknown }).seq === 'number'
  );
}
