/**
 * Past Tests: every Test this server has kept, the newest first, on admin's
 * first screen and at Close of play; and one Test opened as its answer sheet,
 * with the XI behind each question. Admin only: it holds answers.
 */
import { resultText } from '../../game/scenes/Final';
import type { PastDetail, PastTest } from '../../shared/past';
import { runsText } from '../../shared/runs';
import { AnswerSheet } from '../../ui/AnswerSheet';

const day = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const standings = (t: PastTest) => [...t.units].sort((a, b) => b.runs - a.runs || b.thalas - a.thalas);

export function PastTestsPanel({ tests, open }: { tests: PastTest[]; open: (id: string) => void }) {
  return (
    <section class="panel past" aria-label="Past Tests">
      <h2>Past Tests</h2>
      {tests.length === 0 ? <span class="sub">None yet. A Test is kept here from Close of play.</span> : null}
      {tests.map((t) => (
        <div class="past-row" key={t.id} data-past={t.id}>
          <div>
            <b>
              Test {t.test} · {day(t.date)}
            </b>
            <span class="past-result">{resultText(t.outcome)}</span>
            <span class="sub">
              {standings(t)
                .map((u) => `${u.name} ${runsText(u.runs, { plus: false })}`)
                .join(' · ')}
              {t.series ? ` · ${t.series}` : ''}
            </span>
          </div>
          {t.log ? (
            <button type="button" class="secondary" aria-label={`Open Test ${t.test}, ${day(t.date)}`} onClick={() => open(t.id)}>
              Open
            </button>
          ) : (
            <span class="sub">Result only</span>
          )}
        </div>
      ))}
    </section>
  );
}

export function PastTestScreen({ detail, onClose }: { detail: PastDetail; onClose: () => void }) {
  const { test, overs } = detail;
  return (
    <main class="admin-main">
      <section class="panel past-test" aria-label={`Test ${test.test}`}>
        <div class="row">
          <button type="button" class="secondary" onClick={onClose}>
            Back
          </button>
          <h2>
            Test {test.test} · {day(test.date)}
          </h2>
        </div>
        <p class="result-line">{resultText(test.outcome)}</p>
        <div class="past-teams">
          {standings(test).map((u) => (
            <div class="past-team" key={u.name}>
              <b>{runsText(u.runs, { plus: false })}</b>
              <span>
                {u.name}
                <small>
                  {u.thalas === 0 ? 'no Thala' : `${u.thalas} Thala${u.thalas === 1 ? '' : 's'}`}
                  {u.players.length > 1 ? ` · ${u.players.join(', ')}` : ''}
                </small>
              </span>
            </div>
          ))}
        </div>
        <div class="sheet-wrap">
          <AnswerSheet overs={overs} units={standings(test)} />
        </div>
      </section>
    </main>
  );
}
