/**
 * Always on top of admin: where the Test is, the order of play (the themes
 * behind 5–7 shown to the host, each marked with a lock), the connection
 * light, the sound switch for the game (T24) with what the show window is doing and a light that
 * blinks with each sound (a press opens the sound check, SoundCheck.tsx, a row under the bar, open by itself
 * while setting up), Undo
 * (naming what it undoes), Bad light, Discard Test (a second press within 4 s, T25),
 * Lock admin, and the one Next button, labelled with what it will do; at Close of
 * play it starts the next Test. Enter presses Next (see main.tsx).
 *
 * On a phone (styles/admin-layout.css, max-width 640px) the scene and stage take one
 * line and the light, the sound, Discard Test and Lock admin the next; the strip folds to the current over
 * behind an "Order of play" toggle; and Undo, Bad light and Next are
 * pinned to the bottom of the screen. On a wider screen the toggle is hidden
 * and the two button groups lay out exactly as one row.
 */
import { Fragment, type ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { Status } from '../client/socket';
import type { CommandType } from '../shared/game/commands';
import type { AdminView } from '../shared/views';
import { LockIcon } from '../ui/icons';
import { OVERS, TEA_AFTER } from '../shared/vocab';
import { SoundCheck, SoundLight, type SoundCheckSend } from './SoundCheck';

export type Press = (body: { type: CommandType } & Record<string, unknown>) => void;

/** Steps Next names but can't do alone: they need a choice on the screen below. */
const ON_SCREEN = new Set<string>(['loadSet', 'pickUnits', 'lockAnswer', 'pickPowerplay']);

/** The game window's sound, in admin's words (T13, T24). */
const GAME_SOUND: Record<AdminView['gameSound'], string> = { none: 'No game window', off: 'Sound off', on: 'Sound on', blocked: 'Sound blocked: click the game window once' };
const GAME_SOUND_HINT: Record<AdminView['gameSound'], string> = {
  none: 'No game window is open',
  off: 'The game window is silent: the switch beside this turns its sound on',
  on: 'The game window plays its sounds',
  blocked: 'The browser holds the sound until a click or key in the game window',
};

const STAGE = { question: 'The question', answers: 'The answers', card: 'The card' } as const;

export function sceneName(view: AdminView): string {
  switch (view.scene) {
    case 'setup':
      return 'Setting up';
    case 'order':
      return 'Setting the order of play';
    case 'board':
      return 'Order of play';
    case 'conditions':
      return 'Playing conditions';
    case 'over':
      return `Over ${view.overs.at(-1)?.n ?? 1} of ${OVERS}`;
    case 'tea':
      return 'Tea';
    case 'final':
      return 'The result';
    case 'superBall':
      return 'The Super Ball';
    case 'closed':
      return 'Close of play';
  }
}

/** Whether Next can send its step now. */
export function nextReady(view: AdminView): boolean {
  return !!view.next && !ON_SCREEN.has(view.next.command);
}

/** Next's step: a command, or at Close of play the next Test (T25). */
export function pressNext(view: AdminView, press: Press, newTest: () => void): void {
  const next = view.next!;
  if (next.command === 'newTest') return newTest();
  press(next.wave ? { type: next.command, wave: next.wave } : { type: next.command });
}

/** An armed Discard Test stands down after this long, as Timed out does. */
const ARM_MS = 4_000;

/**
 * Ends this Test before Close of play: a second press within 4 s; its log is kept in data/backups/ (T25).
 * `finished`: the Test has its result, so the second step says what would be lost, offers Close of play,
 * and waits for an answer instead of standing down.
 */
function DiscardTest({ disabled, discard, finished, close }: { disabled: boolean; discard: () => void; finished: boolean; close: () => void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed || finished) return;
    const t = setTimeout(() => setArmed(false), ARM_MS);
    return () => clearTimeout(t);
  }, [armed]);
  if (armed && finished) {
    return (
      <span class="lose" role="alertdialog" aria-label="Discard a finished Test">
        <span>This Test is finished. Discarded, it won't be in Past Tests.</span>
        <button class="secondary" disabled={disabled} onClick={close} autoFocus>
          Keep it: Close of play
        </button>
        <button class="secondary danger" disabled={disabled} onClick={discard}>
          Discard the result
        </button>
        <button class="link" onClick={() => setArmed(false)}>
          Cancel
        </button>
      </span>
    );
  }
  return armed ? (
    <button class="secondary danger armed discard" disabled={disabled} onClick={discard} title="Ends this Test now; its log is kept in data/backups/">
      Confirm discard
    </button>
  ) : (
    <button class="secondary danger discard" disabled={disabled} onClick={() => setArmed(true)} title="End this Test without saving it to history">
      Discard Test
    </button>
  );
}

function Strip({ view }: { view: AdminView }) {
  const [open, setOpen] = useState(false);
  const order = view.order;
  if (!order) return <div class="strip" />;
  const played = view.overs.filter((o) => o.closed).length;
  const now = view.scene === 'over' ? view.overs.at(-1)?.n : null;
  const confirmed = view.powerplay?.confirmed === true;
  return (
    <div class={`strip ${open ? 'open' : ''}`} aria-label="Order of play">
      <button type="button" class="secondary strip-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        Order of play {open ? '▴' : '▾'}
      </button>
      {order.overs.map((theme, i) => {
        const n = i + 1;
        const locked = n > TEA_AFTER && !confirmed;
        const pick = view.powerplay?.pick === n;
        const cls = ['slot', n <= played ? 'played' : '', n === now ? 'now' : '', locked ? 'locked' : '', pick ? 'pick' : '']
          .filter(Boolean)
          .join(' ');
        return (
          <Fragment key={n}>
            {n === TEA_AFTER + 1 ? <span class="tea">Tea</span> : null}
            <span class={cls} title={`${n}. ${theme}${locked ? ' (locked on the game)' : ''}`}>
              <b>{n}</b>
              {locked ? <LockIcon title="Locked on the game" /> : null}
              <span>{theme}</span>
            </span>
          </Fragment>
        );
      })}
    </div>
  );
}

