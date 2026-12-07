/**
 * The rules as six slides (Phase 14A): one source for the game's Playing
 * conditions, stepped by the host's Next, and /rules, clicked through by
 * players before the night. Each slide is one picture built from the
 * scoreboard's own pieces and a line or two; with `animate` the pieces hang
 * in as the slide arrives. Made-up team names, no answers. Keep it in step
 * whenever a rule changes. The styles come with it, scoped under `.slide`,
 * with colours and fonts from the shared tokens (it sits inside `.game`). Its
 * parent (`.playing-conditions` or `.rp-slide`) is the size container, so a
 * narrow /rules lays it out for a phone.
 */
import { Fragment, type ComponentChildren } from 'preact';
import { RULE_SLIDES } from '../shared/game/scenes';
import { POWERPLAY_FACTOR, RUNS_TAIL, RUNS_TOP, STRATEGIC_TIMEOUT_S, THALA_RANK, WIDE_RUNS } from '../shared/vocab';
import { BallIcon, BatIcon, JerseyIcon, LockIcon } from './icons';
import { HANG_MS } from './Plate';

const CSS = `
.playing-conditions, .rp-slide { container-type: inline-size; }
.slide { box-sizing: border-box; display: flex; flex-direction: column; gap: 26px; padding: 44px 64px 48px; color: var(--cream); font: 27px/1.5 var(--text-font); }
.slide * { box-sizing: border-box; }
.playing-conditions > .slide { inset: 0; }
.slide-head { display: flex; flex-direction: column; gap: 10px; }
.slide-kicker { font: 700 15px/1 var(--plate-font); letter-spacing: .28em; text-transform: uppercase; color: var(--gold); }
.slide-title { margin: 0; font: 700 50px/1.1 var(--plate-font); letter-spacing: .03em; }
.slide-head .ribbon { width: 120px; height: 4px; }
.slide-body { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); gap: 52px; align-items: center; }
.slide-pic { display: flex; flex-direction: column; align-items: center; gap: 22px; }
.slide-words p { margin: 0 0 18px; text-wrap: balance; }
.slide-words p:last-child { margin-bottom: 0; }
.slide-words b { color: var(--gold); font-weight: 700; }
.slide-words .term { font-family: var(--plate-font); color: var(--gold); white-space: nowrap; }
.slide-words .twist { padding-left: 18px; border-left: 4px solid var(--gold); color: var(--cream-dim); font-style: italic; }
.slide .plate { font-size: 23px; }
.slide .sl-runs { margin-left: auto; font: 700 22px var(--plate-font); letter-spacing: 0; color: var(--gold); }
.slide .sl-runs.down { color: var(--tail-ink); }
.slide .sl-chip { flex: none; margin-left: auto; font: 700 18px var(--plate-font); letter-spacing: 0; padding: 2px 10px; border-radius: 2px; border: 1px solid var(--gold); color: var(--gold); }
.slide .sl-chip.zero { border-color: var(--cream-dim); color: var(--cream); }
.slide .sl-chip s { color: var(--tail-ink); margin-right: 8px; }
.slide .sl-drs { flex: none; font: 13px var(--plate-font); letter-spacing: .16em; padding: 2px 7px; border: 1px solid var(--cream-dim); border-radius: 2px; }
.slide .sl-note { font: 700 15px/1 var(--plate-font); letter-spacing: .22em; text-transform: uppercase; color: var(--cream-dim); }
/* on a gold plate, everything in ink */
.slide .plate.hit .sl-note, .slide .plate.hit .sl-runs, .slide .plate.hit .sl-chip { color: var(--ink); }
.slide .plate.hit .sl-drs, .slide .plate.hit .sl-chip { border-color: var(--ink); }

/* 1: a Test, the seven balls */
.slide .balls.sl-big { font-size: 52px; gap: .4em; }
.slide .balls.sl-big .set { gap: .22em; }
.slide .balls.sl-big .tea { font-size: 0.34em; }
.slide .sl-result { width: 100%; min-height: 96px; margin-top: 28px; font-size: 34px; justify-content: center; }

/* 2: an over */
.slide .sl-q { width: 100%; white-space: normal; padding: 14px 18px; font-size: 21px; line-height: 1.35; }
.slide .sl-q b { color: var(--gold); margin-right: 8px; }
.slide .sl-77 { width: 100%; display: flex; align-items: center; gap: 14px; }
.slide .sl-77 .bar { flex: 1; height: 6px; background: var(--ribbon); border-radius: 1px; }
.slide .sl-77 b { font: 700 30px/1 var(--plate-font); color: var(--cream-dim); }
.slide .sl-order { width: 100%; display: flex; flex-direction: column; gap: 8px; }
.slide .sl-order .icon { width: 26px; height: 26px; color: var(--gold); }

/* 3: the runs */
.slide .sl-card { width: 100%; display: grid; grid-template-columns: 36px 1fr 64px; gap: 5px 12px; align-items: center; }
.slide .sl-card .rk { font: 18px var(--plate-font); color: var(--cream-faint); text-align: right; }
.slide .sl-card .plate { min-height: 33px; }
.slide .sl-card .sl-runs { text-align: right; }
.slide .sl-tail { grid-column: 1 / -1; display: flex; align-items: center; gap: 12px; margin: 4px 0 2px 48px; font: 700 13px/1 var(--plate-font); letter-spacing: .3em; text-transform: uppercase; color: var(--gold); }
.slide .sl-tail::before, .slide .sl-tail::after { content: ""; flex: 1; height: 3px; background: var(--ribbon); }
.slide .sl-card .wides { font-size: 13px; letter-spacing: .1em; }

/* 4: DRS */
.slide .sl-plates { width: 100%; display: flex; flex-direction: column; gap: 18px; }
.slide .sl-plates .plate { min-height: 96px; font-size: 27px; }
.slide .sl-plates .sl-chip { font-size: 26px; }

/* 5: Tea and the Powerplay */
.slide .sl-pp { display: flex; gap: 22px; }
.slide .sl-pp .plate.pp { width: 184px; height: 270px; }
.slide .sl-pp .pp-n { font-size: 116px; }
.slide .sl-pp .icon { width: 34px; height: 34px; }
.slide .sl-pp .pp-x { font-size: 24px; letter-spacing: .1em; }

/* 6: Thalas and ties */
.slide .sl-thala { display: flex; align-items: center; gap: 22px; }
.slide .sl-thala .icon.jersey { width: 92px; height: 92px; }
.slide .sl-ladder { display: flex; flex-direction: column; align-items: center; gap: 6px; }
.slide .sl-ladder .plate { min-width: 360px; justify-content: center; }
.slide .sl-ladder .then { font: 700 13px/1 var(--plate-font); letter-spacing: .24em; text-transform: uppercase; color: var(--cream-faint); }

/* /rules on a phone: the picture over the words */
@container (max-width: 760px) {
  .slide { padding: 22px 16px 24px; gap: 18px; font-size: 18px; }
  .slide-title { font-size: 32px; }
  .slide-kicker { font-size: 12px; letter-spacing: .16em; }
  .slide-body { grid-template-columns: 1fr; gap: 26px; }
  .slide-words p { text-wrap: wrap; }
  .slide .plate { font-size: 16px; min-height: 40px; padding: 0 10px; }
  .slide .balls.sl-big { font-size: 22px; gap: .75em; }
  .slide .balls.sl-big .set { gap: .4em; }
  .slide .sl-result { min-height: 40px; margin-top: 0; font-size: 16px; }
  .slide .sl-card { grid-template-columns: 34px 1fr 44px; gap: 4px 8px; }
  .slide .sl-card .rk { font-size: 15px; }
  .slide .sl-card .wides { font-size: 10px; letter-spacing: 0; }
  .slide .sl-card .plate { min-height: 28px; }
  .slide .sl-runs { font-size: 18px; }
  .slide .sl-tail { margin-left: 42px; }
  .slide .sl-chip { font-size: 15px; padding: 1px 7px; }
  .slide .sl-plates { gap: 12px; }
  .slide .sl-plates .plate { min-height: 46px; font-size: 16px; }
  .slide .sl-plates .sl-chip { font-size: 15px; }
  .slide .sl-pp { gap: 10px; }
  .slide .sl-pp .plate.pp { width: 96px; height: 96px; gap: 6px; }
  .slide .sl-pp .pp-n { font-size: 44px; }
  .slide .sl-pp .icon { width: 26px; height: 26px; }
  .slide .sl-pp .pp-x { font-size: 12px; padding: 2px 4px; }
  .slide .sl-ladder .plate { min-width: 0; width: 100%; }
  .slide .sl-thala .icon.jersey { width: 64px; height: 64px; }
}
`;

