/**
 * The game page: screen-shared on Zoom. It draws only what the server's game
 * view says. Views arriving after the connection may animate; the first one
 * is drawn still, so a reload never replays motion. The screen is drawn at
 * 1280×720 and scaled to the window. Sound (sound.ts) as admin switches it,
 * let out by the first click or key in this window ("Sound on" on the holding
 * screen is one); this page knocks on each scene change the room sees (16F1).
 *
 * At /game/#preview it never connects: it draws the one question its own /write
 * page posts to it, still and silent (src/shared/preview.ts). The corpus picker, a
 * file on the host's laptop, shows its questions the same way, so any page may be
 * the one above: there is nothing here to take, only what it posts to draw as text.
 *
 * Safety, the covers: Bad light while the host calls it; the
 * Third umpire, put up by the page itself for an undo (the state number going
 * back) unless it only steps back a rules slide or an over's review, so the
 * change is drawn still under it and nothing un-flips in view;
 * and Rain stops play when the page loses the server for more than a moment,
 * off with the first view after the link is back.
 */
import '../styles/tokens.css';
import '../styles/game.css';
import '../styles/motion.css';
import { batch, computed, effect, signal } from '@preact/signals';
import { render, type ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { connect, type Link } from '../client/socket';
import { cardBeatMs, superBallMs } from '../shared/motion';
import { PREVIEW, PREVIEW_HASH } from '../shared/preview';
import { RULE_SLIDES } from '../shared/game/scenes';
import type { GameView } from '../shared/views';
import { startSoundscape } from './soundscape';
import { Final, SuperBall } from './scenes/Final';
import { OrderOfPlay } from './scenes/OrderOfPlay';
import { lastDrs, Over } from './scenes/Over';
import { PlayingConditions } from './scenes/PlayingConditions';
import { Powerplay, PP_HOLD_MS } from './scenes/Powerplay';
import { RainStopsPlay, type CoverKind } from './scenes/RainStopsPlay';
import { Review } from './scenes/Review';
import { SampleOver } from './scenes/SampleOver';
import { SetOrder, Wordmark } from './scenes/SetOrder';
import { Sheet } from './scenes/Sheet';
import { crowd, heard, hush, knock, setVolume, soundState, testSound, wakeSound, wantSound } from './sound';

const STAGE_W = 1280;
const STAGE_H = 720;
/** An undo keeps the covers on this long, then they come off. */
const UNDO_COVER_MS = 2_500;
/** The covers fade away over this. */
const COVER_FADE_MS = 400;
/** Without the server for this long, the covers go on. */
const NO_SERVER_MS = 2_000;
/** After the Super Ball's last row, the card stays up this long before the result. */
const SUPER_BALL_HOLD_MS = 4_000;

const view = signal<GameView | null>(null);
const live = signal(false);
/** Bumped by an undo, so every scene redraws still. */
const epoch = signal(0);
const undoCover = signal(false);
/** The link to the server has been down for more than NO_SERVER_MS. */
const noServer = signal(false);
let noServerTimer: ReturnType<typeof setTimeout> | undefined;
/** The toss was just seen live: the order of play ticks its names into place (16F3). */
const tossLive = signal(false);
/** A scene held on screen a moment after the state moved on, so the room sees its ending. */
const holding = signal<'tea' | 'superBall' | null>(null);

let lastSeq = -1;
let lastScene: GameView['scene'] | null = null;
/** The over last on review, or null. */
let lastReview: number | null = null;
let undoTimer: ReturnType<typeof setTimeout> | undefined;
let holdTimer: ReturnType<typeof setTimeout> | undefined;

function hold(scene: 'tea' | 'superBall' | null, ms = 0) {
  clearTimeout(holdTimer);
  holding.value = scene;
  if (scene) holdTimer = setTimeout(() => (holding.value = null), ms);
}

function onView(v: GameView, isLive: boolean) {
  const back = isLive && lastSeq >= 0 && v.seq < lastSeq && v.scene !== 'setup';
  const from = lastScene;
  const review = v.review?.over.n ?? null;
  // Stepping back a rules slide, or on or off an over's review, takes nothing back: no Third umpire.
  const sameScene = from === v.scene;
  const undo = back && !(sameScene && (v.scene === 'conditions' || review !== lastReview));
  lastSeq = v.seq;
  lastScene = v.scene;
  lastReview = review;
  batch(() => {
    if (undo) {
      clearTimeout(undoTimer);
      undoCover.value = true;
      undoTimer = setTimeout(() => (undoCover.value = false), UNDO_COVER_MS);
      epoch.value += 1;
      hold(null);
    } else if (isLive && from === 'tea' && v.scene === 'board' && v.powerplay?.confirmed) {
      hold('tea', PP_HOLD_MS);
    } else if (isLive && from === 'superBall' && v.scene === 'final') {
      const { rows, wides } = v.superBall!;
      hold('superBall', superBallMs(rows.length, rows.filter((r) => r.lit).length, wides.length > 0) + SUPER_BALL_HOLD_MS);
    } else if (holding.value && (v.scene !== from || review !== null)) {
      hold(null); // the host moved on: stop holding
    }
    live.value = isLive && !undo;
    // Set on a scene change; an undo on the same board draws it still, so it never ticks again.
    if (v.scene !== from || undo) tossLive.value = isLive && !undo && from === 'order' && v.scene === 'board';
    view.value = v;
  });
}

/**
 * The knock (16F1): once on each scene change the room sees. The order of
 * play, Tea and the result knock as they are drawn, after a hold if there is
 * one; the card knocks as it arrives, a beat after the last lock. Never on a
 * first view, an undo, an over's review or under the covers. The result also
 * has the crowd: a roar for a win, applause for a Tied Test. The murmur, and the
 * 77's last ticks, are soundscape.ts's.
 */
const KNOCKS: ReadonlySet<string> = new Set(['board', 'tea', 'final']);
/** The scene last drawn, with Close of play as the result still. */
let drawnScene: string | null = null;
/** The over and its stage last seen, as "4:answers". */
let drawnStage: string | null = null;
let cardTimer: ReturnType<typeof setTimeout> | undefined;
const covered = () => noServer.peek() || undoCover.peek() || !!view.peek()?.covers;
const knockIfSeen = () => {
  if (!covered()) knock();
};
effect(() => {
  const v = view.value;
  // An over's review sits on top and changes nothing: the scene beneath knocks when it is drawn again.
  if (!v || v.review) return;
  const seen = live.value;
  const drawn = holding.value ?? v.scene;
  const scene = drawn === 'closed' ? 'final' : drawn;
  const n = v.scene === 'over' ? v.over!.n : null;
  const stage = n === null ? null : `${n}:${v.overStage}`;
  if (stage !== drawnStage) {
    clearTimeout(cardTimer);
    const cameToCard = v.overStage === 'card' && (drawnStage === `${n}:answers` || drawnStage === `${n}:question`);
    if (seen && cameToCard) cardTimer = setTimeout(knockIfSeen, cardBeatMs(lastDrs(v.over!)));
  }
  if (seen && drawnScene !== null && scene !== drawnScene && KNOCKS.has(scene)) {
    knockIfSeen();
    if (scene === 'final' && !covered() && v.result && v.result.kind !== 'superBall') crowd(v.result.kind === 'win' ? 'roar' : 'applause');
  }
  drawnScene = scene;
  drawnStage = stage;
});

const underCovers = computed(() => noServer.value || undoCover.value || !!view.value?.covers);
effect(() => hush(underCovers.value));
startSoundscape(view, underCovers);

const previewing = location.hash === PREVIEW_HASH;
if (previewing) {
  addEventListener('message', (e) => {
    if (e.source === parent && e.data?.type === PREVIEW) view.value = e.data.view as GameView;
  });
  parent.postMessage(PREVIEW, '*');
}

const link: Link = previewing ? { send: () => false, close: () => {} } : connect('game', {
  onView: (v, isLive) => {
    clearTimeout(noServerTimer);
    noServerTimer = undefined;
    batch(() => {
      noServer.value = false;
      setVolume(v.volume);
      wantSound(v.sound); // admin's switch, on arrival and after a reload (T23, T24)
      onView(v, isLive);
    });
  },
  onTestSound: testSound,
  onStatus: (s) => {
    if (s === 'open') {
      tellSound(); // each new link says the sound again, for admin (T13)
      return; // the covers come off with the next view
    }
    if (noServerTimer === undefined && !noServer.value) noServerTimer = setTimeout(() => (noServer.value = true), NO_SERVER_MS);
  },
});

const fit = () => Math.min(innerWidth / STAGE_W, innerHeight / STAGE_H);

function Stage({ children }: { children: ComponentChildren }) {
  const [scale, setScale] = useState(fit);
  useEffect(() => {
    const onResize = () => setScale(fit());
    addEventListener('resize', onResize);
    return () => removeEventListener('resize', onResize);
  }, []);
  return (
    <div class="stage-fit">
      <div class="game screen" style={{ transform: `translate(-50%, -50%) scale(${scale})` }}>
        {children}
      </div>
    </div>
  );
}

/** Sound, for the host before play starts. */
const SOUND = { font: '400 var(--t-label) / 40px var(--board-font)', letterSpacing: '.02em', color: 'var(--g-dim)' };
const SOUND_BUTTON = { padding: '0 18px', color: 'var(--g-white)', background: 'var(--g-back)', border: '2px solid var(--g-dim)', cursor: 'pointer' };

/** The game window's sound goes to admin whenever it changes (T13). */
function tellSound() {
  link.send({ type: 'sound', state: soundState.peek() });
}
effect(() => {
  void soundState.value;
  tellSound();
});

// Each sound played makes admin's light blink.
effect(() => {
  if (heard.value > 0) link.send({ type: 'played' });
});

// Chrome lets the sound out from the first click or key in this window, and any later one wakes it again (T24).
addEventListener('click', wakeSound);
addEventListener('keydown', wakeSound);

/** Before play: the wordmark, then who plays and the seven themes as admin picks them, waiting on the order of play. */
function Holding({ view: v }: { view: GameView }) {
  const units = v.units;
  const themes = v.themes ?? [];
  const ready = units.length > 0 && themes.length > 0;
  return (
    <div class="scene holding" data-scene="setup">
      <div class="holding-card">
        <Wordmark class="big" />
        {units.length > 0 && (
          <div class="hold-group hold-units">
            <span class="k">In this Test</span>
            <div class="hold-list">
              {units.map((u) => (
                <span class="hold-unit" key={u.name}>{u.name}</span>
              ))}
            </div>
          </div>
        )}
        {themes.length > 0 && (
          <div class="hold-group hold-themes">
            <span class="k">Seven themes, in no order yet</span>
            <div class="hold-list">
              {themes.map((t) => (
                <span class="hold-theme" key={t}>{t}</span>
              ))}
            </div>
          </div>
        )}
        <span class={ready ? 'holding-line ready' : 'holding-line'}>{ready ? 'Setting the order of play next' : 'Play will start shortly'}</span>
        {/* With admin's sound wanted: the click that lets it out, until it is out (T24). */}
        {soundState.value === 'on' ? (
          <span style={SOUND}>Sound is on.</span>
        ) : soundState.value === 'blocked' ? (
          <button type="button" style={{ ...SOUND, ...SOUND_BUTTON }} onClick={wakeSound}>
            Sound on
          </button>
        ) : null}
      </div>
    </div>
  );
}

function Scene() {
  const v = view.value;
  const isLive = live.value;
  const k = epoch.value;
  // Until the first view arrives, the plain ground: a reload shouldn't flash a holding card.
  if (!v) return <div class="scene blank" aria-hidden="true" />;
  if (v.sheet) return <Sheet key={`${k}-sheet`} view={v} />;
  if (v.review) return <Review key={`${k}-review-${v.review.over.n}`} view={v} />;
  switch (holding.value ?? v.scene) {
    case 'setup':
      return <Holding key={k} view={v} />;
    case 'order':
      return <SetOrder key={k} view={v} live={isLive} covered={noServer.value || undoCover.value || !!v.covers} />;
    case 'board':
      return <OrderOfPlay key={k} view={v} toss={tossLive.value} covered={noServer.value || undoCover.value || !!v.covers} />;
    case 'conditions':
      return (v.slide ?? 1) > RULE_SLIDES.length ? (
        <SampleOver key={`${k}-sample`} step={v.slide! - RULE_SLIDES.length} live={isLive} />
      ) : (
        <PlayingConditions key={k} slide={v.slide ?? 1} live={isLive} />
      );
    case 'over':
      return <Over key={`${k}-${v.over!.n}`} view={v} live={isLive} />;
    case 'tea':
      return <Powerplay key={k} view={v} live={isLive} />;
    case 'superBall':
      return <SuperBall key={k} view={v} live={isLive} />;
    case 'final':
    case 'closed':
      return <Final key={k} view={v} />;
  }
}

/** The covers: up in Bad light, just after an undo, or while the server is gone; they fade away when play resumes. */
function Covers() {
  const kind: CoverKind | null = noServer.value ? 'rain' : undoCover.value ? 'umpire' : view.value?.covers ? 'badLight' : null;
  const up = kind !== null;
  // The kind last shown, so the fade away keeps its words.
  const shown = useRef<CoverKind>('badLight');
  const swapped = kind !== null && kind !== shown.current;
  if (kind) shown.current = kind;
  const wasUp = useRef(up);
  const instant = useRef(true);
  const [fading, setFading] = useState(false);
  // An undo's covers (or covers already up on arrival) go up at once, in the same drawing as the change beneath.
  if (up && !wasUp.current) instant.current = undoCover.value || !live.value;
  else if (swapped) instant.current = true; // one kind for another: the board never shows between
  const leaving = !up && (wasUp.current || fading);
  useEffect(() => {
    const came = wasUp.current;
    wasUp.current = up;
    if (!came || up) return;
    setFading(true);
    const t = setTimeout(() => setFading(false), COVER_FADE_MS);
    return () => clearTimeout(t);
  }, [up]);
  if (up) return <RainStopsPlay kind={shown.current} instant={instant.current} />;
  return leaving ? <RainStopsPlay kind={shown.current} leaving /> : null;
}

render(
  <Stage>
    <Scene />
    <Covers />
  </Stage>,
  document.getElementById('app')!,
);
