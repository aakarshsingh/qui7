/**
 * An over in three stages, drawn from the view's `overStage`
 * (.state/design/over-flow.md), then the reveal:
 *   1. question: the question at centre stage with the strategic timeout;
 *   2. answers:  at time's up the screen flashes, the pieces scatter, and the
 *                units hang in one by one; answers fill their plates as locked;
 *   3. card:     after a short beat, everything morphs into the card, and
 *                once it settles its called rows light up by themselves (no
 *                names; the Wides line too when the over has Wides);
 *   then the batches (rows turn one at a time) and the Wides if any. A score
 *   goes up in steps: the runs on the team's line, a pause, then its total's
 *   tins. Teams stay in batting order until every score is in; then the board
 *   sorts, one board at a time. Timed out lands with the over's last step.
 * A stage seen on arrival is drawn still; only changes seen live move.
 */
import { Fragment } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { boardMoves, everyScoreIn, sortBoard } from '../../shared/board';
import type { OverStage } from '../../shared/game/scenes';
import { cardBeatMs, MARK_PAUSE_MS, ROW_INTERVAL_MS, SCORE_MS, SCORE_PAUSE_MS, SORT_BEAT_MS, SORT_MOVE_MS, SORT_STEP_MS, TIN_LANDS_MS } from '../../shared/motion';
import type { GameView, RowView, TimedOutView, WideView } from '../../shared/views';
import { OVERS, TEA_AFTER, THALA_RANK } from '../../shared/vocab';
import { AnswersPanel, BattingStrip, type Chip } from '../../ui/AnswersPanel';
import { BallIcon } from '../../ui/icons';
import { useMorph } from '../../ui/morph';
import { Scorecard, useFit } from '../../ui/Scorecard';
import { Timeout } from '../../ui/Timeout';
import { clank, crowd, flip, tap } from '../sound';
import { DrsMoment, PopupCard, useDrsMoment } from './Extras';

/** Time's up: the flash over the screen, and when the scatter starts under it. */
const FLASH_MS = 800;
const FLASH_PEAK_MS = 200;

type Order = NonNullable<GameView['order']>;
type Standing = GameView['standings'][number];

/** The order of play as balls beside "Over N": four, Tea, three; the confirmed Powerplay over's ball says ×2. */
function Balls({ order, now, double }: { order: Order; now: number; double: number | null }) {
  const tone = (n: number) => (n < now ? 'done' : n === now ? 'now' : order.overs[n - 1] === null ? 'locked' : '');
  const set = (from: number, to: number) => (
    <span class="set">
      {Array.from({ length: to - from + 1 }, (_, i) => from + i).map((n) =>
        n === double ? (
          <span key={n} class="ball-x">
            <BallIcon class={tone(n)} />
            <b class="ball-x2">×2</b>
          </span>
        ) : (
          <BallIcon key={n} class={tone(n)} />
        ),
      )}
    </span>
  );
  return (
    <span class="balls" role="img" aria-label={`Over ${now} of ${OVERS}. Four overs, then Tea, then three.${double ? ` Over ${double} counts double.` : ''}`}>
      {set(1, TEA_AFTER)}
      <span class="tea">Tea</span>
      {set(TEA_AFTER + 1, OVERS)}
    </span>
  );
}

/**
 * The stage on screen. It follows the view's stage, except that a change
 * seen live waits for its moment: the scatter starts under the time's-up
 * flash, and the card waits a beat after the last lock (`beatMs`), and its DRS
 * moment. `entered` says
 * which stages arrived live, so their pieces hang in.
 */
function useShownStage(stage: OverStage, live: boolean, beatMs: number) {
  const [shown, setShown] = useState(stage);
  const [flash, setFlash] = useState(0);
  const entered = useRef({ answers: false, card: false });

  useEffect(() => {
    if (stage === shown) return;
    if (!live) {
      setShown(stage);
      return;
    }
    if (shown === 'question') {
      setFlash((n) => n + 1);
      const t = setTimeout(() => {
        entered.current.answers = true;
        setShown(stage === 'card' ? 'answers' : stage);
      }, FLASH_PEAK_MS);
      return () => clearTimeout(t);
    }
    if (shown === 'answers' && stage === 'card') {
      const t = setTimeout(() => {
        entered.current.card = true;
        setShown('card');
      }, beatMs);
      return () => clearTimeout(t);
    }
    setShown(stage); // going back (an undo) is drawn at once
  }, [stage, live, shown]);

  return { shown, flash, entered: entered.current };
}

