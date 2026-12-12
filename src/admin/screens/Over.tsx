/**
 * Admin's over, and the Super Ball on the backup list, ordered by use.
 * First the turn: the strategic timeout's controls while the question is
 * up (Play, Bad light, end it), then the entry for the unit in (or a Fix), then
 * the reveal steps, which Next walks through. Under it the key. Then the
 * lock-ins, each call with what it scores and Fix, and the runs. On a laptop
 * those last two are a second column; on a phone they follow the key. While an
 * entry is open the key runs in two columns straight under it (compact on a
 * phone), so the entry and all 11 rows share one screen. The clock counts on the server's time.
 */
import { useEffect, useState } from 'preact/hooks';
import { serverNow } from '../../client/socket';
import { heldRows } from '../../shared/game/commands';
import { callsOf, hasWides, TIMEOUT_MS, type LockedCall } from '../../shared/game/reducer';
import { batches, batchLabel } from '../../shared/game/scenes';
import { runsText } from '../../shared/runs';
import { canCallDrs, runsFor } from '../../shared/scoring';
import type { AdminView } from '../../shared/views';
import { OVERS, TEA_AFTER, XI } from '../../shared/vocab';
import { BatIcon, JerseyIcon } from '../../ui/icons';
import { AnswerEntry } from '../AnswerEntry';
import { AnswerKey, signed, type KeyList } from '../AnswerKey';
import type { Press } from '../ControlBar';
import { Popups, type PopupSwitch } from '../Popups';

/**
 * The steps after the card is up, in order; Next names each one. The card
 * lights up by itself, so the list is this over's batches (to each called row,
 * the tail apart), the Wides only if there are any, then close.
 */
function steps(view: AdminView): { labels: string[]; at: number } | null {
  const over = view.overs.at(-1);
  if (view.scene !== 'over' || !over || view.overStage !== 'card') return null;
  const close = over.n === TEA_AFTER ? 'Take Tea' : over.n === OVERS ? 'To the result' : `Close over ${over.n}`;
  const runs = batches(over);
  const wides = hasWides(over);
  const labels = [...runs.map(([from, to]) => batchLabel(from, to)), ...(wides ? ['Show the Wides'] : []), close];
  const done = runs.filter(([, to]) => to <= over.revealed).length;
  const at = done < runs.length ? done : wides && !over.wides ? runs.length : labels.length - 1;
  return { labels, at };
}

function Clock({ view, press }: { view: AdminView; press: Press }) {
  const t = view.overs.at(-1)!.timeout;
  const [, tick] = useState(0);
  useEffect(() => {
    if (t.status !== 'running') return;
    const id = setInterval(() => tick((n) => n + 1), 200);
    return () => clearInterval(id);
  }, [t.status, t.runningSince]);
  const now = serverNow();
  const left = t.status === 'running' ? t.remainingMs - (now - (t.runningSince ?? now)) : t.remainingMs;
  const seconds = Math.max(0, Math.ceil(left / 1000));
  const can = (c: AdminView['allowed'][number]) => view.allowed.includes(c);
  const state = t.status === 'running' ? 'Running' : t.remainingMs < TIMEOUT_MS ? 'Bad light: paused' : 'Paused until you press Play';
  return (
    <div class={`clock ${t.status}`}>
      <span class="clock-n">{seconds}</span>
      <span class="clock-state">{state}</span>
      <div class="row">
        <button type="button" class="secondary" disabled={!can('timeoutPlay')} onClick={() => press({ type: 'timeoutPlay' })}>
          Play
        </button>
        <button type="button" class="secondary" disabled={!can('timeoutPause')} onClick={() => press({ type: 'timeoutPause' })}>
          Bad light
        </button>
        <button type="button" class="secondary" disabled={!can('timeoutEnd')} onClick={() => press({ type: 'timeoutEnd' })}>
          End the timeout
        </button>
      </div>
    </div>
  );
}

/** A total, without a plus as everywhere; a minus is salmon. */
const Total = ({ n }: { n: number }) => <span class={n < 0 ? 'minus' : ''}>{runsText(n, { plus: false })}</span>;