const runs = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');

/** The pieces of a slide hang in one after another, unless drawn still. */
function hanger(animate: boolean) {
  let i = 0;
  return (cls = ''): { class: string; style?: Record<string, string> } =>
    animate ? { class: `${cls} hang`, style: { '--dur': `${HANG_MS}ms`, '--delay': `${200 + 110 * i++}ms` } } : { class: cls };
}

type Hang = ReturnType<typeof hanger>;

function Piece({ hang, cls = '', children }: { hang: Hang; cls?: string; children: ComponentChildren }) {
  const h = hang(`plate ${cls}`);
  return (
    <div class={h.class} style={h.style}>
      {children}
    </div>
  );
}

function ATest({ hang }: { hang: Hang }) {
  const balls = hang('balls sl-big');
  return [
    <div class="slide-pic" key="pic">
      <span class={balls.class} style={balls.style} role="img" aria-label="Seven overs, Tea after the fourth">
        <span class="set">
          {[1, 2, 3, 4].map((n) => (
            <BallIcon key={n} class={n === 1 ? 'now' : ''} />
          ))}
        </span>
        <span class="tea">Tea</span>
        <span class="set">
          {[5, 6, 7].map((n) => (
            <BallIcon key={n} class="locked" />
          ))}
        </span>
      </span>
      <Piece hang={hang} cls="hit sl-result">
        GULLIES win by 12 runs
      </Piece>
    </div>,
    <div class="slide-words" key="words">
      <p>
        One night is a <span class="term">Test</span>: <b>7 overs</b>, one question each.
      </p>
      <p>
        <span class="term">Tea</span> comes after over 4. The <b>most runs</b> at the end wins.
      </p>
    </div>,
  ];
}