/** When each row turns, from the first row after `from` to `to`: one per interval, with a pause before each called one. */
export function flipTimes(from: number, to: number, marked: ReadonlySet<number>): [rank: number, atMs: number][] {
  let at = -ROW_INTERVAL_MS;
  return Array.from({ length: Math.max(0, to - from) }, (_, i) => {
    const rank = from + 1 + i;
    at += ROW_INTERVAL_MS + (marked.has(rank) ? MARK_PAUSE_MS : 0);
    return [rank, at];
  });
}

/** The drum roll before a called row, never longer than this. */
const DRUM_MS = 2_000;

/** The crowd as a row turns: a roar for the Thala, applause for runs or a DRS save, a groan in the tail, one flap if nobody called it. */
function turnSound(row: RowView | undefined): void {
  if (!row?.hits?.length) return flip();
  if (row.rank === THALA_RANK) crowd('roar');
  else crowd(row.hits.some((h) => h.runs >= 0) ? 'applause' : 'groan');
}

/** Whether the over's last team called DRS on it: the card waits for that moment too. */
export const lastDrs = (over: { order: readonly string[]; calls: Record<string, { drs: boolean }> }): boolean => over.calls[over.order.at(-1)!]?.drs === true;

/**
 * Rows turned on screen. The server reveals a wave at once; seen live, the
 * rows turn one at a time, starting after `waitMs`. `turned` lists the rows
 * that turned in view.
 */
export function useFlipped(revealed: number, live: boolean, rows: readonly RowView[], waitMs = 0) {
  const [flipped, setFlipped] = useState(revealed);
  const turned = useRef(new Set<number>());
  const at = useRef(revealed);

  useEffect(() => {
    if (revealed === at.current) return;
    if (!live || revealed < at.current) {
      turned.current = new Set();
      at.current = revealed;
      setFlipped(revealed);
      return;
    }
    const drums: (() => void)[] = [];
    const turns = flipTimes(at.current, revealed, new Set(rows.filter((r) => r.lit).map((r) => r.rank)));
    const timers = turns.flatMap(([rank, ms], i) => {
      const row = rows.find((r) => r.rank === rank);
      const turn = setTimeout(() => {
        drums.forEach((stop) => stop());
        turnSound(row);
        turned.current.add(rank);
        at.current = rank;
        setFlipped(rank);
      }, waitMs + ms);
      if (!row?.lit) return [turn];
      // From a moment after the row before it, until it turns.
      const from = Math.max(i === 0 ? 0 : turns[i - 1]![1] + 200, ms - DRUM_MS);
      return [setTimeout(() => drums.push(crowd('drum')), waitMs + from), turn];
    });
    return () => {
      timers.forEach(clearTimeout);
      drums.forEach((stop) => stop());
    };
  }, [revealed, live]);

  return { flipped, turned: turned.current };
}

/** The last two words stay on one line when they are this short together, so no word is left alone. */
const LAST_PAIR = 20;

/** The question's words: a hyphenated word never breaks, nor does a short last pair. */
function Words({ text }: { text: string }) {
  const words = text.split(' ');
  const pair = words.slice(-2).join(' ');
  if (words.length > 3 && pair.length <= LAST_PAIR) words.splice(-2, 2, pair);
  return (
    <>
      {words.map((w, i) => (
        <Fragment key={i}>
          {i > 0 ? ' ' : ''}
          {/[- ]/.test(w) ? <span class="whole">{w}</span> : w}
        </Fragment>
      ))}
    </>
  );
}

/** The question is never set smaller than this: at centre stage, and on the card. */
const QUESTION_MIN_PX = { question: 34, answers: 20, card: 20 };

/** Whether `value` went from false to true while the room watched. */
export function useCameOnLive(value: boolean, live: boolean): boolean {
  const was = useRef(value);
  const seen = useRef(false);
  if (value && !was.current) seen.current = live;
  if (!value) seen.current = false;
  was.current = value;
  return seen.current;
}

/**
 * Runs and Thalas as the room has seen them: the view's totals less rows not
 * yet turned on screen, and less a Timed out the server counts but the screen
 * hasn't reached.
 */
