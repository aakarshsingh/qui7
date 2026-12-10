/**
 * The covers: one screen over the whole game, in three kinds.
 * - **Bad light**: the host's pause outside the strategic timeout. The covers
 *   are rolled out across the ground, then the words.
 * - **Third umpire**: the page puts it up by itself for any undo, so the
 *   change happens under it and no revealed row ever un-flips in view.
 * - **Rain stops play**: the page lost the server; it comes off
 *   when the link is back.
 * The same tarpaulin for all three. `leaving` rolls it back onto its roller;
 * `instant` puts it in place at once.
 */
import { BadLightIcon } from '../../ui/icons';
import { Wordmark } from './SetOrder';

export type CoverKind = 'badLight' | 'umpire' | 'rain';

const WORDS: Record<CoverKind, { title: string; line: string }> = {
  badLight: { title: 'Bad light', line: 'Covers on. Play resumes shortly.' },
  umpire: { title: 'Third umpire', line: 'Checking the replay. Play resumes shortly.' },
  rain: { title: 'Rain stops play', line: 'Covers on. Play resumes shortly.' },
};

/** A cloud with rain under it, for a lost connection. */
const RainIcon = () => (
  <svg class="icon rain-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true">
    <path d="M7 15h10a3.5 3.5 0 0 0 0-7 5 5 0 0 0-9.6 1.2A3 3 0 0 0 7 15Z" />
    <path d="M9 18l-1 2.5M13 18l-1 2.5M17 18l-1 2.5" />
  </svg>
);

/** A screen with a play mark, for the replay. */
const ReplayIcon = () => (
  <svg class="icon rain-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true">
    <rect x="3" y="5" width="18" height="12" rx="1.5" />
    <path d="M10.5 8.5v5l4-2.5Z" />
    <path d="M9 20h6" stroke-linecap="round" />
  </svg>
);

/**
 * The ground staff's covers (T11): a grey tarpaulin, soft ridges where it lay
 * rolled, unrolled from the left by its roller until it covers the ground; the
 * roller rests showing at the far side. Coming off, it rolls back the same way.
 */
const Tarp = () => (
  <>
    <div class="tarp" aria-hidden="true" />
    <div class="roller" aria-hidden="true" />
  </>
);

export function RainStopsPlay({ kind = 'rain', leaving = false, instant = false }: { kind?: CoverKind; leaving?: boolean; instant?: boolean }) {
  const { title, line } = WORDS[kind];
  return (
    <div class={`rain-cover ${leaving ? 'leaving' : ''} ${instant ? 'instant' : ''}`} data-cover={kind} role="status">
      <div class="hd">
        <Wordmark />
      </div>
      <Tarp />
      <div class="cover-words">
        {kind === 'badLight' ? <BadLightIcon class="rain-icon" /> : kind === 'umpire' ? <ReplayIcon /> : <RainIcon />}
        <span class="rain-title">{title}</span>
        <span class="rain-line">{line}</span>
      </div>
    </div>
  );
}
