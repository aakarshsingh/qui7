/**
 * The sample over on /rules, to play alone before the night: pick a country,
 * call DRS or don't, and the list turns over a row at a time to show what that
 * answer is worth. The same list and scoring as the game's (shared/sample.ts,
 * shared/scoring.ts), laid out for a phone as well as a laptop.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { shuffle } from '../shared/game/order';
import { runsText } from '../shared/runs';
import { SAMPLE_LIST, SAMPLE_QUESTION } from '../shared/sample';
import { runsFor } from '../shared/scoring';
import { THALA_RANK, XI } from '../shared/vocab';
import type { ListEntry } from '../shared/schema';
import { JerseyIcon } from './icons';
import { prefersReducedMotion } from './morph';

const ROW_MS = 350;
const CSS = `
.sg { display: grid; gap: 14px; }
.sg-q { margin: 0; font: 500 var(--t-theme)/1.25 var(--text-font); }
.sg-q b { margin-right: .3em; font: 400 1.04em/1 var(--board-font); color: var(--g-yellow); }
.sg-small { margin: -8px 0 0; font: italic var(--t-label)/1.4 var(--text-font); color: var(--g-dim); }
.sg-picks { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px; }
.sg button { min-height: 44px; padding: 6px 12px; font: 400 var(--t-call)/1.15 var(--board-font); letter-spacing: .02em; color: var(--g-white); background: var(--g-claret); border: 2px solid transparent; cursor: pointer; }
.sg button:hover, .sg button:focus-visible { border-color: var(--g-yellow); outline: 0; }
.sg-drs { display: inline-flex; align-items: center; gap: 12px; min-height: 44px; font: 400 var(--t-call)/1.3 var(--text-font); cursor: pointer; }
.sg-drs input { width: 20px; height: 20px; margin: 0; accent-color: var(--g-yellow); }
.sg-list { display: grid; gap: 4px; margin: 0; padding: 0; list-style: none; font: 400 var(--t-call)/1 var(--board-font); letter-spacing: .02em; }
.sg-row { display: grid; grid-template-columns: 30px minmax(0, 1fr) 44px; align-items: center; gap: 8px; }
.sg-row > span:first-child { color: var(--g-yellow); }
.sg-bar { display: flex; justify-content: space-between; gap: 10px; min-height: 30px; align-items: center; padding: 0 10px; background: var(--g-back); }
.sg-row.turned .sg-bar { background: var(--g-claret); }
.sg-row.mine .sg-bar { background: var(--g-lamp); color: var(--g-ink); }
.sg-row.mine.turned .sg-bar { background: var(--g-yellow); color: var(--g-ink); }
.sg-row.mine.turned.tail .sg-bar { background: var(--g-tail-hit); color: var(--g-tail-ink); }
.sg-row.tail > span { color: var(--g-minus); }
.sg-row .sg-bar span + span { opacity: .8; font-size: .85em; }
.sg-end { display: grid; gap: 10px; align-content: start; }
.sg-said { display: flex; align-items: center; gap: 14px; min-height: 64px; font: 400 var(--t-name)/1.3 var(--text-font); }
.sg-said b { flex: none; font: 400 var(--t-tin)/1 var(--board-font); color: var(--g-yellow); }
.sg-said b.minus { color: var(--g-minus); }
.sg-said .jersey { flex: none; width: 48px; height: 48px; }
/* a phone: smaller words, and the verdict above the list, where the eye is */
@media (max-width: 760px) { .sg-q { font-size: 26px; } .sg-drs, .sg-said { font-size: 18px; } .sg-end { order: -1; } .sg-said b { font-size: 44px; } .sg-said .jersey { width: 36px; height: 36px; } }
@media (min-width: 761px) { .sg-played { grid-template-columns: 1fr 1fr; gap: 32px; } .sg-played > .sg-q, .sg-played > .sg-small { grid-column: 1 / -1; } }
`;

/** What the answer came to, in a sentence. */
function verdict(pick: ListEntry, drs: boolean): { runs: number; text: string } {
  const result = pick.rank <= XI ? ({ kind: 'rank', rank: pick.rank as 1 } as const) : ({ kind: 'wide' } as const);
  const runs = runsFor({ result, drs });
  const cost = runsFor({ result, drs: false });
  const where = pick.rank > XI ? `${pick.answer} is number ${pick.rank}, just off the list: a Wide` : `${pick.answer} is number ${pick.rank}`;
  if (pick.rank === THALA_RANK) return { runs, text: `${where}. A Thala: as good as it gets!` };
  if (cost > 0) return { runs, text: pick.rank === 1 ? `${where}. Safe, but the top of the list pays the least.` : `${where}. Deeper pays more, up to row ${THALA_RANK}.` };
  if (drs) return { runs, text: `${where}. It would have cost ${runsText(cost)}, but DRS made it 0.` };
  return { runs, text: `${where}${pick.rank > XI ? '.' : ', in the tail. Too deep costs you.'}` };
}

export function SampleGame() {
  const options = useRef<ListEntry[] | null>(null);
  options.current ??= shuffle(SAMPLE_LIST, Math.random);
  const [drs, setDrs] = useState(false);
  const [pick, setPick] = useState<ListEntry | null>(null);
  const [turned, setTurned] = useState(0);
  const again = useRef<HTMLButtonElement>(null);
  const done = turned >= XI;

  useEffect(() => {
    if (!pick || done) return;
    if (prefersReducedMotion()) return setTurned(XI);
    const t = setTimeout(() => setTurned(turned + 1), turned + 1 === pick.rank ? ROW_MS * 3 : ROW_MS);
    return () => clearTimeout(t);
  }, [pick, turned]);
  useEffect(() => {
    if (pick && done) again.current?.focus();
  }, [done]);

  const question = (
    <>
      <p class="sg-q">
        <b>Pick the XI</b> {SAMPLE_QUESTION.text}
      </p>
      <p class="sg-small">{SAMPLE_QUESTION.smallPrint}</p>
    </>
  );
  if (!pick) {
    return (
      <div class="sg">
        <style>{CSS}</style>
        {question}
        <label class="sg-drs">
          <input type="checkbox" checked={drs} onChange={(e) => setDrs(e.currentTarget.checked)} />
          <span>Call DRS: if this answer would cost you, it costs nothing</span>
        </label>
        <div class="sg-picks" role="group" aria-label="Your answer">
          {options.current.map((o) => (
            <button type="button" key={o.answer} onClick={() => (setPick(o), setTurned(0))}>
              {o.answer}
            </button>
          ))}
        </div>
      </div>
    );
  }
  const { runs, text } = verdict(pick, drs);
  return (
    <div class="sg sg-played">
      <style>{CSS}</style>
      {question}
      <ol class="sg-list" aria-label="The XI">
        {SAMPLE_LIST.slice(0, XI).map((r) => {
          const shown = r.rank <= turned;
          const pays = runsFor({ result: { kind: 'rank', rank: r.rank as 1 }, drs: false });
          return (
            <li key={r.rank} class={`sg-row ${shown ? 'turned' : ''} ${r.rank === pick.rank ? 'mine' : ''} ${pays < 0 ? 'tail' : ''}`}>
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
              <b class={runs < 0 ? 'minus' : ''}>{runsText(runs)}</b>
              {pick.rank === THALA_RANK ? <JerseyIcon title="Thala" class="jersey" /> : null}
              <span>{text}</span>
            </>
          ) : (
            <span>
              You said {pick.answer}
              {drs ? ', with DRS' : ''}…
            </span>
          )}
        </div>
        {done ? (
          <button type="button" ref={again} onClick={() => (setPick(null), setDrs(false), setTurned(0))}>
            Try another answer
          </button>
        ) : null}
      </div>
    </div>
  );
}
