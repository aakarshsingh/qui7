/**
 * What admin or a team puts over an over for a moment: the DRS call, full
 * screen, as it is made (first-game feedback 6), and the Scrabble letters in
 * two groups, rare and common, on admin's press only (first-game feedback 4).
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { DRS_MOMENT_MS } from '../../shared/motion';
import type { CallView } from '../../shared/views';
import { COMMON_LETTERS, RARE_LETTERS } from '../../shared/vocab';
import { Fit } from '../../ui/Scorecard';
import { crowd } from '../sound';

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
  <div class="letter-group">
    <span class="letters-k">{name}</span>
    <div class="letter-tiles">
      {[...letters].map((l) => (
        <span key={l} class="letter">
          {l}
        </span>
      ))}
    </div>
  </div>
);

export function Letters() {
  return (
    <div class="letters" role="note" aria-label="Scrabble letters">
      <Group name="Rare: high scorers" letters={RARE_LETTERS} />
      <Group name="Common: low scorers" letters={COMMON_LETTERS} />
    </div>
  );
}
