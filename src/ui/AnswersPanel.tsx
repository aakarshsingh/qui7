/**
 * The units' rows for an over, three things on a line: the name board, with
 * what the team said, its DRS mark and its Thala jerseys; what this over did to
 * them, painted on the ground; and their total on tins. The words and the DRS
 * arrive together, only once locked. The bat, under the name, marks the unit in.
 * In stage 2 the rows stand in a column in batting order, with no totals, since
 * the order isn't a ranking (T7); in stage 3 the same rows slide right and
 * become the scoreboard (`card`), and This over, the stripe and the tins arrive. A DRS save shows its cost struck above the 0. The caller passes the
 * order and the totals, and says when they move; a new order slides the rows
 * to their places. With `hang`, rows hang in
 * one by one; with `live`, changes move.
 */
import '../styles/marks.css';
import { useEffect, useRef, useState } from 'preact/hooks';
import { CARD_MORPH_MS, HANG_IN_MS, SORT_MOVE_MS } from '../shared/motion';
import type { CallView } from '../shared/views';
import { BatIcon, Jerseys } from './icons';
import { prefersReducedMotion, useMorph } from './morph';
import { HANG_MS } from './Plate';
import { Fit, runsText } from './Scorecard';
import { Tins } from './Tins';

/** The first row waits for the scatter to get going. */
const FIRST_PLATE_MS = 300;
/** The fade that brings This over, the stripe and the tins in, ending a little after the rows settle (index.html). */
const ARRIVE_MS = 300;
/** What a team said stays on one line down to this size, then wraps. */
const SAID_LINE_PX = 17;

/** DRS still in hand: outlined in green, there to use; `spent`, the same mark faded and struck through. The call itself is a filled white board (`.drs`). */
export const DrsBadge = ({ spent = false }: { spent?: boolean }) => (
  <span class={spent ? 'drs-spent' : 'drs-hand'} role="img" aria-label={spent ? 'DRS used' : 'DRS still in hand'} title={spent ? 'DRS used' : 'DRS still in hand'}>
    DRS
  </span>
);

/**
 * The batting order across the top of the question, before and during the 77
 * (game 2 feedback): who is first in, and whose DRS is still in hand. It stands
 * still, so a glance is enough; a pop-up takes its place while it is up.
 */
export function BattingStrip({ order, drsInHand }: { order: readonly string[]; drsInHand: readonly string[] }) {
  return (
    <div class={`bat-strip ${order.length >= FULL_STRIP ? 'full' : ''}`} role="group" aria-label="Batting order">
      <span class="k">Batting order</span>
      {order.map((unit, i) => (
        // A wide name gets a wider slot; the usual ones are all alike.
        <div key={unit} class={`bat-slot ${i === 0 ? 'first' : ''}`} data-unit={unit} style={{ flexGrow: Math.max(9, breadth(unit)) }}>
          <span class="bat-n">{i + 1}</span>
          <span class="bat-who">
            <Fit class="bat-name">{unit}</Fit>
            {i === 0 ? <span class="bat-tag">First in</span> : null}
          </span>
          <DrsBadge spent={!drsInHand.includes(unit)} />
        </div>
      ))}
    </div>
  );
}

/** With five teams the strip drops its heading: the numbers say it, and the names need the room. */
const FULL_STRIP = 5;
/** About how wide a name is set, in ordinary letters. */
const breadth = (name: string) => [...name].reduce((n, c) => n + (c === 'W' || c === 'M' ? 1.6 : c === 'I' ? 0.5 : 1), 0);

export interface Chip {
  key: string;
  runs: number;
  /** DRS saved this call: what it would have cost, shown struck through before the 0. */
  cost?: number;
}

export interface AnswersPanelProps {
  /** Top to bottom: batting order, or sorted once every score is in. */
  order: string[];
  calls: Record<string, CallView>;
  /** The unit whose turn it is; the bat marks it. */
  unitIn: string | null;
  /** Totals on the tins. */
  runs: Record<string, number>;
  /** A changed total swaps its tins in view. */
  swap?: boolean;
  /** The row sliding to its place, in front of the rest. */
  moving?: string | null;
  thalas?: Record<string, number>;
  chips?: Record<string, Chip[]>;
  /** On an over's card: This over and the stripe. */
  card?: boolean;
  /** The total tins and their heading; an over shows them only with its card (T7). */
  totals?: boolean;
  /** The heading over the runs column on a card: "This over", or "Super Ball" (T18). */
  overLabel?: string;
  /** The teams with their DRS still in hand: a badge beside the name until it is called (first-game feedback 6). */
  drsInHand?: readonly string[];
  hang?: boolean;
  live?: boolean;
}

