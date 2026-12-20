/**
 * The preview: a question set's seven overs and its Super Ball, one at a time,
 * in the words the game shows (the theme, "Pick the XI" and the question, the
 * small print, the source line), with the XI under each. Opened from a set's
 * Preview in Test setup, loaded or not, and only while setting up.
 *
 * In an uploaded set, Edit changes an over's question text and small print:
 * Save sends them to the server, which writes the set file (keeping a backup)
 * and answers with the set as it now stands. Samples are read-only.
 * The left and right arrow keys step through the overs; Escape closes.
 */
import { useEffect, useState } from 'preact/hooks';
import type { SetPreview } from '../../server/session';
import type { ListEntry } from '../../shared/schema';
import { QUESTION_FITS, SMALL_PRINT_FITS, THEME_FITS } from '../../shared/vocab';

/** The Super Ball's part name in an `editSet` (SUPER_BALL_PART in src/server/sets.ts; types only cross over). */
const SUPER_BALL = 'superBall';

/** Sends new words for one part of a set (src/admin/main.tsx). */
export type SaveWords = (setId: string, part: string, words: { theme: string; text: string; smallPrint: string }) => void;

interface Part {
  /** The over's theme, or SUPER_BALL. */
  key: string;
  label: string;
  theme: string;
  text: string;
  smallPrint: string;
  measure: string;
  source: string;
  asOf: string;
  ranks: readonly ListEntry[];
}

function partsOf({ set }: SetPreview): Part[] {
  const overs = Object.entries(set.questions).map(([theme, q]): Part => ({ key: theme, label: theme, theme, ...q }));
  const sb = set.superBall;
  return sb ? [...overs, { key: SUPER_BALL, label: 'Super Ball', ...sb }] : overs;
}

/** How long the words are beside what the game's screens were checked with; it only warns. */
function Length({ of, fits }: { of: string; fits: number }) {
  const n = of.trim().length;
  return <span class={n > fits ? 'long' : 'sub'}>{n > fits ? `${n} letters: longer than the ${fits} the game's screens were checked with` : `${n} of ${fits} letters`}</span>;
}

const typing = (t: EventTarget | null) => t instanceof HTMLElement && !!t.closest('input, textarea, select, [contenteditable]');

export function PreviewScreen({ preview, onClose, onSave }: { preview: SetPreview; onClose: () => void; onSave: SaveWords }) {
  const parts = partsOf(preview);
  const [at, setAt] = useState(0);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ theme: '', text: '', smallPrint: '' });
  const part = parts[Math.min(at, parts.length - 1)]!;

  const go = (i: number) => {
    setAt((i + parts.length) % parts.length);
    setEditing(false);
  };

  // Another set: start at its first over.
  useEffect(() => go(0), [preview.setId]);

  // The server's answer to Save: once the set holds the words sent, the editor closes, on the part they are in.
  useEffect(() => {
    if (!editing) return;
    const saved = parts.findIndex((p) => (p.key === SUPER_BALL) === (part.key === SUPER_BALL) && p.theme === draft.theme.trim() && p.text === draft.text.trim() && p.smallPrint === draft.smallPrint.trim());
    if (saved >= 0) go(saved);
  }, [preview]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || typing(e.target)) return;
      if (e.key === 'ArrowRight') go(at + 1);
      else if (e.key === 'ArrowLeft') go(at - 1);
      else if (e.key === 'Escape' && !editing) onClose();
      else return;
      e.preventDefault();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  });

  const edit = () => {
    setDraft({ theme: part.theme, text: part.text, smallPrint: part.smallPrint });
    setEditing(true);
  };
  const empty = !draft.theme.trim() || !draft.text.trim() || !draft.smallPrint.trim();

  return (
    <main class="admin-main">
      <section class="panel sp" aria-label="Preview">
        <div class="sp-head">
          <h2>Preview</h2>
          <span class="nm">{preview.setId}</span>
          {preview.editable ? null : <span class="tag">read only</span>}
          <button class="secondary sp-close" onClick={onClose}>
            Close
          </button>
        </div>
        <div class="sp-parts" role="tablist" aria-label="Overs">
          {parts.map((p, i) => (
            <button key={p.key} role="tab" aria-selected={i === at} class={`sp-part ${i === at ? 'on' : ''}`} onClick={() => go(i)}>
              {p.label}
            </button>
          ))}
        </div>

        <div class="sp-card" data-part={part.key}>
          <div class="sp-theme">{part.theme}</div>
          {editing ? (
            <div class="sp-edit">
              <label>
                <span class="k">Theme, as the boards show it</span>
                {/* An older file's longer name may stay; a new one stops at what fits. */}
                <input type="text" aria-label="Theme" maxLength={Math.max(THEME_FITS, part.theme.length)} value={draft.theme} onInput={(e) => setDraft({ ...draft, theme: e.currentTarget.value })} />
              </label>
              <label>
                <span class="k">Question, after "Pick the XI"</span>
                <textarea aria-label="Question" rows={3} value={draft.text} onInput={(e) => setDraft({ ...draft, text: e.currentTarget.value })} />
                <Length of={draft.text} fits={QUESTION_FITS} />
              </label>
              <label>
                <span class="k">Small print</span>
                <textarea aria-label="Small print" rows={2} value={draft.smallPrint} onInput={(e) => setDraft({ ...draft, smallPrint: e.currentTarget.value })} />
                <Length of={draft.smallPrint} fits={SMALL_PRINT_FITS} />
              </label>
              <div class="row">
                <button class="primary" disabled={empty} onClick={() => onSave(preview.setId, part.key, draft)}>
                  Save
                </button>
                <button class="link" onClick={() => setEditing(false)}>
                  Cancel
                </button>
                <span class="sub">Saved to the set file; the old file is kept in data/backups/sets/.</span>
              </div>
            </div>
          ) : (
            <>
              <div class="sp-text">
                <b class="sp-xi">Pick the XI</b> {part.text}
              </div>
              <div class="sp-small">{part.smallPrint}</div>
            </>
          )}
          <div class="sp-source">
            Source: {part.source} · as of {part.asOf}
          </div>
        </div>

        {editing || !preview.editable ? null : (
          <div class="row">
            <button class="secondary" onClick={edit}>
              Edit
            </button>
            <span class="sub">The theme, the question and the small print.</span>
          </div>
        )}

        <table class="sp-xi-list" aria-label="The XI">
          <thead>
            <tr>
              <th>#</th>
              <th>Answer</th>
              <th class="fig">{part.measure}</th>
            </tr>
          </thead>
          <tbody>
            {part.ranks.map((r) => (
              <tr key={r.rank} class={r.rank >= 8 ? 'tail' : ''}>
                <td class="rk">{r.rank}</td>
                <td>{r.answer}</td>
                <td class="fig">
                  {r.figure}
                  {r.unit ? ` ${r.unit}` : ''}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p class="sub">← and → step through the overs; Escape closes.</p>
      </section>
    </main>
  );
}