function shownTotals(standings: Standing[], rows: RowView[], flipped: number, timedOut: TimedOutView[], landed: boolean, counted: boolean) {
  const runs: Record<string, number> = {};
  const thalas: Record<string, number> = {};
  for (const s of standings) {
    runs[s.name] = s.runs;
    thalas[s.name] = s.thalas;
  }
  for (const row of rows) {
    if (!row.revealed || row.rank <= flipped) continue;
    for (const hit of row.hits ?? []) {
      runs[hit.unit] = (runs[hit.unit] ?? 0) - hit.runs;
      if (row.rank === THALA_RANK) thalas[hit.unit] = (thalas[hit.unit] ?? 0) - 1;
    }
  }
  if (counted && !landed) for (const t of timedOut) runs[t.unit] = (runs[t.unit] ?? 0) - t.runs;
  return { runs, thalas };
}

function chipsOf(rows: RowView[], flipped: number, wides: WideView[], widesShown: boolean, timedOut: TimedOutView[], landed: boolean): Record<string, Chip[]> {
  const chips: Record<string, Chip[]> = {};
  const add = (unit: string, chip: Chip) => (chips[unit] ??= []).push(chip);
  for (const row of rows) {
    if (row.revealed && row.rank <= flipped) for (const hit of row.hits ?? []) add(hit.unit, { key: `r${row.rank}`, runs: hit.runs, cost: hit.cost });
  }
  if (widesShown) for (const w of wides) add(w.unit, { key: 'wide', runs: w.runs, cost: w.cost });
  if (landed) for (const t of timedOut) add(t.unit, { key: 'out', runs: t.runs });
  return chips;
}

interface Board {
  /** Totals on the tins now. */
  totals: Record<string, number>;
  /** Whether a changed total swaps its tins in view. */
  swap: boolean;
  /** Teams top to bottom. */
  order: string[];
  /** The board sliding to its place. */
  moving: string | null;
}

/**
 * The totals and the order on screen, a few steps behind what has been
 * revealed. When a step seen live brings runs, the tins change after the pause,
 * together, with one clank. When it was the over's last score, the board then
 * sorts. A change with no step behind it is a Fix: the total is put right
 * quietly. Anything not seen live is drawn as it ends.
 */
