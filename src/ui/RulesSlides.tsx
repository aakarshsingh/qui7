/**
 * The rules as six slides: one source for the game's Playing
 * conditions, stepped by the host's Next, and /rules, clicked through by
 * players before the night. Each slide is a sentence or two and one picture
 * made of the scoreboard's own parts; with `animate` the parts hang in as the
 * slide arrives. Made-up team names, no answers. Keep it in step whenever a
 * rule changes. The styles come with it, scoped under `.slide`, with colours
 * and fonts from the shared tokens (it sits inside `.game`). Its parent
 * (`.playing-conditions` or `.rp-slide`) is the size container, so a narrow
 * /rules lays it out for a phone.
 */
import { Fragment, type ComponentChildren } from 'preact';
import { useRef } from 'preact/hooks';
import { RULE_SLIDES } from '../shared/game/scenes';
import { runsText as runs } from '../shared/runs';
import { POWERPLAY_FACTOR, RUNS_TAIL, RUNS_TOP, STRATEGIC_TIMEOUT_S, TEA_AFTER, THALA_RANK, WIDE_RUNS } from '../shared/vocab';
import { BatIcon, JerseyIcon } from './icons';
import { HANG_MS } from './Plate';
import { Rail, Tin, Tins } from './Tins';

const CSS = `
.playing-conditions, .rp-slide { container-type: inline-size; }
.slide, .slide * { box-sizing: border-box; }
.slide { display: flex; flex-direction: column; padding: 24px 32px 28px; font: 400 var(--t-row)/1.15 var(--board-font); letter-spacing: .02em; color: var(--g-white); }
.playing-conditions > .slide { inset: 64px 0 0; }
.slide-title { margin: 0 0 8px; font: 400 var(--t-tin)/1.1 var(--board-font); letter-spacing: .02em; text-transform: uppercase; }
.slide-words { margin: 0; font: 400 var(--t-name)/1.4 var(--text-font); letter-spacing: 0; text-wrap: balance; }
.slide-words .one { white-space: nowrap; }
.slide-pic { flex: 1; display: grid; align-content: center; gap: 12px; padding-top: 24px; }
.slide .plate { min-height: 0; height: 100%; }
.slide .sl-k { font-size: var(--t-label); line-height: 1; text-transform: uppercase; color: var(--g-yellow); }
.slide .sl-n { font-size: var(--t-name); color: var(--g-yellow); }
.slide .down { color: var(--g-minus); }
.slide .up { color: var(--g-yellow); }
.slide .sl-said { font: italic var(--t-call)/1.3 var(--text-font); letter-spacing: 0; }
.slide .sl-drs { padding: 1px 6px; border: 2px solid; font-size: 16px; line-height: 1.2; }
.slide .jersey { margin-left: auto; }

/* 1: the order of play, and how it ends */
.sl-test { grid-template-columns: 1fr 500px; gap: 26px; }
.sl-overs { display: grid; gap: 6px; }
.sl-over { display: grid; grid-template-columns: 44px 1fr; align-items: center; height: 46px; text-transform: uppercase; }
.sl-tea { display: flex; align-items: center; gap: 14px; padding-left: 44px; }
.sl-tea::after { content: ""; flex: 1; height: 8px; background: repeating-linear-gradient(90deg, var(--g-red) 0 18px, var(--g-yellow) 18px 36px); }
.sl-end { display: grid; align-content: start; gap: 12px; }
.sl-team { display: grid; grid-template-columns: 1fr 124px; gap: 8px; height: 84px; font-size: var(--t-theme); }
.sl-team .plate { font-size: inherit; }
.sl-team .tins { height: 100%; }

/* 2: the question, the 77, one answer each */
.sl-ask { gap: 34px; }
.sl-q { font: 500 var(--t-over)/1.25 var(--text-font); letter-spacing: 0; text-align: center; }
.sl-q b { margin-right: .3em; font: 400 1.04em/1 var(--board-font); letter-spacing: .02em; color: var(--g-yellow); }
.sl-77 { display: flex; align-items: center; gap: 22px; width: min(840px, 100%); margin: 0 auto; }
.sl-77 i { flex: 1; height: 8px; background: repeating-linear-gradient(90deg, var(--g-red) 0 18px, var(--g-yellow) 18px 36px); }
.sl-bats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
.sl-bats .plate { flex-direction: column; align-items: flex-start; justify-content: center; gap: 3px; height: 104px; font-size: var(--t-name); }
.sl-bats .sl-line { display: flex; align-items: center; gap: 8px; min-height: 30px; font-size: var(--t-label); text-transform: uppercase; color: var(--g-dim); }
.sl-bats .bat { width: 28px; height: 28px; color: var(--g-yellow); }

/* 3: the card, its tail beside it */
.sl-card { grid-template-columns: 1fr 1fr; gap: 10px 64px; align-items: start; }
.sl-rows { display: grid; gap: 6px; }
.sl-row { display: grid; grid-template-columns: 44px 1fr 60px; align-items: center; height: 48px; font-size: var(--t-name); }
.sl-row .sl-r { padding-left: 12px; white-space: nowrap; }
.sl-row.wide { grid-template-columns: 1fr 60px; margin: 12px 0 0 44px; }
.sl-row.wide .plate { text-transform: uppercase; }

/* 4: the card's team rows */
.sl-saves { justify-content: center; grid-template-columns: 760px; }
.sl-save { display: grid; grid-template-columns: 1fr 130px; height: 112px; }
.sl-save .plate { font-size: var(--t-theme); }
.sl-save .sl-drs { margin-left: auto; }
.sl-chip { display: grid; place-content: center; justify-items: center; font-size: var(--t-over); line-height: 1; }
.sl-chip s { font-size: var(--t-row); color: var(--g-minus); text-decoration: none; position: relative; display: inline-block; }
/* struck with a slant, as on the game: a flat line through a minus reads as another minus (T4) */
.sl-chip s::after { content: ''; position: absolute; left: -.12em; right: -.12em; top: 50%; height: max(2px, .09em); margin-top: -.045em; background: currentColor; transform: rotate(-22deg); }

/* 5: the tins at Tea */
.slide .tins.big { justify-self: center; width: 620px; height: 340px; }
.slide .tins.big .tin { font-size: 200px; }

/* 6: a Thala, then what settles a level Test */
.sl-ties { gap: 14px; }
.sl-thala { display: grid; grid-template-columns: 44px 1fr 72px; align-items: center; height: 88px; margin-bottom: 22px; font-size: var(--t-over); }
.sl-thala .plate { font-size: inherit; text-transform: uppercase; }
.sl-thala .jersey { width: 60px; height: 60px; }
.sl-thala .sl-r { padding-left: 12px; white-space: nowrap; }
.sl-steps { display: grid; grid-template-columns: 1fr 1.3fr 1fr; gap: 12px; }
.sl-steps .plate { height: 104px; font-size: var(--t-theme); text-transform: uppercase; }
.sl-steps .sl-said { text-transform: none; }
.sl-steps .sl-n { font-size: var(--t-over); }

/* /rules on a phone: the same, in one column */
@container (max-width: 760px) {
  .slide { padding: 18px 16px 24px; font-size: 18px; }
  .slide-title { font-size: var(--t-theme); }
  .slide-words { font-size: 19px; }
  .slide-pic { align-content: start; }
  .slide .plate { font-size: 18px; padding: 0 10px; gap: 10px; }
  .slide .sl-said { font-size: 16px; }
  .sl-test, .sl-card { grid-template-columns: minmax(0, 1fr); gap: 16px; }
  .sl-over { height: 34px; grid-template-columns: 32px 1fr; }
  .sl-over .sl-n { font-size: 20px; }
  .sl-tea { padding-left: 32px; }
  .sl-team { height: 64px; }
  .sl-team .tins { font-size: 40px; }
  .sl-ask { gap: 22px; }
  .sl-q { font-size: 24px; }
  .sl-bats { grid-template-columns: 1fr; gap: 8px; }
  .sl-bats .plate { flex-direction: row; align-items: center; justify-content: space-between; height: 48px; }
  .sl-rows { gap: 4px; }
  .sl-row { height: 30px; grid-template-columns: 32px 1fr 48px; font-size: 20px; }
  .sl-row .jersey { width: 24px; height: 24px; }
  .sl-row.wide { grid-template-columns: 1fr 48px; margin: 6px 0 0 32px; }
  .sl-saves { grid-template-columns: minmax(0, 1fr); }
  .sl-save { grid-template-columns: 1fr 64px; height: 72px; }
  .sl-chip { font-size: 30px; }
  .sl-chip s { font-size: 18px; }
  .slide .tins.big { gap: 10px; width: 100%; height: 190px; }
  .slide .tins.big .tin { font-size: 96px; }
  .slide .tins.big small { font-size: 24px; }
  .slide .tins.big .peg::before { left: 16px; }
  .slide .tins.big .peg::after { right: 16px; }
  .sl-thala { grid-template-columns: 32px 1fr 52px; height: 60px; font-size: 24px; margin-bottom: 10px; }
  .sl-thala .jersey { width: 40px; height: 40px; }
  .sl-steps { grid-template-columns: 1fr; gap: 8px; }
  .sl-steps .plate { height: 52px; font-size: 20px; }
  .sl-steps .sl-n { font-size: 24px; }
}
`;