function AnOver({ hang }: { hang: Hang }) {
  const clock = hang('sl-77');
  return [
    <div class="slide-pic" key="pic">
      <Piece hang={hang} cls="sl-q">
        <span>
          <b>Pick the XI:</b>the most populous states of India
        </span>
      </Piece>
      <div class={clock.class} style={clock.style}>
        <span class="bar" />
        <b>{STRATEGIC_TIMEOUT_S}</b>
      </div>
      <div class="sl-order">
        <Piece hang={hang} cls="done">
          GULLIES <span class="sl-note">Locked in</span>
        </Piece>
        <Piece hang={hang} cls="now">
          <BatIcon /> YORKERS <span class="sl-note">In now</span>
        </Piece>
        <Piece hang={hang}>BOUNCER</Piece>
      </div>
    </div>,
    <div class="slide-words" key="words">
      <p>
        The question goes up: <b>Pick the XI</b>, the top 11 of a hidden list.
      </p>
      <p>
        Then the <span class="term">strategic timeout</span>: <b>{STRATEGIC_TIMEOUT_S} seconds</b> to talk it over. Then each team gives <b>one answer</b>, in batting order.
      </p>
      <p class="twist">
        Dawdle at the crease and the umpire can give you <span class="term">Timed out</span>: {runs(WIDE_RUNS)}.
      </p>
    </div>,
  ];
}

function Runs({ hang }: { hang: Hang }) {
  const row = (rank: number, value: number, tail: boolean) => (
    <Fragment key={rank}>
      <span class="rk">{rank}</span>
      <Piece hang={hang} cls={tail ? 'tail' : ''}>
        {rank === THALA_RANK ? <JerseyIcon /> : null}
      </Piece>
      <span class={`sl-runs ${value < 0 ? 'down' : ''}`}>{runs(value)}</span>
    </Fragment>
  );
  return [
    <div class="slide-pic" key="pic">
      <div class="sl-card" role="img" aria-label="Rows 1 to 7 score 1, 2, 3, 5, 6, 8 and 10; rows 8 to 11 cost 5, 5, 3 and 3; a Wide costs 2">
        {RUNS_TOP.map((v, i) => row(i + 1, v, false))}
        <span class="sl-tail">The tail</span>
        {RUNS_TAIL.map((v, i) => row(RUNS_TOP.length + i + 1, v, true))}
        <span class="rk wides">Wides</span>
        <Piece hang={hang} cls="tail">
          <span class="sl-note">Not on the list</span>
        </Piece>
        <span class="sl-runs down">{runs(WIDE_RUNS)}</span>
      </div>
    </div>,
    <div class="slide-words" key="words">
      <p>
        Rows <b>1 to 7 score</b>: the deeper you dare, the more you get.
      </p>
      <p>
        Rows <b>8 to 11</b> are <span class="term">the tail</span>, and they <b>cost</b> runs.
      </p>
      <p>
        An answer not on the list is a <span class="term">Wide</span>: {runs(WIDE_RUNS)}.
      </p>
    </div>,
  ];
}

