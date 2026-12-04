/**
 * Batting order: the toss sets over 1's order; each later over rotates it
 * by one, so the lead passes round the units. Pure: the seed arrives with
 * the toss event.
 */
import { MAX_UNITS, MIN_UNITS, OVERS } from '../vocab';
import { seededRandom, shuffle } from './order';

/** The toss: a seeded shuffle of the units into over 1's batting order. */
export function tossOrder(units: readonly string[], seed: number): string[] {
  if (units.length < MIN_UNITS || units.length > MAX_UNITS) {
    throw new Error(`a Test has ${MIN_UNITS} to ${MAX_UNITS} units`);
  }
  return shuffle(units, seededRandom(seed));
}

/** Who bats in what order in `over` (1–7), from the toss order. */
export function battingOrder(toss: readonly string[], over: number): string[] {
  if (!Number.isInteger(over) || over < 1 || over > OVERS) throw new Error(`over must be 1 to ${OVERS}`);
  if (toss.length === 0) return [];
  const shift = (over - 1) % toss.length;
  return [...toss.slice(shift), ...toss.slice(0, shift)];
}
