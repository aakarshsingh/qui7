/**
 * The game windows, and which one is the show window: the one the host shares,
 * and the only one that plays sound (first-game feedback 3). Players may open
 * the game link too; their windows stay silent and never speak for the show.
 *
 * Each page names itself with an id it keeps through a reload. The first
 * window to connect is the show window, and stays so through reloads, a lost
 * link and a server restart. When it has been gone for GRACE_MS the first one
 * connected takes over; after LONE_MS, if that is the only window there is.
 * Admin can choose another at any time.
 */
import type { GameWindowView } from '../shared/views';

/** A game window's sound: off, on, or on but blocked by the browser. */
export type SoundState = 'on' | 'off' | 'blocked';

/** The show window may be gone this long (a reload, a lost link) before another takes its place. */
export const GRACE_MS = 60_000;
/** A window on its own waits only this long: longer than a reload takes. */
export const LONE_MS = 5_000;

interface Win<S> {
  socket: S;
  id: string;
  /** "Window 2" in admin: one number per page, kept through its reloads. */
  n: number;
  since: number;
  sound: SoundState;
}

export class GameWindows<S> {
  private readonly open = new Map<S, Win<S>>();
  private readonly numbers = new Map<string, { n: number; since: number }>();
  /** When the chosen window was last seen to be gone; null while it is here. */
  private goneAt: number | null;

  constructor(
    /** The show window's id, kept by the store. */
    private readonly chosen: { get: () => string | null; set: (id: string) => void },
    private readonly now: () => number = Date.now,
  ) {
    this.goneAt = now();
  }

  add(socket: S, id: string): void {
    const known = this.numbers.get(id) ?? { n: this.numbers.size + 1, since: this.now() };
    this.numbers.set(id, known);
    this.open.set(socket, { socket, id, ...known, sound: 'off' });
    this.settle();
  }

  /** Whether the socket was a game window. */
  remove(socket: S): boolean {
    const win = this.open.get(socket);
    if (!win) return false;
    this.open.delete(socket);
    if (win.id === this.chosen.get() && !this.here(win.id)) this.goneAt = this.now();
    return true;
  }

  /** Whether that is news. */
  setSound(socket: S, sound: SoundState): boolean {
    const win = this.open.get(socket);
    if (!win || win.sound === sound) return false;
    win.sound = sound;
    return true;
  }

  /** Admin's choice, by the window's number; false if it isn't connected. */
  choose(n: unknown): boolean {
    const win = [...this.open.values()].find((w) => w.n === n);
    if (!win) return false;
    this.chosen.set(win.id);
    this.goneAt = null;
    return true;
  }

  /** The show window's socket, or null when there is none. */
  show(): S | null {
    this.settle();
    const id = this.chosen.get();
    const mine = id === null ? undefined : this.here(id);
    // The only window there is plays meanwhile; the chosen one, if it comes back, has the show again.
    return (mine ?? (this.open.size === 1 && this.gone() >= LONE_MS ? this.first() : undefined))?.socket ?? null;
  }

  /** With windows open but no show window: how long until another may take over, else null. */
  waitMs(): number | null {
    if (this.open.size === 0 || this.show() !== null) return null;
    return (this.open.size === 1 ? LONE_MS : GRACE_MS) - this.gone();
  }

  sound(): SoundState | 'none' {
    const show = this.show();
    return show === null ? 'none' : this.open.get(show)!.sound;
  }

  /** Every game window, for admin, in the order they were numbered. */
  list(): GameWindowView[] {
    const show = this.show();
    return [...this.open.values()].sort((a, b) => a.n - b.n).map((w) => ({ n: w.n, since: w.since, show: w.socket === show }));
  }

  clear(): void {
    this.open.clear();
  }

  /** How long the chosen window has been away. */
  private gone(): number {
    return this.goneAt === null ? 0 : this.now() - this.goneAt;
  }

  private first(): Win<S> | undefined {
    return this.open.values().next().value;
  }

  private here(id: string): Win<S> | undefined {
    return [...this.open.values()].find((w) => w.id === id);
  }

  /** Gives the show to the first window connected once the chosen one is gone for good, or none was ever chosen. */
  private settle(): void {
    const id = this.chosen.get();
    if (id !== null && this.here(id)) {
      this.goneAt = null;
      return;
    }
    this.goneAt ??= this.now();
    const first = this.first();
    if (first && (id === null || this.gone() >= GRACE_MS)) {
      this.chosen.set(first.id);
      this.goneAt = null;
    }
  }
}
