/**
 * Commands: what the host pressed. `decide` checks a command against the
 * state and turns it into one event, or rejects it with a plain reason.
 * Every command carries the `seq` it was pressed from, so stale and double
 * presses are rejected. Seeds and times come from the server in `env`.
 * One answer belongs to one team: Lock, Fix and a correction refuse an answer another team
 * holds this over (T22).
 */
import { verb } from '../words';
import { fold } from '../match';
import { QuestionSetSchema, type ListEntry, type QuestionSet } from '../schema';
import { canCallDrs } from '../scoring';
import { MAX_UNITS, MIN_UNITS, UNIT_NAME_MAX, isUnitName } from '../vocab';
import type { GameEvent, UnitInfo } from './events';
import { callsOf, currentOver, type GameState, type LockedCall } from './reducer';
import { allowedCommands, nextStop, unitIn } from './scenes';

type Cmd<T extends string, Body = object> = { type: T; seq: number } & Body;

export type Command =
  | Cmd<'loadSet', { setId: string; set: QuestionSet }>
  | Cmd<'pickUnits', { units: UnitInfo[] }>
  | Cmd<'setSeries', { on: boolean; name: string | null }>
  | Cmd<'setOrder'>
  | Cmd<'toss'>
  | Cmd<'showConditions'>
  | Cmd<'hideConditions'>
  | Cmd<'nextSlide'>
  | Cmd<'openOver'>
  | Cmd<'timeoutPlay'>
  | Cmd<'timeoutPause'>
  | Cmd<'timeoutEnd'>
  | Cmd<'lockAnswer', { unit: string; text: string; rank: number | null; drs: boolean }>
  | Cmd<'timeOut', { unit: string }>
  | Cmd<'fixLock', { unit: string; text: string; rank: number | null; drs: boolean }>
  | Cmd<'lightUp'>
  /** Older pages only: refused now that the reveal runs in batches (pivot 4). */
  | Cmd<'revealWave', { wave: number }>
  /** The next batch of rows, to the next stop (`nextStop`). */
  | Cmd<'revealBatch'>
  | Cmd<'showWides'>
  | Cmd<'closeOver'>
  | Cmd<'teaToss'>
  | Cmd<'pickPowerplay', { over: number }>
  | Cmd<'confirmPowerplay'>
  | Cmd<'startSuperBall'>
  | Cmd<'revealSuperBall'>
  | Cmd<'closePlay'>
  | Cmd<'showReview', { over: number }>
  | Cmd<'closeReview'>
  /** One call of the over on review put right (v3). */
  | Cmd<'correctCall', { unit: string; text: string; rank: number | null; drs: boolean }>
  | Cmd<'coversOn'>
  | Cmd<'coversOff'>;

export type CommandType = Command['type'];

/** Supplied by the server with each command: a fresh seed and the server time in ms. */
export interface Env {
  seed: number;
  at: number;
}

export type Decision = { ok: true; event: GameEvent } | { ok: false; reason: string };

const accept = (event: GameEvent): Decision => ({ ok: true, event });

/** A list's rows, as far as holding them goes. */
export interface Rows {
  ranks: readonly ListEntry[];
  nearMisses: readonly ListEntry[];
}

/**
 * The row an answer holds: its rank when it has one (ranks 1 to 11 and near
 * misses alike), else the row its words name, by answer or alias, the way the
 * key marks a called near miss (T17). None for words on no row, or Timed out.
 */
export function rowOf(answer: { text: string; rank: number | null }, list: Rows): number | null {
  if (answer.rank !== null) return answer.rank;
  const words = fold(answer.text);
  if (words === '') return null;
  const row = [...list.ranks, ...list.nearMisses].find((e) => [e.answer, ...e.aliases].some((name) => fold(name) === words));
  return row?.rank ?? null;
}

/** The rows held this over by units other than `except`, each with its holder (T22). */
export function heldRows(calls: Record<string, LockedCall>, list: Rows, except?: string): Map<number, string> {
  const held = new Map<number, string>();
  for (const [unit, call] of Object.entries(calls)) {
    if (unit === except || call.result.kind === 'timedOut') continue;
    const row = rowOf({ text: call.text, rank: call.result.kind === 'rank' ? call.result.rank : null }, list);
    if (row !== null) held.set(row, unit);
  }
  return held;
}

