/**
 * The scorecard: the XI as eleven boards, then the Wides line, with the runs
 * each row is worth after its board. A called row says who called it; with more
 * than one Wide their line names the teams only, whose own boards have the words.
 * Rows carry an answer only once flipped; until then they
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
import { Fragment, type ComponentChildren, type RefObject } from 'preact';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { CARD_SETTLE_MS, LAMP_SPREAD, LAMP_WARM_MS } from '../shared/motion';
import { runsText } from '../shared/runs';
import type { RowView, WideView } from '../shared/views';
import { POWERPLAY_FACTOR, TAIL, TOP_ORDER, WIDE_RUNS } from '../shared/vocab';
import { Lamp } from './Lamp';
import { HANG_MS, Plate, type PlateTone } from './Plate';

/** Rows drop one after another, after the card frame is in. */
const FIRST_ROW_MS = 500;
const ROW_STAGGER_MS = 70;

export { runsText };

/** Text on the board is never smaller than this. */
const MIN_PX = 15;

interface FitOptions {
  /** With false, the element's own size stands. */
  on?: boolean;
  minPx?: number;
  /** One line down to this size; if that isn't enough, it wraps. */
  linePx?: number;
  /** Hold it to its max-height exactly. Otherwise a little overflow is forgiven: a tight line box reports some of its own. */
  strict?: boolean;
}

/**
 * Sets an element's type a size smaller, a pixel at a time, until its text fits
 * its box, so nothing is cut. Measured again when the web fonts arrive.
 */
export function useFit(ref: RefObject<HTMLElement | null>, { on = true, minPx = MIN_PX, linePx, strict = false }: FitOptions = {}): void {
  const fit = () => {
    const el = ref.current;
    if (!el) return;
    el.style.fontSize = el.style.overflowWrap = el.style.whiteSpace = '';
    if (!on) return;
    let size = Math.floor(parseFloat(getComputedStyle(el).fontSize));
    const room = () => (strict ? parseFloat(getComputedStyle(el).maxHeight) : el.clientHeight + size * 0.4);
    const over = () => el.scrollWidth > el.clientWidth || el.scrollHeight > room();
    const shrinkTo = (px: number) => {
      while (over() && size > px) el.style.fontSize = `${--size}px`;
    };
    if (linePx) {
      el.style.whiteSpace = 'nowrap';
      shrinkTo(linePx);
      if (over()) el.style.whiteSpace = '';
    }
    shrinkTo(minPx);
    if (over()) el.style.overflowWrap = 'anywhere';
  };
  useLayoutEffect(fit);
  useEffect(() => {
    void document.fonts?.ready.then(fit);
  }, [on]);
}

export function Fit({ class: cls, linePx, children }: { class: string; linePx?: number; children: ComponentChildren }) {
  const ref = useRef<HTMLSpanElement>(null);
  useFit(ref, { linePx });
  return (
    <span class={cls} ref={ref}>
      {children}
    </span>
  );
}

/**
 * A turned row's answer and who called it, side by side. When both are long the
 * name is set smaller first, then the answer, and last the figure's unit goes.
 */
function Called({ answer, callers, figure, unit }: { answer: string; callers: string[]; figure: string | number; unit: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const fit = () => {
    const el = ref.current;
    if (!el) return;
    const figureUnit = el.parentElement!.querySelector<HTMLElement>('.sc-figure small')!;
    figureUnit.style.display = '';
    const texts = [...el.querySelectorAll<HTMLElement>('.caller'), el.querySelector<HTMLElement>('.sc-answer')!];
    for (const t of texts) t.style.fontSize = '';
    const over = () => el.scrollWidth > el.clientWidth;
    for (const t of texts) {
      let size = Math.floor(parseFloat(getComputedStyle(t).fontSize));
      while (over() && size > MIN_PX) t.style.fontSize = `${--size}px`;
    }
    if (over()) figureUnit.style.display = 'none';
  };
  useLayoutEffect(fit);
  useEffect(() => {
    void document.fonts?.ready.then(fit);
  }, []);
  return (
    <>
      <span class="sc-called" ref={ref}>
        <span class="sc-answer">{answer}</span>
        {callers.map((name) => (
          <span class="caller" key={name}>
            {name}
          </span>
        ))}
      </span>
      <span class="sc-figure">
        {figure} <small>{unit}</small>
      </span>
    </>
  );
}

const isTail = (rank: number) => (TAIL as readonly number[]).includes(rank);

/** A turned row: yellow for a hit in the top seven, orange for a call in the tail, claret otherwise. */
function flippedTone(row: RowView): PlateTone {
  if (!row.hits || row.hits.length === 0) return 'plain';
  return row.rank <= TOP_ORDER ? 'hit' : 'lit';
}

export interface ScorecardProps {
  rows: RowView[];
  /** What the list is ranked by, e.g. Population: for a screen reader. */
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
    <div class="scorecard" data-morph="card" role="group" aria-label={`The XI: ${measure}`}>
      <span class="sc-k">Runs</span>
      {rows.map((row, i) => {
        const shown = row.revealed && row.rank <= flipped;
        return (
          <div class={`sc-row ${isTail(row.rank) ? 'tail' : ''} ${hang ? 'hang' : ''}`} key={row.rank} data-rank={row.rank} style={style(i)}>
            <span class="sc-rank">{row.rank}</span>
            {shown ? (
              <Plate key="flipped" tone={flippedTone(row)} animate={flippedLive?.has(row.rank) ?? false} class="shown">
                <Called answer={row.answer ?? ''} callers={(row.hits ?? []).map((h) => h.unit)} figure={row.figure ?? ''} unit={row.unit ?? ''} />
              </Plate>
            ) : row.lit ? (
              // About to turn: it flickers through its pause.
              <Lamp key="lamp" state="on" animate={lampsLive} delayMs={lampDelay(row.rank)} about={row.revealed && row.rank === flipped + 1} />
            ) : (
              <Plate key="empty" tone="back" />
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
          <Plate key="plate" tone={widesShown && wides.length > 0 ? 'plain' : 'back'}>
            {/* "Wides:" once it lists anyone; one Wide shows its words with the team apart, several list the teams (T8, T9) */}
            <span class="sc-wides-k">{widesShown && wides.length > 0 ? 'Wides:' : 'Wides'}</span>
            {widesShown ? (
              <Fit class="sc-wides-list" linePx={MIN_PX}>
                {wides.map((w, i) => (
                  <Fragment key={w.unit}>
                    {i > 0 ? <span class="sc-wide-sep"> · </span> : null}
                    <span
                      class={`sc-wide ${widesLive ? 'hang' : ''}`}
                      style={widesLive ? { '--dur': `${HANG_MS}ms`, '--delay': `${i * ROW_STAGGER_MS * 2}ms` } : undefined}
                    >
                      {wides.length > 1 ? (
                        w.unit
                      ) : (
                        <>
                          <i>{w.text}</i> <span class="sc-wide-by">({w.unit})</span>
                        </>
                      )}
                    </span>
                  </Fragment>
                ))}
              </Fit>
            ) : null}
          </Plate>
        )}
        <span class="sc-runs down">{runsText(wideRuns)}</span>
      </div>
    </div>
  );
}
