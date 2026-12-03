/**
 * An over in three stages, drawn from the view's `overStage`
 * (.state/design/over-flow.md):
 *   1. question: the question at centre stage with the strategic timeout;
 *   2. answers:  at time's up the screen flashes, the pieces scatter, and the
 *                units hang in one by one; answers fill their plates as locked;
 *   3. card:     after a short beat, everything morphs into the card.
 * A stage seen on arrival is drawn still; only changes seen live move.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { OverStage } from '../../shared/game/scenes';
import { CARD_BEAT_MS } from '../../shared/motion';
import type { GameView } from '../../shared/views';
import { OVERS, TEA_AFTER } from '../../shared/vocab';
import { AnswersPanel } from '../../ui/AnswersPanel';
import { BallIcon } from '../../ui/icons';
import { useMorph } from '../../ui/morph';
import { Scorecard } from '../../ui/Scorecard';
import { Timeout } from '../../ui/Timeout';

/** Time's up: the flash over the screen, and when the scatter starts under it. */
const FLASH_MS = 800;
const FLASH_PEAK_MS = 200;

type Order = NonNullable<GameView['order']>;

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

export function Over({ view, live }: { view: GameView; live: boolean }) {
  const over = view.over!;
  const q = over.question;
  const { shown, flash, entered } = useShownStage(view.overStage!, live);
  const root = useRef<HTMLDivElement>(null);
  useMorph(root, shown, live);

  const runs = Object.fromEntries(view.standings.map((s) => [s.name, s.runs]));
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
          hang={entered.card}
        />
      ) : null}
      {shown !== 'question' ? (
        <AnswersPanel
          order={over.order}
          calls={over.calls}
          unitIn={shown === 'answers' ? over.unitIn : null}
          runs={runs}
          hang={entered.answers}
        />
      ) : null}
      <div class="q-source" data-morph="source">
        Source: {q.source} · as of {q.asOf}
      </div>
      {flash > 0 ? <div class="flash on" key={flash} style={{ '--dur': `${FLASH_MS}ms` }} aria-hidden="true" /> : null}
    </div>
  );
}
