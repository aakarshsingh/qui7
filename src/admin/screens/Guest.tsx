/**
 * A guest host, from the host's side (src/server/guest.ts): hand the quiz over,
 * on the first screen; and what stands in place of admin while a guest has it,
 * with his link while this page still holds it, and Take it back. No answers on
 * it, so the host can play in a guest's quiz with admin open.
 */
import { useEffect, useState } from 'preact/hooks';
import type { AdminView } from '../../shared/views';
import { GUEST_NAME_MAX } from '../../shared/vocab';

const when = (ms: number) => new Date(ms).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

/** A press that needs a second one within 4 s, as Discard Test does. */
function Twice({ label, sure, disabled, press }: { label: string; sure: string; disabled: boolean; press: () => void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4_000);
    return () => clearTimeout(t);
  }, [armed]);
  return armed ? (
    <button type="button" class="secondary danger armed" disabled={disabled} onClick={() => (setArmed(false), press())}>
      {sure}
    </button>
  ) : (
    <button type="button" class="secondary" disabled={disabled} onClick={() => setArmed(true)}>
      {label}
    </button>
  );
}

export function HandOverPanel({ view, open }: { view: AdminView; open: (name: string) => void }) {
  const loaded = view.set !== null;
  const [name, setName] = useState('');
  return (
    <section class="panel" aria-label="Guest host">
      <h2>Guest host</h2>
      <p class="sub">Let a friend run a quiz of their own here. They get a link to admin with their own question sets and teams, and never see yours. It lasts 7 days, or until you take it back. Tests they play are kept in your Past Tests, with their name.</p>
      <div class="row">
        <input type="text" aria-label="Guest's name" placeholder="Their name" maxLength={GUEST_NAME_MAX} value={name} onInput={(e) => setName(e.currentTarget.value)} />
        <Twice label="Hand over" sure="Confirm: make the link" disabled={loaded || !name.trim()} press={() => open(name)} />
      </div>
      <div class="row">
        <span class="sub">{loaded ? 'A question set is loaded: finish or discard this Test first.' : 'The teams picked for this Test are cleared; your roster stays.'}</span>
      </div>
    </section>
  );
}

export function GuestHosting({ view, link, takeBack, watch, lock }: { view: AdminView; link: string | null; takeBack: () => void; watch: () => void; lock: () => void }) {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = () => navigator.clipboard.writeText(link!).then(() => setCopied('Copied.'), () => setCopied('Copying was refused: select the link and copy it.'));
  return (
    <main class="lock-screen guest-hosting">
      <span class="wm">
        QUI<i>7</i> FOR A REASON
      </span>
      <h1>{view.guest.name} has the quiz</h1>
      <p>Their link works until {when(view.guest.until!)}. Nothing here gives their answers away, so you can play too.</p>
      {link ? (
        <div class="ask">
          <strong>Send them this link</strong>
          <input type="text" readOnly aria-label="Guest link" value={link} onFocus={(e) => e.currentTarget.select()} />
          <div class="choices">
            <button type="button" class="next" onClick={copy}>
              Copy the link
            </button>
          </div>
          <span class="hint" role="status">
            {copied ?? 'It is shown only now. Don\'t open it in this browser: it would take the place of your own key.'}
          </span>
        </div>
      ) : (
        <p class="hint">The link was shown once. If it is lost, take the quiz back and hand over again.</p>
      )}
      <div class="choices">
        <Twice label="Take it back" sure="Confirm: end their link" disabled={false} press={takeBack} />
        <button type="button" class="secondary" onClick={watch}>
          Open admin, answers and all
        </button>
        <button type="button" class="secondary" onClick={lock}>
          Lock admin
        </button>
      </div>
      <span class="hint">Taken back mid-Test, the Test is yours to finish or discard. It keeps {view.guest.name}'s name.</span>
    </main>
  );
}
