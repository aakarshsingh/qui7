/**
 * The /rules page: the player-facing rules, for a newcomer, ahead of the
 * night or on a phone. Same text as the game's Playing conditions card.
 * Bundled fonts and tokens; no network calls.
 */
import '../styles/tokens.css';
import '../styles/game.css';
import { render } from 'preact';
import { Rules } from '../ui/Rules';

render(
  <main class="game rules-page">
    <Rules />
  </main>,
  document.getElementById('app')!,
);
