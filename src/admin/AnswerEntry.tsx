/**
 * The answer entry for the unit in, or for fixing a lock-in. Type the team's
 * words and pick from the suggestions (ranks 1–11 and near misses, by answer
 * or alias), or drag a row from the key (on a phone, tap it). DRS is ticked
 * in the same entry, and a private note says what the call will score. Enter
 * (the phone keyboard's Go) locks it; nothing reaches the game before then. Timed out (−2) needs a second press, so it
 * can't be hit by accident.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { CommandType } from '../shared/game/commands';
import { resultOf } from '../shared/game/reducer';
import { suggest, WIDE_OPTION, type Suggestion } from '../shared/match';
import { runsFor } from '../shared/scoring';
import { THALA_RANK, TOP_ORDER, XI } from '../shared/vocab';
import { RANK_TYPE, signed, type KeyList } from './AnswerKey';
import type { Press } from './ControlBar';

/** An armed Timed out stands down after this long. */
const ARM_MS = 4_000;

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

/** The private note: where the call lands and what it scores. */
function worth(s: Suggestion, drs: boolean, powerplay: boolean): string {
  const runs = runsFor({ result: resultOf(rankOf(s)), drs }, { powerplay });
  const raw = runsFor({ result: resultOf(rankOf(s)), drs: false }, { powerplay });
  const saved = drs && raw < 0 ? `${signed(raw)}, DRS makes it ${signed(runs)}` : signed(runs);
  if (s.kind === 'wide') return `A Wide: ${saved}`;
  if (s.kind === 'nearMiss') return `Near miss (${s.rank}), a Wide: ${saved}`;
  if (s.rank === THALA_RANK) return `Rank ${s.rank}, a Thala: ${saved}`;
  if (s.rank > TOP_ORDER) return `Rank ${s.rank}, the tail: ${saved}`;
  return `Rank ${s.rank}: ${saved}`;
}

export interface EntryProps {
  unit: string;
  list: KeyList;
  powerplay: boolean;
  /** Whether DRS may be ticked; null where DRS isn't used (the Super Ball). */
  drsAllowed: boolean | null;
  press: Press;
  /** Fixing a lock-in: the call as it stands, and how to back out. */
  fix?: { text: string; rank: number | null; drs: boolean; cancel: () => void };
  /** Which commands the server allows now. */
  allowed: readonly CommandType[];
  /** The last key row tapped; a new tap fills the entry, one from before it opened doesn't. */
  tapped?: { rank: number; n: number } | null;
}

export function AnswerEntry({ unit, list, powerplay, drsAllowed, press, fix, allowed, tapped = null }: EntryProps) {
  const [text, setText] = useState(fix?.text ?? '');
  const [chosen, setChosen] = useState<Suggestion | null>(fix ? forRank(list, fix.rank) : null);
  const [highlight, setHighlight] = useState(0);
  const [drs, setDrs] = useState(fix?.drs ?? false);
  const [armed, setArmed] = useState(false);
  const [over, setOver] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  const seenTap = useRef(tapped?.n);

  useEffect(() => box.current?.focus(), []);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), ARM_MS);
    return () => clearTimeout(t);
  }, [armed]);

  const found = suggest(text, list);
  const options = chosen && !found.some((s) => same(s, chosen)) ? [chosen, ...found] : found;
  const selected = chosen ?? options[Math.min(highlight, options.length - 1)]!;
  const command: CommandType = fix ? 'fixLock' : 'lockAnswer';
  const canLock = text.trim() !== '' && allowed.includes(command);
  const out = signed(runsFor({ result: { kind: 'timedOut' }, drs: false }, { powerplay }));

  const type = (value: string) => {
    setText(value);
    setChosen(null);
    setHighlight(0);
  };
  const pick = (s: Suggestion) => {
    setChosen(s);
    if (s.kind !== 'wide') setText(s.answer);
    box.current?.focus();
  };
  /** A row from the key, dragged or tapped: its answer and rank. */
  const fillRank = (rank: number) => {
    const s = forRank(list, rank);
    if (s.kind === 'wide') return;
    setText(s.answer);
    setChosen(s);
    box.current?.focus();
  };
  useEffect(() => {
    if (!tapped || tapped.n === seenTap.current) return;
    seenTap.current = tapped.n;
    fillRank(tapped.rank);
  }, [tapped?.n]);

  const lock = () => {
    if (!canLock) return;
    const rank = rankOf(selected);
    const words = selected.kind === 'wide' ? text.trim() : selected.answer;
    press({ type: command, unit, text: words, rank, drs: drsAllowed === null ? false : drs });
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
      <span class="who-in">{fix ? `Fix ${unit}'s answer` : `${unit} are in`}</span>
      <input
        ref={box}
        class="answer"
        type="text"
        aria-label="Answer"
        placeholder="Type what they said, or drag from the key"
        autocomplete="off"
        spellcheck={false}
        enterkeyhint="go"
        value={text}
        onInput={(e) => type(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            const at = options.findIndex((s) => same(s, selected));
            const to = Math.max(0, Math.min(options.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)));
            setChosen(options[to]!);
          } else if (e.key === 'Escape' && fix) {
            fix.cancel();
          }
        }}
      />
      <ul class="suggestions" role="listbox" aria-label="Suggestions">
        {options.map((s) => (
          <li
            key={s.kind === 'wide' ? 'wide' : s.rank}
            role="option"
            aria-selected={same(s, selected)}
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
        {drsAllowed !== null ? (
          <label class="switch" title={drsAllowed ? 'Any negative on this answer becomes 0' : `${unit} have used their DRS`}>
            <input type="checkbox" checked={drs} disabled={!drsAllowed} onChange={(e) => setDrs(e.currentTarget.checked)} />
            DRS
          </label>
        ) : null}
        <span class="will-score" title="Only you see this">
          {text.trim() ? worth(selected, drsAllowed !== null && drs, powerplay) : ''}
        </span>
      </div>
      <div class="entry-actions">
        <button type="submit" class="primary" disabled={!canLock} title="Enter">
          {fix ? 'Save fix' : 'Lock'}
        </button>
        {fix ? (
          <button type="button" class="secondary" onClick={fix.cancel}>
            Cancel
          </button>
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
