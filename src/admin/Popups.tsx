/**
 * The pop-ups: cards the host puts up on the game while a question is being
 * thought about or answered, one at a time, on a press only: the Scrabble
 * letters, what each row pays, the alphabet with its numbers, or a line the
 * host types. All go when the card arrives.
 */
import { useRef, useState } from 'preact/hooks';
import type { AdminView, Popup } from '../shared/views';
import { NOTE_MAX } from '../shared/vocab';

/** Puts a pop-up up on the game, or with null takes it down (src/admin/main.tsx). */
export type PopupSwitch = (popup: Popup | null) => void;

const CARDS = [
  ['letters', 'Scrabble letters'],
  ['ladder', 'Runs ladder'],
  ['alphabet', 'A to Z'],
] as const;

export function Popups({ view, show }: { view: AdminView; show: PopupSwitch }) {
  const up = view.popup;
  const [note, setNote] = useState(up?.kind === 'note' ? up.text : '');
  const text = note.trim();
  const noteUp = up?.kind === 'note' && up.text === text;
  const box = useRef<HTMLInputElement>(null);
  /** With nothing typed, the button asks for the words rather than standing greyed out. */
  const put = () => {
    if (text) show(noteUp ? null : { kind: 'note', text });
    else box.current?.focus();
  };
  return (
    <div class="group popups" role="group" aria-label="Pop-ups">
      <h3>Pop-ups on the game</h3>
      <div class="row">
        {CARDS.map(([kind, name]) => (
          <button type="button" key={kind} class={up?.kind === kind ? 'primary' : 'secondary'} aria-pressed={up?.kind === kind} onClick={() => show(up?.kind === kind ? null : { kind })}>
            {name}
          </button>
        ))}
      </div>
      <div class="row">
        <input
          ref={box}
          type="text"
          aria-label="Your note"
          placeholder="Your own note, for a ruling or a hint"
          maxLength={NOTE_MAX}
          value={note}
          onInput={(e) => setNote(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            put();
          }}
        />
        <button type="button" class={noteUp ? 'primary' : 'secondary'} aria-pressed={noteUp} onClick={put}>
          {noteUp ? 'Hide note' : 'Show note'}
        </button>
      </div>
    </div>
  );
}
