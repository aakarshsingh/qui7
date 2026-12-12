/**
 * The answer sheet: a line an over, with the question, what each team said,
 * the row it hit and its runs; the totals at the foot. One table for both
 * pages: on the game when admin asks for it, and in admin's Past Tests, where
 * each question also has its small print and the XI to fold out. Laid out
 * after the host's own Test picker. Styles in styles/sheet.css.
 */
import '../styles/sheet.css';
import { runsText } from '../shared/runs';
import type { PastCall, PastOver, SheetUnit } from '../shared/past';
import { THALA_RANK, TOP_ORDER } from '../shared/vocab';
import { JerseyIcon } from './icons';

const tone = (c: PastCall) => (c.rank === null ? 'off' : c.rank > TOP_ORDER ? 'tail' : 'hit');

function Said({ call }: { call: PastCall | undefined }) {
  if (!call) return null;
  return (
    <>
      <span class="sh-line">
        <span class={`sh-chip ${tone(call)}`}>{call.rank ?? (call.kind === 'wide' ? 'Wide' : 'Timed out')}</span>
        <b class={call.runs < 0 ? 'minus' : call.runs > 0 ? 'plus' : ''}>{runsText(call.runs)}</b>
        {call.rank === THALA_RANK ? <JerseyIcon title="Thala" /> : null}
        {call.drs ? <span class="sh-drs">DRS</span> : null}
      </span>
      <span class="sh-said">{call.text}</span>
    </>
  );
}

export function AnswerSheet({ overs, units }: { overs: PastOver[]; units: SheetUnit[] }) {
  return (
    <table class="sheet" style={{ '--teams': String(units.length), '--overs': String(overs.length) }}>
      <thead>
        <tr>
          <th class="sh-n">Over</th>
          <th class="sh-q">Question</th>
          {units.map((u) => (
            <th key={u.name} class="sh-team">
              {u.name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {overs.map((o) => (
          <tr key={o.n ?? 'sb'} data-over={o.n ?? 'superBall'}>
            <td class="sh-n">
              <b>{o.n ?? 'SB'}</b>
              {o.powerplay ? <span class="sh-x2">×2</span> : null}
              {o.full?.minutes ? <small>{o.full.minutes} min</small> : null}
            </td>
            <td class="sh-q">
              <span class="sh-theme">
                {o.n === null ? 'The Super Ball · ' : ''}
                {o.theme}
                {o.full?.family ? ` · ${o.full.family}` : ''}
              </span>
              <span class="sh-text">{o.question}</span>
              {o.full ? (
                <>
                  <span class="sh-small">{o.full.smallPrint}</span>
                  <details>
                    <summary>The XI</summary>
                    <ol>
                      {o.full.xi.map((r) => (
                        <li key={r.rank}>
                          {r.answer} <small>{r.figure}</small>
                        </li>
                      ))}
                    </ol>
                  </details>
                </>
              ) : null}
            </td>
            {units.map((u) => (
              <td key={u.name} data-unit={u.name}>
                <Said call={o.calls.find((c) => c.unit === u.name)} />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <td class="sh-n" colSpan={2}>
            Runs
          </td>
          {units.map((u) => (
            <td key={u.name} class="sh-total" data-unit={u.name}>
              {runsText(u.runs, { plus: false })}
            </td>
          ))}
        </tr>
      </tfoot>
    </table>
  );
}