function Drs({ hang }: { hang: Hang }) {
  return [
    <div class="slide-pic" key="pic">
      <div class="sl-plates">
        <Piece hang={hang} cls="tail">
          FLIPPER <span class="sl-note">No. 10</span> <span class="sl-drs">DRS</span>
          <span class="sl-chip zero">
            <s>{runs(RUNS_TAIL[2])}</s>0
          </span>
        </Piece>
        <Piece hang={hang} cls="tail">
          SWEEPER <span class="sl-note">Wide</span> <span class="sl-drs">DRS</span>
          <span class="sl-chip zero">
            <s>{runs(WIDE_RUNS)}</s>0
          </span>
        </Piece>
        <Piece hang={hang} cls="hit">
          GULLIES <span class="sl-note">No. 5</span> <span class="sl-drs">DRS</span>
          <span class="sl-chip">{runs(RUNS_TOP[4])}</span>
        </Piece>
      </div>
    </div>,
    <div class="slide-words" key="words">
      <p>
        <b>Once per Test</b>, tick <span class="term">DRS</span> with your answer.
      </p>
      <p>
        If it lands in the tail or is a Wide, it scores <b>0</b>.
      </p>
      <p>If it scores, you keep the runs, but the DRS is spent.</p>
    </div>,
  ];
}

function Powerplay({ hang }: { hang: Hang }) {
  const plate = (n: number) => {
    const pick = n === 6;
    return (
      <Piece key={n} hang={hang} cls={`pp ${pick ? 'hit' : ''}`}>
        <span class="pp-n">{n}</span>
        {pick ? <span class="pp-x">×{POWERPLAY_FACTOR}</span> : <LockIcon />}
      </Piece>
    );
  };
  return [
    <div class="slide-pic" key="pic">
      <div class="sl-pp">{[5, 6, 7].map(plate)}</div>
    </div>,
    <div class="slide-words" key="words">
      <p>
        At <span class="term">Tea</span> the leaders pick the <span class="term">Powerplay</span>: over 5, 6 or 7, <b>blind</b>.
      </p>
      <p>
        That over counts <b>double for everyone</b>, good and bad: {runs(RUNS_TOP[6] * POWERPLAY_FACTOR)} for a Thala, {runs(RUNS_TAIL[0] * POWERPLAY_FACTOR)} in the tail.
      </p>
    </div>,
  ];
}

function Ties({ hang }: { hang: Hang }) {
  const thala = hang('sl-thala');
  const steps = ['Level on runs', 'Most Thalas', 'The Super Ball', 'A Tied Test'];
  return [
    <div class="slide-pic" key="pic">
      <div class={thala.class} style={thala.style}>
        <JerseyIcon />
        <span class="plate hit">
          No. {THALA_RANK} <span class="sl-runs">{runs(RUNS_TOP[THALA_RANK - 1]!)}</span>
        </span>
      </div>
      <div class="sl-ladder">
        {steps.map((step, i) => (
          <Fragment key={step}>
            {i > 0 ? <span class="then">then</span> : null}
            <Piece hang={hang} cls={i === 0 ? 'now' : ''}>
              {step}
            </Piece>
          </Fragment>
        ))}
      </div>
    </div>,
    <div class="slide-words" key="words">
      <p>
        Hit <b>No. {THALA_RANK}</b> exactly for a <span class="term">Thala</span>: {runs(RUNS_TOP[THALA_RANK - 1]!)} and the No. 7 jersey.
      </p>
      <p>
        Level on runs? <b>Most Thalas</b> wins. Still level: the <span class="term">Super Ball</span>, one answer each. Level after that, it's a{' '}
        <span class="term">Tied Test</span>.
      </p>
    </div>,
  ];
}

const BODIES = [ATest, AnOver, Runs, Drs, Powerplay, Ties];

/** One rules slide, 1 to 6. Remount it (a `key`) to hang the next one in. */
export function RulesSlide({ slide, animate = false }: { slide: number; animate?: boolean }) {
  const n = Math.min(Math.max(1, Math.round(slide)), RULE_SLIDES.length);
  const hang = hanger(animate);
  const Body = BODIES[n - 1]!;
  return (
    <>
      <style>{CSS}</style>
      <section class="slide" data-slide={n} aria-label={`Rules ${n} of ${RULE_SLIDES.length}: ${RULE_SLIDES[n - 1]}`}>
      <div class="slide-head">
        <span class="slide-kicker">
          Playing conditions · {n} of {RULE_SLIDES.length}
        </span>
        <h2 class="slide-title">{RULE_SLIDES[n - 1]}</h2>
        <hr class="ribbon" />
      </div>
      <div class="slide-body">
        <Body hang={hang} />
      </div>
      </section>
    </>
  );
}
