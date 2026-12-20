/**
 * The answer entry for the unit in, or for fixing a lock-in. Type the team's
 * words and pick from the suggestions (ranks 1–11 and near misses, by answer
 * or alias), or click, tap or drag a row from the key. Once picked, the
 * suggestions fold away (the note says the rank and runs); typing opens them
 * again. Nothing is chosen from fewer than two letters unless it matches
 * exactly. Words that start no answer stay as they were said: the Wide leads
 * and is picked, and the note asks after the closest answer (Test 4: "Bat"
 * was taken for Cat). DRS is ticked in the same entry, or "DRS used" says it's spent, and
 * a private note says what the call will score. Enter (the phone keyboard's
 * Go) locks it; nothing reaches the game before then. Timed out (−2) needs a
 * second press, so it can't be hit by accident. Beside the unit in, admin's
 * own count of their time at the crease. On a touch screen the box takes the
 * cursor only when tapped, so a tap or drag from the key keeps the keyboard
 * down (T20); with a mouse it takes it by itself, ready for typing. An answer
 * another team holds is never suggested or filled, and typed in full it is
 * refused in words: one answer, one team (T22).
 */
import type { AdminView } from '../shared/views';
import { verb } from '../shared/words';
import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { serverNow } from '../client/socket';
import { rowOf, type CommandType } from '../shared/game/commands';
import { resultOf } from '../shared/game/reducer';
import { completes, fold, suggest, WIDE_OPTION, type Suggestion } from '../shared/match';
import { runsFor } from '../shared/scoring';
import { THALA_RANK, TOP_ORDER, XI } from '../shared/vocab';
import { RANK_TYPE, signed, TOUCH, type KeyList } from './AnswerKey';
import type { Press } from './ControlBar';

/** An armed Timed out stands down after this long. */
const ARM_MS = 4_000;

/** Letters needed before the top suggestion is chosen by itself (an exact match needs fewer). */
const PICK_FROM = 2;

const PLACEHOLDER = TOUCH ? 'Type it, or tap the key' : 'Type it, or click or drag from the key';

/** The crease count stops at 59:59. */
const CREASE_MAX_S = 59 * 60 + 59;

const same = (a: Suggestion, b: Suggestion) =>
  a.kind === b.kind && (a.kind === 'wide' || a.rank === (b as Exclude<Suggestion, { kind: 'wide' }>).rank);

/** The suggestion for a rank on the list, or the Wide option. */
function forRank(list: KeyList, rank: number | null): Suggestion {
  if (rank === null) return WIDE_OPTION;
  const entry = [...list.ranks, ...list.nearMisses].find((e) => e.rank === rank);
  if (!entry) return WIDE_OPTION;
  return entry.rank <= XI
    ? { kind: 'rank', rank: entry.rank, answer: entry.answer, wide: false }
    : { kind: 'nearMiss', rank: entry.rank, answer: entry.answer, wide: true };
}

const rankOf = (s: Suggestion): number | null => (s.kind === 'wide' ? null : s.rank);

/** Where a call lands, in words: "Rank 9, the tail". */
function landsAt(s: Suggestion): string {
  if (s.kind === 'wide') return 'A Wide';
  if (s.kind === 'nearMiss') return `Near miss (${s.rank}), a Wide`;
  if (s.rank === THALA_RANK) return `Rank ${s.rank}, a Thala`;
  if (s.rank > TOP_ORDER) return `Rank ${s.rank}, the tail`;
  return `Rank ${s.rank}`;
}

/**
 * The private note: where the call lands, plain, then what it scores, strong
 * (T14: "Rank 2 · +2" never sets the same number twice in one style).
 */
function worth(s: Suggestion, drs: boolean, powerplay: boolean) {
  const runs = runsFor({ result: resultOf(rankOf(s)), drs }, { powerplay });
  const raw = runsFor({ result: resultOf(rankOf(s)), drs: false }, { powerplay });
  return (
    <>
      <span class="ws-where">{landsAt(s)}</span>
      {' · '}
      <b class="ws-runs">{signed(runs)}</b>
      {drs && raw < 0 ? <span class="ws-where"> (DRS saves {signed(raw)})</span> : null}
    </>
  );
}

/** Admin's count of the unit's time at the crease, m:ss on the server's clock, up to 59:59. */
function Crease({ since }: { since: number }) {
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    const t = setInterval(() => setNow(serverNow()), 250);
    return () => clearInterval(t);
  }, []);
  const s = Math.min(CREASE_MAX_S, Math.max(0, Math.floor((now - since) / 1000)));
  return (
    <span class="crease" title="Time at the crease: only you see this">
      {Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}
    </span>
  );
}

