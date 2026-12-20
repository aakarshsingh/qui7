/**
 * The admin page: the host's private window, in Lord's green. It opens
 * locked, and connects to the server only once the host says the window is
 * not being shared; locking again drops the connection and every byte of
 * game data. The control bar is always on top; below it, the screen for the
 * scene: roster and Test setup while setting up (or a question set's preview); the over (and the Super
 * Ball); Tea; the result; a plain card with Next's step otherwise, plus
 * Playing conditions on the order of play, and a way back from any slide.
 *
 * Presses carry the state number they were made from. Next waits for the
 * server's answer before it can be pressed again, so a double click sends
 * one command.
 *
 * Off the laptop (LAN mode or hosted) the server wants the admin key. The
 * pairing link carries it as `#key=…`: admin keeps it on this device and
 * clears it from the address bar at once. When the server refuses the key,
 * admin forgets it, locks, and the lock screen asks for it.
 *
 * /guest/ is this same page for a guest host (src/guest/index.html), labelled
 * Guest Admin and with a key of its own.
 */
import '../styles/tokens.css';
import '../styles/admin.css';
import { batch, signal } from '@preact/signals';
import { render } from 'preact';
import { useEffect } from 'preact/hooks';
import { GUEST_PATH, keepKey, onGuestPage, storedKey } from '../client/adminKey';
import { connect, type Link, type Status } from '../client/socket';
import type { SetPreview } from '../server/session';
import type { RosterEdit } from '../server/store';
import type { PastDetail } from '../shared/past';
import type { AdminView } from '../shared/views';
import { OVERS } from '../shared/vocab';
import { ControlBar, nextReady, pressNext, sceneName, type Press } from './ControlBar';
import type { PopupSwitch } from './Popups';
import type { SoundCheckSend } from './SoundCheck';
import { DrsReminder } from './DrsReminder';
import { FinalScreen } from './screens/Final';
import { GuestHosting, GuestTools, HandOverPanel } from './screens/Guest';
import { Lock } from './screens/Lock';
import { OverScreen } from './screens/Over';
import { PastTestScreen, PastTestsPanel, type PastTab } from './screens/PastTests';
import { PowerplayScreen } from './screens/Powerplay';
import { PreviewScreen } from './screens/Preview';
import { ReviewRow } from './screens/Review';
import { Roster } from './screens/Roster';
import { TestSetup } from './screens/TestSetup';

/** A refusal stays on screen this long. */
const NOTICE_MS = 6_000;
/** A press with no answer by now is let go, so the bar never stays dead. */
const REPLY_MS = 4_000;

const unlocked = signal(false);
const view = signal<AdminView | null>(null);
const status = signal<Status>('closed');
/** The state number a press went out from, until the server answers. */
const waitingOn = signal<number | null>(null);
const notice = signal<string | null>(null);
/** Counts the sounds the show window has played, for the light in the bar. */
const played = signal(0);
/** The question set open in the preview, as the server last sent it; null when closed. */
const preview = signal<SetPreview | null>(null);
/** The played Test open on screen; null when closed. */
const past = signal<PastDetail | null>(null);
/** What it opens as: its answer sheet or its result card. */
let pastTab: PastTab = 'sheet';
/** The guest's link, kept only in this page and only while he has the quiz. */
const guestLink = signal<string | null>(null);
/** The server's mark of the link held above (`guest.link`); another mark means that link is dead. */
let heldLink: string | null = null;
/** The host chose to see admin while a guest has the quiz. */
const watching = signal(false);
/** The server refused this device's admin key; the lock screen asks for it. */
const keyRefused = signal(false);
/** The key being tried was typed on the lock screen, so a refusal means it didn't match. */
const keyTyped = signal(false);

/** What this page kept before a link's key took its place, to put back if that key was a guest's. */
let replaced: string | null = null;