/** Who already holds this answer, if anyone but `unit` does. */
function holder(calls: Record<string, LockedCall>, list: Rows, unit: string, answer: { text: string; rank: number | null }) {
  const row = rowOf(answer, list);
  return row === null ? undefined : heldRows(calls, list, unit).get(row);
}
const reject = (reason: string): Decision => ({ ok: false, reason });

const isRank = (rank: unknown): rank is number | null =>
  rank === null || (typeof rank === 'number' && Number.isInteger(rank) && rank >= 1);
const isText = (text: unknown): text is string => typeof text === 'string' && text.trim().length > 0;

function checkUnits(units: unknown): string | null {
  if (!Array.isArray(units) || units.length < MIN_UNITS || units.length > MAX_UNITS) {
    return `a Test has ${MIN_UNITS} to ${MAX_UNITS} units`;
  }
  const seen = new Set<string>();
  for (const u of units as Partial<UnitInfo>[]) {
    if (!isUnitName(u.name)) return `"${String(u.name)}" is not a name of 1 to ${UNIT_NAME_MAX} characters`;
    if (seen.has(u.name.toUpperCase())) return `${u.name} is picked twice`;
    seen.add(u.name.toUpperCase());
    if (!isText(u.entry) || (u.kind !== 'team' && u.kind !== 'solo')) return `${u.name} is not a roster entry`;
    if (!Array.isArray(u.players) || u.players.length === 0 || !u.players.every(isText)) return `${u.name} has no players`;
  }
  return null;
}

