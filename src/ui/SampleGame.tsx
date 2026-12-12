/**
 * The sample over on /rules, to play alone before the night: type a country,
 * call DRS or don't, and the list turns over a row at a time to show what that
 * answer is worth. The box offers every country as you type, so it gives
 * nothing away. The same list and scoring as the game's (shared/sample.ts,
 * shared/scoring.ts), laid out for a phone as well as a laptop.
 */
import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { findCountries } from '../shared/countries';
import { runsText } from '../shared/runs';
import { SAMPLE_LIST, SAMPLE_QUESTION } from '../shared/sample';
import { runsFor } from '../shared/scoring';
import { THALA_RANK, XI } from '../shared/vocab';
import { JerseyIcon } from './icons';
import { prefersReducedMotion } from './morph';

const ROW_MS = 350;
const CSS = `
.sg { display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; align-content: start; }
.sg-q { margin: 0; font: 500 var(--t-theme)/1.25 var(--text-font); }
.sg-q b { margin-right: .3em; font: 400 1.04em/1 var(--board-font); color: var(--g-yellow); }
.sg-small { margin: -8px 0 0; font: italic 18px/1.4 var(--text-font); color: var(--g-dim); }
.sg-ask { display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; max-width: 620px; }
.sg-box { position: relative; display: flex; gap: 10px; }
.sg-box input { flex: 1; min-width: 0; min-height: 52px; box-sizing: border-box; padding: 8px 14px; font: 500 var(--t-row)/1.2 var(--text-font); color: var(--g-white); background: var(--g-done); border: 2px solid var(--g-dim); }
.sg-box input::placeholder { color: var(--g-done-ink); opacity: 1; }
.sg-box input:focus { border-color: var(--g-yellow); outline: 0; }
.sg-list-box { position: absolute; z-index: 3; top: calc(100% + 4px); left: 0; right: 0; margin: 0; padding: 0; list-style: none; background: var(--g-back); box-shadow: 0 0 0 2px var(--g-dim); }
.sg-list-box li { display: flex; align-items: center; min-height: 44px; padding: 0 14px; font: 400 var(--t-call)/1.2 var(--board-font); letter-spacing: .02em; cursor: pointer; }
.sg-list-box li[aria-selected=true] { background: var(--g-claret); }
.sg button { min-height: 44px; padding: 6px 20px; font: 400 var(--t-call)/1.15 var(--board-font); letter-spacing: .02em; color: var(--g-white); background: var(--g-claret); border: 2px solid var(--g-white); cursor: pointer; }
.sg button:hover, .sg button:focus-visible { border-color: var(--g-yellow); outline: 0; }
.sg-drs { display: inline-flex; align-items: center; gap: 12px; min-height: 44px; font: 400 var(--t-call)/1.3 var(--text-font); cursor: pointer; }
.sg-drs input { width: 20px; height: 20px; margin: 0; accent-color: var(--g-yellow); }
.sg-hint { min-height: 1.4em; margin: 0; font: 400 18px/1.4 var(--text-font); color: var(--g-dim); }
.sg-list { display: grid; gap: 4px; align-content: start; margin: 0; padding: 0; list-style: none; font: 400 var(--t-call)/1 var(--board-font); letter-spacing: .02em; }
.sg-row { display: grid; grid-template-columns: 30px minmax(0, 1fr) 44px; align-items: center; gap: 8px; }
.sg-row > span:first-child { color: var(--g-yellow); }
.sg-bar { display: flex; justify-content: space-between; gap: 10px; min-height: 30px; align-items: center; padding: 0 10px; background: var(--g-back); }
.sg-row.turned .sg-bar { background: var(--g-claret); }
.sg-row.mine .sg-bar { background: var(--g-lamp); color: var(--g-ink); }
.sg-row.mine.turned .sg-bar { background: var(--g-yellow); color: var(--g-ink); }
.sg-row.mine.turned.tail .sg-bar { background: var(--g-tail-hit); color: var(--g-tail-ink); }
.sg-row.tail > span { color: var(--g-minus); }
.sg-row .sg-bar span + span { font-size: 18px; }
.sg-end { display: grid; gap: 14px; align-content: start; justify-items: start; }
.sg-said { display: flex; align-items: center; gap: 14px; min-height: 64px; font: 400 var(--t-name)/1.3 var(--text-font); }
.sg-said b { flex: none; font: 400 var(--t-tin)/1 var(--board-font); color: var(--g-yellow); }
.sg-said b.minus { color: var(--g-minus); }
.sg-said .jersey { flex: none; width: 48px; height: 48px; margin: 0; }
/* a phone: smaller words, and the verdict above the list, where the eye is */
@media (max-width: 760px) { .sg-q { font-size: var(--t-name); } .sg-drs, .sg-said { font-size: var(--t-call); } .sg-end { order: -1; } .sg-said b { font-size: var(--t-over); } .sg-said .jersey { width: 36px; height: 36px; } }
@media (min-width: 761px) { .sg-played { grid-template-columns: 1fr 1fr; column-gap: 32px; } .sg-played > .sg-q, .sg-played > .sg-small { grid-column: 1 / -1; } }
`;

/** Where an answer is on the list; null if it is nowhere near it. */
const rankOf = (country: string): number | null => SAMPLE_LIST.find((r) => r.answer === country)?.rank ?? null;

