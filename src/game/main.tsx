/**
 * The game page: screen-shared on Zoom. It draws only what the server's game
 * view says. Views arriving after the connection may animate; the first one
 * is drawn still, so a reload never replays motion. The screen is drawn at
 * 1280×720 and scaled to the window.
 *
 * Safety: Rain stops play covers the screen while the host calls it, and the
 * page puts it up by itself for any undo (the state number going back), so
 * the change is drawn still under the covers and nothing un-flips in view.
 */
import '../styles/tokens.css';
import '../styles/game.css';
import '../styles/motion.css';
import { batch, signal } from '@preact/signals';
import { render, type ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { connect } from '../client/socket';
import type { GameView } from '../shared/views';
import { Final, SuperBall } from './scenes/Final';
import { OrderOfPlay } from './scenes/OrderOfPlay';
import { Over } from './scenes/Over';
import { PlayingConditions } from './scenes/PlayingConditions';
import { Powerplay, PP_HOLD_MS } from './scenes/Powerplay';
import { RainStopsPlay } from './scenes/RainStopsPlay';
import { Header, SetOrder } from './scenes/SetOrder';

const STAGE_W = 1280;
const STAGE_H = 720;
/** An undo keeps the covers on this long, then they come off. */
const UNDO_COVER_MS = 2_500;
/** The covers fade away over this. */
const COVER_FADE_MS = 400;
/** After the Super Ball reveal, its rows stay up this long before the result. */
const SUPER_BALL_HOLD_MS = 4_000;

const view = signal<GameView | null>(null);
const live = signal(false);
/** Bumped by an undo, so every scene redraws still. */
const epoch = signal(0);
const undoCover = signal(false);
/** A scene held on screen a moment after the state moved on, so the room sees its ending. */
const holding = signal<'tea' | 'superBall' | null>(null);

let lastSeq = -1;
let lastScene: GameView['scene'] | null = null;
let undoTimer: ReturnType<typeof setTimeout> | undefined;
let holdTimer: ReturnType<typeof setTimeout> | undefined;

function hold(scene: 'tea' | 'superBall' | null, ms = 0) {
  clearTimeout(holdTimer);
  holding.value = scene;
  if (scene) holdTimer = setTimeout(() => (holding.value = null), ms);
}

function onView(v: GameView, isLive: boolean) {
  const undo = isLive && lastSeq >= 0 && v.seq < lastSeq && v.scene !== 'setup';
  const from = lastScene;
  lastSeq = v.seq;
  lastScene = v.scene;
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
      hold('superBall', SUPER_BALL_HOLD_MS);
    } else if (holding.value && v.scene !== from) {
      hold(null); // the host moved on: stop holding
    }
    live.value = isLive && !undo;
    view.value = v;
  });
}

connect('game', { onView });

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

function Holding({ scene }: { scene: 'setup' | 'waiting' }) {
  return (
    <div class="scene holding" data-scene={scene}>
      <Header />
      <div class="holding-card">
        <span class="wm big">
          QUI<i>7</i> FOR A REASON
        </span>
        <hr class="ribbon" />
        <span class="holding-line">{scene === 'waiting' ? 'Waiting for the scorer' : 'Play will start shortly'}</span>
      </div>
    </div>
  );
}

function Scene() {
  const v = view.value;
  const isLive = live.value;
  const k = epoch.value;
  if (!v) return <Holding scene="waiting" />;
  switch (holding.value ?? v.scene) {
    case 'setup':
      return <Holding key={k} scene="setup" />;
    case 'order':
      return <SetOrder key={k} view={v} live={isLive} />;
    case 'board':
      return <OrderOfPlay key={k} view={v} />;
    case 'conditions':
      return <PlayingConditions key={k} />;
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

/** The covers: up while it rains or just after an undo; they fade away when play resumes. */
function Covers() {
  const up = (view.value?.rain ?? false) || undoCover.value;
  const wasUp = useRef(up);
  const instant = useRef(true);
  const [fading, setFading] = useState(false);
  // An undo's covers (or covers already up on arrival) go up at once, in the same drawing as the change beneath.
  if (up && !wasUp.current) instant.current = undoCover.value || !live.value;
  const leaving = !up && (wasUp.current || fading);
  useEffect(() => {
    const came = wasUp.current;
    wasUp.current = up;
    if (!came || up) return;
    setFading(true);
    const t = setTimeout(() => setFading(false), COVER_FADE_MS);
    return () => clearTimeout(t);
  }, [up]);
  if (up) return <RainStopsPlay instant={instant.current} />;
  return leaving ? <RainStopsPlay leaving /> : null;
}

render(
  <Stage>
    <Scene />
    <Covers />
  </Stage>,
  document.getElementById('app')!,
);