const CONNECTION = { open: 'Connected', connecting: 'Connecting…', closed: 'Not connected' } as const;

export function ControlBar({
  view,
  status,
  waiting,
  press,
  undo,
  lock,
  sound,
  soundCheck,
  played,
  newTest,
  children,
}: {
  view: AdminView;
  status: Status;
  /** A press is on its way; Next waits for the answer. */
  waiting: boolean;
  press: Press;
  undo: () => void;
  lock: () => void;
  /** Admin's sound switch for the game (T24). */
  sound: (on: boolean) => void;
  soundCheck: SoundCheckSend;
  /** Counts the sounds the show window has played: the light blinks on each. */
  played: number;
  /** The next Test, or this one discarded (T25). */
  newTest: () => void;
  /** More for the tools row: ending a guest's turn, while the host looks in. */
  children?: ComponentChildren;
}) {
  const offline = status !== 'open';
  const ready = nextReady(view);
  // Not connected: say so where the host is looking, not only with the small dot.
  // A press the server is holding through a roll: say it's taken.
  const label = offline ? 'Reconnecting…' : view.held ? `${view.held} · on its way` : (view.next?.label ?? 'Nothing left to do');
  const why = offline ? 'Not connected to the server: reconnecting by itself' : undefined;
  const badLight = view.allowed.includes('timeoutPause') ? 'timeoutPause' : 'coversOn';
  const stage = view.overStage ? STAGE[view.overStage] : null;
  // The sound check stands open while setting up, when it is needed; later it opens on a press.
  const [checking, setChecking] = useState<boolean | null>(null);
  const check = checking ?? view.scene === 'setup';
  return (
    <header class="control-bar">
      <div class="where">
        <span class="wm">
          QUI<i>7</i>
        </span>
        {view.guest.you ? <span class="whose">Guest Admin: {view.guest.name}</span> : null}
        <span class="scene-name">{sceneName(view)}</span>
        {stage ? <span class="sub">{stage}</span> : null}
        {/* The host, looking at a guest's quiz */}
        {view.guest.until !== null && !view.guest.you ? <span class="sub">{view.guest.name} has the quiz</span> : null}
      </div>
      <Strip view={view} />
      <div class="actions">
        <div class="tools">
          <span class="conn" data-status={status} title={CONNECTION[status]} role="status" aria-label={CONNECTION[status]} />
          {/* The one sound switch, kept by the server (T24) */}
          <button
            class="secondary sound-switch"
            aria-pressed={view.soundWanted}
            disabled={offline}
            onClick={() => sound(!view.soundWanted)}
            title={view.soundWanted ? 'The game plays its sounds: press to silence it' : 'The game is silent: press for its sounds'}
          >
            Sound: {view.soundWanted ? 'on' : 'off'}
          </button>
          {/* What the game window is doing, always in view (T13) */}
          <button
            type="button"
            class="game-sound"
            data-state={view.gameSound}
            title={`${GAME_SOUND_HINT[view.gameSound]}. Press for the sound check`}
            aria-label={`Check sound: ${GAME_SOUND[view.gameSound]}`}
            aria-expanded={check}
            onClick={() => setChecking(!check)}
          >
            <SoundLight played={played} />
            {view.gameSound === 'none' && view.gameWindows.length > 0 ? 'Choose the show window' : GAME_SOUND[view.gameSound]}
          </button>
          {view.set && view.scene !== 'closed' ? <DiscardTest key={view.seq} disabled={offline || waiting} discard={newTest} finished={view.allowed.includes('closePlay')} close={() => press({ type: 'closePlay' })} /> : null}
          {children}
          <button class="secondary" onClick={lock}>
            Lock admin
          </button>
        </div>
        <div class="drive">
          <button
            class="secondary undo"
            onClick={undo}
            disabled={offline || waiting || view.covers || view.undoLabel === null}
            title={why ?? (view.undoLabel ? `Undo: ${view.undoLabel}` : 'Nothing to undo')}
          >
            Undo
            {view.undoLabel ? <span class="undo-what">{view.undoLabel}</span> : null}
          </button>
          {/* Bad light, the one pause: the clock's own pause while it runs, the covers anywhere else.
              While the covers are on, Next is the one Resume play. */}
          {view.covers ? null : (
            <button
              class="secondary bad-light"
              onClick={() => press({ type: badLight })}
              disabled={offline || waiting || !view.allowed.includes(badLight)}
              title={why ?? (badLight === 'timeoutPause' ? 'Pause the strategic timeout' : 'Covers on: pause the show')}
            >
              Bad light
            </button>
          )}
          <button
            class={`next ${ready ? '' : 'waiting'}`}
            onClick={() => pressNext(view, press, newTest)}
            disabled={offline || waiting || !ready || view.held !== null}
            title={why ?? (ready ? 'Enter' : 'Do this on the screen below')}
          >
            {label}
          </button>
        </div>
      </div>
      {check ? <SoundCheck view={view} offline={offline} send={soundCheck} /> : null}
    </header>
  );
}
