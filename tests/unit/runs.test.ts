import { describe, expect, it } from 'vitest';
import { runsText } from '../../src/shared/runs';

describe('runsText', () => {
  it('writes runs with their sign: a plus, a real minus, a bare 0', () => {
    expect([3, 20, -5, -10, 0, -0].map((n) => runsText(n))).toEqual(['+3', '+20', '−5', '−10', '0', '0']);
  });

  it('writes a total without the plus', () => {
    expect([12, -4, 0].map((n) => runsText(n, { plus: false }))).toEqual(['12', '−4', '0']);
  });
});
