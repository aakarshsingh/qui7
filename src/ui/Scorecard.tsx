/**
 * The scorecard: the XI as eleven plates, then the Wides line, with the runs
 * each row is worth. Rows carry an answer only once the view says they are
 * revealed; until then they are empty plates. With `hang`, the rows hang in
 * top to bottom (the card arriving live); without, they are drawn in place.
 */
import type { RowView, WideView } from '../shared/views';
import { POWERPLAY_FACTOR, TAIL, WIDE_RUNS } from '../shared/vocab';
import { HANG_MS, Plate, type PlateTone } from './Plate';

/** Rows drop one after another, after the card frame is in. */
const FIRST_ROW_MS = 500;
const ROW_STAGGER_MS = 70;

export const runsText = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');

const isTail = (rank: number) => (TAIL as readonly number[]).includes(rank);

function toneOf(row: RowView): PlateTone {
  if (row.revealed) return row.hits && row.hits.length > 0 ? 'hit' : 'done';
  if (row.lit) return 'lit';
  return isTail(row.rank) ? 'tail' : 'plain';
}

export interface ScorecardProps {
  rows: RowView[];
  /** The figure's column label, e.g. Population. */
  measure: string;
  wides: WideView[];
  widesShown: boolean;
  powerplay: boolean;
  hang?: boolean;
}

export function Scorecard({ rows, measure, wides, widesShown, powerplay, hang = false }: ScorecardProps) {
  const style = (i: number) => (hang ? { '--dur': `${HANG_MS}ms`, '--delay': `${FIRST_ROW_MS + i * ROW_STAGGER_MS}ms` } : undefined);
  const wideRuns = WIDE_RUNS * (powerplay ? POWERPLAY_FACTOR : 1);
  return (
    <div class="scorecard frame" data-morph="card">
      <div class="sc-head">
        <span>No.</span>
        <span>{measure}</span>
        <span>Runs</span>
      </div>
      {rows.map((row, i) => (
        <div class={`sc-row ${hang ? 'hang' : ''}`} key={row.rank} data-rank={row.rank} style={style(i)}>
          <span class="sc-rank">{row.rank}</span>
          <Plate tone={toneOf(row)}>
            {row.revealed ? (
              <>
                <span class="sc-answer">{row.answer}</span>
                <span class="sc-figure">
                  {row.figure} <small>{row.unit}</small>
                </span>
              </>
            ) : null}
          </Plate>
          <span class={`sc-runs ${row.runs < 0 ? 'down' : 'up'}`}>{runsText(row.runs)}</span>
        </div>
      ))}
      <div class={`sc-wides ${hang ? 'hang' : ''}`} style={style(rows.length)}>
        <span class="sc-rank" />
        <Plate tone="plain">
          <span class="sc-wides-k">Wides</span>
          {widesShown
            ? wides.map((w) => (
                <span class="sc-wide" key={w.unit}>
                  {w.timedOut ? 'Timed out' : w.text}
                </span>
              ))
            : null}
        </Plate>
        <span class="sc-runs down">{runsText(wideRuns)}</span>
      </div>
    </div>
  );
}
