/**
 * "Review an over", with the answer sheet's switch under it, on the board, at Tea, at the result and after Close of play: one
 * button per closed over puts its card back on the game for a debate, another
 * switches to it, and Next goes back. Read-only: a closed over can't change.
 */
import { canReview } from '../../shared/game/scenes';
import type { AdminView } from '../../shared/views';
import type { Press } from '../ControlBar';

/** Puts the answer sheet up on the game, or takes it down (src/admin/main.tsx). */
export type SheetSwitch = (on: boolean) => void;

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
          : "Puts a closed over's card back on the game, for a debate. It can't be changed."}
      </span>
    </div>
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
