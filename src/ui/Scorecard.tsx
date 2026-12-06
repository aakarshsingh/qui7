/**
 * The scorecard: the XI as eleven plates, then the Wides line, with the runs
 * each row is worth. Rows carry an answer only once flipped; until then they
 * are empty plates, or lamps (no names) once the over is lit; the Wides line
 * lamps too when the over has Wides. Timed out is never on the Wides line.
 *
 * The page decides how many rows are flipped (`flipped`), so a wave can turn
 * one row at a time even though the server reveals it at once. Motion only
 * where asked: `hang` hangs the rows in (the card arriving live), `lampsLive`
 * warms the lamps top to bottom (after the card has settled, when it hangs in),
 * and `flippedLive` lists the rows that turned
 * while the room watched, which hang in with their answer.
 */
import { CARD_SETTLE_MS, LAMP_SPREAD, LAMP_WARM_MS } from '../shared/motion';
import type { RowView, WideView } from '../shared/views';
import { POWERPLAY_FACTOR, TAIL, TOP_ORDER, WIDE_RUNS } from '../shared/vocab';
import { Lamp } from './Lamp';
import { HANG_MS, Plate, type PlateTone } from './Plate';

/** Rows drop one after another, after the card frame is in. */
const FIRST_ROW_MS = 500;
const ROW_STAGGER_MS = 70;

export const runsText = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');

const isTail = (rank: number) => (TAIL as readonly number[]).includes(rank);

/** A flipped row: gold for a hit in the top seven, red for a call in the tail, plain otherwise. */
function flippedTone(row: RowView): PlateTone {
  if (!row.hits || row.hits.length === 0) return isTail(row.rank) ? 'tail' : 'plain';
  return row.rank <= TOP_ORDER ? 'hit' : 'lit';
}

export interface ScorecardProps {
  rows: RowView[];
  /** The figure's column label, e.g. Population. */
  measure: string;
  wides: WideView[];
  widesShown: boolean;
  /** The over has Wides and is lit: the Wides line lamps until they are shown. */
  widesLit?: boolean;
  powerplay: boolean;
  /** Rows turned so far (0 to 11). */
  flipped?: number;
  hang?: boolean;
  lampsLive?: boolean;
  flippedLive?: ReadonlySet<number>;
  widesLive?: boolean;
}

export function Scorecard({
  rows,
  measure,
  wides,
  widesShown,
  widesLit = false,
  powerplay,
  flipped = 0,
  hang = false,
  lampsLive = false,
  flippedLive,
  widesLive = false,
}: ScorecardProps) {
  const style = (i: number) => (hang ? { '--dur': `${HANG_MS}ms`, '--delay': `${FIRST_ROW_MS + i * ROW_STAGGER_MS}ms` } : undefined);
  const wideRuns = WIDE_RUNS * (powerplay ? POWERPLAY_FACTOR : 1);
  // The lamps light top to bottom, the Wides line last; when the card hangs in, they wait for it to settle.
  const lit = rows.filter((r) => r.lit && r.rank > flipped).map((r) => r.rank);
  if (widesLit && !widesShown) lit.push(rows.length + 1);
  const lampDelay = (rank: number) =>
    (hang ? CARD_SETTLE_MS : 0) + (lit.indexOf(rank) * LAMP_WARM_MS * LAMP_SPREAD) / Math.max(1, lit.length - 1);

  return (
    <div class="scorecard frame" data-morph="card">
      <div class="sc-head">
        <span>No.</span>
        <span>{measure}</span>
        <span>Runs</span>
      </div>
      {rows.map((row, i) => {
        const shown = row.revealed && row.rank <= flipped;
        return (
          <div class={`sc-row ${hang ? 'hang' : ''}`} key={row.rank} data-rank={row.rank} style={style(i)}>
            <span class="sc-rank">{row.rank}</span>
            {shown ? (
              <Plate key="flipped" tone={flippedTone(row)} animate={flippedLive?.has(row.rank) ?? false} class="shown">
                <span class="sc-answer">{row.answer}</span>
                {row.hits && row.hits.length > 0 ? (
                  <span class="sc-who">
                    {row.hits.map((h) => (
                      <span key={h.unit}>
                        {h.unit}
                        {h.drs ? <i> DRS</i> : null}
                      </span>
                    ))}
                  </span>
                ) : null}
                <span class="sc-figure">
                  {row.figure} <small>{row.unit}</small>
                </span>
              </Plate>
            ) : row.lit ? (
              <Lamp key="lamp" state="on" animate={lampsLive} delayMs={lampDelay(row.rank)} />
            ) : (
              <Plate key="empty" tone={isTail(row.rank) ? 'tail' : 'plain'} />
            )}
            <span class={`sc-runs ${row.runs < 0 ? 'down' : 'up'}`}>{runsText(row.runs)}</span>
          </div>
        );
      })}
      <div class={`sc-wides ${hang ? 'hang' : ''}`} style={style(rows.length)}>
        <span class="sc-rank" />
        {widesLit && !widesShown ? (
          <Lamp key="lamp" state="on" animate={lampsLive} delayMs={lampDelay(rows.length + 1)}>
            <span class="sc-wides-k">Wides</span>
          </Lamp>
        ) : (
          <Plate key="plate" tone="plain">
            <span class="sc-wides-k">Wides</span>
            {widesShown
              ? wides.map((w, i) => (
                  <span
                    class={`sc-wide ${widesLive ? 'hang' : ''}`}
                    key={w.unit}
                    style={widesLive ? { '--dur': `${HANG_MS}ms`, '--delay': `${i * ROW_STAGGER_MS * 2}ms` } : undefined}
                  >
                    {w.text} <small>{w.unit}</small>
                  </span>
                ))
              : null}
          </Plate>
        )}
        <span class="sc-runs down">{runsText(wideRuns)}</span>
      </div>
    </div>
  );
}
