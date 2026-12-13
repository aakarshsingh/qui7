/**
 * A guest host, from the host's side (src/server/guest.ts): hand the quiz over,
 * on the first screen; and what stands in place of admin while a guest has it,
 * with his link while this page still holds it, whether he is connected and where
 * the quiz is, and Take it back. No answers on it, so the host can play in a
 * guest's quiz with admin open. The host looking in has GuestTools in the bar.
 */
import { useEffect, useState } from 'preact/hooks';
import type { AdminView } from '../../shared/views';
import { GUEST_NAME_MAX } from '../../shared/vocab';
import { sceneName } from '../ControlBar';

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

/** In the bar while the host looks in on a guest's quiz: end it, or go back to the cover. */
export function GuestTools({ name, takeBack, cover }: { name: string; takeBack: () => void; cover: () => void }) {
  return (
    <>
      <Twice label="Take it back" sure={`Confirm: end ${name}'s link`} disabled={false} press={takeBack} />
      <button type="button" class="secondary" onClick={cover}>
        Cover admin again
      </button>
    </>
  );
}

export function GuestHosting({ view, link, relink, takeBack, watch, lock }: { view: AdminView; link: string | null; relink: () => void; takeBack: () => void; watch: () => void; lock: () => void }) {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = () => navigator.clipboard.writeText(link!).then(() => setCopied('Copied.'), () => setCopied('Copying was refused: select the link and copy it.'));
  // A new link is not the one that was copied.
  useEffect(() => setCopied(null), [link]);
  return (
    <main class="lock-screen guest-hosting">
      <span class="wm">
        QUI<i>7</i> FOR A REASON
      </span>
      <h1>{view.guest.name} has the quiz</h1>
      <div class="guest-now" role="status" aria-label="The guest now">
        <span class="conn" data-status={view.guest.here ? 'open' : 'closed'} />
        {view.guest.name} {view.guest.here ? 'is connected' : 'isn\'t connected'} · {sceneName(view)}
      </div>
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
            {copied ?? 'It is shown only now. Lost it later? Make a new one here.'}
          </span>
        </div>
      ) : (
        <div class="ask">
          <span class="hint">The link was shown once. A new one stops the old one; their sets, teams and Test stay.</span>
          <div class="choices">
            <Twice label="Make a new link" sure="Confirm: replace the old link" disabled={false} press={relink} />
          </div>
        </div>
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
