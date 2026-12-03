/**
 * The units' plates for an over, in batting order: name, runs, and the
 * answer the host locked for them, with its DRS mark. The words and the DRS
 * arrive together, only once locked. The bat marks the unit in. In stage 2
 * the plates stand in a column; in stage 3 the same plates slide right and
 * become the scoreboard. With `hang`, they hang in one by one.
 */
import { HANG_IN_MS } from '../shared/motion';
import type { CallView } from '../shared/views';
import { Counter } from './Counter';
import { BatIcon } from './icons';
import { HANG_MS } from './Plate';

/** The first plate waits for the scatter to get going. */
const FIRST_PLATE_MS = 300;

export interface AnswersPanelProps {
  order: string[];
  calls: Record<string, CallView>;
  /** The unit whose turn it is; the bat marks it. */
  unitIn: string | null;
  runs: Record<string, number>;
  hang?: boolean;
}

export function AnswersPanel({ order, calls, unitIn, runs, hang = false }: AnswersPanelProps) {
  return (
    <div class="answers-panel">
      {order.map((unit, i) => {
        const call = calls[unit];
        const style = hang ? { '--dur': `${HANG_MS}ms`, '--delay': `${FIRST_PLATE_MS + i * HANG_IN_MS}ms` } : undefined;
        return (
          <div
            key={unit}
            class={`plate unit ${unit === unitIn ? 'in' : ''} ${call?.timedOut ? 'timed' : ''} ${hang ? 'hang' : ''}`}
            data-unit={unit}
            data-morph={`unit-${unit}`}
            style={style}
          >
            <span class="unit-top">
              {unit === unitIn ? <BatIcon class="bat" title="In" /> : null}
              <b class="unit-name">{unit}</b>
              <span class="unit-runs">
                <Counter value={runs[unit] ?? 0} />
              </span>
            </span>
            <span class="unit-line">
              <span class="unit-said">{call ? (call.timedOut ? 'Timed out' : call.text) : ''}</span>
              {call?.drs ? <span class="drs">DRS</span> : null}
            </span>
          </div>
        );
      })}
    </div>
  );
}
