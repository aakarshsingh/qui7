/**
 * Setting up a Test: choose the question set, pick 1 to 5 entries from the
 * roster (warning about any player who has already played that set), and
 * the series switch. The roster is listed here once, each entry with Edit and
 * Remove (T6); the Roster panel beside it is only the form. The switch is
 * off unless the host turns it on and names the series.
 * A question set can also be uploaded from a file (the way to get sets onto
 * a hosted server); the server checks it and the list updates by itself. A set
 * whose only problem is a family played twice is asked about: Add anyway, or Cancel.
 * An uploaded set can be deleted (Delete, then Confirm delete), unless it is loaded.
 * Every valid set has Preview, which opens it in the preview (screens/Preview) without loading it.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { alreadyPlayed, type AdminView, type StoreView } from '../../shared/views';
import { MAX_UNITS, MIN_UNITS } from '../../shared/vocab';
import type { Press } from '../ControlBar';
import { editingEntry, type Edit } from './Roster';

/** Where admin keeps the admin key (src/admin/main.tsx), sent with an upload. */
const KEY_STORE = 'qui7-admin-key';
/** The upload endpoint and its key header (src/server/http.ts). */
const UPLOAD_PATH = '/api/sets';
const KEY_HEADER = 'x-qui7-admin-key';

/** A guest's own sets without the mark the server files them under (src/server/guest.ts). */
const plainName = (id: string) => id.replace(/^tests\/guest-[0-9a-f]{8}-/, '');

/** A file name as a set name: letters, digits, dashes and underscores. */
export function setNameOf(fileName: string): string {
  const name = fileName
    .replace(/\.json$/i, '')
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^[-_]+|-+$/g, '')
    .slice(0, 64);
  return name || 'set';
}

/** Plain words for an upload's outcome; the server's problem lines never hold answers. */
function uploadNote(status: number, body: { id?: string; problems?: string[]; loaded?: 'again' | 'old' } | null): { ok: boolean; text: string } {
  if (status === 200 && body?.id) {
    const loaded = body.loaded === 'again' ? ' It is the loaded set, so this Test now has it.' : body.loaded === 'old' ? ' The Test under way keeps the copy it began with.' : '';
    return { ok: true, text: `saved as ${plainName(body.id)}.${loaded}` };
  }
  if (status === 400) return { ok: false, text: `not saved: ${(body?.problems ?? ['not a valid question set']).slice(0, 3).join('; ')}` };
  if (status === 401) return { ok: false, text: 'not saved: the server refused the admin key. Lock admin and enter it again.' };
  if (status === 413) return { ok: false, text: 'not saved: the file is over 1 MB.' };
  return { ok: false, text: `not saved: the server answered ${status}.` };
}

/** One file's line: what came of it, or (`ask`) the repeat the host must allow first. Nothing is saved while it asks. */
interface UploadLine {
  file: string;
  ok: boolean;
  text: string;
  ask?: Record<string, unknown>;
}

/** Sends one file as a question set; the outcome in plain words. */
async function sendFile(file: File): Promise<UploadLine> {
  let set: unknown;
  try {
    set = JSON.parse(await file.text());
  } catch {
    return { file: file.name, ok: false, text: 'not saved: not valid JSON.' };
  }
  return sendSet(file.name, set);
}

async function sendSet(file: string, set: unknown): Promise<UploadLine> {
  let key: string | null = null;
  try {
    key = localStorage.getItem(KEY_STORE);
  } catch {
    // No storage: send without a key; the server says if it needs one.
  }
  try {
    const res = await fetch(UPLOAD_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(key ? { [KEY_HEADER]: key } : {}) },
      body: JSON.stringify({ name: setNameOf(file), set }),
    });
    const body = await res.json().catch(() => null);
    // A family played twice and nothing else wrong: the host's call.
    if (res.status === 409 && body?.repeat === true) {
      return { file, ok: false, text: (body.problems ?? []).join('; '), ask: set as Record<string, unknown> };
    }
    return { file, ...uploadNote(res.status, body) };
  } catch {
    return { file, ok: false, text: 'not saved: could not reach the server.' };
  }
}

