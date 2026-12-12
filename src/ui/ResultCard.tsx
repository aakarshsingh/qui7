/**
 * The result card: one tall picture of a Test for the group chat, in the
 * game's own look: the winner on a yellow board, claret for the rest, totals
 * on tins, the runs over by over, the Thalas and the moment of the night.
 * 1080 px wide and as tall as it needs. It carries its own styles, colours
 * included, because it is also turned into a picture on its own
 * (admin/cardImage.ts), away from any page's stylesheet.
 */
import { useEffect, useState } from 'preact/hooks';
import type { CardModel, CardUnit } from '../shared/card';
import { runsText } from '../shared/runs';
import { JerseyIcon } from './icons';

export const CARD_W = 1080;

/** A line a team, the winner's yellow first: told apart by colour-blind eyes too, and each is named at its end. */
const LINES = ['#ffcb3d', '#3f8fd6', '#f26a45', '#fffaf0', '#7fd69c'];

const CSS = `
.rc, .rc * { box-sizing: border-box; margin: 0; }
.rc { width: ${CARD_W}px; min-height: 1920px; display: flex; flex-direction: column; background: #171415; color: #fffaf0; font: 500 28px/1.3 'RC Text', Literata, serif; font-synthesis: none; text-align: left; }
.rc b, .rc h1, .rc h2, .rc .b { font-family: 'RC Signs', 'RC Board', 'Board Signs', 'Francois One', sans-serif; font-weight: 400; letter-spacing: .02em; }
.rc h1, .rc h2, .rc .up { text-transform: uppercase; }
.rc-head { display: flex; align-items: center; justify-content: space-between; height: 104px; padding: 0 48px; background: #93203f; }
.rc-head b { font-size: 52px; line-height: 1; }
.rc-head i { font-style: normal; color: #ffcb3d; }
.rc-head .b { font-size: 28px; }
.rc-stripe { height: 8px; background: repeating-linear-gradient(90deg, #d3253b 0 27px, #ffcb3d 27px 54px); }
.rc-main { flex: 1; display: flex; flex-direction: column; justify-content: space-between; gap: 34px; padding: 34px 48px 40px; }
.rc h1 { font-size: 84px; line-height: 1.1; text-align: center; text-wrap: balance; color: #fffaf0; }
.rc h1.long { font-size: 62px; }
.rc h2 { margin-bottom: 12px; font-size: 32px; line-height: 1.1; color: #ffcb3d; }
.rc-team { display: grid; grid-template-columns: 1fr 224px; gap: 12px; margin-top: 14px; }
.rc-board { display: flex; flex-direction: column; justify-content: center; min-width: 0; padding: 16px 24px 18px; background: #93203f; }
.rc-name { display: flex; align-items: center; gap: 10px; font-size: 52px; line-height: 1.1; white-space: nowrap; }
.rc-name .jersey { flex: none; width: 46px; height: 46px; }
.rc-name .x { font-size: 34px; }
.rc-award { font-size: 29px; line-height: 1.35; color: #ffcb3d; }
.rc-line { font-style: italic; font-weight: 400; font-size: 26px; }
.rc-best { font-size: 25px; }
.rc-team.won .rc-board { color: #1a0a0c; background: #ffcb3d; }
.rc-team.won .rc-name { font-size: 72px; }
.rc-team.won .rc-name .jersey { width: 62px; height: 62px; }
.rc-team.won .jersey .shirt { stroke: #1a0a0c; }
.rc-team.won .rc-award { color: #93203f; }
.rc-tins { display: flex; gap: 6px; padding-top: 10px; border-top: 7px solid #b9b1aa; font-size: 100px; line-height: 1; }
.rc-team.won .rc-tins { font-size: 116px; }
.rc-peg { position: relative; flex: 1; min-height: 150px; }
.rc-peg::after { content: ''; position: absolute; top: -10px; left: 50%; width: 7px; height: 17px; margin-left: -3.5px; background: #b9b1aa; }
.rc-tin { position: absolute; inset: 0; display: grid; place-content: center; color: #140d0d; background: #f6f2e8; }
.rc svg text { font-family: 'RC Signs', 'RC Board', 'Board Signs', 'Francois One', sans-serif; letter-spacing: .02em; text-transform: uppercase; }
.rc-chart { display: block; }
.rc-ax { font-size: 24px; fill: #d8cfc6; }
.rc-thalas { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
.rc-thala { min-width: 0; padding: 14px 18px 16px; background: #93203f; }
.rc-thala b { display: flex; align-items: center; gap: 10px; font-size: 30px; line-height: 1.15; text-transform: uppercase; overflow-wrap: anywhere; }
.rc-thala .jersey { flex: none; width: 40px; height: 40px; }
.rc-thala p { margin-top: 6px; font-size: 22px; line-height: 1.3; overflow-wrap: anywhere; }
.rc-moment { padding: 18px 24px 20px; background: #3b3536; font-size: 29px; }
.rc-moment h2 { margin-bottom: 6px; }
`;

