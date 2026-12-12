/**
 * The sound check under the control bar (first-game feedback 3): Test sound,
 * the volume, which game window is the show window when several are open, and
 * the Zoom reminder, since no page can see whether Share sound is ticked.
 * `SoundLight` blinks each time the show window plays a sound.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { AdminView } from '../shared/views';

export interface SoundCheckSend {
  volume: (volume: number) => void;
  /** Makes this window, by its number, the show window. */
  show: (n: number) => void;
  test: () => void;
}

/** The light stays lit this long after each sound. */
const BLINK_MS = 350;

export function SoundLight({ played }: { played: number }) {
  const [lit, setLit] = useState(false);
  const seen = useRef(played);
  useEffect(() => {
    if (played === seen.current) return;
    seen.current = played;
    setLit(true);
    const t = setTimeout(() => setLit(false), BLINK_MS);
    return () => clearTimeout(t);
  }, [played]);
  return <i class={`sound-light ${lit ? 'lit' : ''}`} aria-hidden="true" />;
}

const clock = (ms: number) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

export function SoundCheck({ view, offline, send }: { view: AdminView; offline: boolean; send: SoundCheckSend }) {
  const windows = view.gameWindows;
  const show = windows.find((w) => w.show);
  const canTest = !offline && view.gameSound === 'on';
  return (
    <div class="sound-check" role="group" aria-label="Sound check">
      <button type="button" class="secondary" disabled={!canTest} onClick={send.test} title={canTest ? 'Plays in the show window; the light blinks' : 'The show window must be open with its sound on'}>
        Test sound
      </button>
      <label>
        Volume
        <input type="range" min="0" max="100" step="5" value={view.volume} disabled={offline} onChange={(e) => send.volume(Number(e.currentTarget.value))} />
        <span>{view.volume}</span>
      </label>
      {windows.length > 1 || (windows.length === 1 && !show) ? (
        <label>
          Show window
          <select value={show ? String(show.n) : ''} disabled={offline} onChange={(e) => send.show(Number(e.currentTarget.value))}>
            {show ? null : <option value="">Choose one</option>}
            {windows.map((w) => (
              <option key={w.n} value={String(w.n)}>
                Window {w.n}, opened {clock(w.since)}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <span class="sub">In Zoom, tick Share sound when you share the game window. The app can't see that for you.</span>
    </div>
  );
}
