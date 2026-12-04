/**
 * Tea and the Powerplay: the leaders, plates 5, 6 and 7 face down, and the
 * three themes left in a shuffled side column (never in slot order). The
 * pick turns over gold; on confirm the side column clears and all three
 * plates turn, one by one, to show their themes. Drawn still on arrival.
 * After the confirm the page holds this scene a moment (see main.tsx), so
 * the room sees the plates turn before the order of play returns.
 */
import { useRef } from 'preact/hooks';
import { FLIP_MS } from '../../shared/motion';
import type { GameView } from '../../shared/views';
import { LockIcon } from '../../ui/icons';
import { FlipPlate } from '../../ui/Plate';
import { useCameOnLive } from './Over';
import { Header } from './SetOrder';

/** One plate turns, then the next. */
export const PP_STAGGER_MS = FLIP_MS + 300;
/** How long the turned plates stay up before the order of play returns. */
export const PP_HOLD_MS = 2 * PP_STAGGER_MS + FLIP_MS + 1_800;

const SETTLED: Record<'runs' | 'thalas' | 'toss', string> = {
  runs: 'lead at Tea',
  thalas: 'level on runs, ahead on Thalas',
  toss: 'level at Tea, and won the toss',
};

export function Powerplay({ view, live }: { view: GameView; live: boolean }) {
  const pp = view.powerplay!;
  const overs = view.order?.overs ?? [];
  const pickedLive = useCameOnLive(pp.pick !== null, live);
  const turnedLive = useCameOnLive(pp.confirmed, live);
  // The side column as it stood before the confirm, so it can fade out in place.
  const still = useRef<string[]>(view.stillToPlay ?? []);
  if (view.stillToPlay) still.current = view.stillToPlay;

  return (
    <div class="scene powerplay" data-scene="tea">
      <Header right="Tea · after 4 overs" />
      <div class={`pp-still ${pp.confirmed ? 'gone' : ''}`}>
        <span class="pp-k">Still to play</span>
        {still.current.map((t) => (
          <span key={t} class="plate locked">
            {t}
          </span>
        ))}
      </div>
      <div class="pp-title">
        <span class="pp-k">Powerplay</span>
        {pp.leader ? (
          <>
            <span class="pp-leader">{pp.leader}</span>
            <span class="pp-sub">
              {pp.confirmed && pp.pick ? `Over ${pp.pick} counts double` : `${SETTLED[pp.settledBy]}: take the Powerplay`}
            </span>
          </>
        ) : (
          <>
            <span class="pp-leader level">{pp.contenders.join(' · ')}</span>
            <span class="pp-sub">Level at the top: a toss decides who picks</span>
          </>
        )}
      </div>
      <div class="pp-row">
        {([5, 6, 7] as const).map((n, i) => {
          const mine = pp.pick === n;
          const cls = mine ? `pick ${pickedLive ? 'turn' : ''}` : pp.pick !== null && !pp.confirmed ? 'dim' : '';
          return (
            <div key={n} class={`pp-slot ${cls}`} data-over={n}>
              <FlipPlate
                class="pp"
                flipped={pp.confirmed}
                animate={turnedLive}
                delayMs={i * PP_STAGGER_MS}
                frontTone={mine ? 'hit' : 'plain'}
                backTone={mine ? 'hit' : 'plain'}
                front={
                  <>
                    <span class="pp-n">{n}</span>
                    {mine ? <span class="pp-x">Powerplay</span> : null}
                    <LockIcon />
                  </>
                }
                back={
                  <>
                    <span class="pp-n small">{n}</span>
                    <span class="pp-t">{pp.confirmed ? overs[n - 1] : ''}</span>
                    {mine ? <span class="pp-x">×2</span> : null}
                  </>
                }
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
