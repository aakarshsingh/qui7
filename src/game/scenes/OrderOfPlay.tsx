/**
 * The order of play between overs: played overs dark, the next one edged in
 * white, Tea, and shutters over the three still locked; the standings with
 * their totals on tins; the locked three only as an alphabetical "Still to play"
 * list; the bat on the unit who bats first next; ×2 on the Powerplay over once
 * it is confirmed.
 *
 * Before over 1 (16F3, T2) the right column is the toss: the batting order on
 * a flap board, the toss winner on top with the bat, and no tins, since no one
 * has scored. Seen live just after the toss, the names tick and clatter; on a
 * reload, or back from the rules, the board is still.
 */
import { Fragment } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { battingOrder } from '../../shared/game/batting';
import { FLAP_ROW_MS, FLAP_SETTLE_MS, FLAP_STILL_MS } from '../../shared/motion';
import type { GameView } from '../../shared/views';
import { OVERS, TEA_AFTER } from '../../shared/vocab';
import { BatIcon, Jerseys } from '../../ui/icons';
import { prefersReducedMotion } from '../../ui/morph';
import { DrsBadge } from '../../ui/AnswersPanel';
import { Fit } from '../../ui/Scorecard';
import { Shutter } from '../../ui/Shutter';
import { SplitFlap } from '../../ui/SplitFlap';
import { Tins } from '../../ui/Tins';
import { clatter } from '../sound';
import { Header } from './SetOrder';

/** A name on the toss's board: 16 letters fill the 500px column. */
const NAME_CELLS = 16;
const NAME_CELL = { w: 27, h: 44 };

/**
 * `toss`: the toss was just seen live, so the names tick into place.
 * `covered`: any covers are up, so the board makes no sound.
 */
export function OrderOfPlay({ view, toss = false, covered = false }: { view: GameView; toss?: boolean; covered?: boolean }) {
  const order = view.order!;
  const batting = order.played === 0 && view.toss ? battingOrder(view.toss, 1) : null;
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
      {batting ? (
        <TossBoard batting={batting} live={toss} covered={covered} stillToPlay={view.stillToPlay} />
      ) : (
        <div class="standings">
          {view.standings.map((s) => (
            <div class="srow" key={s.name} data-unit={s.name}>
              <span class="board">
                <Fit class="nm">{s.name}</Fit>
                <Jerseys count={s.thalas} />
                {next <= OVERS && view.drsInHand.includes(s.name) ? <DrsBadge /> : null}
                {s.name === firstIn ? <BatIcon class="bat" title="Bats first" /> : null}
              </span>
              <Tins value={s.runs} />
            </div>
          ))}
          {next === OVERS && view.drsInHand.length > 0 ? (
            <div class="still-to-play last-drs">
              <span class="k">Last chance for DRS</span>
              <span class="still">{view.drsInHand.join(', ')}</span>
            </div>
          ) : null}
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
      )}
    </div>
  );
}

/** The toss: the batting order on a flap board, the winner on top with the bat; Still to play below, as after any over. */
function TossBoard({ batting, live, covered, stillToPlay }: { batting: string[]; live: boolean; covered: boolean; stillToPlay: GameView['stillToPlay'] }) {
  // Whether the names were set while the page watched; fixed for this showing.
  const animate = useRef(live && !prefersReducedMotion()).current;
  // One clatter for the names, cut short by the covers or by leaving early (as on the order of play).
  const stopClatter = useRef(() => {});
  useEffect(() => {
    if (live && !covered) stopClatter.current = clatter(animate ? (batting.length - 1) * FLAP_ROW_MS + FLAP_SETTLE_MS : FLAP_STILL_MS);
    return () => stopClatter.current();
  }, []);
  useEffect(() => {
    if (covered) stopClatter.current();
  }, [covered]);
  return (
    <div class="standings batting">
      <span class="k">Batting order</span>
      {batting.map((name, i) => (
        <div class="brow" key={name} data-unit={name} style={{ display: 'grid', gap: '6px' }}>
          <SplitFlap text={name} cells={NAME_CELLS} animate={animate} delayMs={i * FLAP_ROW_MS} cellPx={NAME_CELL} />
          {i === 0 ? (
            // the bat at the size it has on the standings' boards; an icon is 1em
            <span style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '28px', color: 'var(--g-yellow)' }}>
              <BatIcon class="bat" title="Bats first" />
              <span class="k won">Won the toss</span>
            </span>
          ) : null}
        </div>
      ))}
      {stillToPlay ? (
        <div class="still-to-play">
          <span class="k">Still to play</span>
          {stillToPlay.map((theme) => (
            <span class="still" key={theme}>
              {theme}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}