/** One or more .json files, each sent and reported on its own line, as the selector exports a night's Tests. */
function Upload() {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [notes, setNotes] = useState<UploadLine[]>([]);

  const send = async (files: File[]) => {
    setBusy(true);
    // A question still open stays, unless its file is sent again.
    setNotes((all) => all.filter((n) => n.ask && !files.some((f) => f.name === n.file)));
    for (const file of files) {
      const note = await sendFile(file);
      setNotes((all) => [...all, note]);
    }
    setBusy(false);
    if (input.current) input.current.value = '';
  };
  const settle = (asked: UploadLine, now: UploadLine) => setNotes((all) => all.map((n) => (n === asked ? now : n)));
  const addAnyway = async (asked: UploadLine) => {
    setBusy(true);
    settle(asked, await sendSet(asked.file, { ...asked.ask, allowRepeats: true }));
    setBusy(false);
  };

  return (
    <div class="row">
      <input
        ref={input}
        type="file"
        multiple
        accept=".json,application/json"
        aria-label="Question set file"
        style={{ display: 'none' }}
        onChange={(e) => {
          const files = [...(e.currentTarget.files ?? [])];
          if (files.length) void send(files);
        }}
      />
      <button class="secondary" disabled={busy} onClick={() => input.current?.click()}>
        {busy ? 'Uploading…' : 'Upload question sets'}
      </button>
      {notes.length ? (
        <ul class="upload-notes" role="status">
          {notes.map((n, i) =>
            n.ask ? (
              <li key={i} class="repeat asks" role="group" aria-label={`Repeat in ${n.file}`}>
                <span>
                  {n.file}: <strong>It is a repeat. Add anyway?</strong> {n.text}.
                </span>
                <button type="button" class="secondary danger armed" disabled={busy} onClick={() => void addAnyway(n)}>
                  Add anyway
                </button>
                <button type="button" class="link" disabled={busy} onClick={() => settle(n, { file: n.file, ok: false, text: 'not saved.' })}>
                  Cancel
                </button>
              </li>
            ) : (
              <li key={i} class={n.ok ? 'preview' : 'repeat bad'}>
                {n.file}: {n.text}
              </li>
            ),
          )}
        </ul>
      ) : (
        <span class="sub">One or more .json files; each is checked before it is saved.</span>
      )}
    </div>
  );
}

/** Deletes an uploaded set (src/admin/main.tsx sends it); the server moves the file to backups. */
export type RemoveSet = (setId: string) => void;
/** Asks the server for a set to preview (src/admin/main.tsx). */
export type PreviewSet = (setId: string) => void;

function QuestionSets({
  view,
  store,
  press,
  removeSet,
  previewSet,
}: {
  view: AdminView;
  store: StoreView;
  press: Press;
  removeSet: RemoveSet;
  previewSet: PreviewSet;
}) {
  /** The set whose Delete was pressed, waiting for Confirm delete or Cancel. */
  const [confirming, setConfirming] = useState<string | null>(null);
  return (
    <div class="group" role="radiogroup" aria-label="Question set">
      <h3>Question set</h3>
      {store.sets.length === 0 ? <span class="sub">No question sets found in data/tests/.</span> : null}
      {view.guest.you ? (
        <span class="sub">
          Write your quiz on <a href="/write/" target="_blank" rel="noopener">the quiz page</a>, download its file, and upload it here.
        </span>
      ) : null}
      {/* Delete sits outside the label, so it never picks the set; only an uploaded set that isn't loaded has one */}
      {store.sets.map((set) => (
        <div class="set" key={set.id} data-set={set.id}>
          <label class="choice">
            <input
              type="radio"
              name="set"
              checked={view.setId === set.id}
              disabled={!set.ok}
              onChange={() => press({ type: 'loadSet', setId: set.id })}
            />
            <span class="nm">{view.guest.you ? plainName(set.id) : set.id}</span>
            {set.sample ? <span class="tag">sample</span> : null}
            {set.repeatAllowed && !view.guest.you ? <span class="tag">repeat allowed</span> : null}
            <span class={`meta ${set.ok ? '' : 'bad'}`}>{set.ok ? set.notes[0] : `Not valid: ${set.notes.slice(0, 2).join('; ')}`}</span>
          </label>
          {set.ok ? (
            <button type="button" class="link" aria-label={`Preview ${set.id}`} onClick={() => previewSet(set.id)}>
              Preview
            </button>
          ) : null}
          {set.removable && view.setId !== set.id ? (
            confirming === set.id ? (
              <>
                <button
                  type="button"
                  class="secondary danger armed"
                  onClick={() => {
                    setConfirming(null);
                    removeSet(set.id);
                  }}
                >
                  Confirm delete
                </button>
                <button type="button" class="link" onClick={() => setConfirming(null)}>
                  Cancel
                </button>
              </>
            ) : (
              <button type="button" class="link" aria-label={`Delete ${set.id}`} onClick={() => setConfirming(set.id)}>
                Delete
              </button>
            )
          ) : null}
        </div>
      ))}
      <Upload />
    </div>
  );
}