let pen: CanvasRenderingContext2D | null = null;
/** How wide the board's lettering sets a name, in capitals. */
function widthOf(name: string, px: number): number {
  pen ??= document.createElement('canvas').getContext('2d');
  if (!pen) return name.length * px * 0.62;
  pen.font = `${px}px 'Francois One'`;
  return pen.measureText(name.toUpperCase()).width + name.length * px * 0.02;
}
/** The largest size up to `px` at which the name fits. */
const fitted = (name: string, px: number, room: number) => Math.min(px, Math.floor((px * room) / widthOf(name, px)));

/** A name's line on its board: the jerseys first take their place. */
function nameSize(u: CardUnit, won: boolean): number {
  const jersey = won ? 62 : 46;
  const jerseys = u.thalas === 0 ? 0 : u.thalas > 3 ? jersey + 70 : u.thalas * (jersey + 10);
  return fitted(u.label, won ? 72 : 52, 700 - jerseys);
}

/** Where each line's name goes: by its end, then pushed apart so none overlap. */
function spread(ends: { i: number; y: number }[], gap: number, top: number, bottom: number): number[] {
  const order = [...ends].sort((a, b) => a.y - b.y);
  const at = order.map((e) => e.y);
  for (let pass = 0; pass < 40; pass += 1) {
    for (let k = 1; k < at.length; k += 1) {
      const short = gap - (at[k]! - at[k - 1]!);
      if (short > 0) {
        at[k - 1]! -= short / 2;
        at[k]! += short / 2;
      }
    }
    if (at[0]! < top) at[0] = top;
    if (at.at(-1)! > bottom) at[at.length - 1] = bottom;
  }
  const out: number[] = [];
  order.forEach((e, k) => (out[e.i] = at[k]!));
  return out;
}

function Chart({ units, powerplay }: { units: CardUnit[]; powerplay: number | null }) {
  const W = CARD_W - 96;
  const H = 380;
  const left = 64;
  // One size for every name: the widest one sets it, and the room they take.
  const size = Math.min(...units.map((u) => fitted(u.label, 28, 220)));
  const right = Math.max(130, ...units.map((u) => widthOf(u.label, size))) + 52;
  const overs = Math.max(1, (units[0]?.path.length ?? 2) - 1);
  const all = units.flatMap((u) => u.path);
  const lo = Math.floor(Math.min(0, ...all) / 10) * 10;
  const hi = Math.max(10, Math.ceil(Math.max(...all) / 10) * 10);
  const step = hi - lo > 100 ? 40 : hi - lo > 50 ? 20 : 10;
  const x = (i: number) => left + (i * (W - left - right)) / overs;
  const y = (v: number) => 20 + ((hi - v) * (H - 20 - 46)) / (hi - lo);
  const marks = Array.from({ length: Math.floor((hi - lo) / step) + 1 }, (_, i) => (Math.ceil(lo / step) + i) * step).filter((v) => v <= hi);
  const ends = spread(
    units.map((u, i) => ({ i, y: y(u.path.at(-1)!) })),
    size + 11,
    20,
    H - 50,
  );
  const drawn = units.map((u, i) => ({ u, i })).reverse(); // the winner's on top
  return (
    <svg class="rc-chart" xmlns="http://www.w3.org/2000/svg" width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Runs after each over">
      {marks.map((v) => (
        <g key={v}>
          <line x1={left} x2={x(overs)} y1={y(v)} y2={y(v)} stroke={v === 0 ? '#8b817b' : '#3b3536'} />
          <text class="rc-ax" x={left - 14} y={y(v) + 8} text-anchor="end">
            {runsText(v, { plus: false })}
          </text>
        </g>
      ))}
      {Array.from({ length: overs }, (_, k) => (
        <text key={k} class="rc-ax" x={x(k + 1)} y={H - 8} text-anchor="middle">
          {k === 0 ? 'Over 1' : `${k + 1}${powerplay === k + 1 ? ' (×2)' : ''}`}
        </text>
      ))}
      {drawn.map(({ u, i }) => (
        <polyline
          key={u.name}
          points={u.path.map((v, k) => `${x(k)},${y(v)}`).join(' ')}
          fill="none"
          stroke={LINES[i]}
          stroke-width="5"
          stroke-linejoin="round"
          stroke-linecap="round"
        />
      ))}
      {drawn.map(({ u, i }) => (
        <g key={u.name}>
          <circle cx={x(overs)} cy={y(u.path.at(-1)!)} r="9" fill={LINES[i]} stroke="#171415" stroke-width="3" />
          {u.thalaOvers.map((n) => (
            // At the last over it hangs below its point, clear of the other lines' ends.
            <svg key={n} x={x(n) - 19} y={y(u.path[n]!) + (n === overs ? 14 : -19)} width="38" height="38">
              <JerseyIcon />
            </svg>
          ))}
          <line x1={x(overs) + 20} y1={y(u.path.at(-1)!)} x2={x(overs) + 38} y2={ends[i]} stroke={LINES[i]} stroke-width="3" />
          <text x={x(overs) + 46} y={ends[i]! + size / 3} font-size={size} fill="#fffaf0">
            {u.label}
          </text>
        </g>
      ))}
    </svg>
  );
}

