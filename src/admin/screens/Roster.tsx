/**
 * The roster: one line per team or solo player, and one row to add or edit
 * one. Type a team name and its players ("Asha, Bilal"); for a solo player,
 * just the player's name. Enter saves. Every change goes to the server and
 * is kept in data/store/; a refused change says why in the notice.
 */
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { RosterEdit } from '../../server/store';
import type { Entry, Roster as RosterData } from '../../shared/schema';
import { UNIT_NAME_MAX } from '../../shared/vocab';

type Edit = (edit: RosterEdit) => void;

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

  const [editing, setEditing] = useState<string | null>(null);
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
    setEditing(e.id);
    // A solo player under their own name needs no team name.
    setName(ps.length === 1 && ps[0]!.toUpperCase() === e.name ? '' : e.name);
    setPlayers(ps.join(', '));
    setSent(null);
    nameBox.current?.focus();
  };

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
      {roster.entries.length === 0 ? <span class="sub">No teams yet.</span> : null}
      <div class="teams">
        {roster.entries.map((e) => {
          const ps = playersOf(e);
          const ownName = ps.length === 1 && ps[0]!.toUpperCase() === e.name;
          return (
            <div class={`team ${editing === e.id ? 'editing' : ''}`} key={e.id} data-entry={e.name}>
              <span class="nm">{e.name}</span>
              {e.kind === 'solo' ? <span class="tag">solo</span> : null}
              <span class="who">{ownName ? '' : ps.join(', ')}</span>
              <button class="link" onClick={() => startEdit(e)}>
                Edit
              </button>
              <button class="link" onClick={() => edit({ op: 'removeEntry', id: e.id })}>
                Remove
              </button>
            </div>
          );
        })}
      </div>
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
