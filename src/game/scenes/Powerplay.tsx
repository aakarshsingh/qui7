/**
 * Tea and the Powerplay: whose privilege it is and what they choose, in words,
 * over 5, 6 and 7 on big tins; the three themes left stand apart at the side, in
 * no order (game 2 feedback). The pick is said in words too, and its tin is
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
import { StillToPlay } from '../../ui/StillToPlay';
import { Rail } from '../../ui/Tins';
import { useCameOnLive } from './Over';
import { Header } from './SetOrder';

/** One tin turns, then the next. */
export const PP_STAGGER_MS = FLIP_MS + 300;
/** How long the turned tins stay up before the order of play returns. */
export const PP_HOLD_MS = 2 * PP_STAGGER_MS + FLIP_MS + 1_800;

/** Why the choice is theirs, over their name. */
const PRIVILEGE: Record<'runs' | 'thalas' | 'toss', string> = {
  runs: 'privilege',
  thalas: 'privilege, ahead on Thalas',
  toss: 'privilege, won on the toss',
};

export function Powerplay({ view, live }: { view: GameView; live: boolean }) {
  const pp = view.powerplay!;
  const overs = view.order?.overs ?? [];
  const pickedLive = useCameOnLive(pp.pick !== null, live);
  const turnedLive = useCameOnLive(pp.confirmed, live);
  const solo = view.units.find((u) => u.name === pp.leader)?.kind === 'solo';
  // Many level teams, or a long name with its words, are set smaller to fit.
  const leaders = useRef<HTMLDivElement>(null);
  useFit(leaders, { strict: true });
  // The themes as they stood before the confirm, so they can fade out in place.
  const still = useRef<string[]>(view.stillToPlay ?? []);
  if (view.stillToPlay) still.current = view.stillToPlay;

  return (
    <div class="scene powerplay" data-scene="tea">
      <Header right="Tea" />
      <div class="pp-title">
        <span class="k">
          {!pp.leader ? 'Level at the top' : pp.pick ? `${pp.leader} chose` : `The ${solo ? 'leader’s' : 'leaders’'} ${PRIVILEGE[pp.settledBy]}`}
        </span>
        <div class={`pp-leaders ${pp.leader ? '' : 'level'}`} ref={leaders}>
          {pp.pick ? (
            <span class="pp-says">Over {pp.pick} counts double</span>
          ) : (
            <>
              {(pp.leader ? [pp.leader] : pp.contenders).map((name) => (
                <span class="pp-leader board" key={name}>
                  {name}
                </span>
              ))}
              {' '}
              {pp.leader ? <span class="pp-says">{verb('choose', pp.leader, view.units)} the Powerplay</span> : null}
            </>
          )}
        </div>
        <span class="pp-sub">
          {!pp.leader
            ? 'A toss decides who chooses the Powerplay'
            : pp.pick
              ? 'For everyone, minuses too'
              : 'Call 5, 6 or 7, blind. That over counts double for everyone, minuses too.'}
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
      <StillToPlay themes={still.current} class={`pp-still ${pp.confirmed ? 'gone' : ''}`} />
    </div>
  );
}
