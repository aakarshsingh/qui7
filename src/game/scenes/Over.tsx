/**
 * An over in three stages, drawn from the view's `overStage`
 * (.state/design/over-flow.md), then the reveal:
 *   1. question: the question at centre stage with the strategic timeout;
 *   2. answers:  at time's up the screen flashes, the pieces scatter, and the
 *                units hang in one by one; answers fill their plates as locked;
 *   3. card:     after a short beat, everything morphs into the card;
 *   then Light up (red lamps, no names), the three waves (rows turn one at a
 *   time, holds before 7 and 8; runs chips, rolling totals, the panel
 *   re-sorting), and the Wides.
 * A stage seen on arrival is drawn still; only changes seen live move.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { OverStage } from '../../shared/game/scenes';
import { CARD_BEAT_MS, HOLD_BEFORE_EIGHT_MS, HOLD_BEFORE_SEVEN_MS, ROW_INTERVAL_MS } from '../../shared/motion';
import type { GameView, RowView, WideView } from '../../shared/views';
import { OVERS, TEA_AFTER, THALA_RANK } from '../../shared/vocab';
import { AnswersPanel, type Chip } from '../../ui/AnswersPanel';
import { BallIcon } from '../../ui/icons';
import { useMorph } from '../../ui/morph';
import { Scorecard } from '../../ui/Scorecard';
import { Timeout } from '../../ui/Timeout';

/** Time's up: the flash over the screen, and when the scatter starts under it. */
const FLASH_MS = 800;
const FLASH_PEAK_MS = 200;

type Order = NonNullable<GameView['order']>;
type Standing = GameView['standings'][number];

/** The order of play as balls beside "Over N of 7": four, Tea, three. */
function Balls({ order, now }: { order: Order; now: number }) {
  const tone = (n: number) => (n < now ? 'done' : n === now ? 'now' : order.overs[n - 1] === null ? 'locked' : '');
  const set = (from: number, to: number) => (
    <span class="set">
      {Array.from({ length: to - from + 1 }, (_, i) => (
        <BallIcon key={from + i} class={tone(from + i)} />
      ))}
    </span>
  );
  return (
    <span class="balls" role="img" aria-label={`Over ${now} of ${OVERS}. Four overs, then Tea, then three.`}>
      {set(1, TEA_AFTER)}
      <span class="tea">Tea</span>
      {set(TEA_AFTER + 1, OVERS)}
    </span>
  );
}

/**
 * The stage on screen. It follows the view's stage, except that a change
 * seen live waits for its moment: the scatter starts under the time's-up
 * flash, and the card waits a beat after the last lock. `entered` says
 * which stages arrived live, so their pieces hang in.
 */
function useShownStage(stage: OverStage, live: boolean) {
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
      }, CARD_BEAT_MS);
      return () => clearTimeout(t);
    }
    setShown(stage); // going back (an undo) is drawn at once
  }, [stage, live, shown]);

  return { shown, flash, entered: entered.current };
}

/** When each row turns, from the first row after `from` to `to`: one per interval, with holds before 7 and 8. */
export function flipTimes(from: number, to: number): [rank: number, atMs: number][] {
  const times: [number, number][] = [];
  let at = 0;
  for (let rank = from + 1; rank <= to; rank += 1) {
    if (rank > from + 1) at += ROW_INTERVAL_MS;
    if (rank === 7) at += HOLD_BEFORE_SEVEN_MS;
    if (rank === 8) at += HOLD_BEFORE_EIGHT_MS;
    times.push([rank, at]);
  }
  return times;
}

/**
 * Rows turned on screen. The server reveals a wave at once; seen live, the
 * rows turn one at a time. `live` lists the rows that turned in view.
 */
function useFlipped(revealed: number, live: boolean) {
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
    const timers = flipTimes(at.current, revealed).map(([rank, ms]) =>
      setTimeout(() => {
        turned.current.add(rank);
        at.current = rank;
        setFlipped(rank);
      }, ms),
    );
    return () => timers.forEach(clearTimeout);
  }, [revealed, live]);

  return { flipped, turned: turned.current };
}

/** Whether `value` went from false to true while the room watched. */
export function useCameOnLive(value: boolean, live: boolean): boolean {
  const was = useRef(value);
  const seen = useRef(false);
  if (value && !was.current) seen.current = live;
  if (!value) seen.current = false;
  was.current = value;
  return seen.current;
}

/** Runs and Thalas as the room has seen them: the view's totals less rows not yet turned on screen. */
function shownTotals(standings: Standing[], rows: RowView[], flipped: number) {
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
  return { runs, thalas };
}

function chipsOf(rows: RowView[], flipped: number, wides: WideView[], widesShown: boolean): Record<string, Chip[]> {
  const chips: Record<string, Chip[]> = {};
  const add = (unit: string, chip: Chip) => (chips[unit] ??= []).push(chip);
  for (const row of rows) {
    if (row.revealed && row.rank <= flipped) for (const hit of row.hits ?? []) add(hit.unit, { key: `r${row.rank}`, runs: hit.runs });
  }
  if (widesShown) for (const w of wides) add(w.unit, { key: 'wide', runs: w.runs });
  return chips;
}

export function Over({ view, live }: { view: GameView; live: boolean }) {
  const over = view.over!;
  const q = over.question;
  const { shown, flash, entered } = useShownStage(view.overStage!, live);
  const { flipped, turned } = useFlipped(over.revealed, live);
  const lampsLive = useCameOnLive(over.lit, live);
  const widesLive = useCameOnLive(over.widesShown, live);
  const root = useRef<HTMLDivElement>(null);
  useMorph(root, shown, live);

  const { runs, thalas } = shownTotals(view.standings, over.rows, flipped);
  const revealing = shown === 'card' && (flipped > 0 || over.widesShown);
  const bat = new Map(over.order.map((u, i) => [u, i]));
  const order = revealing
    ? [...over.order].sort((a, b) => runs[b]! - runs[a]! || thalas[b]! - thalas[a]! || bat.get(a)! - bat.get(b)!)
    : over.order;

  return (
    <div class={`scene over-screen ${shown}`} ref={root} data-scene="over" data-stage={shown}>
      <div class="o-head">
        <span class="plate now o-theme" data-morph="theme">
          {over.theme}
        </span>
        <span class="o-over" data-morph="over">
          <span>
            Over {over.n} of {OVERS}
          </span>
          {view.order ? <Balls order={view.order} now={over.n} /> : null}
          {over.powerplay ? <span class="o-pp">Powerplay ×2</span> : null}
        </span>
      </div>
      <div class="o-text" data-morph="text" data-morph-fade>
        <div class="q-text">
          <b class="xi">Pick the XI</b> {q.text}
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
          order={order}
          calls={over.calls}
          unitIn={shown === 'answers' ? over.unitIn : null}
          runs={runs}
          thalas={thalas}
          chips={chipsOf(over.rows, flipped, over.wides, over.widesShown)}
          hang={entered.answers}
          live={live}
        />
      ) : null}
      <div class="q-source" data-morph="source">
        Source: {q.source} · as of {q.asOf}
      </div>
      {flash > 0 ? <div class="flash on" key={flash} style={{ '--dur': `${FLASH_MS}ms` }} aria-hidden="true" /> : null}
    </div>
  );
}
