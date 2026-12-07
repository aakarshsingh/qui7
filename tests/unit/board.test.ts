import { describe, expect, it } from 'vitest';
import { boardMoves, everyScoreIn, sortBoard } from '../../src/shared/board';
import { SCORE_MS, SORT_BEAT_MS, SORT_MOVE_MS, SORT_STEP_MS, sortMs } from '../../src/shared/motion';

describe('the board', () => {
  it('has every score in after the Wides step when there is one, else after row 11', () => {
    expect(everyScoreIn({ hasWides: false, widesShown: false, revealed: 10 })).toBe(false);
    expect(everyScoreIn({ hasWides: false, widesShown: false, revealed: 11 })).toBe(true);
    expect(everyScoreIn({ hasWides: true, widesShown: false, revealed: 11 })).toBe(false);
    expect(everyScoreIn({ hasWides: true, widesShown: true, revealed: 11 })).toBe(true);
  });

  it('sorts by total, then Thalas, then batting order', () => {
    const runs = { A: 5, B: 9, C: 5, D: 5 };
    expect(sortBoard(['A', 'B', 'C', 'D'], runs, { C: 1 })).toEqual(['B', 'C', 'A', 'D']);
  });

  it('moves one board at a time from the top; teams already in place never lead a move', () => {
    expect(boardMoves(['A', 'B', 'C', 'D'], ['A', 'B', 'C', 'D'])).toEqual([]);
    // As in the demo: D to the top, then C, and the rest have made room.
    expect(boardMoves(['A', 'B', 'C', 'D'], ['D', 'C', 'A', 'B'])).toEqual([
      { unit: 'D', order: ['D', 'A', 'B', 'C'] },
      { unit: 'C', order: ['D', 'C', 'A', 'B'] },
    ]);
    expect(boardMoves(['A', 'B', 'C'], ['A', 'C', 'B'])).toEqual([{ unit: 'C', order: ['A', 'C', 'B'] }]);
  });

  it('times the sort by the boards that move', () => {
    expect(sortMs(0)).toBe(0);
    expect(sortMs(1)).toBe(SORT_BEAT_MS + SORT_MOVE_MS);
    expect(sortMs(3)).toBe(SORT_BEAT_MS + 2 * SORT_STEP_MS + SORT_MOVE_MS);
    expect(SCORE_MS).toBe(1_680); // a 900ms pause, then the tins, still by 780
  });
});