function useBoard(batting: string[], runs: Record<string, number>, thalas: Record<string, number>, step: string, done: boolean, live: boolean, covered: boolean): Board {
  const [, redraw] = useState(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const latest = useRef(runs);
  latest.current = runs;
  const covers = useRef(covered);
  covers.current = covered;
  const changed = (a: Record<string, number>) => batting.some((u) => (a[u] ?? 0) !== (runs[u] ?? 0));
  const b = useRef({ step, done, totals: runs, seen: runs, swap: false, pending: 0, sorting: null as { order: string[]; moving: string | null } | null }).current;

  // Worked out while drawing, so the new state is never drawn for a moment before its time.
  const start: (() => void)[] = [];
  const stepped = step !== b.step;
  const scored = changed(b.seen);
  if (!live) {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    b.pending = 0;
    b.totals = runs;
    b.swap = false;
    b.sorting = null;
  } else {
    const later = (ms: number, act: () => void) => start.push(() => timers.current.push(setTimeout(() => (act(), redraw((n) => n + 1)), ms)));
    if (scored && stepped) {
      b.pending += 1;
      later(SCORE_PAUSE_MS, () => {
        b.pending -= 1;
        b.totals = latest.current;
        b.swap = true;
      });
      later(SCORE_PAUSE_MS + TIN_LANDS_MS, () => covers.current || clank()); // no sound from under the covers
    } else if (scored && b.pending === 0) {
      b.totals = runs;
      b.swap = false;
    }
    if (done && !b.done) {
      const moves = boardMoves(batting, sortBoard(batting, runs, thalas));
      const from = (scored && stepped ? SCORE_MS : 0) + SORT_BEAT_MS;
      if (moves.length > 0) b.sorting = { order: batting, moving: null };
      moves.forEach((m, i) => later(from + i * SORT_STEP_MS, () => (b.sorting = { order: m.order, moving: m.unit })));
      if (moves.length > 0) later(from + (moves.length - 1) * SORT_STEP_MS + SORT_MOVE_MS, () => (b.sorting = null));
    }
  }
  b.step = step;
  b.done = done;
  b.seen = runs;

  useEffect(() => start.forEach((begin) => begin()));
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  return { totals: b.totals, swap: b.swap, order: b.sorting?.order ?? (done ? sortBoard(batting, runs, thalas) : batting), moving: b.sorting?.moving ?? null };
}

/** `beatMs`: the wait before the card; the sample over has none, since the host's Next brings it. */
export function Over({ view, live, review = false, beatMs }: { view: GameView; live: boolean; review?: boolean; beatMs?: number }) {
  const over = view.over!;
  const q = over.question;
  const { shown, flash, entered } = useShownStage(view.overStage!, live, beatMs ?? cardBeatMs(lastDrs(over)));
  const { flipped, turned } = useFlipped(over.revealed, live, over.rows);
  const moment = useDrsMoment(over.calls, live);
  const lampsLive = useCameOnLive(over.lit, live);
  const widesLive = useCameOnLive(over.widesShown, live);
  useEffect(() => {
    if (widesLive) crowd('ooh');
  }, [widesLive]);
  // A tap for each answer locked in view; a DRS call has its sting instead.
  const locked = useRef(Object.keys(over.calls).length);
  useEffect(() => {
    const calls = Object.values(over.calls);
    if (live && calls.length > locked.current && !calls.at(-1)!.drs) tap();
    locked.current = calls.length;
  }, [over.calls, live]);
  const root = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLDivElement>(null);
  // A long question is set smaller, so it stays clear of the source or the board. Before the morph measures.
  useFit(text, { minPx: QUESTION_MIN_PX[shown], strict: true });
  useMorph(root, shown, live);

  // Does the server count the Timed out yet? (At the last step: the Wides, or row 11.)
  const counted = everyScoreIn({ hasWides: over.widesLit, widesShown: over.widesShown, revealed: over.revealed });
  const landed = everyScoreIn({ hasWides: over.widesLit, widesShown: over.widesShown, revealed: flipped });
  const { runs, thalas } = shownTotals(view.standings, over.rows, flipped, over.timedOut, landed, counted);
  const board = useBoard(over.order, runs, thalas, `${flipped} ${over.widesShown}`, landed, live, view.covers);

  return (
    <div class={`scene over-screen ${shown}`} ref={root} data-scene="over" data-stage={shown}>
      <div class="o-head">
        <span class="o-theme">{over.theme}</span>
        {review ? <span class="review-tag">Review</span> : null}
        {over.powerplay ? <span class="o-pp">Powerplay ×2</span> : null}
        <span class="o-over">
          <span>Over {over.n}</span>
          {view.order ? <Balls order={view.order} now={over.n} double={view.powerplay?.confirmed ? view.powerplay.pick : null} /> : null}
        </span>
      </div>
      <div class="o-text" ref={text} data-morph="text" data-morph-fade>
        <div class="q-text">
          <b class="xi">Pick the XI</b> <Words text={q.text} />
        </div>
        <div class="q-small">{q.smallPrint}</div>
        {shown === 'question' ? <Timeout timeout={over.timeout} /> : null}
      </div>
      {shown === 'card' ? (
        <Scorecard
          rows={over.rows}
          measure={q.measure}
          wides={over.wides}
          widesShown={over.widesShown}
          widesLit={over.widesLit}
          powerplay={over.powerplay}
          flipped={flipped}
          hang={entered.card}
          lampsLive={lampsLive}
          flippedLive={turned}
          widesLive={widesLive}
        />
      ) : null}
      {shown !== 'question' ? (
        <AnswersPanel
          order={board.order}
          moving={board.moving}
          calls={over.calls}
          unitIn={shown === 'answers' ? over.unitIn : null}
          drsInHand={review ? [] : view.drsInHand}
          runs={board.totals}
          swap={board.swap}
          thalas={thalas}
          chips={chipsOf(over.rows, flipped, over.wides, over.widesShown, over.timedOut, landed)}
          card={shown === 'card'}
          totals={shown === 'card'}
          hang={entered.answers}
          live={live}
        />
      ) : null}
      <div class="q-source" data-morph="source">
        Source: {q.source} · as of {q.asOf}
      </div>
      {shown === 'question' && !view.popup ? <BattingStrip order={over.order} drsInHand={view.drsInHand} /> : null}
      {view.popup && shown !== 'card' ? <PopupCard key={view.popup.kind} popup={view.popup} powerplay={over.powerplay} /> : null}
      {moment ? <DrsMoment key={moment} unit={moment} /> : null}
      {flash > 0 ? <div class="flash on" key={flash} style={{ '--dur': `${FLASH_MS}ms` }} aria-hidden="true" /> : null}
    </div>
  );
}