export function decide(state: GameState, command: Command, env: Env): Decision {
  if (command.seq !== state.seq) return reject('stale press');
  if (!allowedCommands(state).includes(command.type)) return reject(`${command.type} is not allowed now`);
  const over = currentOver(state);

  switch (command.type) {
    case 'loadSet': {
      if (!isText(command.setId)) return reject('the set needs an id');
      const parsed = QuestionSetSchema.safeParse(command.set);
      if (!parsed.success) return reject('the question set is not valid; run npm run validate');
      return accept({ type: 'setLoaded', setId: command.setId, set: parsed.data });
    }
    case 'pickUnits': {
      const problem = checkUnits(command.units);
      if (problem) return reject(problem);
      const units = command.units.map(({ entry, name, kind, players }) => ({ entry, name, kind, players: [...players] }));
      return accept({ type: 'unitsPicked', units });
    }
    case 'setSeries':
      if (typeof command.on !== 'boolean') return reject('the series switch is on or off');
      if (command.on && !isText(command.name)) return reject('a series needs a name');
      return accept({ type: 'seriesSet', on: command.on, name: command.on ? command.name!.trim() : null });
    case 'setOrder':
      return accept({ type: 'orderSet', seed: env.seed });
    case 'toss':
      return accept({ type: 'tossed', seed: env.seed });
    case 'showConditions':
      return accept({ type: 'conditionsShown' });
    case 'hideConditions':
      return accept({ type: 'conditionsHidden' });
    case 'nextSlide':
      return accept({ type: 'slideShown', slide: (state.slide ?? 1) + 1 });
    case 'openOver':
      return accept({ type: 'overOpened' });

    case 'timeoutPlay':
      return accept({ type: 'timeoutPlayed', at: env.at });
    case 'timeoutPause':
      return accept({ type: 'timeoutPaused', at: env.at });
    case 'timeoutEnd':
      return accept({ type: 'timeoutEnded', at: env.at });

    case 'lockAnswer':
    case 'timeOut': {
      const sb = state.scene === 'superBall' ? state.superBall! : null;
      const turn = sb ? unitIn(sb.order, sb.calls) : unitIn(over!.order, over!.calls);
      if (command.unit !== turn) return reject(`it is ${turn}'s turn`);
      if (command.type === 'timeOut') return accept({ type: 'timedOut', unit: command.unit });
      if (!isText(command.text)) return reject('type the answer first');
      if (!isRank(command.rank)) return reject('the rank must be a whole number, or none for a Wide');
      if (command.drs && sb) return reject('DRS is not used in the Super Ball');
      if (command.drs && !canCallDrs(callsOf(state, command.unit))) return reject(`${command.unit} ${verb('have', command.unit, state.units)} used their DRS`);
      const list = sb ? state.set!.superBall! : state.set!.questions[over!.theme]!;
      const held = holder(sb ? sb.calls : over!.calls, list, command.unit, command);
      if (held) return reject(`${held} ${verb('have', held, state.units)} that answer`);
      return accept({
        type: 'answerLocked',
        unit: command.unit,
        text: command.text.trim(),
        rank: command.rank,
        drs: command.drs === true,
      });
    }
    case 'fixLock': {
      if (!over!.calls[command.unit]) return reject(`${command.unit} has not answered yet`);
      if (!isText(command.text)) return reject('type the answer first');
      if (!isRank(command.rank)) return reject('the rank must be a whole number, or none for a Wide');
      const earlier = state.overs.slice(0, -1).flatMap((o) => (o.calls[command.unit] ? [o.calls[command.unit]!] : []));
      if (command.drs && !canCallDrs(earlier)) return reject(`${command.unit} ${verb('have', command.unit, state.units)} used their DRS`);
      const held = holder(over!.calls, state.set!.questions[over!.theme]!, command.unit, command);
      if (held) return reject(`${held} ${verb('have', held, state.units)} that answer`);
      return accept({
        type: 'lockFixed',
        unit: command.unit,
        text: command.text.trim(),
        rank: command.rank,
        drs: command.drs === true,
      });
    }

    case 'lightUp':
      return accept({ type: 'litUp' });
    case 'revealWave': {
      const due = ({ 0: 1, 3: 2, 7: 3 } as const)[over!.revealed as 0 | 3 | 7];
      if (command.wave !== due) return reject(`wave ${due} comes next`);
      return accept({ type: 'waveRevealed', wave: due });
    }
    case 'revealBatch':
      return accept({ type: 'rowsRevealed', from: over!.revealed + 1, to: nextStop(over!) });
    case 'showWides':
      return accept({ type: 'widesShown' });
    case 'closeOver':
      return accept({ type: 'overClosed' });

    case 'teaToss':
      return accept({ type: 'teaTossed', seed: env.seed });
    case 'pickPowerplay':
      if (command.over !== 5 && command.over !== 6 && command.over !== 7) return reject('the Powerplay is over 5, 6 or 7');
      return accept({ type: 'powerplayPicked', over: command.over });
    case 'confirmPowerplay':
      return accept({ type: 'powerplayConfirmed' });

    case 'startSuperBall':
      return accept({ type: 'superBallStarted' });
    case 'revealSuperBall':
      return accept({ type: 'superBallRevealed' });
    case 'closePlay':
      return accept({ type: 'playClosed' });

    case 'showReview': {
      const n = command.over;
      if (!Number.isInteger(n) || !state.overs[n - 1]?.closed) return reject('only a closed over can be reviewed');
      if (n === state.review) return reject(`over ${n} is on show`);
      return accept({ type: 'reviewShown', over: n });
    }
    case 'closeReview':
      return accept({ type: 'reviewClosed' });

    case 'correctCall': {
      const closed = state.overs[state.review! - 1]!;
      const call = closed.calls[command.unit];
      if (!call) return reject(`${command.unit} did not answer in that over`);
      if (!isText(command.text)) return reject('type the answer first');
      if (!isRank(command.rank)) return reject('the rank must be a whole number, or none for a Wide');
      const elsewhere = state.overs.flatMap((o) => (o !== closed && o.calls[command.unit] ? [o.calls[command.unit]!] : []));
      if (command.drs && !canCallDrs(elsewhere)) return reject(`${command.unit} used their DRS in another over`);
      const held = holder(closed.calls, state.set!.questions[closed.theme]!, command.unit, command);
      if (held) return reject(`${held} ${verb('have', held, state.units)} that answer`);
      return accept({ type: 'callCorrected', over: closed.n, unit: command.unit, text: command.text.trim(), rank: command.rank, drs: command.drs === true });
    }

    case 'coversOn':
      return accept({ type: 'badLightCalled' });
    case 'coversOff':
      return accept({ type: 'playResumed' });
  }
}
