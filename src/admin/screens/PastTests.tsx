/**
 * Past Tests: every Test this server has kept, the newest first, on admin's
 * first screen and at Close of play; and one Test opened as its answer sheet,
 * with the XI behind each question, or as its result card to download. The
 * whole data folder can be downloaded here too. Admin only: it holds answers.
 */
import { useState } from 'preact/hooks';
import { resultText } from '../../game/scenes/Final';
import type { PastDetail, PastTest } from '../../shared/past';
import { runsText } from '../../shared/runs';
import { SERIES_NAME_MAX } from '../../shared/vocab';
import { AnswerSheet } from '../../ui/AnswerSheet';
import { saveFile } from '../../client/saveFile';
import { CardScreen } from './CardScreen';

/** What a past Test opens as. */
export type PastTab = 'sheet' | 'card';
export type OpenPast = (id: string, tab: PastTab) => void;

/** Where admin keeps the admin key (src/admin/main.tsx), sent with the request. */
const KEY_STORE = 'qui7-admin-key';

const day = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
/** One player is a solo, whatever name they played under. */
const kinds = (t: PastTest) => t.units.map((u) => ({ name: u.name, kind: u.players.length === 1 ? ('solo' as const) : ('team' as const) }));
const standings = (t: PastTest) => [...t.units].sort((a, b) => b.runs - a.runs || b.thalas - a.thalas);

/** Everything the server keeps, as one file on the host's own machine. */
function Backup() {
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const download = async () => {
    setBusy(true);
    setNote(null);
    try {
      let key: string | null = null;
      try {
        key = localStorage.getItem(KEY_STORE);
      } catch {
        // No storage: ask without a key; the server says if it needs one.
      }
      const res = await fetch('/api/backup', { method: 'POST', headers: key ? { 'x-qui7-admin-key': key } : {} });
      if (!res.ok) throw new Error(String(res.status));
      const d = new Date();
      const two = (n: number) => String(n).padStart(2, '0');
      const stamp = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}`;
      saveFile(await res.blob(), `qui7-backup-${stamp}.tar.gz`);
      setNote('Saved to your downloads. It holds the answers: keep it private.');
    } catch {
      setNote('No backup came back. Check the connection and try again.');
    }
    setBusy(false);
  };
  return (
    <div class="row backup">
      <button type="button" class="secondary" disabled={busy} onClick={() => void download()}>
        {busy ? 'Packing…' : 'Download backup'}
      </button>
      <span class="sub" role="status">
        {note ?? 'Every Test, question set and team, in one file for safe keeping.'}
      </span>
    </div>
  );
}

/** Counts a past Test towards a series, or with null takes it out (src/admin/main.tsx). */
export type SetTestSeries = (id: string, name: string | null) => void;

/** Which series a past Test counts towards, decided or changed after the event. */
function SeriesOf({ test, names, set }: { test: PastTest; names: string[]; set: SetTestSeries }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const save = (to: string | null) => {
    set(test.id, to);
    setOpen(false);
  };
  if (!open) {
    return (
      <button
        type="button"
        class="link"
        onClick={() => {
          // With one series so far, it is nearly always that one.
          setName(test.series ?? (names.length === 1 ? names[0]! : ''));
          setOpen(true);
        }}
      >
        {test.series ? `In ${test.series}: change` : 'Count towards a series'}
      </button>
    );
  }
  return (
    <form
      class="row past-series"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) save(name.trim());
      }}
    >
      <input type="text" aria-label={`Series for Test ${test.test}`} placeholder="Series name" list="past-series-names" maxLength={SERIES_NAME_MAX} value={name} onInput={(e) => setName(e.currentTarget.value)} />
      <button type="submit" class="secondary">
        Save
      </button>
      {test.series ? (
        <button type="button" class="link" onClick={() => save(null)}>
          Take it out
        </button>
      ) : null}
      <button type="button" class="link" onClick={() => setOpen(false)}>
        Cancel
      </button>
    </form>
  );
}

export function PastTestsPanel({ tests, names, open, setSeries }: { tests: PastTest[]; names: string[]; open: OpenPast; setSeries: SetTestSeries }) {
  return (
    <section class="panel past" aria-label="Past Tests">
      <h2>Past Tests</h2>
      {tests.length === 0 ? <span class="sub">None yet. A Test is kept here from Close of play.</span> : null}
      {tests.map((t) => (
        <div class="past-row" key={t.id} data-past={t.id}>
          <div>
            <b>
              Test {t.test} · {day(t.date)}
              {t.guestHost ? <span class="tag">Guest host: {t.guestHost}</span> : null}
            </b>
            <span class="past-result">{resultText(t.outcome, kinds(t))}</span>
            <span class="sub">
              {standings(t)
                .map((u) => `${u.name} ${runsText(u.runs, { plus: false })}`)
                .join(' · ')}
            </span>
            <SeriesOf key={t.series ?? ''} test={t} names={names} set={setSeries} />
          </div>
          {t.log ? (
            <span class="past-open">
              <button type="button" class="secondary" aria-label={`Open Test ${t.test}, ${day(t.date)}`} onClick={() => open(t.id, 'sheet')}>
                Open
              </button>
              <button type="button" class="secondary" aria-label={`Result card for Test ${t.test}, ${day(t.date)}`} onClick={() => open(t.id, 'card')}>
                Card
              </button>
            </span>
          ) : (
            <span class="sub">Result only</span>
          )}
        </div>
      ))}
      <datalist id="past-series-names">
        {names.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      <Backup />
    </section>
  );
}

function Sheet({ detail: { test, overs } }: { detail: PastDetail }) {
  return (
    <>
      <p class="result-line">{resultText(test.outcome, kinds(test))}</p>
      <div class="past-teams">
        {standings(test).map((u) => (
          <div class="past-team" key={u.name}>
            <b>{runsText(u.runs, { plus: false })}</b>
            <span>
              {u.name}
              <small>
                {u.thalas === 0 ? 'no Thala' : `${u.thalas} Thala${u.thalas === 1 ? '' : 's'}`}
                {u.players.length > 1 ? ` · ${u.players.join(', ')}` : ''}
              </small>
            </span>
          </div>
        ))}
      </div>
      <div class="sheet-wrap">
        <AnswerSheet overs={overs} units={standings(test)} />
      </div>
    </>
  );
}

export function PastTestScreen({ detail, first, onClose }: { detail: PastDetail; first: PastTab; onClose: () => void }) {
  const { test } = detail;
  const [tab, setTab] = useState(first);
  const tabs = [
    ['sheet', 'Answer sheet'],
    ['card', 'Result card'],
  ] as const;
  return (
    <main class="admin-main">
      <section class="panel past-test" aria-label={`Test ${test.test}`}>
        <div class="row">
          <button type="button" class="secondary" onClick={onClose}>
            Back
          </button>
          <h2>
            Test {test.test} · {day(test.date)}
            {test.guestHost ? <span class="tag">Guest host: {test.guestHost}</span> : null}
          </h2>
          <div class="past-tabs" role="group" aria-label="Show">
            {tabs.map(([id, name]) => (
              <button type="button" key={id} class={tab === id ? 'primary' : 'secondary'} aria-pressed={tab === id} onClick={() => setTab(id)}>
                {name}
              </button>
            ))}
          </div>
        </div>
        {tab === 'card' ? <CardScreen detail={detail} /> : <Sheet detail={detail} />}
      </section>
    </main>
  );
}
