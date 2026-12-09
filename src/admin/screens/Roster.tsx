/**
 * The roster form: one row to add a team or solo player, or to edit one. Type
 * a team name and its players ("Asha, Bilal"); for a solo player, just the
 * player's name. Enter saves. The entries themselves are listed once, under
 * Who plays in Test setup (T6), whose Edit loads a row here through
 * `editingEntry`. Every change goes to the server and is kept in data/store/;
 * a refused change says why in the notice.
 */
import { signal } from '@preact/signals';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { RosterEdit } from '../../server/store';
import type { Entry, Roster as RosterData } from '../../shared/schema';
import { UNIT_NAME_MAX } from '../../shared/vocab';

export type Edit = (edit: RosterEdit) => void;

/** The entry loaded into the form for editing; Who plays' Edit sets it (T6). */
export const editingEntry = signal<string | null>(null);

/** "Asha, Bilal" → names, without repeats (case ignored). */
export function playerNames(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(',')) {
    const name = raw.trim().replace(/\s+/g, ' ');
    if (name && !out.some((n) => n.toLowerCase() === name.toLowerCase())) out.push(name);
  }
  return out;
}

/** What Save will make, or what's missing. */
function preview(name: string, players: string[]): { ok: boolean; text: string } {
  const n = name.trim();
  if (players.length === 0) return { ok: false, text: n ? `Add ${n.toUpperCase()}'s players.` : 'Type a team name and its players, or just a player for a solo entry.' };
  if (players.length === 1) return { ok: true, text: `Solo: ${(n || players[0]!).toUpperCase()}` };
  if (!n) return { ok: false, text: `Name the team of ${players.length}.` };
  return { ok: true, text: `Team of ${players.length}: ${n.toUpperCase()}` };
}

export function Roster({ roster, edit }: { roster: RosterData; edit: Edit }) {
  const names = new Map(roster.players.map((p) => [p.id, p.name]));
  const playersOf = (e: Entry) => e.members.map((m) => names.get(m) ?? m);

  const editing = editingEntry.value;
  const setEditing = (id: string | null) => (editingEntry.value = id);
  /** The entry whose fields the form holds, so an Edit loads them once. */
  const loaded = useRef<string | null>(null);
  const [name, setName] = useState('');
  const [players, setPlayers] = useState('');
  /** What was sent, and the entries there were then; the row clears once it lands. */
  const [sent, setSent] = useState<{ id: string | null; ids: Set<string> } | null>(null);
  const nameBox = useRef<HTMLInputElement>(null);
  /** The box Enter was pressed in; it gets the focus back after a save, ready for the next one. */
  const lastBox = useRef<HTMLInputElement | null>(null);

  const list = playerNames(players);
  const check = preview(name, list);

  const reset = () => {
    loaded.current = null;
    setEditing(null);
    setName('');
    setPlayers('');
    setSent(null);
  };

  // In the same drawing as the new row, so a name typed next is never wiped.
  useLayoutEffect(() => {
    if (!sent) return;
    const target = name.trim() || list[0] || '';
    const landed = roster.entries.some(
      (e) => e.name === target.toUpperCase() && (sent.id ? e.id === sent.id : !sent.ids.has(e.id)),
    );
    if (landed) {
      reset();
      (lastBox.current ?? nameBox.current)?.focus();
    }
  }, [roster]);

  const save = () => {
    if (!check.ok) return;
    setSent({ id: editing, ids: new Set(roster.entries.map((e) => e.id)) });
    edit({ op: 'saveEntry', ...(editing ? { id: editing } : {}), name: name.trim(), players: list });
  };

  const startEdit = (e: Entry) => {
    const ps = playersOf(e);
    loaded.current = e.id;
    setEditing(e.id);
    // A solo player under their own name needs no team name.
    setName(ps.length === 1 && ps[0]!.toUpperCase() === e.name ? '' : e.name);
    setPlayers(ps.join(', '));
    setSent(null);
    nameBox.current?.focus();
  };

  // An Edit pressed in Who plays: load that entry; one removed while it was loaded: clear the form.
  useEffect(() => {
    if (editing === loaded.current) return;
    const e = editing ? roster.entries.find((x) => x.id === editing) : undefined;
    if (e) startEdit(e);
    else reset();
  }, [editing]);
  useEffect(() => {
    if (editing && !roster.entries.some((x) => x.id === editing)) reset();
  }, [roster]);

  const onEnter = (ev: KeyboardEvent) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      lastBox.current = ev.currentTarget as HTMLInputElement;
      save();
    } else if (ev.key === 'Escape' && editing) reset();
  };

  return (
    <section class="panel" aria-label="Roster">
      <h2>Roster</h2>
      <span class="sub">{editing ? 'Editing the entry marked under Who plays.' : 'Add a team, or a solo player. Every entry is listed under Who plays.'}</span>
      <div class="add-row">
        <input
          ref={nameBox}
          class="team-name"
          type="text"
          aria-label="Team name"
          placeholder="Team name (none for a solo player)"
          maxLength={UNIT_NAME_MAX}
          value={name}
          onInput={(e) => setName(e.currentTarget.value)}
          onKeyDown={onEnter}
        />
        <input
          type="text"
          aria-label="Players"
          placeholder="Players: Asha, Bilal"
          value={players}
          onInput={(e) => setPlayers(e.currentTarget.value)}
          onKeyDown={onEnter}
        />
        <button class="secondary" onClick={save} disabled={!check.ok}>
          {editing ? 'Save' : 'Add'}
        </button>
        {editing ? (
          <button class="link" onClick={reset}>
            Cancel
          </button>
        ) : null}
      </div>
      <span class={`preview ${check.ok ? '' : 'missing'}`}>{check.text}</span>
    </section>
  );
}
