/**
 * Setting up a Test: choose the question set, pick 1 to 5 entries from the
 * roster (warning about any player who has already played that set), and
 * the series switch, off unless the host turns it on and names the series.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { alreadyPlayed, type AdminView, type StoreView } from '../../shared/views';
import { MAX_UNITS, MIN_UNITS } from '../../shared/vocab';
import type { Press } from '../ControlBar';

function QuestionSets({ view, store, press }: { view: AdminView; store: StoreView; press: Press }) {
  return (
    <div class="group" role="radiogroup" aria-label="Question set">
      <h3>Question set</h3>
      {store.sets.length === 0 ? <span class="sub">No question sets found in data/tests/.</span> : null}
      {store.sets.map((set) => (
        <label class="choice" key={set.id}>
          <input
            type="radio"
            name="set"
            checked={view.setId === set.id}
            disabled={!set.ok}
            onChange={() => press({ type: 'loadSet', setId: set.id })}
          />
          <span class="nm">{set.id}</span>
          {set.sample ? <span class="tag">sample</span> : null}
          <span class={`meta ${set.ok ? '' : 'bad'}`}>{set.ok ? set.notes[0] : `Not valid: ${set.notes.slice(0, 2).join('; ')}`}</span>
        </label>
      ))}
    </div>
  );
}

function Entries({ view, store, press }: { view: AdminView; store: StoreView; press: Press }) {
  const { roster } = store;
  const picked = view.units.map((u) => u.entry);
  const [chosen, setChosen] = useState<string[]>(picked);
  // Follow the server when its pick changes (another press, or a reload).
  useEffect(() => setChosen(view.units.map((u) => u.entry)), [picked.join()]);

  const names = new Map(roster.players.map((p) => [p.id, p.name]));
  /** A solo player under their own name: the name says it all. */
  const ownName = (e: (typeof roster.entries)[number]) => e.members.length === 1 && (names.get(e.members[0]!) ?? '').toUpperCase() === e.name;
  const entries = roster.entries.filter((e) => chosen.includes(e.id));
  const full = chosen.length >= MAX_UNITS;
  const players = entries.flatMap((e) => e.members.map((m) => names.get(m) ?? m));
  const repeats = view.setId ? alreadyPlayed(store.played, view.setId, players) : [];
  const same = entries.length === picked.length && entries.every((e) => picked.includes(e.id));

  const toggle = (id: string, on: boolean) => setChosen(on ? [...chosen, id] : chosen.filter((c) => c !== id));
  const use = () =>
    press({
      type: 'pickUnits',
      units: entries.map((e) => ({ entry: e.id, name: e.name, kind: e.kind, players: e.members.map((m) => names.get(m) ?? m) })),
    });

  return (
    <div class="group">
      <h3>Who plays</h3>
      {roster.entries.length === 0 ? <span class="sub">Add teams or solo players to the roster first.</span> : null}
      {roster.entries.map((e) => {
        const on = chosen.includes(e.id);
        return (
          <label class="choice" key={e.id}>
            <input type="checkbox" checked={on} disabled={!on && full} onChange={(ev) => toggle(e.id, ev.currentTarget.checked)} />
            <span class="nm">{e.name}</span>
            <span class="meta">{ownName(e) ? 'solo' : e.members.map((m) => names.get(m) ?? m).join(', ')}</span>
          </label>
        );
      })}
      <span class="cap-note">
        {chosen.length} picked · at most {MAX_UNITS} in a Test (4 is the sweet spot)
      </span>
      {repeats.length > 0 ? (
        <div class="repeat" role="alert">
          <strong>Already played this question set:</strong>{' '}
          {repeats.map((r) => `${r.player} (${r.date})`).join(', ')}
        </div>
      ) : null}
      <div class="row">
        <button class="secondary" onClick={use} disabled={entries.length < MIN_UNITS || same}>
          Use these {entries.length}
        </button>
        {picked.length > 0 ? <span class="sub">In this Test: {view.units.map((u) => u.name).join(', ')}</span> : null}
      </div>
    </div>
  );
}

function SeriesSwitch({ view, store, press }: { view: AdminView; store: StoreView; press: Press }) {
  const [wantOn, setWantOn] = useState(false);
  const [name, setName] = useState(view.series.name ?? '');
  const box = useRef<HTMLInputElement>(null);
  const on = view.series.on || wantOn;

  useEffect(() => {
    if (wantOn) box.current?.focus();
  }, [wantOn]);
  useEffect(() => {
    if (view.series.on) setWantOn(false);
  }, [view.series.on]);

  const save = () => {
    const n = name.trim();
    if (n && (!view.series.on || n !== view.series.name)) press({ type: 'setSeries', on: true, name: n });
  };
  const flip = (checked: boolean) => {
    if (!checked) {
      setWantOn(false);
      if (view.series.on) press({ type: 'setSeries', on: false, name: null });
    } else if (name.trim()) {
      save();
    } else {
      setWantOn(true);
    }
  };

  return (
    <div class="group series-box">
      <h3>Series</h3>
      <label class="switch">
        <input type="checkbox" checked={on} onChange={(e) => flip(e.currentTarget.checked)} />
        Count towards a series
      </label>
      {on ? (
        <div class="row">
          <input
            ref={box}
            type="text"
            aria-label="Series name"
            placeholder="Series name"
            list="series-names"
            value={name}
            onInput={(e) => setName(e.currentTarget.value)}
            onKeyDown={(e) => e.key === 'Enter' && save()}
            onBlur={save}
          />
          <datalist id="series-names">
            {store.seriesNames.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        </div>
      ) : (
        <span class="sub">Off: the Test stands alone.</span>
      )}
    </div>
  );
}

export function TestSetup({ view, store, press }: { view: AdminView; store: StoreView; press: Press }) {
  return (
    <section class="panel" aria-label="Test setup">
      <h2>Test setup</h2>
      <QuestionSets view={view} store={store} press={press} />
      <Entries view={view} store={store} press={press} />
      <SeriesSwitch view={view} store={store} press={press} />
    </section>
  );
}
