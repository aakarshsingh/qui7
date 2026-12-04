/**
 * The admin page: the host's private window, in Lord's green. It opens
 * locked, and connects to the server only once the host says the window is
 * not being shared; locking again drops the connection and every byte of
 * game data. The control bar is always on top; below it, the screen for the
 * scene: roster and Test setup while setting up; the over (and the Super
 * Ball); Tea; the result; a plain card with Next's step otherwise, plus
 * Playing conditions on the order of play.
 *
 * Presses carry the state number they were made from. Next waits for the
 * server's answer before it can be pressed again, so a double click sends
 * one command.
 *
 * Off the laptop (LAN mode or hosted) the server wants the admin key. The
 * pairing link carries it as `#key=…`: admin keeps it on this device and
 * clears it from the address bar at once. When the server refuses the key,
 * admin forgets it, locks, and the lock screen asks for it.
 */
import '../styles/tokens.css';
import '../styles/admin.css';
import { batch, signal } from '@preact/signals';
import { render } from 'preact';
import { useEffect } from 'preact/hooks';
import { connect, type Link, type Status } from '../client/socket';
import type { RosterEdit } from '../server/store';
import type { AdminView } from '../shared/views';
import { ControlBar, nextBody, nextReady, sceneName, type Press } from './ControlBar';
import { FinalScreen } from './screens/Final';
import { Lock } from './screens/Lock';
import { OverScreen } from './screens/Over';
import { PowerplayScreen } from './screens/Powerplay';
import { Roster } from './screens/Roster';
import { TestSetup } from './screens/TestSetup';

/** A refusal stays on screen this long. */
const NOTICE_MS = 6_000;

const unlocked = signal(false);
const view = signal<AdminView | null>(null);
const status = signal<Status>('closed');
/** The state number a press went out from, until the server answers. */
const waitingOn = signal<number | null>(null);
const notice = signal<string | null>(null);
/** The server refused this device's admin key; the lock screen asks for it. */
const keyRefused = signal(false);

const KEY_STORE = 'qui7-admin-key';

function storedKey(): string | null {
  try {
    return localStorage.getItem(KEY_STORE);
  } catch {
    return null;
  }
}

function keepKey(key: string | null) {
  try {
    if (key) localStorage.setItem(KEY_STORE, key);
    else localStorage.removeItem(KEY_STORE);
  } catch {
    // Storage blocked: the key lasts as long as the page does.
  }
}

/** Takes the key from a pairing link and clears it from the address bar before anything is drawn. */
function takeKeyFromLink() {
  const fragment = new URLSearchParams(location.hash.slice(1));
  if (!fragment.has('key')) return;
  const key = fragment.get('key')?.trim();
  if (key) keepKey(key);
  history.replaceState(history.state, '', location.pathname + location.search);
}
takeKeyFromLink();

let link: Link | null = null;
let noticeTimer: ReturnType<typeof setTimeout> | undefined;

/** Plain words for the server's refusals; a stale press is a double press, said nothing about. */
const WORDS: Record<string, string> = {
  busy: 'Wait for the board to settle, then press again.',
  'no roster on this server': 'This server has no roster.',
};

function say(reason: string) {
  if (reason === 'stale press') return;
  clearTimeout(noticeTimer);
  notice.value = WORDS[reason] ?? reason.charAt(0).toUpperCase() + reason.slice(1);
  noticeTimer = setTimeout(() => (notice.value = null), NOTICE_MS);
}

function unlock() {
  keyRefused.value = false;
  unlocked.value = true;
  link = connect('admin', {
    onView: (v) =>
      batch(() => {
        if (v.seq !== waitingOn.value) waitingOn.value = null;
        view.value = v;
      }),
    onStatus: (s) =>
      batch(() => {
        status.value = s;
        if (s !== 'open') waitingOn.value = null;
      }),
    onRejected: (reason) =>
      batch(() => {
        waitingOn.value = null;
        say(reason);
      }),
    onKeyRefused: () => {
      keepKey(null);
      lock();
      keyRefused.value = true;
    },
  }, { key: storedKey });
}

/** A key typed on the lock screen; the share check was answered before the refusal. */
function enterKey(key: string) {
  keepKey(key);
  unlock();
}

function lock() {
  link?.close();
  link = null;
  batch(() => {
    unlocked.value = false;
    view.value = null;
    status.value = 'closed';
    waitingOn.value = null;
    notice.value = null;
  });
}

const press: Press = (body) => {
  const v = view.value;
  if (!v || !link || waitingOn.value !== null) return;
  if (link.send({ type: 'command', command: { ...body, seq: v.seq } })) waitingOn.value = v.seq;
};

function undo() {
  const v = view.value;
  if (!v || !link || waitingOn.value !== null) return;
  if (link.send({ type: 'undo', seq: v.seq })) waitingOn.value = v.seq;
}

function edit(e: RosterEdit) {
  if (!link?.send({ type: 'roster', edit: e })) say('Not connected to the server.');
}

/** Enter presses Next, unless the host is typing or on another button. */
function useEnterForNext() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.repeat || e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (t && t !== document.body && t.closest('input, textarea, select, button, a, [contenteditable]')) return;
      const v = view.value;
      if (!v || !nextReady(v) || status.value !== 'open') return;
      e.preventDefault();
      press(nextBody(v));
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);
}

function Screen({ v }: { v: AdminView }) {
  if (v.scene === 'setup' && v.store) {
    return (
      <main class="admin-main setup">
        <TestSetup view={v} store={v.store} press={press} />
        <Roster roster={v.store.roster} edit={edit} />
      </main>
    );
  }
  if (v.scene === 'over' || v.scene === 'superBall') return <OverScreen view={v} press={press} />;
  if (v.scene === 'tea') return <PowerplayScreen view={v} press={press} />;
  if (v.scene === 'final' || v.scene === 'closed') return <FinalScreen view={v} />;
  return (
    <main class="admin-main">
      <section class="panel scene-card" aria-label={sceneName(v)}>
        <h2>{sceneName(v)}</h2>
        <p>{v.next ? `Next: ${v.next.label}.` : 'Nothing left to do in this Test.'}</p>
        {v.scene === 'board' ? (
          <div class="row">
            <button class="secondary" disabled={!v.allowed.includes('showConditions')} onClick={() => press({ type: 'showConditions' })}>
              Show Playing conditions
            </button>
            <span class="sub">The rules card, on the game window.</span>
          </div>
        ) : null}
      </section>
    </main>
  );
}

function App() {
  useEnterForNext();
  if (!unlocked.value) return <Lock onUnlock={unlock} askKey={keyRefused.value} onKey={enterKey} />;
  const v = view.value;
  return (
    <div class="app">
      {v ? (
        <>
          <ControlBar view={v} status={status.value} waiting={waitingOn.value !== null} press={press} undo={undo} lock={lock} />
          <Screen v={v} />
        </>
      ) : (
        <main class="lock-screen">
          <p>{status.value === 'closed' ? 'Not connected. Is the server running (npm run serve)?' : 'Connecting…'}</p>
          <button class="secondary" onClick={lock}>
            Lock admin
          </button>
        </main>
      )}
      {notice.value ? (
        <div class="notice" role="alert">
          {notice.value}
        </div>
      ) : null}
    </div>
  );
}

render(
  <div class="admin app-root">
    <App />
  </div>,
  document.getElementById('app')!,
);
