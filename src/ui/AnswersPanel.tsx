/**
 * The units' rows for an over, three things on a line: the name board, with
 * what the team said, its DRS mark and its Thala jerseys; what this over did to
 * them, painted on the ground; and their total on tins. The words and the DRS
 * arrive together, only once locked. The bat, under the name, marks the unit in.
 * In stage 2 the rows stand in a column in batting order; in stage 3 the same
 * rows slide right and become the scoreboard (`card`), with "This over" and the
 * stripe. A DRS save shows its cost struck above the 0. The caller passes the
 * order; a new one slides the rows to their places. With `hang`, rows hang in
 * one by one; with `live`, changes move.
 */
import { useRef } from 'preact/hooks';
import { CARD_MORPH_MS, HANG_IN_MS } from '../shared/motion';
import type { CallView } from '../shared/views';
import { BatIcon, Jerseys } from './icons';
import { useMorph } from './morph';
import { HANG_MS } from './Plate';
import { Fit, runsText } from './Scorecard';
import { Tins } from './Tins';

/** The first row waits for the scatter to get going. */
const FIRST_PLATE_MS = 300;
/** What a team said stays on one line down to this size, then wraps. */
const SAID_LINE_PX = 17;
/** Rows slide to their new places when the panel re-sorts. */
const RESORT_MS = 600;

export interface Chip {
  key: string;
  runs: number;
  /** DRS saved this call: what it would have cost, shown struck through before the 0. */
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
  /** On an over's card: This over and the stripe. */
  card?: boolean;
  hang?: boolean;
  live?: boolean;
}

export function AnswersPanel({ order, calls, unitIn, runs, thalas = {}, chips = {}, card = false, hang = false, live = false }: AnswersPanelProps) {
  const root = useRef<HTMLDivElement>(null);
  useMorph(root, order.join(' '), live, RESORT_MS);
  // Jerseys already earned when the panel first appeared are drawn still; later ones pop in.
  const earned = useRef<Record<string, number> | null>(null);
  earned.current ??= { ...thalas };
  // This over and the stripe wait for the rows to slide in, when the card arrives live.
  const arrived = useRef({ card, live: false });
  if (card && !arrived.current.card) arrived.current.live = live;
  arrived.current.card = card;
  const arrive = arrived.current.live ? 'arrive' : '';

  return (
    <div class={`answers-panel ${card ? 'scoring' : ''}`} ref={root} style={{ '--n': String(order.length), '--morph': `${CARD_MORPH_MS}ms` }}>
      <div class="units-head" data-morph="units-head">
        {card ? <span class={`k-over ${arrive}`}>This over </span> : null}
        <span class="k-total">Total</span>
      </div>
      {card ? <i class={`stripe ${arrive}`} /> : null}
      {order.map((unit, i) => {
        const call = calls[unit];
        const style = hang ? { '--dur': `${HANG_MS}ms`, '--delay': `${FIRST_PLATE_MS + i * HANG_IN_MS}ms` } : undefined;
        return (
          <div
            key={unit}
            class={`unit ${unit === unitIn ? 'in' : ''} ${call?.timedOut ? 'timed' : ''} ${hang ? 'hang' : ''}`}
            data-unit={unit}
            data-morph={`unit-${unit}`}
            style={style}
          >
            <span class="unit-board">
              <Fit class="unit-name">{unit}</Fit>
              <span class="unit-line">
                {unit === unitIn ? <BatIcon class="bat" title="In" /> : null}
                <Fit class="unit-said" linePx={SAID_LINE_PX}>{call ? (call.timedOut ? 'Timed out' : call.text) : ''}</Fit>
                {call?.drs ? <span class="drs">DRS</span> : null}
                <Jerseys count={thalas[unit] ?? 0} pop={(j) => live && j >= (earned.current![unit] ?? 0)} />
              </span>
            </span>
            <span class="unit-over">
              {chips[unit]?.map((c) => (
                <span key={c.key} class={`chip ${c.runs > 0 ? 'up' : c.runs < 0 ? 'down' : 'zero'} ${c.cost ? 'saved' : ''} ${live ? 'chip-in' : ''}`}>
                  {c.cost ? <s class="chip-cost">{runsText(c.cost)}</s> : null}
                  <span class="chip-now">{runsText(c.runs)}</span>
                </span>
              ))}
            </span>
            <Tins value={runs[unit] ?? 0} animate={live} />
          </div>
        );
      })}
    </div>
  );
}
