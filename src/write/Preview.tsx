/**
 * Preview: the open question on the game's own screen, the question first and
 * then its 11 answers. The screen is the game page in a frame, fed this question
 * and nothing else (src/shared/preview.ts). The arrow keys turn it; Escape closes.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { PREVIEW, PREVIEW_HASH, previewView, type PreviewStage } from '../shared/preview';
import type { Question } from '../shared/schema';

export function Preview({ theme, question, close }: { theme: string; question: Question; close: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [stage, setStage] = useState<PreviewStage>('question');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const from = document.activeElement as HTMLElement | null;
    box.current?.showModal();
    return () => from?.focus();
  }, []);
  useEffect(() => {
    const heard = (e: MessageEvent) => {
      if (e.origin === location.origin && e.source === frame.current?.contentWindow && e.data === PREVIEW) setReady(true);
    };
    addEventListener('message', heard);
    return () => removeEventListener('message', heard);
  }, []);
  useEffect(() => {
    if (ready) frame.current?.contentWindow?.postMessage({ type: PREVIEW, view: previewView(theme, question, stage) }, location.origin);
  }, [ready, stage, theme, question]);

  return (
    <dialog
      ref={box}
      class="preview"
      aria-label="Preview"
      onClose={close}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') setStage('card');
        else if (e.key === 'ArrowLeft') setStage('question');
        else return;
        e.preventDefault();
      }}
    >
      <iframe ref={frame} src={`/game/${PREVIEW_HASH}`} title="The question on the game screen" tabIndex={-1} />
      <div class="row">
        <button type="button" aria-pressed={stage === 'question'} onClick={() => setStage('question')}>
          The question
        </button>
        <button type="button" aria-pressed={stage === 'card'} onClick={() => setStage('card')}>
          The 11 answers
        </button>
        <button type="button" class="main" onClick={() => box.current?.close()}>
          Close
        </button>
      </div>
    </dialog>
  );
}
