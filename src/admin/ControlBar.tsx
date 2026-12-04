/**
 * Always on top of admin: where the Test is, the order of play (the themes
 * behind 5–7 shown to the host, each marked with a lock), the connection
 * light, Undo, Rain stops play, Lock admin, and the one Next button, labelled
 * with what it will do. Enter presses Next (see main.tsx).
 */
import { Fragment } from 'preact';
import type { Status } from '../client/socket';
import type { CommandType } from '../shared/game/commands';
import type { AdminView } from '../shared/views';
import { LockIcon } from '../ui/icons';
import { OVERS, TEA_AFTER } from '../shared/vocab';

export type Press = (body: { type: CommandType } & Record<string, unknown>) => void;

/** Steps Next names but can't do alone: they need a choice on the screen below. */
const ON_SCREEN = new Set<CommandType>(['loadSet', 'pickUnits', 'lockAnswer', 'pickPowerplay']);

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

/** The command Next sends. */
export function nextBody(view: AdminView): { type: CommandType } & Record<string, unknown> {
  const next = view.next!;
  return next.wave ? { type: next.command, wave: next.wave } : { type: next.command };
}

function Strip({ view }: { view: AdminView }) {
  const order = view.order;
  if (!order) return <div class="strip" />;
  const played = view.overs.filter((o) => o.closed).length;
  const now = view.scene === 'over' ? view.overs.at(-1)?.n : null;
  const confirmed = view.powerplay?.confirmed === true;
  return (
    <div class="strip" aria-label="Order of play">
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
}: {
  view: AdminView;
  status: Status;
  /** A press is on its way; Next waits for the answer. */
  waiting: boolean;
  press: Press;
  undo: () => void;
  lock: () => void;
}) {
  const offline = status !== 'open';
  const ready = nextReady(view);
  const label = view.next?.label ?? 'Nothing left to do';
  const stage = view.overStage ? STAGE[view.overStage] : null;
  return (
    <header class="control-bar">
      <div class="where">
        <span class="wm">
          QUI<i>7</i>
        </span>
        <span class="scene-name">{sceneName(view)}</span>
        {stage ? <span class="sub">{stage}</span> : null}
      </div>
      <Strip view={view} />
      <div class="actions">
        <span class="conn" data-status={status} title={CONNECTION[status]} role="status" aria-label={CONNECTION[status]} />
        <button class="secondary" onClick={lock}>
          Lock admin
        </button>
        <button class="secondary" onClick={undo} disabled={offline || waiting || view.rain || view.seq === 0} title="Undo the last step">
          Undo
        </button>
        <button
          class={`secondary rain ${view.rain ? 'on' : ''}`}
          onClick={() => press({ type: view.rain ? 'rainEnd' : 'rainStart' })}
          disabled={offline || waiting}
        >
          {view.rain ? 'Resume play' : 'Rain stops play'}
        </button>
        <button
          class={`next ${ready ? '' : 'waiting'}`}
          onClick={() => press(nextBody(view))}
          disabled={offline || waiting || !ready}
          title={ready ? 'Enter' : 'Do this on the screen below'}
        >
          {label}
        </button>
      </div>
    </header>
  );
}