/** The parts of a slide hang in one after another, unless drawn still. */
function hanger(animate: boolean) {
  let i = 0;
  return (cls = ''): { class: string; style?: Record<string, string> } =>
    animate ? { class: `${cls} hang`, style: { '--dur': `${HANG_MS}ms`, '--delay': `${200 + 110 * i++}ms` } } : { class: cls };
}

type Hang = ReturnType<typeof hanger>;

interface Slide {
  words: ComponentChildren;
  pic: (hang: Hang) => ComponentChildren;
}

/** A figure that stays with its sign, on one line. */
const One = ({ n }: { n: number }) => <span class="one">{runs(n)}</span>;

const THEMES = ['Geography', 'Food & Drink', 'Pop Culture', 'Words & Language', 'Sports', 'History & Politics', 'Brands & Business'];
const THALA = RUNS_TOP[THALA_RANK - 1]!;

const aTest: Slide = {
  words: 'A Test is seven overs, with one question each and Tea after the fourth. The most runs at the end wins.',
  pic: (hang) => (
    <div class="slide-pic sl-test">
      <div class="sl-overs">
        {THEMES.map((theme, i) => (
          <Fragment key={theme}>
            {i === TEA_AFTER ? <span class="sl-k sl-tea">Tea</span> : null}
            <div {...hang('sl-over')}>
              <span class="sl-n">{i + 1}</span>
              <span class="plate">{theme}</span>
            </div>
          </Fragment>
        ))}
      </div>
      <div class="sl-end">
        {([['GULLIES', 26], ['YORKERS', 14], ['BOUNCER', -2]] as const).map(([name, total], i) => (
          <div key={name} {...hang('sl-team')}>
            <span class={`plate ${i === 0 ? 'hit' : ''}`}>{name}</span>
            <Tins value={total} />
          </div>
        ))}
      </div>
    </div>
  ),
};