const Tins = ({ runs }: { runs: number }) => {
  const figures = [...runsText(runs, { plus: false })];
  return (
    <div class="rc-tins b">
      {[...Array<string>(Math.max(0, 3 - figures.length)).fill(''), ...figures].map((f, i) => (
        <span key={i} class="rc-peg">
          {f ? <span class="rc-tin">{f}</span> : null}
        </span>
      ))}
    </div>
  );
};

/** At most this many Thalas are spelled out; the rest are counted. */
const HONOURS = 6;

export function ResultCard({ card }: { card: CardModel }) {
  const more = card.honours.length - HONOURS;
  // Names are measured, so they wait for the lettering to load.
  const [, redraw] = useState(0);
  useEffect(() => {
    void document.fonts?.load("20px 'Francois One'").then(() => redraw((n) => n + 1));
  }, []);
  return (
    <article class="rc">
      <style>{CSS}</style>
      <header class="rc-head">
        <b class="up">
          QUI<i>7</i> for a reason
        </b>
        <span class="b up">
          {card.title} · {card.date}
        </span>
      </header>
      <div class="rc-stripe" />
      <div class="rc-main">
        <h1 class={card.headline.length > 24 ? 'long' : ''}>{card.headline}</h1>
        <section>
          {card.units.map((u) => (
            <div key={u.name} class={`rc-team ${u.name === card.winner ? 'won' : ''}`}>
              <div class="rc-board">
                <div class="rc-name b up" style={{ fontSize: `${nameSize(u, u.name === card.winner)}px` }}>
                  {u.label}
                  {u.thalas > 3 ? (
                    <>
                      <JerseyIcon />
                      <span class="x">×{u.thalas}</span>
                    </>
                  ) : (
                    Array.from({ length: u.thalas }, (_, i) => <JerseyIcon key={i} />)
                  )}
                </div>
                <div class="rc-award b">{[u.award, u.style].filter(Boolean).join(' · ')}</div>
                <div class="rc-line">{u.line}</div>
                {u.best ? <div class="rc-best">Best shot: {u.best}</div> : null}
              </div>
              <Tins runs={u.runs} />
            </div>
          ))}
        </section>
        <section>
          <h2>Runs after each over</h2>
          <Chart units={card.units} powerplay={card.powerplay} />
        </section>
        {card.honours.length > 0 ? (
          <section>
            <h2>Thala roll of honour{more > 0 ? `, and ${more} more` : ''}</h2>
            <div class="rc-thalas">
              {card.honours.slice(0, HONOURS).map((h, i) => (
                <div key={i} class="rc-thala">
                  <b>
                    <JerseyIcon />
                    {h.answer}
                  </b>
                  <p>
                    {h.label}, {runsText(h.runs)}
                    {h.powerplay ? ' in Powerplay' : ''}
                    <br />
                    {h.theme}
                  </p>
                </div>
              ))}
            </div>
          </section>
        ) : null}
        {card.moment.trim() ? (
          <section class="rc-moment">
            <h2>Moment of the night</h2>
            {card.moment}
          </section>
        ) : null}
      </div>
    </article>
  );
}
