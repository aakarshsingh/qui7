/**
 * Tea: who leads and how it was settled (runs, then Thalas, then a toss),
 * the leaders' blind pick of over 5, 6 or 7 (admin sees the themes behind
 * them; the game doesn't), and the confirm that turns all three over and
 * doubles the picked over for every team.
 */
import { runsText } from '../../shared/runs';
import type { AdminView } from '../../shared/views';
import { verb } from '../../shared/words';
import { OVERS, TEA_AFTER } from '../../shared/vocab';
import { JerseyIcon, LockIcon } from '../../ui/icons';
import type { Press } from '../ControlBar';
import { DrsReminder } from '../DrsReminder';
import { ReviewRow, type SheetSwitch } from './Review';

/** "A", "A and B", "A, B and C". */
const listOf = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

function leaders(pp: NonNullable<AdminView['powerplay']>, units: AdminView['units']): string {
  const others = listOf(pp.contenders.filter((c) => c !== pp.leader));
  if (pp.leader === null) return `Level at the top on runs and Thalas: ${listOf(pp.contenders)}. A toss settles it.`;
  if (pp.settledBy === 'runs') return `${pp.leader} ${verb('lead', pp.leader, units)} on runs.`;
  if (pp.settledBy === 'thalas') return `${pp.leader} ${verb('lead', pp.leader, units)} on Thalas, level on runs with ${others}.`;
  return `${pp.leader} won the toss, level with ${others} on runs and Thalas.`;
}

export function PowerplayScreen({ view, press, sheet }: { view: AdminView; press: Press; sheet: SheetSwitch }) {
  const pp = view.powerplay!;
  const themes = view.order!.overs;
  const can = (c: AdminView['allowed'][number]) => view.allowed.includes(c);
  const picks = Array.from({ length: OVERS - TEA_AFTER }, (_, i) => TEA_AFTER + 1 + i) as (5 | 6 | 7)[];
  return (
    <main class="admin-main tea">
      <section class="panel" aria-label="Tea">
        <h2>Tea and the Powerplay</h2>
        <div class="leaders">
          <p>{leaders(pp, view.units)}</p>
          {pp.leader === null ? (
            <button type="button" class="primary" disabled={!can('teaToss')} onClick={() => press({ type: 'teaToss' })}>
              Toss for the Powerplay
            </button>
          ) : null}
        </div>
        <DrsReminder view={view} />
        <div class="group">
          <h3>The pick</h3>
          <span class="sub">
            {pp.leader
              ? `Ask ${pp.leader} for 5, 6 or 7. They pick blind: the themes stay locked on the game until you confirm.`
              : 'The leaders pick once the toss is done.'}
          </span>
          <div class="pp-picks">
            {picks.map((n) => (
              <button
                type="button"
                key={n}
                class="pp-pick"
                data-over={n}
                aria-pressed={pp.pick === n}
                disabled={!can('pickPowerplay')}
                onClick={() => press({ type: 'pickPowerplay', over: n })}
              >
                <span class="n">{n}</span>
                <span class="theme">
                  <LockIcon title="Locked on the game" />
                  {themes[n - 1]}
                </span>
                {pp.pick === n ? <span class="double">Double</span> : null}
              </button>
            ))}
          </div>
        </div>
        <div class="row">
          <button type="button" class="primary" disabled={!can('confirmPowerplay')} onClick={() => press({ type: 'confirmPowerplay' })}>
            Confirm the Powerplay
          </button>
          <span class="sub">
            {pp.pick ? `All three themes turn over on the game; over ${pp.pick} is ×2 for every team.` : 'Pick first, then confirm.'}
          </span>
        </div>
        <ReviewRow view={view} press={press} sheet={sheet} />
      </section>
      <section class="panel" aria-label="Runs at Tea">
        <h3>Runs at Tea</h3>
        <table class="runs-table">
          <tbody>
            {view.standings.map((s) => (
              <tr key={s.name}>
                <td class="pos">{s.position}</td>
                <td class="nm">{s.name}</td>
                <td class={`true ${s.runs < 0 ? 'minus' : ''}`}>{runsText(s.runs, { plus: false })}</td>
                <td>
                  {Array.from({ length: s.thalas }, (_, i) => (
                    <JerseyIcon key={i} title="Thala" class="jersey" />
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </main>
  );
}
