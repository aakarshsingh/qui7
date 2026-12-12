/**
 * The /rules page: the rules as seven slides, then a sample over to play, for players to click through ahead
 * of the night, on a laptop or a phone: Back and Next, or the arrow keys. The
 * same slides as the game's Playing conditions (ui/RulesSlides). The slide
 * number stays in the address (#3), so a reload keeps the place. Bundled fonts
 * and tokens; no network calls.
 */
import '../styles/tokens.css';
import '../styles/game.css';
import '../styles/motion.css';
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { RULE_SLIDES } from '../shared/game/scenes';
import { RulesSlide, SLIDE_CSS } from '../ui/RulesSlides';
import { SampleGame } from '../ui/SampleGame';

/** The slides, then the sample over. */
const TITLES = [...RULE_SLIDES, 'A sample over'];
const LAST = TITLES.length;
const clamp = (n: number) => Math.min(Math.max(1, n), LAST);
const fromHash = () => clamp(Number.parseInt(location.hash.slice(1), 10) || 1);

function RulesPage() {
  const [n, setN] = useState(fromHash);
  const go = (to: number) => setN(clamp(to));

  useEffect(() => {
    history.replaceState(null, '', `#${n}`);
  }, [n]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === 'ArrowRight') setN((m) => clamp(m + 1));
      else if (e.key === 'ArrowLeft') setN((m) => clamp(m - 1));
    };
    const hash = () => setN(fromHash());
    addEventListener('keydown', key);
    addEventListener('hashchange', hash);
    return () => {
      removeEventListener('keydown', key);
      removeEventListener('hashchange', hash);
    };
  }, []);

  return (
    <main class="game rules-page">
      <header class="rp-head">
        <span class="wm">
          QUI<i>7</i> FOR A REASON
        </span>
        <h1>How it works</h1>
      </header>
      <p class="rp-said" role="status">
        Slide {n} of {LAST}: {TITLES[n - 1]}
      </p>
      <div class="rp-slide">
        {n <= RULE_SLIDES.length ? (
          <RulesSlide key={n} slide={n} animate linked />
        ) : (
          <section class="slide" data-slide={n} aria-label={TITLES[n - 1]}>
            <style>{SLIDE_CSS}</style>
            <h2 class="slide-title">{TITLES[n - 1]}</h2>
            <SampleGame />
          </section>
        )}
      </div>
      <nav class="rp-nav" aria-label="Slides">
        <button type="button" disabled={n === 1} onClick={() => go(n - 1)}>
          Back
        </button>
        <span class="rp-dots" aria-hidden="true">
          {TITLES.map((_, i) => (
            <span key={i} class={i + 1 === n ? 'on' : ''} />
          ))}
        </span>
        <button type="button" class="next" disabled={n === LAST} onClick={() => go(n + 1)}>
          Next
        </button>
      </nav>
    </main>
  );
}

render(<RulesPage />, document.getElementById('app')!);
