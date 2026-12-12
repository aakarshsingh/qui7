/**
 * The sample over on the game (first-game feedback 7): after the rules, Next
 * steps through one over on its real screens, set in a frame under a line the
 * host can read out. It is the live `Over`, fed a made-up view, so it moves and
 * sounds as a real one. The reveal runs by itself; a Next before it ends draws
 * the rest still.
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { serverNow } from '../../client/socket';
import { SAMPLE_STEPS } from '../../shared/game/scenes';
import { batchBusyMs, CARD_SETTLE_MS, LAMPS_MS } from '../../shared/motion';
import { SAMPLE_WORDS, sampleView } from '../../shared/sample';
import { XI } from '../../shared/vocab';
import { Over } from './Over';
import { Header } from './SetOrder';

const REVEAL = SAMPLE_STEPS.indexOf('The reveal') + 1;

export function SampleOver({ step, live }: { step: number; live: boolean }) {
  /** The step on screen, when its 77 began, whether its rows may turn yet, and whether the reveal has run its course. */
  const at = useRef({ step: 0, since: 0, rows: false, done: false });
  if (at.current.step !== step) {
    const cut = live && step > REVEAL && at.current.step === REVEAL && !at.current.done;
    at.current = { step, since: serverNow(), rows: step > REVEAL || !live, done: !cut };
    if (step === REVEAL && live) at.current.done = false;
  }
  const [, redraw] = useState(0);
  useEffect(() => {
    if (step !== REVEAL || at.current.rows) return;
    const start = CARD_SETTLE_MS + LAMPS_MS;
    const turn = setTimeout(() => {
      at.current.rows = true;
      redraw((n) => n + 1);
    }, start);
    const end = setTimeout(() => (at.current.done = true), start + batchBusyMs(XI, { marked: 3 }));
    return () => {
      clearTimeout(turn);
      clearTimeout(end);
    };
  }, [step]);
  const { since, rows, done } = at.current;
  const view = useMemo(() => sampleView(step, since, rows), [step, since, rows]);
  return (
    <div class="scene playing-conditions sample-over" data-scene="conditions" data-step={step}>
      <Header right={`Sample over ${step} of ${SAMPLE_STEPS.length}`} />
      <p class="sample-words">{SAMPLE_WORDS[step - 1]}</p>
      <div class="sample-screen">
        <div class="sample-scale">
          <Over view={view} live={live && (step <= REVEAL || done)} beatMs={0} />
        </div>
      </div>
    </div>
  );
}
