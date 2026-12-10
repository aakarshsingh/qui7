/**
 * Setting the order of play: a seeded shuffle of the 7 themes into overs
 * 1–7. Overs 5–7 are locked until the Powerplay is confirmed; their themes
 * show only as a "Still to play" list in alphabetical order, which says
 * nothing about which over is which. Pure: the seed arrives with the event.
 */
import { OVERS, TEA_AFTER } from '../vocab';

/** mulberry32: a small, fast seeded generator returning [0, 1). */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher–Yates with the given generator; returns a new array. */
export function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** Overs after Tea are locked until the Powerplay is confirmed. */
export const isLocked = (over: number): boolean => over > TEA_AFTER;

export interface OrderOfPlay {
  /** Theme for over 1 … 7. */
  overs: string[];
  /** The locked themes, alphabetical. */
  stillToPlay: string[];
}

export function setOrderOfPlay(themes: readonly string[], seed: number): OrderOfPlay {
  if (themes.length !== OVERS) throw new Error(`the order of play needs exactly ${OVERS} themes`);
  const overs = shuffle(themes, seededRandom(seed));
  return { overs, stillToPlay: stillToPlay(overs.slice(TEA_AFTER)) };
}

/**
 * The locked themes for "Still to play": alphabetical, the same at every
 * showing, so the list gives nothing away. A fresh shuffle that kept each theme
 * out of its own over's place told the room the order in about two showings
 * (pentest 2026-12-10).
 */
export function stillToPlay(locked: readonly string[]): string[] {
  return [...locked].sort((a, b) => a.localeCompare(b));
}