export interface EntryProps {
  unit: string;
  /** Who plays, for the words: a team are in, a solo player is. */
  units: AdminView['units'];
  list: KeyList;
  powerplay: boolean;
  /** Whether DRS may be ticked; null where DRS isn't used (the Super Ball). */
  drsAllowed: boolean | null;
  press: Press;
  /** Fixing a lock-in: the call as it stands, and how to back out. */
  fix?: { text: string; rank: number | null; drs: boolean; cancel: () => void; /** The over is closed and on review: a correction, not a Fix. */ closed?: boolean };
  /** Which commands the server allows now. */
  allowed: readonly CommandType[];
  /** The last key row clicked or tapped; a new one fills the entry, one from before it opened doesn't. */
  tapped?: { rank: number; n: number } | null;
  /** Server time the unit's turn began, for the crease count; none for a fix. */
  since?: number | null;
  /** Rows other teams hold this over, with the holder (T22). */
  held?: ReadonlyMap<number, string>;
}

export function AnswerEntry({ unit, units, list, powerplay, drsAllowed, press, fix, allowed, tapped = null, since = null, held }: EntryProps) {
  const [text, setText] = useState(fix?.text ?? '');
  /** The picked suggestion; while set, the list is folded away. */
  const [chosen, setChosen] = useState<Suggestion | null>(fix ? forRank(list, fix.rank) : null);
  /** A suggestion moved to with the arrow keys; null leaves it to the rules below. */
  const [highlight, setHighlight] = useState<number | null>(null);
  const [drs, setDrs] = useState(fix?.drs ?? false);
  const [armed, setArmed] = useState(false);
  const [over, setOver] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  const seenTap = useRef(tapped?.n);
  /** Ties the suggestion list to the box, for screen readers. */
  const listId = useId();
  const optionId = (s: Suggestion) => `${listId}-${s.kind === 'wide' ? 'wide' : s.rank}`;

  /** Ready for typing, but never on a touch screen, where it would bring the keyboard up (T20). */
  const ready = () => {
    if (!TOUCH) box.current?.focus();
  };
  useEffect(ready, []);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), ARM_MS);
    return () => clearTimeout(t);
  }, [armed]);

  const q = fold(text);
  const found = chosen ? [] : suggest(text, list).filter((s) => s.kind === 'wide' || !held?.has(s.rank));
  // The answer these words begin, if any; one that is only close is offered, never picked for the host.
  const begun = found.findIndex((s) => s.kind !== 'wide' && [...list.ranks, ...list.nearMisses].some((e) => e.rank === s.rank && completes(text, e)));
  const asSaid = q.length >= PICK_FROM && begun < 0;
  const options = asSaid && !chosen ? [WIDE_OPTION, ...found.filter((s) => s.kind !== 'wide')] : found;
  // Typed in full, another team's answer: refused, with nothing picked in its place (T22).
  const row = chosen ? null : rowOf({ text, rank: null }, list);
  const holder = row === null ? undefined : held?.get(row);
  const exact = [...list.ranks, ...list.nearMisses].some((e) => [e.answer, ...e.aliases].some((name) => fold(name) === q));
  // Nothing is chosen by itself from an empty box or one letter, unless it matches exactly.
  const at = highlight ?? (q.length >= PICK_FROM || (q !== '' && exact) ? Math.max(0, begun) : null);
  const selected = chosen ?? (at === null || holder ? null : options[Math.min(at, options.length - 1)]!);
  /** Left as said, with an answer close by: the note asks, in case it was only misspelt. */
  const close = asSaid && highlight === null && !holder ? options[1] : undefined;
  const command: CommandType = fix?.closed ? 'correctCall' : fix ? 'fixLock' : 'lockAnswer';
  const canLock = selected !== null && text.trim() !== '' && allowed.includes(command);
  const out = signed(runsFor({ result: { kind: 'timedOut' }, drs: false }, { powerplay }));

  const type = (value: string) => {
    setText(value);
    setChosen(null);
    setHighlight(null);
  };
  const pick = (s: Suggestion) => {
    setChosen(s);
    setHighlight(null);
    if (s.kind !== 'wide') setText(s.answer);
    ready();
  };
  /** A row from the key, dragged or tapped: its answer and rank. */
  const fillRank = (rank: number) => {
    const s = forRank(list, rank);
    if (s.kind === 'wide' || held?.has(rank)) return;
    setText(s.answer);
    setChosen(s);
    setHighlight(null);
    ready();
  };
  useEffect(() => {
    if (!tapped || tapped.n === seenTap.current) return;
    seenTap.current = tapped.n;
    fillRank(tapped.rank);
  }, [tapped?.n]);

  const lock = () => {
    if (!canLock || !selected) return;
    const rank = rankOf(selected);
    const words = selected.kind === 'wide' ? text.trim() : selected.answer;
    const withDrs = drsAllowed === null ? false : drs;
    // A fix that changes nothing just closes: the call stands as it was.
    if (fix && words === fix.text && rank === fix.rank && withDrs === fix.drs) return fix.cancel();
    press({ type: command, unit, text: words, rank, drs: withDrs });
  };
  const clear = () => {
    type('');
    ready();
  };

  return (
    <form
      class={`entry ${fix ? 'fix' : ''} ${over ? 'drop-over' : ''}`}
      aria-label={fix ? `Fix ${unit}'s answer` : `Answer for ${unit}`}
      onSubmit={(e) => {
        e.preventDefault();
        lock();
      }}
      onDragOver={(e) => {
        if (!e.dataTransfer?.types.includes(RANK_TYPE)) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        const rank = Number(e.dataTransfer?.getData(RANK_TYPE));
        setOver(false);
        if (!rank) return;
        e.preventDefault();
        fillRank(rank);
      }}
    >
      <div class="entry-head">
        <span class="who-in">{fix ? `Fix ${unit}'s answer` : `${unit} ${verb('are', unit, units)} in`}</span>
        {!fix && since !== null ? <Crease since={since} /> : null}
      </div>
      <input
        ref={box}
        class="answer"
        type="text"
        role="combobox"
        aria-label="Answer"
        aria-autocomplete="list"
        aria-controls={listId}
        aria-expanded={options.length > 0}
        aria-activedescendant={options.length > 0 && selected ? optionId(selected) : undefined}
        placeholder={PLACEHOLDER}
        autocomplete="off"
        spellcheck={false}
        enterkeyhint="go"
        value={text}
        onInput={(e) => type(e.currentTarget.value)}
        onKeyDown={(e) => {
          if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && options.length) {
            e.preventDefault();
            const from = at ?? -1;
            setHighlight(Math.max(0, Math.min(options.length - 1, from + (e.key === 'ArrowDown' ? 1 : -1))));
          } else if (e.key === 'Escape' && fix) {
            fix.cancel();
          }
        }}
      />
      <ul id={listId} class="suggestions" role="listbox" aria-label="Suggestions">
        {options.map((s) => (
          <li
            key={s.kind === 'wide' ? 'wide' : s.rank}
            id={optionId(s)}
            role="option"
            aria-selected={selected !== null && same(s, selected)}
            class={s.wide ? 'wide' : ''}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => pick(s)}
          >
            {s.kind === 'wide' ? (
              s.label
            ) : (
              <>
                <span class="rk">{s.rank}</span>
                <span>{s.answer}</span>
                {s.kind === 'nearMiss' ? <span class="tag">Wide</span> : null}
              </>
            )}
          </li>
        ))}
      </ul>
      <div class="entry-foot">
        {drsAllowed === true ? (
          <label class={`switch drs-call ${drs ? 'on' : ''}`} title="Any negative on this answer becomes 0">
            <input type="checkbox" checked={drs} onChange={(e) => setDrs(e.currentTarget.checked)} />
            {drs ? 'DRS called' : `Ask ${unit}: DRS?`}
          </label>
        ) : drsAllowed === false ? (
          <span class="drs-used" title={`${unit} ${verb('have', unit, units)} used their DRS`}>
            DRS used
          </span>
        ) : null}
        <span class="will-score" title="Only you see this">
          {holder ? `${holder} ${verb('have', holder, units)} that answer` : text.trim() && selected ? worth(selected, drsAllowed === true && drs, powerplay) : ''}
          {close && close.kind !== 'wide' ? <span class="ws-where"> · or did they mean {close.answer}?</span> : null}
        </span>
      </div>
      <div class="entry-actions">
        <button type="submit" class="primary" disabled={!canLock} title="Enter">
          {fix ? 'Save fix' : 'Lock'}
        </button>
        {fix ? (
          <span class="arm">
            <button type="button" class="secondary" onClick={clear}>
              Clear
            </button>
            <button type="button" class="secondary" onClick={fix.cancel}>
              Cancel
            </button>
          </span>
        ) : allowed.includes('timeOut') ? (
          armed ? (
            <span class="arm">
              <button type="button" class="secondary danger armed" onClick={() => press({ type: 'timeOut', unit })}>
                Confirm Timed out ({out})
              </button>
              <button type="button" class="link" onClick={() => setArmed(false)}>
                Keep
              </button>
            </span>
          ) : (
            <button type="button" class="secondary danger" onClick={() => setArmed(true)} title="Silence, or they dropped off">
              Timed out
            </button>
          )
        ) : null}
      </div>
    </form>
  );
}
