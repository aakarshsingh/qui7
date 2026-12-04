/**
 * Admin opens locked and shows nothing of the game until the host says the
 * window is not being shared. "Yes" keeps it locked; "No" unlocks. A screen
 * gate, not security: while locked the page holds no game data at all.
 */
import { useState } from 'preact/hooks';
import { LockIcon } from '../../ui/icons';

export function Lock({ onUnlock }: { onUnlock: () => void }) {
  const [asking, setAsking] = useState(false);
  return (
    <main class="lock-screen">
      <span class="wm">
        QUI<i>7</i> FOR A REASON
      </span>
      <LockIcon class="lock-mark" />
      <h1>Admin is locked</h1>
      {asking ? (
        <div class="ask" role="dialog" aria-label="Unlock admin">
          <strong>Is this window being shared?</strong>
          <p>Admin shows every answer. Share only the game window.</p>
          <div class="choices">
            <button class="secondary" onClick={() => setAsking(false)} autoFocus>
              Yes
            </button>
            <button class="next" onClick={onUnlock}>
              No
            </button>
          </div>
          <span class="hint">Yes keeps admin locked.</span>
        </div>
      ) : (
        <>
          <p>It holds the answer key. Unlock it only where the room can't see it.</p>
          <button class="next" onClick={() => setAsking(true)}>
            Unlock
          </button>
        </>
      )}
    </main>
  );
}
