/**
 * The card's team board, as pure rules: when every score of an over is in, the
 * order the board sorts into, and which boards move to get there. The game page
 * draws from these and the server times its busy window by them.
 */
import { XI } from './vocab';

/** Every score is in after the Wides step when there is one, else after row 11. */
export const everyScoreIn = ({ hasWides, widesShown, revealed }: { hasWides: boolean; widesShown: boolean; revealed: number }): boolean =>
  hasWides ? widesShown : revealed >= XI;

/** By total, then Thalas, then batting order. `batting` lists the teams in batting order. */
export function sortBoard(batting: readonly string[], runs: Record<string, number>, thalas: Record<string, number>): string[] {
  const at = new Map(batting.map((unit, i) => [unit, i]));
  return [...batting].sort(
    (a, b) => (runs[b] ?? 0) - (runs[a] ?? 0) || (thalas[b] ?? 0) - (thalas[a] ?? 0) || at.get(a)! - at.get(b)!,
  );
}

export interface BoardMove {
  /** The board that slides up to its place, in front of the rest. */
  unit: string;
  /** The order once it has. */
  order: string[];
}

/** From one order to another: one board at a time from the top, the rest making room. */
export function boardMoves(from: readonly string[], to: readonly string[]): BoardMove[] {
  const moves: BoardMove[] = [];
  let order = [...from];
  to.forEach((unit, place) => {
    if (order[place] === unit) return;
    order = order.filter((u) => u !== unit);
    order.splice(place, 0, unit);
    moves.push({ unit, order: [...order] });
  });
  return moves;
}
