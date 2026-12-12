/// <reference types="vite/client" />
/**
 * The scoreboard kit: every piece with a Replay button. Made-up
 * names only.
 */
import { PopupCard } from '../game/scenes/Extras';
import type { PastOver } from '../shared/past';
import type { Popup } from '../shared/views';
import { AnswerSheet } from './AnswerSheet';
import { DrsBadge } from './AnswersPanel';
import '../styles/tokens.css';
import '../styles/game.css';
import '../styles/motion.css';
import type { ComponentChildren, Ref, RefObject } from 'preact';
import { render } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { CARD_BEAT_MS, FLAP_SETTLE_MS, FLIP_MS, HANG_IN_MS, ROW_INTERVAL_MS } from '../shared/motion';
import { runsText as fmt } from '../shared/runs';
import { RUNS_TAIL, RUNS_TOP, STRATEGIC_TIMEOUT_S } from '../shared/vocab';
import { BadLightIcon, BallIcon, BatIcon, Jerseys, LockIcon, PlayIcon } from './icons';
import { TENS10N_URL } from './RulesSlides';
import { Lamp, type LampState } from './Lamp';
import { useMorph } from './morph';
import { FlipPlate, Plate } from './Plate';
import { Shutter } from './Shutter';
import { SplitFlap } from './SplitFlap';
import { Rail, Tin, Tins } from './Tins';

const UNITS = ['GULLIES', 'YORKERS', 'BOUNCER', 'SWEEPER'];
const THEMES = ['Sports', 'Pop Culture', 'Geography', 'Words & Language', 'Food & Drink', 'History & Politics', 'Brands & Business'];
const runsFor = (rank: number) => (rank <= 7 ? RUNS_TOP[rank - 1]! : RUNS_TAIL[rank - 8]!);

/** Remounts its children on Replay, so mount animations run again. */
function Section({ title, note, children, replay = true }: { title: string; note: string; children: ComponentChildren; replay?: boolean }) {
  const [run, setRun] = useState(0);
  return (
    <section class="kit-section">
      <header>
        <h2>{title}</h2>
        {replay ? (
          <button class="kit-btn" onClick={() => setRun((r) => r + 1)}>
            Replay
          </button>
        ) : null}
      </header>
      <p class="kit-note">{note}</p>
      <div key={run}>{children}</div>
    </section>
  );
}

/** Game screens are drawn at 1280×720 and scaled to the page, as a shared window would be. */
const STAGE_W = 1280;
const STAGE_H = 720;

function useFit(ref: RefObject<HTMLElement | null>): number {
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => setScale(Math.min(1, el.clientWidth / STAGE_W));
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return scale;
}