function Entries({ view, store, press, edit }: { view: AdminView; store: StoreView; press: Press; edit: Edit }) {
  const { roster } = store;
  const picked = view.units.map((u) => u.entry);
  const [chosen, setChosen] = useState<string[]>(picked);
  const was = useRef(picked);
  // Follow the server when its pick changes (another press, or a reload); but a team only removed
  // from the roster leaves the boxes ticked since as they are.
  useEffect(() => {
    const gone = was.current.filter((id) => !picked.includes(id));
    const onlyRemoved = gone.length > 0 && gone.every((id) => !roster.entries.some((e) => e.id === id)) && picked.every((id) => was.current.includes(id));
    was.current = picked;
    if (!onlyRemoved) setChosen(picked);
  }, [picked.join()]);

  const names = new Map(roster.players.map((p) => [p.id, p.name]));
  /** A solo player under their own name: the name says it all. */
  const ownName = (e: (typeof roster.entries)[number]) => e.members.length === 1 && (names.get(e.members[0]!) ?? '').toUpperCase() === e.name;
  const entries = roster.entries.filter((e) => chosen.includes(e.id));
  // Only teams still on the roster count: one removed while ticked must not fill a place.
  const full = entries.length >= MAX_UNITS;
  const players = entries.flatMap((e) => e.members.map((m) => names.get(m) ?? m));
  const repeats = view.setId ? alreadyPlayed(store.played, view.setId, players) : [];
  const playersOf = (e: (typeof entries)[number]) => e.members.map((m) => names.get(m) ?? m);
  /** Already in this Test, under this name and with these players. */
  const inTest = (e: (typeof entries)[number]) => view.units.some((u) => u.entry === e.id && u.name === e.name && u.players.join() === playersOf(e).join());
  const same = entries.length === picked.length && entries.every(inTest);

  const toggle = (id: string, on: boolean) => setChosen(on ? [...chosen, id] : chosen.filter((c) => c !== id));
  const use = () =>
    press({
      type: 'pickUnits',
      units: entries.map((e) => ({ entry: e.id, name: e.name, kind: e.kind, players: playersOf(e) })),
    });

  return (
    <div class="group">
      <h3>Who plays</h3>
      {roster.entries.length === 0 ? <span class="sub">Add teams or solo players to the roster first.</span> : null}
      {/* The roster, listed once (T6): pick with the box; Edit and Remove sit outside the label, so they never tick it */}
      <div class="teams">
        {roster.entries.map((e) => {
          const on = chosen.includes(e.id);
          return (
            <div class={`team ${editingEntry.value === e.id ? 'editing' : ''}`} key={e.id} data-entry={e.name}>
              <label class="choice">
                <input type="checkbox" checked={on} disabled={!on && full} onChange={(ev) => toggle(e.id, ev.currentTarget.checked)} />
                <span class="nm">{e.name}</span>
                {e.kind === 'solo' ? <span class="tag">solo</span> : null}
                <span class="meta who">{ownName(e) ? '' : e.members.map((m) => names.get(m) ?? m).join(', ')}</span>
              </label>
              <button type="button" class="link" onClick={() => (editingEntry.value = e.id)}>
                Edit
              </button>
              <button type="button" class="link" onClick={() => edit({ op: 'removeEntry', id: e.id })}>
                Remove
              </button>
            </div>
          );
        })}
      </div>
      <span class="cap-note">
        {entries.length} picked · at most {MAX_UNITS} in a Test (4 is the sweet spot)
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

export function TestSetup({
  view,
  store,
  press,
  edit,
  removeSet,
  previewSet,
}: {
  view: AdminView;
  store: StoreView;
  press: Press;
  edit: Edit;
  removeSet: RemoveSet;
  previewSet: PreviewSet;
}) {
  return (
    <section class="panel" aria-label="Test setup">
      <h2>Test setup</h2>
      <QuestionSets view={view} store={store} press={press} removeSet={removeSet} previewSet={previewSet} />
      <Entries view={view} store={store} press={press} edit={edit} />
      {view.guest.you ? null : <SeriesSwitch view={view} store={store} press={press} />}
    </section>
  );
}