const anOver: Slide = {
  words: (
    <>
      Every question hides a top 11, and a strategic timeout gives you {STRATEGIC_TIMEOUT_S} seconds to talk it over. Then each team gives one answer, in batting
      order; dawdle at the crease and you can be Timed out: <One n={WIDE_RUNS} />.
    </>
  ),
  pic: (hang) => (
    <div class="slide-pic sl-ask">
      <div {...hang('sl-q')}>
        <b>Pick the XI</b> The most populous states of India
      </div>
      <div {...hang('sl-77')}>
        <i />
        <Tins value={STRATEGIC_TIMEOUT_S} pegs={2} tone="claret" class="count" />
      </div>
      <div class="sl-bats">
        <div {...hang('plate')}>
          GULLIES <span class="sl-line">Locked in</span>
        </div>
        <div {...hang('plate')}>
          YORKERS{' '}
          <span class="sl-line">
            <BatIcon class="bat" /> In now
          </span>
        </div>
        <div {...hang('plate')}>
          BOUNCER <span class="sl-line" />
        </div>
      </div>
    </div>
  ),
};

const theRuns: Slide = {
  words: `The deeper you dare, the more you score, down to row ${RUNS_TOP.length}. Below that is the tail, which costs you runs, and an answer not on the list is a Wide.`,
  pic: (hang) => {
    const row = (rank: number, value: number) => (
      <div key={rank} {...hang('sl-row')}>
        <span class={value < 0 ? 'down' : 'up'}>{rank}</span>
        <span class="plate">{rank === THALA_RANK ? <JerseyIcon /> : null}</span>
        <span class={`sl-r ${value < 0 ? 'down' : ''}`}>{runs(value)}</span>
      </div>
    );
    return (
      <div class="slide-pic sl-card">
        <div class="sl-rows">{RUNS_TOP.map((v, i) => row(i + 1, v))}</div>
        <div class="sl-rows">
          {RUNS_TAIL.map((v, i) => row(RUNS_TOP.length + i + 1, v))}
          <div {...hang('sl-row wide')}>
            <span class="plate">Wides</span>
            <span class="sl-r down">{runs(WIDE_RUNS)}</span>
          </div>
        </div>
      </div>
    );
  },
};

