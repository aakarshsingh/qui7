/**
 * The pop-ups: cards the host puts up on the game while a question is being
 * thought about or answered, one at a time, on a press only: the Scrabble
 * letters, what each row pays, the alphabet with its numbers, or a line the
 * host types. All go when the card arrives.
 */
import { useRef, useState } from 'preact/hooks';
import type { AdminView, Popup } from '../shared/views';
import { NOTE_MAX, noteLine } from '../shared/vocab';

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
  const text = noteLine(note);
  /** A note is up, whatever the box holds now: it can always be hidden, the box cleared or not. */
  const noteUp = up?.kind === 'note';
  /** The box holds the very note that is up. */
  const same = noteUp && up.text === text;
  const box = useRef<HTMLInputElement>(null);
  /** Shows the box's words, in place of any note up; with nothing typed, it asks for the words rather than standing greyed out. */
  const put = () => {
    if (text) show({ kind: 'note', text });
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
            if (same) show(null);
            else put();
          }}
        />
        {noteUp && !same && text ? (
          <button type="button" class="secondary" onClick={put}>
            Show note
          </button>
        ) : null}
        {noteUp ? (
          <button type="button" class="primary" aria-pressed="true" onClick={() => show(null)}>
            Hide note
          </button>
        ) : (
          <button type="button" class="secondary" aria-pressed="false" onClick={put}>
            Show note
          </button>
        )}
      </div>
    </div>
  );
}
