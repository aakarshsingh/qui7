/**
 * What admin or a team puts over an over for a moment: the DRS call, full
 * screen, as it is made (first-game feedback 6), and the pop-ups, on admin's
 * press only (first-game feedback 4): the Scrabble letters in two groups, what
 * each row pays, the alphabet with its numbers, or the host's own line.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { DRS_MOMENT_MS } from '../../shared/motion';
import { runsText } from '../../shared/runs';
import type { CallView, Popup } from '../../shared/views';
import { COMMON_LETTERS, POWERPLAY_FACTOR, RARE_LETTERS, RUNS_TAIL, RUNS_TOP, THALA_RANK, WIDE_RUNS } from '../../shared/vocab';
import { JerseyIcon } from '../../ui/icons';
import { Fit } from '../../ui/Scorecard';
import { crowd } from '../sound';

const ALPHABET = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];

/** The team whose DRS call was just locked in view, for DRS_MOMENT_MS; a Fix makes no moment. */
export function useDrsMoment(calls: Record<string, CallView>, live: boolean): string | null {
  const known = useRef(new Set(Object.keys(calls)));
  const [unit, setUnit] = useState<string | null>(null);
  useEffect(() => {
    const fresh = Object.keys(calls).find((u) => !known.current.has(u) && calls[u]!.drs);
    known.current = new Set(Object.keys(calls));
    if (live && fresh) {
      setUnit(fresh);
      crowd('gasp');
    }
  }, [calls, live]);
  useEffect(() => {
    if (!unit) return;
    const t = setTimeout(() => setUnit(null), DRS_MOMENT_MS);
    return () => clearTimeout(t);
  }, [unit]);
  return unit;
}

export function DrsMoment({ unit }: { unit: string }) {
  return (
    <div class="drs-moment" role="status" style={{ '--dur': `${DRS_MOMENT_MS}ms` }}>
      <span class="drs-big">DRS</span>
      <Fit class="drs-who">{unit}</Fit>
      <span class="drs-what">A minus on this answer becomes 0</span>
    </div>
  );
}

const Group = ({ name, letters }: { name: string; letters: string }) => (
  <div class="popup-group">
    <span class="popup-k">{name}</span>
    <div class="popup-tiles">
      {[...letters].map((l) => (
        <span key={l} class="letter">
          {l}
        </span>
      ))}
    </div>
  </div>
);

/** One rung of the ladder: the row, and what it pays this over. */
const Rung = ({ row, pays }: { row: string; pays: number }) => (
  <span class={`rung ${pays < 0 ? 'down' : ''}`}>
    <small>
      {row}
      {row === String(THALA_RANK) ? <JerseyIcon title="Thala" /> : null}
    </small>
    {runsText(pays)}
  </span>
);

/** The pop-up admin has put up. */
export function PopupCard({ popup, powerplay }: { popup: Popup; powerplay: boolean }) {
  const by = powerplay ? POWERPLAY_FACTOR : 1;
  return (
    <div class={`popup ${popup.kind}`} role="note">
      {popup.kind === 'letters' ? (
        <>
          <Group name="Rare: high scorers" letters={RARE_LETTERS} />
          <Group name="Common: low scorers" letters={COMMON_LETTERS} />
        </>
      ) : popup.kind === 'ladder' ? (
        <div class="popup-group">
          <span class="popup-k">What each row pays{powerplay ? ', doubled' : ''}</span>
          <div class="popup-tiles">
            {[...RUNS_TOP, ...RUNS_TAIL].map((pays, i) => (
              <Rung key={i} row={String(i + 1)} pays={pays * by} />
            ))}
            <Rung row="Wide" pays={WIDE_RUNS * by} />
          </div>
        </div>
      ) : popup.kind === 'alphabet' ? (
        <div class="popup-group">
          <span class="popup-k">A to Z</span>
          <div class="popup-tiles">
            {ALPHABET.map((l, i) => (
              <span key={l} class="letter">
                {l}
                <small>{i + 1}</small>
              </span>
            ))}
          </div>
        </div>
      ) : (
        <p class="popup-note">{popup.text}</p>
      )}
    </div>
  );
}
