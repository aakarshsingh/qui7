/**
 * The game page: screen-shared on Zoom. It draws only what the server's game
 * view says. Views arriving after the connection may animate; the first one
 * is drawn still, so a reload never replays motion. The screen is drawn at
 * 1280×720 and scaled to the window.
 */
import '../styles/tokens.css';
import '../styles/game.css';
import '../styles/motion.css';
import { batch, signal } from '@preact/signals';
import { render, type ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { connect } from '../client/socket';
import type { GameView } from '../shared/views';
import { OrderOfPlay } from './scenes/OrderOfPlay';
import { Over } from './scenes/Over';
import { Header, SetOrder } from './scenes/SetOrder';

const STAGE_W = 1280;
const STAGE_H = 720;

const view = signal<GameView | null>(null);
const live = signal(false);

connect('game', {
  onView: (v, isLive) =>
    batch(() => {
      live.value = isLive;
      view.value = v;
    }),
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

/** A plain card for scenes that have no screen of their own yet. */
const TITLES: Partial<Record<GameView['scene'], string>> = {
  setup: 'Play will start shortly',
  conditions: 'Playing conditions',
  tea: 'Tea',
  final: 'Close of play',
  superBall: 'The Super Ball',
  closed: 'Close of play',
};

function Holding({ scene }: { scene: GameView['scene'] | 'waiting' }) {
  return (
    <div class="scene holding" data-scene={scene}>
      <Header />
      <div class="holding-card">
        <span class="wm big">
          QUI<i>7</i> FOR A REASON
        </span>
        <hr class="ribbon" />
        <span class="holding-line">{scene === 'waiting' ? 'Waiting for the scorer' : TITLES[scene]}</span>
      </div>
    </div>
  );
}

function Game() {
  const v = view.value;
  const isLive = live.value;
  if (!v) return <Holding scene="waiting" />;
  switch (v.scene) {
    case 'order':
      return <SetOrder view={v} live={isLive} />;
    case 'board':
      return <OrderOfPlay view={v} />;
    case 'over':
      return <Over key={v.over!.n} view={v} live={isLive} />;
    default:
      return <Holding scene={v.scene} />;
  }
}

render(
  <Stage>
    <Game />
  </Stage>,
  document.getElementById('app')!,
);