/** What the answer came to, in a sentence. */
function verdict(country: string, drs: boolean): { runs: number; text: string } {
  const rank = rankOf(country);
  const result = rank !== null && rank <= XI ? ({ kind: 'rank', rank: rank as 1 } as const) : ({ kind: 'wide' } as const);
  const runs = runsFor({ result, drs });
  const cost = runsFor({ result, drs: false });
  const where =
    rank === null
      ? `${country} isn’t among the top ${SAMPLE_LIST.length}: a Wide`
      : rank > XI
        ? `${country} is number ${rank}, just off the list: a Wide`
        : `${country} is number ${rank}`;
  if (rank === THALA_RANK) return { runs, text: `${where}. A Thala: as good as it gets!` };
  if (cost > 0) return { runs, text: rank === 1 ? `${where}. Safe, but the top of the list pays the least.` : `${where}. Deeper pays more, up to row ${THALA_RANK}.` };
  if (drs) return { runs, text: `${where}. It would have cost ${runsText(cost)}, but DRS made it 0.` };
  return { runs, text: `${where}${result.kind === 'wide' ? '.' : ', in the tail. Too deep costs you.'}` };
}

/** The box and its matches: arrow keys and Enter, or a tap. */
function Ask({ onLock }: { onLock: (country: string, drs: boolean) => void }) {
  const [text, setText] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const [at, setAt] = useState(0);
  const [drs, setDrs] = useState(false);
  const [hint, setHint] = useState('');
  const box = useRef<HTMLInputElement>(null);
  const listId = useId();
  const found = chosen ? [] : findCountries(text);

  const pick = (country: string) => {
    setChosen(country);
    setText(country);
    setHint('');
    box.current?.focus();
  };
  const lock = () => {
    const country = chosen ?? found[at];
    if (country) return onLock(country, drs);
    setHint(text.trim() ? 'No country by that name. Try another spelling.' : 'Type a country first.');
    box.current?.focus();
  };
  return (
    <form
      class="sg-ask"
      onSubmit={(e) => {
        e.preventDefault();
        lock();
      }}
    >
      <div class="sg-box">
        <input
          ref={box}
          type="text"
          role="combobox"
          aria-label="Your answer"
          aria-autocomplete="list"
          aria-controls={listId}
          aria-expanded={found.length > 0}
          aria-activedescendant={found.length > 0 ? `${listId}-${at}` : undefined}
          placeholder="Type a country"
          autocomplete="off"
          autocapitalize="words"
          spellcheck={false}
          enterkeyhint="go"
          value={text}
          onInput={(e) => {
            setText(e.currentTarget.value);
            setChosen(null);
            setAt(0);
            setHint('');
          }}
          onKeyDown={(e) => {
            if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && found.length > 0) {
              e.preventDefault();
              setAt((at + (e.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length);
            } else if (e.key === 'Escape') setText('');
          }}
        />
        <button type="submit">Lock</button>
        {found.length > 0 ? (
          <ul class="sg-list-box" id={listId} role="listbox" aria-label="Countries">
            {found.map((country, i) => (
              <li key={country} id={`${listId}-${i}`} role="option" aria-selected={i === at} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(country)}>
                {country}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <p class="sg-hint" aria-live="polite">
        {hint}
      </p>
      <label class="sg-drs">
        <input type="checkbox" checked={drs} onChange={(e) => setDrs(e.currentTarget.checked)} />
        <span>Call DRS: if this answer would cost you, it costs nothing</span>
      </label>
    </form>
  );
}

export function SampleGame() {
  const [locked, setLocked] = useState<{ country: string; drs: boolean } | null>(null);
  const [turned, setTurned] = useState(0);
  const again = useRef<HTMLButtonElement>(null);
  const done = turned >= XI;
  const mine = locked ? rankOf(locked.country) : null;

  useEffect(() => {
    if (!locked || done) return;
    if (prefersReducedMotion()) return setTurned(XI);
    const t = setTimeout(() => setTurned(turned + 1), turned + 1 === mine ? ROW_MS * 3 : ROW_MS);
    return () => clearTimeout(t);
  }, [locked, turned]);
  useEffect(() => {
    if (locked && done) again.current?.focus();
  }, [done]);

  const said = locked ? verdict(locked.country, locked.drs) : null;
  return (
    <div class={`sg ${locked ? 'sg-played' : ''}`}>
      <style>{CSS}</style>
      <p class="sg-q">
        <b>Pick the XI</b> {SAMPLE_QUESTION.text}
      </p>
      <p class="sg-small">{SAMPLE_QUESTION.smallPrint}</p>
      {!locked || !said ? (
        <Ask
          onLock={(country, drs) => {
            setTurned(0);
            setLocked({ country, drs });
          }}
        />
      ) : (
        <>
          <ol class="sg-list" aria-label="The XI">
            {SAMPLE_LIST.slice(0, XI).map((r) => {
              const shown = r.rank <= turned;
              const pays = runsFor({ result: { kind: 'rank', rank: r.rank as 1 }, drs: false });
              return (
                <li key={r.rank} class={`sg-row ${shown ? 'turned' : ''} ${r.rank === mine ? 'mine' : ''} ${pays < 0 ? 'tail' : ''}`}>
                  <span>{r.rank}</span>
                  <div class="sg-bar">
                    <span>{shown ? r.answer : ''}</span>
                    <span>{shown ? `${r.figure} ${r.unit}` : ''}</span>
                  </div>
                  <span>{runsText(pays)}</span>
                </li>
              );
            })}
          </ol>
          <div class="sg-end">
            <div class="sg-said" role="status">
              {done ? (
                <>
                  <b class={said.runs < 0 ? 'minus' : ''}>{runsText(said.runs)}</b>
                  {mine === THALA_RANK ? <JerseyIcon title="Thala" class="jersey" /> : null}
                  <span>{said.text}</span>
                </>
              ) : (
                <span>
                  You said {locked.country}
                  {locked.drs ? ', with DRS' : ''}…
                </span>
              )}
            </div>
            {done ? (
              <button type="button" ref={again} onClick={() => setLocked(null)}>
                Try another answer
              </button>
            ) : null}
          </div>
        </>
      )}
    </div>
  );
}
