/**
 * The order of play between overs: played overs dark, the next one edged in
 * white, Tea, and shutters over the three still locked; the standings with
 * their totals on tins; the locked three only as an unordered "Still to play"
 * list; the bat on the unit who bats first next; ×2 on the Powerplay over once
 * it is confirmed.
 */
import { Fragment } from 'preact';
import { battingOrder } from '../../shared/game/batting';
import type { GameView } from '../../shared/views';
import { OVERS, TEA_AFTER } from '../../shared/vocab';
import { BatIcon, Jerseys } from '../../ui/icons';
import { Fit } from '../../ui/Scorecard';
import { Shutter } from '../../ui/Shutter';
import { Tins } from '../../ui/Tins';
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
      <div class="slots">
        {order.overs.map((theme, i) => {
          const n = i + 1;
          const status = n <= order.played ? 'done' : n === next ? 'next' : '';
          return (
            <Fragment key={n}>
              {i === TEA_AFTER ? <div class="tea-line">Tea</div> : null}
              <div class={`slot ${status}`} data-over={n}>
                <span class="n">{n}</span>
                {theme === null ? (
                  <Shutter label="Locked until the Powerplay" />
                ) : (
                  <span class={`plate ${status === 'done' ? 'done' : status === 'next' ? 'now' : ''}`}>
                    {theme}
                    <span class="s">
                      {n === double ? <b class="x2">×2</b> : null}
                      {status === 'next' ? <span class="next-tag">Next</span> : null}
                    </span>
                  </span>
                )}
              </div>
            </Fragment>
          );
        })}
      </div>
      <div class="standings">
        {view.standings.map((s) => (
          <div class="srow" key={s.name} data-unit={s.name}>
            <span class="board">
              <Fit class="nm">{s.name}</Fit>
              <Jerseys count={s.thalas} />
              {s.name === firstIn ? <BatIcon class="bat" title="Bats first" /> : null}
            </span>
            <Tins value={s.runs} />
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