function Screen({ class: cls, screenRef, children }: { class: string; screenRef?: Ref<HTMLDivElement>; children: ComponentChildren }) {
  const fit = useRef<HTMLDivElement>(null);
  const scale = useFit(fit);
  return (
    <div class="screen-fit" ref={fit} style={{ height: `${STAGE_H * scale}px` }}>
      <div class={`game screen ${cls}`} ref={screenRef} style={{ transform: `scale(${scale})` }}>
        {children}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- hung rows

function HungPlates() {
  return (
    <div class="kit-rows">
      {Array.from({ length: 11 }, (_, i) => (
        <div class="kit-row" key={i}>
          <span class="kit-rank">{i + 1}</span>
          <Plate tone="back" animate delayMs={i * ROW_INTERVAL_MS * 0.4} />
          <span class={`kit-runs ${i >= 7 ? 'down' : 'up'}`}>{fmt(runsFor(i + 1))}</span>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- split-flap

function FlapBoard() {
  const order = [...THEMES.slice(0, 4), ...THEMES.slice(4)];
  return (
    <div class="kit-flapboard">
      {order.map((theme, i) => (
        <>
          {i === 4 ? <div class="kit-tea">Tea</div> : null}
          <div class="kit-flaprow" key={theme}>
            <span class="kit-rank">{i + 1}</span>
            <SplitFlap text={theme} locked={i >= 4} cells={18} animate delayMs={i * 180} settleMs={FLAP_SETTLE_MS} />
          </div>
        </>
      ))}
      <p class="kit-credit">
        Inspired by{' '}
        <a href={TENS10N_URL} target="_blank" rel="noopener noreferrer">
          <i>TENS10N</i>
        </a>
        , Ian Leighfield's YouTube quiz
      </p>
    </div>
  );
}

// ---------------------------------------------------------------- tins

function TotalTins() {
  const [value, setValue] = useState(12);
  return (
    <div>
      <div class="kit-tins">
        {([['blank', null], ['one', 6], ['two', 24], ['minus', -12]] as const).map(([name, v]) => (
          <span key={name} data-part={`tins-${name}`}>
            <Tins value={v} />
          </span>
        ))}
        <i class="stripe" />
        <span data-part="tins-live">
          <Tins value={value} animate />
        </span>
        <span data-part="tins-count">
          <Tins value={77} pegs={2} tone="claret" class="count" />
        </span>
        <span data-part="tins-count-last">
          <Tins value={7} pegs={1} tone="yellow" class="count one" />
        </span>
      </div>
      <div class="kit-btns">
        {[1, 5, 10, 20, -2, -5, -10, -20].map((d) => (
          <button class="kit-btn" key={d} onClick={() => setValue((v) => v + d)}>
            {fmt(d)}
          </button>
        ))}
        <button class="kit-btn" onClick={() => setValue(0)}>
          Reset to 0
        </button>
      </div>
      <Rail class="big" label="5, 6 and 7; over 6 counts double">
        <Tin>5</Tin>
        <Tin tone="yellow">
          6<small>DOUBLE</small>
        </Tin>
        <Tin>7</Tin>
      </Rail>
    </div>
  );
}

// ---------------------------------------------------------------- lamps

function Lamps() {
  const [step, setStep] = useState<'off' | 'lit' | 'revealed'>('off');
  const held = [2, 5, 9];
  const stateOf = (rank: number): LampState =>
    step === 'off' || !held.includes(rank) ? 'off' : step === 'revealed' && rank <= 7 ? 'hit' : 'on';
  return (
    <div>
      <div class="kit-btns">
        <button class="kit-btn" onClick={() => setStep('lit')}>
          Light up
        </button>
        <button class="kit-btn" onClick={() => setStep('revealed')}>
          Reveal
        </button>
        <button class="kit-btn" onClick={() => setStep('off')}>
          Reset
        </button>
      </div>
      <div class="kit-rows">
        {Array.from({ length: 11 }, (_, i) => (
          <div class="kit-row" key={i}>
            <span class="kit-rank">{i + 1}</span>
            <Lamp state={stateOf(i + 1)} animate delayMs={step === 'lit' ? held.indexOf(i + 1) * 260 : 0}>
              {step === 'revealed' && held.includes(i + 1) ? `Answer at No. ${i + 1}` : ''}
            </Lamp>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Powerplay plates

const PP_THEME: Record<number, string> = { 5: THEMES[4]!, 6: THEMES[5]!, 7: THEMES[6]! };
/** The side column lists the three themes shuffled, never in slot order. */
const STILL_TO_PLAY = [THEMES[5]!, THEMES[6]!, THEMES[4]!];
/** One plate turns, then the next. */
const PP_STAGGER_MS = FLIP_MS + 300;

function Powerplay() {
  const [pick, setPick] = useState<number | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  return (
    <div>
      <Screen class="kit-pp">
        <div class={`kit-pp-still ${confirmed ? 'gone' : ''}`}>
          <span class="kit-pp-k">Still to play</span>
          {STILL_TO_PLAY.map((t) => (
            <span key={t} class="plate locked">
              {t}
            </span>
          ))}
        </div>
          <div class="kit-pp-title">
            <span class="kit-pp-k">Powerplay</span>
            <span class="kit-pp-who">YORKERS</span>
            <span class="kit-pp-sub">{confirmed && pick ? `Over ${pick} counts double` : 'take the Powerplay'}</span>
          </div>
          <div class="kit-pp-row">
            {[5, 6, 7].map((n, i) => {
              const mine = pick === n;
              return (
                <div key={n} class={`pp-slot kit-pp-slot ${mine ? 'pick' : pick !== null && !confirmed ? 'dim' : ''}`} onClick={() => !confirmed && setPick(n)}>
                  <FlipPlate
                    class="pp"
                    flipped={confirmed}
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
                        <span class="pp-t">{PP_THEME[n]}</span>
                        {mine ? <span class="pp-x">×2</span> : null}
                      </>
                    }
                  />
                </div>
              );
            })}
          </div>
      </Screen>
      <div class="kit-btns kit-pp-btns">
        <button class="kit-btn" disabled={pick === null || confirmed} onClick={() => setConfirmed(true)}>
          Confirm the Powerplay
        </button>
        <button
          class="kit-btn"
          onClick={() => {
            setPick(null);
            setConfirmed(false);
          }}
        >
          Reset
        </button>
      </div>
      <p class="kit-note">Click a plate: it turns over gold and the others step back. Confirm: the side column clears and the three turn one by one.</p>
    </div>
  );
}

// ---------------------------------------------------------------- rows, the shutter, the jersey

/** Each state a row or a board can be in, standing still. */
function Boards() {
  const row = (part: string, n: number, board: ComponentChildren) => (
    <div class="kit-row" key={part}>
      <span class={`kit-rank ${n >= 8 ? 'down' : ''}`}>{n}</span>
      {board}
      <span class={`kit-runs ${n >= 8 ? 'down' : ''}`}>{fmt(runsFor(n))}</span>
    </div>
  );
  const turned = (answer: string, figure: number, caller?: string) => (
    <>
      <span>{answer}</span>
      {caller ? <span class="caller">{caller}</span> : null}
      <span class="kit-figure">{figure}</span>
    </>
  );
  return (
    <div class="kit-two">
      <div class="kit-rows">
        {row('row-revealed', 1, <div class="plate" data-part="row-revealed">{turned('Gappur', 412)}</div>)}
        {row('row-hit', 4, <div class="plate hit" data-part="row-hit">{turned('Idlepur', 320, 'YORKERS')}</div>)}
        {row('row-tail', 8, <div class="plate tail">{turned('Jaadunagar', 219)}</div>)}
        {row('row-tail-hit', 9, <div class="plate lit" data-part="row-tail-hit">{turned('Jabalkot', 201, 'BOUNCER')}</div>)}
        {row('row-lamp', 10, <div class="plate lamp lit" data-part="row-lamp" />)}
        {row('row-unrevealed', 11, <div class="plate back" data-part="row-unrevealed" />)}
      </div>
      <div class="kit-rows">
        <div class="plate done">Played over</div>
        <div class="plate now">Next over</div>
        <span data-part="shutter">
          <Shutter />
        </span>
        <div class="plate" data-part="jersey-claret">
          GULLIES <Jerseys count={2} />
        </div>
        <div class="plate hit" data-part="jersey-yellow">
          GULLIES <Jerseys count={1} />
        </div>
        <div class="plate" data-part="jersey-three">
          SILLYMIDOFFSIDES <Jerseys count={3} />
        </div>
      </div>
    </div>
  );
}

function Icons() {
  const icons: [string, ComponentChildren][] = [
    ['Lock', <LockIcon />],
    ['Bat', <BatIcon />],
    ['Play', <PlayIcon />],
    ['Bad light', <BadLightIcon />],
    ['Ball, played', <BallIcon class="done" />],
    ['Ball, now', <BallIcon class="now" />],
    ['Ball, to come', <BallIcon />],
    ['Ball, locked', <BallIcon class="locked" />],
  ];
  return (
    <div class="kit-icon-row">
      {icons.map(([name, icon]) => (
        <span title={name} key={name}>
          {icon}
        </span>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- colours and type

const COLOURS = ['board', 'claret', 'back', 'tin', 'white', 'dim', 'yellow', 'tail-hit', 'minus', 'lamp', 'steel', 'done', 'done-ink', 'red'];
const SIZES = ['print', 'label', 'call', 'row', 'name', 'theme', 'over', 'tin'];

function Swatches() {
  return (
    <div>
      <div class="kit-swatches">
        {COLOURS.map((v) => (
          <span key={v} class="kit-swatch" style={{ background: `var(--g-${v})` }} title={v} />
        ))}
      </div>
      <div class="kit-type">
        {SIZES.map((v) => (
          <span key={v} style={{ fontSize: `var(--t-${v})` }}>
            YORKERS +5 −3 ×2
          </span>
        ))}
      </div>
      <p class="kit-text-type">
        <b class="kit-xi">Pick the XI</b> The made-up towns of Sampleshire with the most people, by the last count.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------- morph: the over's three stages

type Stage = 'question' | 'answers' | 'card';

/** The order of play as balls, one per over: four, Tea, three (locked until the Powerplay). */
function Balls({ now }: { now: number }) {
  const tone = (n: number) => (n < now ? 'done' : n === now ? 'now' : n > 4 ? 'locked' : '');
  const set = (overs: number[]) => (
    <span class="set">
      {overs.map((n) => (
        <BallIcon key={n} class={tone(n)} />
      ))}
    </span>
  );
  return (
    <span class="balls" role="img" aria-label={`Over ${now} of 7. Four overs, then Tea, then three.`}>
      {set([1, 2, 3, 4])}
      <span class="tea">Tea</span>
      {set([5, 6, 7])}
    </span>
  );
}


/** The kit runs the 77-second timeout ten times faster, so Replay stays short. */
const DEMO_SPEED = 10;
const TICK_MS = 100;
/** Time's up: the flash over the screen, and when the scatter starts under it. */
const FLASH_MS = 800;
const FLASH_PEAK_MS = 200;

function OverMorph() {
  const [stage, setStage] = useState<Stage>('question');
  const [locked, setLocked] = useState(0);
  const [left, setLeft] = useState(STRATEGIC_TIMEOUT_S);
  const [running, setRunning] = useState(false);
  const [flash, setFlash] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  useMorph(root, stage, true);

  // Replay: question (paused) → Play → the line runs down → answers → plates lock one by one → beat → card.
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const clear = () => {
    timers.current.forEach((t) => {
      clearTimeout(t);
      clearInterval(t);
    });
    timers.current = [];
  };
  const reset = (to: Stage) => {
    clear();
    setStage(to);
    setLocked(0);
    setLeft(STRATEGIC_TIMEOUT_S);
    setRunning(false);
  };
  const replay = () => {
    reset('question');
    const later = (ms: number, f: () => void) => timers.current.push(setTimeout(f, ms));
    const drainMs = (STRATEGIC_TIMEOUT_S * 1000) / DEMO_SPEED;
    later(1000, () => {
      setRunning(true);
      const start = performance.now();
      const tick = setInterval(() => setLeft(Math.max(0, STRATEGIC_TIMEOUT_S - ((performance.now() - start) * DEMO_SPEED) / 1000)), TICK_MS);
      timers.current.push(tick);
    });
    // Time's up: the screen flashes, and the scatter starts as the flash fades.
    later(1000 + drainMs, () => {
      clear();
      setLeft(0);
      setRunning(false);
      setFlash((n) => n + 1);
      const at = (ms: number, f: () => void) => timers.current.push(setTimeout(f, ms));
      at(FLASH_PEAK_MS, () => setStage('answers'));
      UNITS.forEach((_, i) => at(FLASH_PEAK_MS + 900 + i * (HANG_IN_MS + 700), () => setLocked(i + 1)));
      at(FLASH_PEAK_MS + 900 + UNITS.length * (HANG_IN_MS + 700) + CARD_BEAT_MS, () => setStage('card'));
    });
  };
  useEffect(() => clear, []);
  const secs = Math.ceil(left);

  const words = ['Gappur', 'Nowhere', 'Idlepur', 'Hollowpet'];
  return (
    <div>
      <div class="kit-btns">
        <button class="kit-btn" onClick={replay}>
          Replay the over
        </button>
        {(['question', 'answers', 'card'] as const).map((s) => (
          <button class={`kit-btn ${stage === s ? 'on' : ''}`} key={s} onClick={() => reset(s)}>
            {s === 'question' ? '1 · Question' : s === 'answers' ? '2 · Answers' : '3 · Card'}
          </button>
        ))}
      </div>
      <Screen class={`morph-stage ${stage}`} screenRef={root}>
        <div class="m-head">
          <span class="plate now m-theme" data-morph="theme">
            Geography
          </span>
          <span class="m-over" data-morph="over">
            <span>Over 3 of 7</span>
            <Balls now={3} />
          </span>
        </div>
        <div class="m-text" data-morph="text" data-morph-fade>
          <div class="m-q">
            <b class="kit-xi">Pick the XI</b> The made-up towns of Sampleshire with the most people.
          </div>
          <div class="m-small">Towns only, not villages. Ties go alphabetically.</div>
          {stage === 'question' ? (
            <div class={`timeout ${secs <= 7 ? 'last' : ''}`} role="timer" aria-label={`${secs} seconds left`}>
              <span class="timeout-mark">{running ? null : <PlayIcon title="Paused until Play" />}</span>
              <span class="timeout-bar">
                <span class="timeout-fill" style={{ clipPath: `inset(0 ${(100 * (1 - left / STRATEGIC_TIMEOUT_S)).toFixed(2)}% 0 0)`, '--tick': `${TICK_MS}ms` }} />
              </span>
              <span class="timeout-n">{secs}</span>
            </div>
          ) : null}
        </div>
        {stage === 'card' ? (
          <div class="m-card" data-morph="card">
            {Array.from({ length: 11 }, (_, i) => (
              <div class="kit-row" key={i}>
                <span class="kit-rank">{i + 1}</span>
                <Plate tone="back" animate delayMs={500 + i * 70} />
                <span class={`kit-runs ${i >= 7 ? 'down' : 'up'}`}>{fmt(runsFor(i + 1))}</span>
              </div>
            ))}
          </div>
        ) : null}
        {stage !== 'question' ? (
          <div class="m-units">
            {UNITS.map((u, i) => (
              <div class="plate m-unit hang" key={u} data-morph={`unit-${u}`} style={{ '--delay': `${300 + i * HANG_IN_MS}ms` }}>
                {stage === 'answers' && locked === i ? <BatIcon /> : null}
                <b>{u}</b>
                <span class="m-said">{locked > i || stage === 'card' ? words[i] : ''}</span>
              </div>
            ))}
          </div>
        ) : null}
        <div class="m-source" data-morph="source">
          Source: Sampleshire Records Office (made up for the kit)
        </div>
        {flash > 0 ? <div class="flash on" key={flash} style={{ '--dur': `${FLASH_MS}ms` }} aria-hidden="true" /> : null}
      </Screen>
    </div>
  );
}

// ---------------------------------------------------------------- page

function Kit() {
  return (
    <main class="game kit">
      <hr class="ribbon" />
      <h1>QUI7 scoreboard kit</h1>
      <p class="kit-note">Every piece has Replay. Names and data are made up.</p>
      <Section title="1 · Rows, boards, the shutter and the jersey" note="Claret is turned, yellow is runs won, orange is a call in the tail, white is a lamp, grey is not turned yet." replay={false}>
        <Boards />
      </Section>
      <Section title="2 · Tins" note="Three pegs to a total. Press a number: only the tins that change are swapped. Then the countdown's small tins, and 5, 6 and 7 at Tea." replay={false}>
        <TotalTins />
      </Section>
      <Section title="3 · Colours and type" note="Francois One, with + − × from Archivo Narrow; Literata for questions and answers." replay={false}>
        <Swatches />
      </Section>
      <Section title="4 · Icons" note="Lock, bat, play, bad light, and the ball: played, now, to come, locked." replay={false}>
        <Icons />
      </Section>
      <Section title="5 · Hung rows" note="Each row drops onto its hook, swings a little and settles.">
        <HungPlates />
      </Section>
      <Section title="6 · Lamps and hits" note="Light up warms rows 2, 5 and 9 to a bulb white, with no names. Reveal turns the hits yellow." replay={false}>
        <Lamps />
      </Section>
      <Section title="7 · Split-flap: setting the order of play" note="1 to 4 settle on their themes; 5 to 7 tick plain letters and settle on the lock.">
        <FlapBoard />
      </Section>
      <Section title="8 · Powerplay plates" note="At Tea the leaders pick 5, 6 or 7 blind; the pick turns yellow, then all three turn over." replay={false}>
        <Powerplay />
      </Section>
      <Section title="9 · DRS, the pop-ups and the answer sheet" note="Outlined: DRS still in hand. Filled white: called on this answer. Faded and struck: used. The pop-ups go up on admin's press, the sheet between overs." replay={false}>
        <NewParts />
      </Section>
      <Section title="10 · The over in three stages" note="Replay the over: the question at centre stage, then the teams hang in and lock, then the card morphs in." replay={false}>
        <OverMorph />
      </Section>
    </main>
  );
}

const SHEET_OVERS: PastOver[] = [
  {
    n: 1,
    theme: 'Made-up Rivers',
    question: 'The longest rivers of Sampleshire',
    powerplay: false,
    calls: [
      { unit: 'GULLIES', text: 'River Draft', kind: 'rank', rank: 7, runs: 10, drs: false },
      { unit: 'YORKERS', text: 'River Stub', kind: 'rank', rank: 9, runs: 0, drs: true, saved: 5 },
      { unit: 'BOUNCER', text: 'Off the list', kind: 'wide', rank: null, runs: -2, drs: false },
    ],
    totals: [],
  },
];

/** The parts added after the first real Test. */
function NewParts() {
  const popups: Popup[] = [{ kind: 'letters' }, { kind: 'ladder' }, { kind: 'alphabet' }, { kind: 'note', text: 'Acting mayors count.' }];
  return (
    <>
      <p class="kit-two-marks">
        <DrsBadge /> <span class="drs">DRS</span> <DrsBadge spent />
      </p>
      {popups.map((p) => (
        <div class="kit-popup" key={p.kind}>
          <PopupCard popup={p} powerplay={false} />
        </div>
      ))}
      <div class="sheet-scene">
        <AnswerSheet
          overs={SHEET_OVERS}
          units={[
            { name: 'GULLIES', runs: 10, thalas: 1 },
            { name: 'YORKERS', runs: 0, thalas: 0 },
            { name: 'BOUNCER', runs: -2, thalas: 0 },
          ]}
        />
      </div>
    </>
  );
}

// Kit-only layout, kept here so the shared styles stay clean. Added before the page renders.
const css = `
body { margin: 0; background: var(--g-board); }
.kit { padding: 24px 40px 80px; min-height: 100vh; }
.kit h1 { font: 700 36px var(--plate-font); margin: 18px 0 4px; }
.kit-section { margin: 22px 0; padding: 18px 0; border-top: 1px solid var(--g-back); }
.kit-section header { display: flex; align-items: center; justify-content: space-between; }
.kit-section h2 { font: 700 22px var(--plate-font); margin: 0; }
.kit-note { color: var(--cream-dim); font-size: 16px; margin: 6px 0 14px; }
.kit-btn { font: 15px var(--plate-font); color: var(--cream); background: var(--plate); border: 1px solid var(--gold-dim); border-radius: 4px; padding: 7px 14px; cursor: pointer; }
.kit-btn.on { border-color: var(--gold); color: var(--gold); }
.kit-btn:disabled { opacity: .4; cursor: default; }
.kit-btns { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 14px; }
.kit-two-marks { display: flex; gap: 12px; }
.kit-popup { margin: 0 0 16px; }
.kit-popup .popup { gap: 40px; }
.kit-rows { display: grid; gap: 6px; max-width: 640px; }
.kit-row { display: grid; grid-template-columns: 36px 1fr 64px; gap: 10px; align-items: center; }
.kit-rank { font: 400 var(--t-row) var(--plate-font); color: var(--g-yellow); }
.kit-figure { margin-left: auto; }
.kit-two { display: grid; grid-template-columns: 1fr 420px; gap: 40px; align-items: start; }
.kit-tins { display: flex; align-items: center; gap: 24px; margin-bottom: 16px; }
.kit-tins .stripe { align-self: stretch; }
.kit-tins .one { width: 27px; }
.kit-runs { font: 400 var(--t-row) var(--plate-font); }
.kit-runs.down, .kit-rank.down { color: var(--g-minus); }
.kit-flapboard { font-size: 26px; display: grid; gap: 8px; }
.kit-flaprow { display: flex; align-items: center; gap: 14px; }
.kit-tea { display: flex; align-items: center; gap: 14px; font: 700 14px var(--plate-font); letter-spacing: .3em; text-transform: uppercase; color: var(--gold); padding-left: 50px; }
.kit-tea::after { content: ""; flex: 1; height: 3px; background: var(--ribbon); }
.kit-credit { font-size: 17px; color: var(--cream-dim); margin-top: 16px; }
.kit-credit i { font-style: normal; color: var(--cream); letter-spacing: .08em; }
.kit-credit a { color: inherit; text-decoration: underline; text-underline-offset: 3px; }
/* the Powerplay screen at Tea, after the mockup's captain's call */
.kit-pp > * { position: absolute; }
.kit-pp-k { font: 13px var(--plate-font); letter-spacing: .3em; text-transform: uppercase; color: var(--gold); }
.kit-pp-title { top: 80px; left: 0; right: 0; display: flex; flex-direction: column; align-items: center; gap: 8px; }
.kit-pp-who { font: 700 56px var(--plate-font); letter-spacing: .16em; }
.kit-pp-sub { color: var(--cream-dim); font-size: 19px; }
.kit-pp-still { top: 290px; left: 32px; width: 236px; display: flex; flex-direction: column; gap: 10px; transition: opacity .5s; }
.kit-pp-still.gone { opacity: 0; }
.kit-pp-still .plate { font-size: 13px; letter-spacing: .1em; text-transform: uppercase; min-height: 40px; }
.kit-pp-row { top: 290px; left: 0; right: 0; display: flex; justify-content: center; gap: 32px; }
.kit-pp-slot { cursor: pointer; }
.kit-pp-btns { margin-top: 14px; }
.kit-icon-row { display: flex; gap: .8em; align-items: center; font-size: var(--t-theme); }
.kit-swatches { display: flex; gap: 8px; margin-bottom: 12px; }
.kit-swatch { width: 48px; height: 32px; border: 1px solid var(--g-back); box-sizing: border-box; }
.kit-type { display: grid; gap: 6px; font-family: var(--board-font); letter-spacing: .02em; }
.kit-text-type { font-size: 22px; margin: 8px 0; }
.kit-xi { font-family: var(--plate-font); color: var(--gold); margin-right: .4em; }

/* morph demo: a 16:9 stage, scaled to the page */
.screen-fit { width: 100%; max-width: 1280px; overflow: hidden; }
.screen { position: relative; width: 1280px; height: 720px; transform-origin: 0 0; border-radius: 6px; overflow: hidden; border: 1px solid var(--gold-dim); box-sizing: border-box; }
.morph-stage > * { position: absolute; }
/* the theme, the over and its balls: in the top-left corner in every stage, never moving */
.m-head { top: 3.5%; left: 2.5%; display: flex; gap: 18px; align-items: center; }
/* sizes in em, so a piece scales evenly when its type size changes */
.m-theme { font-size: 23px; min-height: 1.85em; padding: 0 .6em; text-transform: uppercase; letter-spacing: .14em; }
.m-over { display: flex; align-items: center; gap: .8em; font: 700 18px var(--plate-font); color: var(--cream-dim); letter-spacing: .1em; }
/* the question and its small print move as one block, so a long question pushes the small print down */
.m-text { display: flex; flex-direction: column; font-size: 30px; gap: .3em; }
.m-q { font-weight: 500; line-height: 1.3; }
.m-small { font-size: .57em; color: var(--cream-dim); font-style: italic; }
.m-source { color: var(--cream-faint); font-size: 15px; }
/* the team plates: one size in stages 2 and 3, so they only slide */
.m-units { box-sizing: border-box; display: grid; gap: 12px; width: 34%; }
.m-unit { font-size: 24px; min-height: 66px; justify-content: flex-start; }
.m-said { margin-left: auto; font-size: 21px; color: var(--cream-dim); font-family: var(--text-font); font-style: italic; letter-spacing: 0; }
.m-card { box-sizing: border-box; padding: 12px 16px; display: grid; grid-auto-rows: 1fr; gap: 5px; }
.m-card .plate { min-height: 0; height: 100%; font-size: 20px; }
.m-card .kit-runs { font-size: 20px; }
.m-card .kit-rank { font-size: 18px; }

/* stage 1: the question holds centre stage, the timeout line under it */
.question .m-text { top: 30%; left: 12%; right: 12%; text-align: center; font-size: 50px; gap: .5em; }
.question .m-q { line-height: 1.25; }
.question .m-small { font-size: .46em; }
/* the timeout runs under the question, as a red-and-gold line */
.question .timeout { width: 64%; align-self: center; margin-top: .5em; }
.question .m-source { bottom: 4%; left: 0; right: 0; width: fit-content; margin: 0 auto; }

/* stages 2 and 3 share the question and the foot: they settle once, in stage 2 */
/* boxes hug their text (no right edge), so a piece's centre is its text's centre and it glides true */
.answers .m-text, .card .m-text { top: 13%; left: 2.5%; max-width: 95%; }
.answers .m-source, .card .m-source { bottom: 2.2%; left: 2.5%; }

/* stage 2: the teams hang in, in a column at the centre */
.answers .m-units { top: 27%; left: 33%; }

/* stage 3: the plates slide right and become the scoreboard; the scorecard drops in on the left.
   No order strip: the theme shows once and the balls give the progress. */
.card .m-units { top: 27%; right: 2.5%; }
.card .m-card { top: 27%; left: 2.5%; width: 59%; bottom: 7%; }
`;
const style = document.createElement('style');
style.textContent = css;
document.head.append(style);

// Styles first, then the page: the morph's first snapshot must see the styled layout.
render(<Kit />, document.getElementById('app')!);