export function AnswersPanel({ order, calls, unitIn, runs, swap = false, moving = null, thalas = {}, chips = {}, card = false, totals = true, overLabel = 'This over', drsInHand = [], hang = false, live = false }: AnswersPanelProps) {
  const root = useRef<HTMLDivElement>(null);
  // With reduced motion the rows simply change places.
  useMorph(root, order.join(' '), live && !prefersReducedMotion(), SORT_MOVE_MS);
  // Jerseys and runs already there when drawn still never move later; new ones pop or drop in.
  const earned = useRef<Record<string, number> | null>(null);
  if (!live || !earned.current) earned.current = { ...thalas };
  const still = useRef(new Set<string>());
  if (!live) for (const [unit, list] of Object.entries(chips)) for (const c of list) still.current.add(`${unit} ${c.key}`);
  // This over and the stripe wait for the rows to slide in, when the card arrives live; so do the tins and
  // Total, unless they were up already (the Super Ball's level totals). Once in, the fade is dropped, so a
  // row moved in the sort never plays it again.
  const arrived = useRef({ card, totals, live: false, tins: false });
  if (card && !arrived.current.card) {
    arrived.current.live = live;
    arrived.current.tins = live && !arrived.current.totals;
  }
  arrived.current.card = card;
  arrived.current.totals = totals;
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!card || !arrived.current.live) return;
    const t = setTimeout(() => setSettled(true), CARD_MORPH_MS + ARRIVE_MS);
    return () => clearTimeout(t);
  }, [card]);
  const arrive = arrived.current.live && !settled ? 'arrive' : '';
  const tinsArrive = arrived.current.tins && !settled ? 'arrive' : '';
  // Who follows the team in, in words, so nobody has to ask (game 2 feedback).
  const nextIn = unitIn ? order.slice(order.indexOf(unitIn) + 1).find((u) => !calls[u]) : undefined;

  return (
    <div class={`answers-panel ${card ? 'scoring' : ''}`} ref={root} style={{ '--n': String(order.length), '--morph': `${CARD_MORPH_MS}ms` }}>
      <div class="units-head" data-morph="units-head">
        {card ? <span class={`k-over ${arrive}`}>{overLabel} </span> : null}
        {totals ? <span class={`k-total ${tinsArrive}`}>Total</span> : null}
      </div>
      {/* in front of every row, the moving one too */}
      {card ? <i class={`stripe ${arrive}`} style={{ zIndex: 3 }} /> : null}
      {order.map((unit, i) => {
        const call = calls[unit];
        const style = hang ? { '--dur': `${HANG_MS}ms`, '--delay': `${FIRST_PLATE_MS + i * HANG_IN_MS}ms` } : undefined;
        return (
          <div
            key={unit}
            class={`unit ${unit === unitIn ? 'in' : ''} ${unit === moving ? 'moving' : ''} ${call?.timedOut ? 'timed' : ''} ${hang ? 'hang' : ''}`}
            data-unit={unit}
            data-morph={`unit-${unit}`}
            style={unit === moving ? { ...style, position: 'relative', zIndex: 2 } : style}
          >
            <span class="unit-board">
              <span class="unit-top">
                <Fit class="unit-name">{unit}</Fit>
                {drsInHand.includes(unit) ? <DrsBadge /> : null}
              </span>
              <span class="unit-line">
                {unit === unitIn ? <BatIcon class="bat" title="In" /> : null}
                <Fit class="unit-said" linePx={SAID_LINE_PX}>{call ? (call.timedOut ? 'Timed out' : call.text) : ''}</Fit>
                {unit === unitIn ? <span class="turn-tag now">In now</span> : unit === nextIn ? <span class="turn-tag">Next</span> : null}
                {call?.drs ? <span class="drs">DRS</span> : null}
                <Jerseys count={thalas[unit] ?? 0} pop={(j) => live && j >= (earned.current![unit] ?? 0)} />
              </span>
            </span>
            <span class="unit-over">
              {chips[unit]?.map((c) => (
                <span key={c.key} class={`chip ${c.runs > 0 ? 'up' : c.runs < 0 ? 'down' : 'zero'} ${c.cost ? 'saved' : ''} ${still.current.has(`${unit} ${c.key}`) ? '' : 'chip-in'}`}>
                  {c.cost ? <s class="chip-cost">{runsText(c.cost)}</s> : null}
                  <span class="chip-now">{runsText(c.runs)}</span>
                </span>
              ))}
            </span>
            {/* without totals, an empty slot keeps the row's columns, so it slides the same way */}
            {totals ? <Tins value={runs[unit] ?? 0} animate={swap} class={tinsArrive} /> : <span class="tins-slot" />}
          </div>
        );
      })}
    </div>
  );
}