/** Runs with their sign; a minus is salmon, as on the board. */
const Signed = ({ n }: { n: number }) => <span class={n < 0 ? 'minus' : ''}>{signed(n)}</span>;

function Batting({
  order,
  calls,
  unitIn,
  powerplay,
  canFix,
  fix,
}: {
  order: string[];
  calls: Record<string, LockedCall>;
  unitIn: string | null;
  powerplay: boolean;
  canFix: boolean;
  fix: (unit: string) => void;
}) {
  return (
    <ol class="batting" aria-label="Batting order">
      {order.map((unit) => {
        const call = calls[unit];
        return (
          <li key={unit} class={`bat-row ${unit === unitIn ? 'in' : ''}`} data-unit={unit}>
            <span class="mark">{unit === unitIn ? <BatIcon class="bat" title="In" /> : null}</span>
            <b class="nm">{unit}</b>
            {/* Cut with "…" when long; the title holds it whole (T15) */}
            <span class="said" title={call && call.result.kind !== 'timedOut' ? call.text : undefined}>
              {call ? (call.result.kind === 'timedOut' ? 'Timed out' : call.text) : unit === unitIn ? 'in now' : ''}
            </span>
            {call?.drs ? <span class="drs-tag">DRS</span> : <span />}
            <span class="worth" title="Only you see this">
              {call ? <Signed n={runsFor(call, { powerplay })} /> : ''}
            </span>
            {call && canFix ? (
              <button type="button" class="link" onClick={() => fix(unit)}>
                Fix
              </button>
            ) : (
              <span />
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** Runs as the room sees them; while the card is being revealed, also what they come to once it's done. */
function Runs({ view, revealing }: { view: AdminView; revealing: boolean }) {
  const after = new Map(view.standings.map((s) => [s.name, s.runs]));
  return (
    <section class="panel" aria-label="Runs">
      <h3>Runs</h3>
      <table class={`runs-table ${revealing ? 'revealing' : ''}`}>
        <thead>
          <tr>
            <th />
            <th>Unit</th>
            <th>{revealing ? 'On screen' : 'Runs'}</th>
            {revealing ? <th>After the reveal</th> : null}
            <th>Thalas</th>
            <th>DRS</th>
          </tr>
        </thead>
        <tbody>
          {view.shownStandings.map((s) => (
            <tr key={s.name}>
              <td class="pos">{s.position}</td>
              <td class="nm">{s.name}</td>
              <td class={revealing ? '' : 'true'}><Total n={s.runs} /></td>
              {revealing ? <td class="true"><Total n={after.get(s.name) ?? 0} /></td> : null}
              <td>
                {Array.from({ length: s.thalas }, (_, i) => (
                  <JerseyIcon key={i} title="Thala" class="jersey" />
                ))}
              </td>
              <td class="sub">{canCallDrs(callsOf(view, s.name)) ? 'in hand' : 'used'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** `popup`: puts a pop-up up on the game, or takes it down (first-game feedback 4). */
export function OverScreen({ view, press, popup }: { view: AdminView; press: Press; popup: PopupSwitch }) {
  const set = view.set!;
  const sb = view.scene === 'superBall' ? view.superBall! : null;
  const over = sb ? null : view.overs.at(-1)!;
  const list: KeyList = sb ? set.superBall! : set.questions[over!.theme]!;
  const calls = sb ? sb.calls : over!.calls;
  const order = sb ? sb.order : over!.order;
  const powerplay = over?.powerplay ?? false;
  const unitIn = order.find((u) => !calls[u]) ?? null;
  const stage = sb ? 'superBall' : view.overStage!;

  const [fixing, setFixing] = useState<{ unit: string; was: string } | null>(null);
  /** The last key row tapped; `n` counts taps, so the same row twice fills twice. */
  const [tapped, setTapped] = useState<{ rank: number; n: number } | null>(null);
  const tap = (rank: number) => setTapped((t) => ({ rank, n: (t?.n ?? 0) + 1 }));
  const canFix = !sb && view.allowed.includes('fixLock');
  // A fix closes once it lands; it can't stay open past the point Fix is allowed.
  useEffect(() => {
    if (!fixing) return;
    if (!canFix || JSON.stringify(calls[fixing.unit]) !== fixing.was) setFixing(null);
  }, [fixing, canFix, calls[fixing?.unit ?? '']]);

  const title = sb ? `The Super Ball · ${set.superBall!.theme}` : `${over!.theme} · Over ${over!.n} of ${OVERS}`;
  const flow = steps(view);
  const fixCall = fixing ? calls[fixing.unit] : undefined;
  /** DRS for a fix counts only earlier overs; for a lock, every call so far. */
  const drsFor = (unit: string, fixingIt: boolean) => {
    if (sb) return null;
    const earlier = fixingIt ? view.overs.slice(0, -1).flatMap((o) => (o.calls[unit] ? [o.calls[unit]!] : [])) : callsOf(view, unit);
    return canCallDrs(earlier);
  };

  const entryOpen = (fixing && fixCall) || (unitIn && (stage === 'answers' || stage === 'superBall'));
  // One answer, one team (T22): rows the other teams hold, the unit in or being fixed left out.
  const held = heldRows(calls, list, fixing && fixCall ? fixing.unit : (unitIn ?? undefined));
  const revealing = stage === 'card' && (over!.revealed < XI || (hasWides(over!) && !over!.wides));

  return (
    <main class={`admin-main play ${entryOpen ? 'entering' : ''}`}>
      <div class="lead">
        <section class="panel turn" aria-label="The turn" data-stage={stage}>
          {stage === 'answers' ? null : (
            <h2>{stage === 'question' ? 'The question is up' : stage === 'card' ? 'The card' : 'The Super Ball: one answer each'}</h2>
          )}
          {stage === 'question' ? <Clock view={view} press={press} /> : null}
          {fixing && fixCall ? (
            <AnswerEntry
              key={`fix-${fixing.unit}`}
              unit={fixing.unit}
              units={view.units}
              list={list}
              powerplay={powerplay}
              drsAllowed={drsFor(fixing.unit, true)}
              press={press}
              allowed={view.allowed}
              tapped={tapped}
              held={held}
              fix={{
                text: fixCall.text,
                rank: fixCall.result.kind === 'rank' ? fixCall.result.rank : null,
                drs: fixCall.drs,
                cancel: () => setFixing(null),
              }}
            />
          ) : unitIn && (stage === 'answers' || stage === 'superBall') ? (
            <AnswerEntry
              key={unitIn}
              unit={unitIn}
              units={view.units}
              list={list}
              powerplay={powerplay}
              drsAllowed={drsFor(unitIn, false)}
              press={press}
              allowed={view.allowed}
              tapped={tapped}
              held={held}
              since={view.turnSince}
            />
          ) : null}
          {flow ? (
            <ol class="steps" aria-label="The reveal">
              {flow.labels.map((label, i) => (
                <li key={label} class={i < flow.at ? 'done' : i === flow.at ? 'now' : ''}>
                  {label}
                </li>
              ))}
            </ol>
          ) : null}
          {stage === 'card' ? <p class="sub">Next takes each step; Enter works too.</p> : null}
          {sb && !unitIn ? <p class="sub">All in. Next reveals the backup list.</p> : null}
        </section>
        <AnswerKey
          title={title}
          list={list}
          calls={calls}
          powerplay={powerplay}
          revealed={sb ? (sb.revealed ? XI : 0) : over!.revealed}
          onTap={entryOpen ? tap : undefined}
          held={held}
        />
      </div>
      <div class="side">
        <section class="panel" aria-label="Lock-ins">
          <h3>Lock-ins</h3>
          <Batting
            order={order}
            calls={calls}
            unitIn={stage === 'question' ? null : unitIn}
            powerplay={powerplay}
            canFix={canFix}
            fix={(unit) => setFixing({ unit, was: JSON.stringify(calls[unit]) })}
          />
        </section>
        {stage === 'question' || stage === 'answers' ? (
          <section class="panel">
            <Popups view={view} show={popup} />
          </section>
        ) : null}
        <Runs view={view} revealing={revealing} />
      </div>
    </main>
  );
}
