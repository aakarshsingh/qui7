/**
 * The order of play between overs: what's been played, what's next, Tea, and
 * the three locks; the standings sorted by runs; the locked three only as an
 * unordered "Still to play" list; the bat on the unit who bats first next; ×2
 * on the Powerplay over once it is confirmed.
 */
import { Fragment } from 'preact';
import { battingOrder } from '../../shared/game/batting';
import { runsText } from '../../shared/runs';
import type { GameView } from '../../shared/views';
import { OVERS, TEA_AFTER } from '../../shared/vocab';
import { BatIcon, JerseyIcon, LockIcon } from '../../ui/icons';
import { Header } from './SetOrder';

export function OrderOfPlay({ view }: { view: GameView }) {
  const order = view.order!;
  const next = order.played + 1;
  const double = view.powerplay?.confirmed ? view.powerplay.pick : null;
  const firstIn = view.toss && next <= OVERS ? battingOrder(view.toss, next)[0] : null;
  const after = order.played === 0 ? 'Before the first over' : `After ${order.played} over${order.played === 1 ? '' : 's'}`;
  return (
    <div class="scene order-of-play" data-scene="board">
      <Header right={after} />
      <div class="slots frame">
        <span class="cap">Order of play</span>
        {order.overs.map((theme, i) => {
          const n = i + 1;
          const status = n <= order.played ? 'done' : n === next ? 'next' : '';
          return (
            <Fragment key={n}>
              {i === TEA_AFTER ? <div class="slot-tea">Tea</div> : null}
              <div class={`slot ${status} ${theme === null ? 'locked' : ''}`} data-over={n}>
                <span class="n">{n}</span>
                <span class={`plate ${status === 'done' ? 'done' : status === 'next' ? 'now' : theme === null ? 'locked' : ''}`}>
                  {theme ?? <LockIcon title="Locked until the Powerplay" />}
                </span>
                <span class="s">
                  {n === double ? <b class="x2">×2</b> : null}
                  {status === 'done' ? 'Played' : status === 'next' ? 'Next' : ''}
                </span>
              </div>
            </Fragment>
          );
        })}
      </div>
      <div class="standings frame">
        <span class="cap">Standings</span>
        {view.standings.map((s) => (
          <div class="plate srow" key={s.name} data-unit={s.name}>
            <span class="pos">{s.position}</span>
            <span class="nm">
              <span class="nm-text">{s.name}</span>
              {Array.from({ length: s.thalas }, (_, i) => (
                <JerseyIcon key={i} title="Thala" />
              ))}
              {s.name === firstIn ? <BatIcon class="bat" title="Bats first" /> : null}
            </span>
            <span class="tot">{runsText(s.runs, { plus: false })}</span>
          </div>
        ))}
        {view.stillToPlay ? (
          <div class="still-to-play">
            <span class="k">Still to play</span>
            {view.stillToPlay.map((theme) => (
              <span class="still" key={theme}>
                {theme}
              </span>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