const drs: Slide = {
  words: 'Once per Test, call DRS with your answer, and the tail or a Wide costs you nothing. If the answer scores, you keep the runs, but the DRS is spent.',
  pic: (hang) => {
    const row = (name: string, called: string, value: number) => (
      <div {...hang('sl-save')}>
        <span class="plate">
          {name} <span class="sl-said">{called}</span> <span class="sl-drs">DRS</span>
        </span>
        <span class={`sl-chip ${value > 0 ? 'up' : ''}`}>
          {value < 0 ? <s>{runs(value)}</s> : null} <span>{runs(Math.max(0, value))}</span>
        </span>
      </div>
    );
    return (
      <div class="slide-pic sl-saves">
        {row('FLIPPER', 'row 10', RUNS_TAIL[2]!)}
        {row('SWEEPER', 'a Wide', WIDE_RUNS)}
        {row('GULLIES', 'row 5', RUNS_TOP[4]!)}
      </div>
    );
  },
};

const powerplay: Slide = {
  words: (
    <>
      At Tea the leaders pick over 5, 6 or 7 as the Powerplay, without knowing its theme. It counts double for everyone: row {THALA_RANK} is worth{' '}
      <One n={THALA * POWERPLAY_FACTOR} />, and the tail costs up to <One n={RUNS_TAIL[0]! * POWERPLAY_FACTOR} />.
    </>
  ),
  pic: (hang) => (
    <div {...hang('slide-pic')}>
      <Rail class="big">
        <Tin>5</Tin>
        <Tin tone="yellow">
          6<small>DOUBLE</small>
        </Tin>
        <Tin>7</Tin>
      </Rail>
    </div>
  ),
};

const ties: Slide = {
  words: `Hit row ${THALA_RANK} exactly and it's a Thala, with the No. 7 jersey to show for it. Level on runs, the most Thalas wins, then the Super Ball decides; still level, it's a Tied Test.`,
  pic: (hang) => (
    <div class="slide-pic sl-ties">
      <div {...hang('sl-thala')}>
        <span class="up">{THALA_RANK}</span>
        <span class="plate hit">
          Thala <JerseyIcon />
        </span>
        <span class="sl-r">{runs(THALA)}</span>
      </div>
      <span class="sl-k">Level on runs</span>
      <div class="sl-steps">
        {['Most Thalas', 'Super Ball', 'Tied Test'].map((step, i) => (
          <div key={step} {...hang('plate')}>
            <span class="sl-n">{i + 1}</span> {step}
            {step === 'Super Ball' ? <span class="sl-said"> one answer each</span> : null}
          </div>
        ))}
      </div>
    </div>
  ),
};

const SLIDES = [aTest, anOver, theRuns, drs, powerplay, ties];

/** One rules slide, 1 to 6. Remount it (a `key`) to hang the next one in. */
export function RulesSlide({ slide, animate = false }: { slide: number; animate?: boolean }) {
  const n = Math.min(Math.max(1, Math.round(slide)), RULE_SLIDES.length);
  const { words, pic } = SLIDES[n - 1]!;
  // Fixed as the slide arrives, so one drawn still after a reload never hangs in later.
  const hangs = useRef(animate).current;
  return (
    <>
      <style>{CSS}</style>
      <section class="slide" data-slide={n} aria-label={`Rules ${n} of ${RULE_SLIDES.length}: ${RULE_SLIDES[n - 1]}`}>
        <h2 class="slide-title">{RULE_SLIDES[n - 1]}</h2>
        <p class="slide-words">{words}</p>
        {pic(hanger(hangs))}
      </section>
    </>
  );
}
