/**
 * The units' plates for an over: name, Thala jerseys, runs, and the answer
 * the host locked for them, with its DRS mark. The words and the DRS arrive
 * together, only once locked. The bat marks the unit in. In stage 2 the
 * plates stand in a column in batting order; in stage 3 the same plates
 * slide right and become the scoreboard. During the reveal each plate gets a
 * runs chip, labelled "This over" (a DRS save shows its cost struck through,
 * then 0), its "Total" rolls (Phase 14C), and the panel re-sorts by runs (the
 * caller passes the order), sliding the plates to their new places.
 * With `hang`, plates hang in one by one; with `live`, changes move.
 */
import { useRef } from 'preact/hooks';
import { HANG_IN_MS } from '../shared/motion';
import type { CallView } from '../shared/views';
import { Counter } from './Counter';
import { BatIcon, JerseyIcon } from './icons';
import { useMorph } from './morph';
import { HANG_MS } from './Plate';
import { runsText } from './Scorecard';

/** The first plate waits for the scatter to get going. */
const FIRST_PLATE_MS = 300;
/** Plates slide to their new places when the panel re-sorts. */
const RESORT_MS = 600;
/** Names longer than this (up to 16) are set a size smaller, so they aren't cut. */
const LONG_NAME = 12;

export interface Chip {
  key: string;
  runs: number;
  /** DRS saved this call: what it would have cost, shown struck through before the 0 (F4). */
  cost?: number;
}

export interface AnswersPanelProps {
  /** Top to bottom: batting order, or by runs once the reveal starts. */
  order: string[];
  calls: Record<string, CallView>;
  /** The unit whose turn it is; the bat marks it. */
  unitIn: string | null;
  runs: Record<string, number>;
  thalas?: Record<string, number>;
  chips?: Record<string, Chip[]>;
  hang?: boolean;
  live?: boolean;
}

export function AnswersPanel({ order, calls, unitIn, runs, thalas = {}, chips = {}, hang = false, live = false }: AnswersPanelProps) {
  const root = useRef<HTMLDivElement>(null);
  useMorph(root, order.join(' '), live, RESORT_MS);
  // Jerseys already earned when the panel first appeared are drawn still; later ones pop in.
  const earned = useRef<Record<string, number> | null>(null);
  earned.current ??= { ...thalas };

  return (
    <div class="answers-panel" ref={root}>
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
              <span class="unit-id">
                {unit === unitIn ? <BatIcon class="bat" title="In" /> : null}
                <b class={`unit-name ${unit.length > LONG_NAME ? 'long' : ''}`}>{unit}</b>
                <span class="unit-jerseys">
                  {Array.from({ length: thalas[unit] ?? 0 }, (_, j) => (
                    <JerseyIcon key={j} title="Thala" class={live && j >= (earned.current![unit] ?? 0) ? 'pop' : ''} />
                  ))}
                </span>
              </span>
              <span class="unit-runs">
                <span class="unit-k">Total</span>
                <Counter value={runs[unit] ?? 0} animate={live} />
              </span>
            </span>
            <span class="unit-line">
              <span class="unit-say">
                <span class="unit-said">{call ? (call.timedOut ? 'Timed out' : call.text) : ''}</span>
                {call?.drs ? <span class="drs">DRS</span> : null}
              </span>
              {chips[unit]?.length ? (
                <span class="unit-over">
                  <span class="unit-k">This over</span>
                  {chips[unit].map((c) => (
                    <span key={c.key} class={`chip ${c.runs > 0 ? 'up' : c.runs < 0 ? 'down' : 'zero'} ${c.cost ? 'saved' : ''} ${live ? 'chip-in' : ''}`}>
                      {c.cost ? <s class="chip-cost">{runsText(c.cost)}</s> : null}
                      {runsText(c.runs)}
                    </span>
                  ))}
                </span>
              ) : null}
            </span>
          </div>
        );
      })}
    </div>
  );
}
