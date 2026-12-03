/**
 * A mechanical runs counter: each digit is a drum that rolls to the next
 * figure. When the value changes live, it steps through every value in
 * between, so 12 → 17 visibly rolls 13, 14, 15, 16, 17 (down works too).
 * Without `animate` it jumps straight to the value.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { ROLL_MAX_MS, ROLL_STEP_MS } from '../shared/motion';

const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

function Drum({ digit, stepMs }: { digit: number; stepMs: number }) {
  return (
    <span class="digit">
      <span class="strip" style={{ transform: `translateY(${-digit}em)`, '--dur': `${stepMs}ms` }}>
        {DIGITS.map((d) => (
          <span key={d}>{d}</span>
        ))}
      </span>
    </span>
  );
}

export function Counter({ value, animate = false, minDigits = 1 }: { value: number; animate?: boolean; minDigits?: number }) {
  const [shown, setShown] = useState(value);
  const shownRef = useRef(value);
  const steps = Math.max(1, Math.abs(value - shownRef.current));
  // Each step takes ROLL_STEP_MS, but a whole roll never takes longer than ROLL_MAX_MS.
  const stepMs = Math.min(ROLL_STEP_MS, ROLL_MAX_MS / steps);

  useEffect(() => {
    if (!animate) {
      shownRef.current = value;
      setShown(value);
      return;
    }
    const timer = setInterval(() => {
      const current = shownRef.current;
      if (current === value) {
        clearInterval(timer);
        return;
      }
      const next = current + (value > current ? 1 : -1);
      shownRef.current = next;
      setShown(next);
    }, stepMs);
    return () => clearInterval(timer);
  }, [value, animate]);

  const digits = String(Math.abs(shown)).padStart(minDigits, '0').split('').map(Number);
  return (
    <span class="counter" aria-label={String(value)}>
      <span class="sign">{shown < 0 ? '−' : shown > 0 ? '' : ''}</span>
      {digits.map((d, i) => (
        <Drum key={digits.length - i} digit={d} stepMs={stepMs} />
      ))}
    </span>
  );
}