/** Takes the key from a pairing link and clears it from the address bar before anything is drawn. */
function takeKeyFromLink(): string | null {
  const fragment = new URLSearchParams(location.hash.slice(1));
  if (!fragment.has('key')) return null;
  const key = fragment.get('key')?.trim() || null;
  if (key) {
    const before = storedKey();
    if (before !== key) replaced = before;
    keepKey(key);
  }
  history.replaceState(history.state, '', location.pathname + location.search);
  return key;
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
  // A stale press is a double press; a held one is already on its way: nothing to say about either.
  if (reason === 'stale press' || reason === 'held') return;
  clearTimeout(noticeTimer);
  notice.value = WORDS[reason] ?? reason.charAt(0).toUpperCase() + reason.slice(1);
  noticeTimer = setTimeout(() => (notice.value = null), NOTICE_MS);
}

/**
 * Whether the server's view is this page's to show. A guest's key on /admin/ (a link from
 * before /guest/, or one typed in) goes to /guest/, and the host's own key is put back; the
 * host's key on /guest/ is refused, so the page a guest uses never shows the host's things.
 */
function rightPage(v: AdminView): boolean {
  if (v.guest.you === onGuestPage) return true;
  const key = storedKey();
  if (onGuestPage) {
    keepKey(null);
    lock();
    keyRefused.value = true;
  } else {
    keepKey(replaced);
    lock();
    location.replace(`${GUEST_PATH}${key ? `#key=${encodeURIComponent(key)}` : ''}`);
  }
  return false;
}

function unlock() {
  keyRefused.value = false;
  unlocked.value = true;
  link = connect('admin', {
    onView: (v) => {
      if (!rightPage(v)) return;
      batch(() => {
        keyTyped.value = false;
        // A new state, or the server holding the press through a roll, answers it.
        if (v.seq !== waitingOn.value || v.held !== null) waitingOn.value = null;
        // Ended, or replaced from another page: the link held here is dead.
        if (v.guest.link !== heldLink) guestLink.value = null;
        view.value = v;
        // The preview is a setup screen: past setup it is gone, not waiting for the next Test.
        if (v.scene !== 'setup') preview.value = null;
        if (v.scene !== 'setup' && v.scene !== 'closed') past.value = null;
        if (v.guest.until === null) watching.value = false;
      });
    },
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
    onPreview: (p) => (preview.value = p),
    // The view with the new link's mark came just before its key.
    onGuestKey: (k) => {
      heldLink = view.value?.guest.link ?? null;
      guestLink.value = `${location.origin}${GUEST_PATH}#key=${encodeURIComponent(k)}`;
    },
    onPastTest: (d) => {
      past.value = d;
      scrollTo(0, 0);
    },
    onPlayed: () => (played.value += 1),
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
  keyTyped.value = true;
  unlock();
}

/**
 * A pairing link opened in this same tab changes only the fragment, so the
 * page doesn't load again: take its key, and reconnect with it if the server
 * refused the old one or admin is already connected.
 */
addEventListener('hashchange', () => {
  const key = takeKeyFromLink();
  if (!key) return;
  if (keyRefused.value) {
    keyRefused.value = false;
    unlock();
  } else if (unlocked.value) {
    link?.close();
    unlock();
  }
});

function lock() {
  link?.close();
  link = null;
  batch(() => {
    unlocked.value = false;
    view.value = null;
    status.value = 'closed';
    waitingOn.value = null;
    notice.value = null;
    preview.value = null;
    past.value = null;
    watching.value = false;
  });
}

let replyTimer: ReturnType<typeof setTimeout> | undefined;

/** Waits for the server's answer to a press from `seq`; lets go after REPLY_MS. */
function awaitReply(seq: number) {
  waitingOn.value = seq;
  clearTimeout(replyTimer);
  replyTimer = setTimeout(() => {
    if (waitingOn.value !== seq) return;
    waitingOn.value = null;
    say('No answer from the server; try again.');
  }, REPLY_MS);
}

const press: Press = (body) => {
  const v = view.value;
  if (!v || !link || waitingOn.value !== null) return;
  if (link.send({ type: 'command', command: { ...body, seq: v.seq } })) awaitReply(v.seq);
};

function undo() {
  const v = view.value;
  if (!v || !link || waitingOn.value !== null) return;
  if (link.send({ type: 'undo', seq: v.seq })) awaitReply(v.seq);
}

function edit(e: RosterEdit) {
  if (!link?.send({ type: 'roster', edit: e })) say('Not connected to the server.');
}

/** Deletes an uploaded question set; the server moves it to backups, outside the log. */
function removeSet(setId: string) {
  if (!link?.send({ type: 'removeSet', setId })) say('Not connected to the server.');
}

/** Opens a question set in the preview: the server answers with the set. */
function previewSet(setId: string) {
  if (!link?.send({ type: 'previewSet', setId })) say('Not connected to the server.');
}

/** Opens a played Test: the server answers with it. */
function openPast(id: string, tab: PastTab) {
  pastTab = tab;
  if (!link?.send({ type: 'pastTest', id })) say('Not connected to the server.');
}

/** Counts a past Test towards a series, or takes it out; the list comes back with it. */
function setTestSeries(id: string, name: string | null) {
  if (!link?.send({ type: 'setTestSeries', id, name })) say('Not connected to the server.');
}

/** New words, and a theme's name, for one over (or the Super Ball) of an uploaded set; the server writes the file and answers with the set. */
function saveWords(setId: string, part: string, words: { theme: string; text: string; smallPrint: string }) {
  if (!link?.send({ type: 'editSet', setId, part, ...words })) say('Not connected to the server.');
}

/** The next Test, or this one discarded (T25): outside the log, but answered like a press, at this seq. */
function newTest() {
  const v = view.value;
  if (!v || !link || waitingOn.value !== null) return;
  if (link.send({ type: 'newTest', seq: v.seq })) awaitReply(v.seq);
}

/** Hands the quiz to a guest, and takes it back (src/server/guest.ts); outside the log. */
const openGuest = (name: string) => void (link?.send({ type: 'openGuest', name }) || say('Not connected to the server.'));
const closeGuest = () => void (link?.send({ type: 'closeGuest' }) || say('Not connected to the server.'));
/** A new link for one that was lost: the old one stops. */
const relinkGuest = () => void (link?.send({ type: 'relinkGuest' }) || say('Not connected to the server.'));
/** A guest has the quiz, and this is the host's admin: covered, unless the host asked to see it. */
const covered = (v: AdminView) => v.guest.until !== null && !v.guest.you && !watching.value;

/** Admin's sound switch for the game (T24): outside the event log, so no reply to wait for. */
function sound(on: boolean) {
  if (!link?.send({ type: 'setSound', on })) say('Not connected to the server.');
}

/** The pop-ups on the game: outside the log too. */
const showPopup: PopupSwitch = (popup) => void (link?.send({ type: 'setPopup', popup }) || say('Not connected to the server.'));

/** The answer sheet on the game, the same way. */
const sheet = (on: boolean) => void (link?.send({ type: 'setSheet', on }) || say('Not connected to the server.'));

/** The sound check: the volume, the show window and Test sound, outside the log too. */
const soundCheck: SoundCheckSend = {
  volume: (volume) => void (link?.send({ type: 'setVolume', volume }) || say('Not connected to the server.')),
  show: (n) => void (link?.send({ type: 'setShowWindow', n }) || say('Not connected to the server.')),
  test: () => void (link?.send({ type: 'testSound' }) || say('Not connected to the server.')),
};

/** Enter presses Next, unless the host is typing, on another button, or in the preview. */
function useEnterForNext() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Not from the preview or a past Test: Enter there would press a Next the host isn't looking at.
      if (e.key !== 'Enter' || e.repeat || e.defaultPrevented || preview.value || past.value) return;
      const t = e.target as HTMLElement | null;
      if (t && t !== document.body && t.closest('input, textarea, select, button, a, [contenteditable]')) return;
      const v = view.value;
      if (!v || covered(v) || !nextReady(v) || status.value !== 'open') return;
      e.preventDefault();
      pressNext(v, press, newTest);
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);
}

function Screen({ v }: { v: AdminView }) {
  if (past.value) return <PastTestScreen key={past.value.test.id} detail={past.value} first={pastTab} onClose={() => (past.value = null)} />;
  if (v.scene === 'setup' && v.store) {
    if (preview.value) return <PreviewScreen preview={preview.value} onClose={() => (preview.value = null)} onSave={saveWords} />;
    return (
      <main class="admin-main setup">
        <TestSetup view={v} store={v.store} press={press} edit={edit} removeSet={removeSet} previewSet={previewSet} />
        <div class="setup-side">
          <Roster roster={v.store.roster} edit={edit} />
          {v.guest.you ? null : <PastTestsPanel tests={v.store.past} names={v.store.seriesNames} open={openPast} setSeries={setTestSeries} />}
          {v.guest.can && v.guest.until === null ? <HandOverPanel view={v} open={openGuest} /> : null}
        </div>
      </main>
    );
  }
  if (v.scene === 'over' || v.scene === 'superBall') return <OverScreen view={v} press={press} popup={showPopup} />;
  if (v.scene === 'tea') return <PowerplayScreen view={v} press={press} sheet={sheet} />;
  if (v.scene === 'final' || v.scene === 'closed') return <FinalScreen view={v} press={press} openPast={openPast} setSeries={setTestSeries} sheet={sheet} />;
  return (
    <main class="admin-main">
      <section class="panel scene-card" aria-label={sceneName(v)}>
        <h2>{sceneName(v)}</h2>
        <p>{v.next ? `Next: ${v.next.label}.` : 'Nothing left to do in this Test.'}</p>
        {v.scene === 'board' && v.overs.length === OVERS - 1 ? <DrsReminder view={v} last /> : null}
        {v.scene === 'board' ? (
          <div class="row">
            <button class="secondary" disabled={!v.allowed.includes('showConditions')} onClick={() => press({ type: 'showConditions' })}>
              Show Playing conditions
            </button>
            <span class="sub">The rules card, on the game window.</span>
          </div>
        ) : null}
        {/* Shown by mistake, or enough said: back from any slide in one press (T21); on the last, Next does it. */}
        {v.scene === 'conditions' && v.allowed.includes('nextSlide') ? (
          <div class="row">
            <button class="secondary" disabled={!v.allowed.includes('hideConditions')} onClick={() => press({ type: 'hideConditions' })}>
              Back to the order of play
            </button>
          </div>
        ) : null}
        <ReviewRow view={v} press={press} sheet={sheet} />
      </section>
    </main>
  );
}

function App() {
  useEnterForNext();
  if (!unlocked.value) return <Lock onUnlock={unlock} guest={onGuestPage} askKey={keyRefused.value} onKey={enterKey} mismatch={keyTyped.value} />;
  const v = view.value;
  return (
    <div class="app">
      {v && covered(v) ? (
        <GuestHosting view={v} link={guestLink.value} relink={relinkGuest} takeBack={closeGuest} watch={() => (watching.value = true)} lock={lock} />
      ) : v ? (
        <>
          <ControlBar view={v} status={status.value} waiting={waitingOn.value !== null} press={press} undo={undo} lock={lock} sound={sound} soundCheck={soundCheck} played={played.value} newTest={newTest}>
            {v.guest.until !== null && !v.guest.you ? <GuestTools name={v.guest.name!} takeBack={closeGuest} cover={() => (watching.value = false)} /> : null}
          </ControlBar>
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
