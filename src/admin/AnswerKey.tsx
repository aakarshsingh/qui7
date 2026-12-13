/**
 * The answer key, for the host only: the question, ranks 1–11 with their
 * figures, aliases, runs on offer (doubled in the Powerplay) and who called
 * each one, then the near misses, which count as Wides (a called one is marked on its
 * row too, matched by its words); below, the calls that match no row. Rows already turned on
 * the game are marked. While an answer entry is open, any row another team
 * doesn't hold can be dragged, clicked or tapped into it (T22).
 */
import type { LockedCall } from '../shared/game/reducer';
import { resultOf } from '../shared/game/reducer';
import { fold } from '../shared/match';
import { runsText as signed } from '../shared/runs';
import type { ListEntry } from '../shared/schema';
import { runsFor } from '../shared/scoring';
import { TOP_ORDER, XI } from '../shared/vocab';

/** What a drag from the key carries: the rank. */
export const RANK_TYPE = 'application/x-qui7-rank';

export { signed };

/** A touch screen taps the key; a laptop clicks or drags it. */
export const TOUCH = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

export interface KeyList {
  text: string;
  smallPrint: string;
  measure: string;
  ranks: readonly ListEntry[];
  nearMisses: readonly ListEntry[];
}

function Row({
  entry,
  callers,
  powerplay,
  shown,
  onTap,
  holder,
}: {
  entry: ListEntry;
  callers: [string, LockedCall][];
  powerplay: boolean;
  shown: boolean;
  onTap?: (rank: number) => void;
  /** Another team holds this row: it can't be handed to the entry (T22). */
  holder?: string;
}) {
  const near = entry.rank > XI;
  const take = holder ? undefined : onTap;
  const tail = !near && entry.rank > TOP_ORDER;
  const offer = runsFor({ result: resultOf(entry.rank), drs: false }, { powerplay });
  const cls = ['key-row', near ? 'near' : '', tail ? 'tail' : '', callers.length ? 'called' : '', shown ? 'shown' : '']
    .filter(Boolean)
    .join(' ');
  return (
    <li
      class={cls}
      data-rank={entry.rank}
      draggable={take !== undefined}
      title={take ? 'Click or drag into the answer box' : holder && onTap ? `${holder} have this answer` : undefined}
      onClick={() => take?.(entry.rank)}
      onDragStart={(e) => {
        if (!take) return e.preventDefault();
        e.dataTransfer?.setData(RANK_TYPE, String(entry.rank));
        e.dataTransfer?.setData('text/plain', entry.answer);
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copy';
      }}
    >
      <span class="rk">{entry.rank}</span>
      <span class="ans" title={entry.answer}>
        {entry.answer}
      </span>
      <span class="fig">
        {entry.figure}
        {entry.unit ? ` ${entry.unit}` : ''}
      </span>
      <span class="offer">{near ? 'Wide' : signed(offer)}</span>
      {entry.aliases.length ? <span class="aka">also: {entry.aliases.join(', ')}</span> : null}
      {entry.funda ? <span class="funda">{entry.funda}</span> : null}
      {callers.length || shown ? (
        <span class="who">
          {callers.map(([unit, call]) => (
            <span key={unit} class="caller">
              {unit}
              {call.drs ? ' · DRS' : ''}
            </span>
          ))}
          {shown ? <span class="on-game">on the game</span> : null}
        </span>
      ) : null}
    </li>
  );
}

export function AnswerKey({
  title,
  list,
  calls,
  powerplay,
  revealed,
  onTap,
  held,
}: {
  /** The theme and where it sits, e.g. "SAMPLE Geography · Over 3 of 7". */
  title: string;
  list: KeyList;
  calls: Record<string, LockedCall>;
  powerplay: boolean;
  /** Ranks 1 to this are turned on the game. */
  revealed: number;
  /** A key row clicked or tapped; left out while there is no answer entry to fill. */
  onTap?: (rank: number) => void;
  /** Rows other teams hold, with the holder: not offered to the entry (T22). */
  held?: ReadonlyMap<number, string>;
}) {
  const at = (rank: number) =>
    Object.entries(calls).filter(([, c]) => (c.result.kind === 'rank' ? c.result.rank === rank : false));
  // A near miss is a Wide that keeps only its words: it is matched to its row by them (T17).
  const nearOf = (c: LockedCall): ListEntry | undefined =>
    c.result.kind === 'wide' ? list.nearMisses.find((e) => [e.answer, ...e.aliases].some((name) => fold(name) === fold(c.text))) : undefined;
  const atNear = (entry: ListEntry) => Object.entries(calls).filter(([, c]) => nearOf(c) === entry);
  // Below the key, only the calls that match no row: Wides typed in, and Timed out.
  const rest = Object.entries(calls).filter(([, c]) => c.result.kind !== 'rank' && !nearOf(c));
  return (
    <section class="panel key" aria-label="Answer key">
      <div class="key-head">
        <div class="key-meta">
          <span class="theme">{title}</span>
          {powerplay ? <span class="pp">Powerplay ×2</span> : null}
        </div>
        <p class="q">
          <b>Pick the XI:</b> {list.text}
        </p>
        <p class="small">{list.smallPrint}</p>
        <span class="sub">
          {list.measure}
          {onTap ? ` · ${TOUCH ? 'tap a row to fill the answer box' : 'click or drag a row into the answer box'}` : ''}
        </span>
      </div>
      <ol class="key-list" aria-label="The XI">
        {list.ranks.slice(0, XI).map((entry) => (
          <Row key={entry.rank} entry={entry} callers={at(entry.rank)} powerplay={powerplay} shown={entry.rank <= revealed} onTap={onTap} holder={held?.get(entry.rank)} />
        ))}
      </ol>
      {/* A quiz from the /write page may have none */}
      {list.nearMisses.length ? (
        <>
          <h3>Near misses: Wides</h3>
          <ol class="key-list" aria-label="Near misses">
            {list.nearMisses.map((entry) => (
              <Row key={entry.rank} entry={entry} callers={atNear(entry)} powerplay={powerplay} shown={false} onTap={onTap} holder={held?.get(entry.rank)} />
            ))}
          </ol>
        </>
      ) : null}
      {rest.length ? (
        <p class="key-wides">
          <b>Not in the key:</b>{' '}
          {rest.map(([unit, c]) => `${unit} ${c.result.kind === 'timedOut' ? '(Timed out)' : `“${c.text}”`}`).join(' · ')}
        </p>
      ) : null}
    </section>
  );
}
