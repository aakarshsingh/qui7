/**
 * Figures on tins, hung from a rail, as on a manual scoreboard. `Tins` is a
 * total: three pegs, the figures on the right, the minus on a tin of its own,
 * bare pegs where there is nothing to hang. When the value changes live
 * (`animate`), only the tins that differ are swapped, together: the old one
 * drops off, the new one drops on and swings. Otherwise it is drawn in place,
 * so a reload never replays motion. `Rail` and `Tin` hang single numbers (5, 6
 * and 7 at Tea).
 */
import type { ComponentChildren } from 'preact';
import { useRef, useState } from 'preact/hooks';
import { runsText } from '../shared/runs';

export type TinTone = 'white' | 'yellow' | 'claret';

export function Rail({ label, class: cls, children }: { label?: string; class?: string; children: ComponentChildren }) {
  return (
    <span class={`tins ${cls ?? ''}`} role={label ? 'img' : undefined} aria-label={label}>
      {children}
    </span>
  );
}

/** One peg with its tin. */
export function Tin({ tone = 'white', children }: { tone?: TinTone; children: ComponentChildren }) {
  return (
    <span class="peg">
      <span class={`tin ${tone}`}>{children}</span>
    </span>
  );
}

/** What hangs on each peg, left to right; '' is a bare peg. */
export function figures(value: number | null, pegs: number): string[] {
  const text = value === null ? [] : [...runsText(value, { plus: false })];
  return [...Array<string>(Math.max(0, pegs - text.length)).fill(''), ...text];
}

interface Peg {
  figure: string;
  /** Counts this peg's changes, so only a changed tin is drawn anew. */
  n: number;
  /** The figure that was taken down live; undefined when drawn in place. */
  was?: string;
}

export function Tins({
  value,
  pegs = 3,
  tone = 'white',
  animate = false,
  class: cls,
}: {
  /** null hangs nothing. */
  value: number | null;
  pegs?: number;
  tone?: TinTone;
  /** Swap the tins that differ when the value changes. */
  animate?: boolean;
  class?: string;
}) {
  const now = figures(value, pegs);
  const hung = useRef<Peg[]>(now.map((figure) => ({ figure, n: 0 })));
  if (now.length !== hung.current.length || now.some((f, i) => f !== hung.current[i]!.figure)) {
    const before = hung.current;
    const from = before.length - now.length; // pegs line up from the right
    hung.current = now.map((figure, i) => {
      const old = before[i + from] ?? { figure: '', n: 0 };
      if (old.figure === figure) return old;
      return { figure, n: old.n + 1, was: animate ? old.figure : undefined };
    });
  }
  const [, redraw] = useState(0);
  /** The old tin has dropped: take it away. */
  const dropped = (peg: Peg) => {
    peg.was = '';
    redraw((r) => r + 1);
  };

  return (
    <Rail label={value === null ? 'No total' : runsText(value, { plus: false })} class={cls}>
      {hung.current.map((peg, i) => (
        <span class="peg" key={i - now.length}>
          {peg.was ? (
            <span key={`off-${peg.n}`} class={`tin off ${tone}`} onAnimationEnd={() => dropped(peg)}>
              {peg.was}
            </span>
          ) : null}
          {peg.figure ? (
            <span key={`on-${peg.n}`} class={`tin ${tone} ${peg.was === undefined ? '' : 'swing'}`}>
              {peg.figure}
            </span>
          ) : null}
        </span>
      ))}
    </Rail>
  );
}
