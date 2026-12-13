/**
 * A Test's result card, for the host to look over, reword and download
 * (first-game feedback 8, 9). The facts are the Test's own; only the words can
 * be changed, and the changes last as long as the card is open.
 */
import { useRef, useState } from 'preact/hooks';
import { cardOf, type CardModel } from '../../shared/card';
import type { PastDetail } from '../../shared/past';
import { ResultCard } from '../../ui/ResultCard';
import { cardPng } from '../cardImage';
import { saveFile } from '../../client/saveFile';

const LINE_MAX = 90;
const WORD_MAX = 34;
const MOMENT_MAX = 170;

export function CardScreen({ detail }: { detail: PastDetail }) {
  const [card, setCard] = useState<CardModel>(() => cardOf(detail));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const word = (i: number, field: 'award' | 'style' | 'line', value: string) =>
    setCard({ ...card, units: card.units.map((u, k) => (k === i ? { ...u, [field]: value } : u)) });

  const download = async () => {
    const node = frame.current?.querySelector<HTMLElement>('.rc');
    if (!node) return;
    setBusy(true);
    setNote(null);
    try {
      saveFile(await cardPng(node), `qui7-test-${detail.test.test}-${detail.test.date}.png`);
      setNote('Saved to your downloads.');
    } catch {
      setNote('That didn’t work here. Try Chrome on a laptop.');
    }
    setBusy(false);
  };

  return (
    <div class="card-screen">
      <div class="card-words">
        <div class="row">
          <button type="button" class="primary" disabled={busy} onClick={() => void download()}>
            {busy ? 'Drawing…' : 'Download card'}
          </button>
          <span class="sub" role="status">
            {note ?? 'Reword anything first. Changes are only for this picture.'}
          </span>
        </div>
        {card.units.map((u, i) => (
          <fieldset key={u.name}>
            <legend>{u.label}</legend>
            <label>
              Award
              <input type="text" maxLength={WORD_MAX} value={u.award} onInput={(e) => word(i, 'award', e.currentTarget.value)} />
            </label>
            <label>
              Style
              <input type="text" maxLength={WORD_MAX} value={u.style} onInput={(e) => word(i, 'style', e.currentTarget.value)} />
            </label>
            <label class="wide">
              Line
              <input type="text" maxLength={LINE_MAX} value={u.line} onInput={(e) => word(i, 'line', e.currentTarget.value)} />
            </label>
          </fieldset>
        ))}
        <fieldset>
          <legend>Moment of the night</legend>
          <textarea
            aria-label="Moment of the night"
            rows={3}
            maxLength={MOMENT_MAX}
            value={card.moment}
            onInput={(e) => setCard({ ...card, moment: e.currentTarget.value })}
          />
        </fieldset>
      </div>
      {/* drawn at full size and shown small */}
      <div class="card-frame" ref={frame}>
        <ResultCard card={card} />
      </div>
    </div>
  );
}
