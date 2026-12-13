/**
 * "Review an over", with the answer sheet's switch under it, on the board, at Tea, at the result and after Close of play: one
 * button per closed over puts its card back on the game for a debate, another
 * switches to it, and Next goes back. While one is up, any of its calls can be put
 * right (v3): the runs, and the result, follow. Not after Close of play, unless
 * that is undone first.
 */
import { useEffect, useState } from 'preact/hooks';
import { heldRows } from '../../shared/game/commands';
import { canReview } from '../../shared/game/scenes';
import { runsFor, canCallDrs } from '../../shared/scoring';
import type { AdminView } from '../../shared/views';
import { AnswerEntry } from '../AnswerEntry';
import { signed } from '../AnswerKey';
import type { Press } from '../ControlBar';

/** Puts the answer sheet up on the game, or takes it down (src/admin/main.tsx). */
export type SheetSwitch = (on: boolean) => void;

/** The calls of the over on review, each with Correct. */
function Corrections({ view, press }: { view: AdminView; press: Press }) {
  const over = view.overs[view.review! - 1]!;
  const list = view.set!.questions[over.theme]!;
  const [at, setAt] = useState<{ unit: string; was: string } | null>(null);
  const now = at ? JSON.stringify(over.calls[at.unit]) : '';
  // It closes once the correction lands.
  useEffect(() => {
    if (at && now !== at.was) setAt(null);
  }, [now]);
  const call = at ? over.calls[at.unit] : undefined;
  return (
    <div class="group corrections" role="group" aria-label={`Correct over ${over.n}`}>
      <h3>Correct a call</h3>
      <span class="sub">For a wrong ruling found later. The runs change on the game at once. A Powerplay already picked stands.</span>
      {at && call ? (
        <AnswerEntry
          key={at.unit}
          unit={at.unit}
          units={view.units}
          list={list}
          powerplay={over.powerplay}
          drsAllowed={canCallDrs(view.overs.flatMap((o) => (o.n !== over.n && o.calls[at.unit] ? [o.calls[at.unit]!] : [])))}
          press={press}
          allowed={view.allowed}
          held={heldRows(over.calls, list, at.unit)}
          fix={{ text: call.text, rank: call.result.kind === 'rank' ? call.result.rank : null, drs: call.drs, cancel: () => setAt(null), closed: true }}
        />
      ) : (
        <ol class="batting">
          {over.order.map((unit) => {
            const c = over.calls[unit]!;
            return (
              <li key={unit} class="bat-row" data-unit={unit}>
                <span />
                <b class="nm">{unit}</b>
                <span class="said">{c.result.kind === 'timedOut' ? 'Timed out' : c.text}</span>
                {c.drs ? <span class="drs-tag">DRS</span> : <span />}
                <span class="worth">{signed(runsFor(c, { powerplay: over.powerplay }))}</span>
                <button type="button" class="link" aria-label={`Correct ${unit}'s answer`} onClick={() => setAt({ unit, was: JSON.stringify(c) })}>
                  Correct
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

export function ReviewRow({ view, press, sheet }: { view: AdminView; press: Press; sheet: SheetSwitch }) {
  if (!canReview(view)) return null;
  const closed = view.overs.filter((o) => o.closed);
  return (
    <>
    <div class="group" role="group" aria-label="Review an over">
      <h3>Review an over</h3>
      <div class="row">
        {closed.map(({ n, theme }) => {
          const on = view.review === n;
          return (
            <button
              type="button"
              key={n}
              class={on ? 'primary' : 'secondary'}
              data-over={n}
              aria-pressed={on}
              disabled={!view.allowed.includes('showReview')}
              onClick={() => {
                if (!on) press({ type: 'showReview', over: n });
              }}
            >
              {n} · {theme}
            </button>
          );
        })}
      </div>
      <span class="sub">
        {view.review !== null
          ? `Over ${view.review}'s card is on the game. ${view.next?.label ?? 'Next'} takes it off; another over switches to it.`
          : "Puts a closed over's card back on the game, for a debate, or to correct a call."}
      </span>
    </div>
    {view.review !== null && view.allowed.includes('correctCall') ? <Corrections key={view.review} view={view} press={press} /> : null}
    <div class="group" role="group" aria-label="The answer sheet">
      <h3>The answer sheet</h3>
      <div class="row">
        <button type="button" class={view.sheet ? 'primary' : 'secondary'} aria-pressed={view.sheet} disabled={view.review !== null} onClick={() => sheet(!view.sheet)}>
          {view.sheet ? 'Hide the answer sheet' : 'Show the answer sheet'}
        </button>
        <span class="sub">Every question so far on the game, with each answer and its runs.</span>
      </div>
    </div>
    </>
  );
}
