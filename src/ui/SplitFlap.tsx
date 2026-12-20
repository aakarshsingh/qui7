/**
 * A split-flap display, as on the old departure boards: each cell ticks
 * through letters and settles, left to right. A locked slot ticks through
 * plain letters, then a shutter comes down over it; it never shows its theme.
 */
import { useEffect, useState } from 'preact/hooks';
import { FLAP_SETTLE_MS, FLAP_TICK_MS } from '../shared/motion';
import { Shutter } from './Shutter';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ&';
const randomLetter = () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]!;

export interface SplitFlapProps {
  /** Final text; ignored when locked. */
  text: string;
  locked?: boolean;
  /** Width in cells, so a board lines up. */
  cells: number;
  animate?: boolean;
  /** Wait before this row starts ticking. */
  delayMs?: number;
  /** Total time to settle. */
  settleMs?: number;
  /** Smaller cells, in px, for a narrow board (the toss's names, 16F3); the board's own size otherwise. */
  cellPx?: { w: number; h: number };
}

export function SplitFlap({ text, locked = false, cells, animate = false, delayMs = 0, settleMs = FLAP_SETTLE_MS, cellPx }: SplitFlapProps) {
  const target = locked ? '' : text.toUpperCase().slice(0, cells).padEnd(cells, ' ');
  const [shown, setShown] = useState<string[] | null>(animate ? Array.from({ length: cells }, () => ' ') : null);

  useEffect(() => {
    if (!animate) {
      setShown(null);
      return;
    }
    const start = performance.now() + delayMs;
    // Cell i settles at a staggered time; until then it shows random letters.
    const settleAt = (i: number) => start + (settleMs * (i + 1)) / (cells + 1);
    const timer = setInterval(() => {
      const now = performance.now();
      if (now < start) return;
      const next = Array.from({ length: cells }, (_, i) => {
        if (now >= settleAt(i)) return locked ? ' ' : target[i]!;
        return target[i] === ' ' && !locked ? ' ' : randomLetter();
      });
      setShown(next);
      if (now >= settleAt(cells - 1)) {
        clearInterval(timer);
        setShown(null);
      }
    }, FLAP_TICK_MS);
    return () => clearInterval(timer);
  }, [animate, text, locked, cells, delayMs, settleMs]);

  const settled = shown === null;
  // A smaller cell keeps the board's look: the split a hair above the middle, the letter about 3/4 of the height.
  const size = cellPx
    ? {
        width: `${cellPx.w}px`,
        height: `${cellPx.h}px`,
        background: `linear-gradient(var(--g-claret) ${cellPx.h / 2 - 1}px, var(--g-board) ${cellPx.h / 2 - 1}px ${cellPx.h / 2 + 1}px, var(--g-claret) ${cellPx.h / 2 + 1}px)`,
      }
    : undefined;
  if (locked && settled) {
    return (
      <span class="flap locked" style={{ position: 'relative' }}>
        {Array.from({ length: cells }, (_, i) => (
          <span key={i} class="cell space" style={size} />
        ))}
        <span class={`flap-shutter ${animate ? 'down' : ''}`} style={{ position: 'absolute', inset: 0, display: 'grid' }}>
          <Shutter />
        </span>
      </span>
    );
  }
  const chars = shown ?? [...target];
  return (
    <span class="flap" aria-label={locked ? 'Locked' : text} style={cellPx ? { gap: '4px', fontSize: `${Math.round(cellPx.h * 0.75)}px` } : undefined}>
      {chars.map((c, i) => (
        <span key={i} class={`cell ${c === ' ' ? 'space' : ''} ${!settled ? 'ticking' : ''}`} style={{ '--dur': `${FLAP_TICK_MS}ms`, ...size }}>
          {c}
        </span>
      ))}
    </span>
  );
}
