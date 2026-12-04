/**
 * Admin opens locked and shows nothing of the game until the host says the
 * window is not being shared. "Yes" keeps it locked; "No" unlocks. A screen
 * gate, not security: while locked the page holds no game data at all.
 * Off the laptop the admin key is the real gate: when the server refuses
 * this device's key, the lock screen asks for it instead.
 */
import { useState } from 'preact/hooks';
import { LockIcon } from '../../ui/icons';

interface LockProps {
  onUnlock: () => void;
  /** The server refused the key: ask for it. */
  askKey?: boolean;
  onKey?: (key: string) => void;
}

function KeyPrompt({ onKey }: { onKey: (key: string) => void }) {
  const [key, setKey] = useState('');
  return (
    <form
      class="ask"
      aria-label="Admin key"
      onSubmit={(e) => {
        e.preventDefault();
        const k = key.trim();
        if (k) onKey(k);
      }}
    >
      <strong>Enter the admin key</strong>
      <p>The server needs its admin key. Scan the QR code it printed, or type the key from its link.</p>
      <input
        name="admin-key"
        aria-label="Admin key"
        value={key}
        onInput={(e) => setKey(e.currentTarget.value)}
        autocomplete="off"
        autocapitalize="off"
        spellcheck={false}
        enterkeyhint="go"
        autoFocus
      />
      <div class="choices">
        <button class="next" type="submit" disabled={!key.trim()}>
          Connect
        </button>
      </div>
      <span class="hint">A restart in LAN mode makes a new key.</span>
    </form>
  );
}

export function Lock({ onUnlock, askKey = false, onKey }: LockProps) {
  const [asking, setAsking] = useState(false);
  return (
    <main class="lock-screen">
      <span class="wm">
        QUI<i>7</i> FOR A REASON
      </span>
      <LockIcon class="lock-mark" />
      <h1>Admin is locked</h1>
      {askKey && onKey ? (
        <KeyPrompt onKey={onKey} />
      ) : asking ? (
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
