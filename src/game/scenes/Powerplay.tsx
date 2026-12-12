/**
 * Tea and the Powerplay: the leaders, 5, 6 and 7 on big tins, and the three
 * themes left in one shuffled line (never in slot order). The pick's tin is
 * swapped for a yellow one; on confirm the line clears and all three tins
 * turn, one by one, to show their themes. Drawn still on arrival.
 * After the confirm the page holds this scene a moment (see main.tsx), so
 * the room sees the tins turn before the order of play returns.
 */
import { useRef } from 'preact/hooks';
import { FLIP_MS } from '../../shared/motion';
import type { GameView } from '../../shared/views';
import { verb } from '../../shared/words';
import { FlipPlate } from '../../ui/Plate';
import { Fit, useFit } from '../../ui/Scorecard';
import { Rail } from '../../ui/Tins';
import { useCameOnLive } from './Over';
import { Header } from './SetOrder';

/** One tin turns, then the next. */
export const PP_STAGGER_MS = FLIP_MS + 300;
/** How long the turned tins stay up before the order of play returns. */
export const PP_HOLD_MS = 2 * PP_STAGGER_MS + FLIP_MS + 1_800;

const SETTLED: Record<'runs' | 'thalas' | 'toss', string> = {
  runs: 'at Tea',
  thalas: 'level on runs, ahead on Thalas',
  toss: 'level at Tea, and won the toss',
};

export function Powerplay({ view, live }: { view: GameView; live: boolean }) {
  const pp = view.powerplay!;
  const overs = view.order?.overs ?? [];
  const pickedLive = useCameOnLive(pp.pick !== null, live);
  const turnedLive = useCameOnLive(pp.confirmed, live);
  // Many level teams are set smaller, to fit two lines of boards.
  const leaders = useRef<HTMLDivElement>(null);
  useFit(leaders, { strict: true });
  // The themes as they stood before the confirm, so they can fade out in place.
  const still = useRef<string[]>(view.stillToPlay ?? []);
  if (view.stillToPlay) still.current = view.stillToPlay;

  return (
    <div class="scene powerplay" data-scene="tea">
      <Header right="Tea" />
      <div class="pp-title">
        <div class={`pp-leaders ${pp.leader ? '' : 'level'}`} ref={leaders}>
          {(pp.leader ? [pp.leader] : pp.contenders).map((name) => (
            <span class="pp-leader board" key={name}>
              {name}
            </span>
          ))}
        </div>
        <span class="pp-sub">
          {!pp.leader
            ? 'Level at the top: a toss decides who picks'
            : pp.confirmed && pp.pick
              ? `Over ${pp.pick} counts double`
              : `${pp.settledBy === 'runs' ? `${verb('lead', pp.leader, view.units)} ` : ''}${SETTLED[pp.settledBy]}: ${verb('take', pp.leader, view.units)} the Powerplay`}
        </span>
      </div>
      <Rail class="big">
        {([5, 6, 7] as const).map((n, i) => {
          const mine = pp.pick === n;
          const cls = mine ? `pick ${pickedLive ? 'turn' : ''}` : '';
          return (
            <div key={n} class={`peg pp-slot ${cls}`} data-over={n}>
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
                    {mine ? <small>Double</small> : null}
                  </>
                }
                back={
                  <>
                    <span class="pp-n small">{n}</span>
                    <span class="pp-t">{pp.confirmed ? overs[n - 1] : ''}</span>
                    {mine ? <small>Double</small> : null}
                  </>
                }
              />
            </div>
          );
        })}
      </Rail>
      {view.drsInHand.length > 0 ? (
        <Fit class="pp-drs">
          <span class="k">DRS still in hand</span> {view.drsInHand.join(', ')}
        </Fit>
      ) : null}
      <div class={`pp-still ${pp.confirmed ? 'gone' : ''}`}>
        <span class="k">Still to play</span>
        {still.current.map((t) => (
          <span key={t} class="still">
            {t}
          </span>
        ))}
      </div>
    </div>
  );
}
