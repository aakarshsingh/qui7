/**
 * The result, for the host: the result in words with a crown on the winner,
 * the table with runs and Thalas, what Next will do (start the Super Ball, or
 * close play), and, after close of play, that the Test is saved to history.
 */
import { resultText } from '../../game/scenes/Final';
import { runsText } from '../../shared/runs';
import type { AdminView } from '../../shared/views';
import { JerseyIcon } from '../../ui/icons';
import type { Press } from '../ControlBar';
import { PastTestsPanel, type OpenPast, type SetTestSeries } from './PastTests';
import { ReviewRow, type SheetSwitch } from './Review';

const Crown = () => (
  <svg class="crown" viewBox="0 0 24 24" role="img" aria-label="Winner">
    <title>Winner</title>
    <path d="M3 18h18l-1.6-10-4.9 4.2L12 5l-2.5 7.2L4.6 8 3 18zm0 2h18v1.5H3z" fill="currentColor" />
  </svg>
);

export function FinalScreen({ view, press, openPast, setSeries, sheet }: { view: AdminView; press: Press; openPast: OpenPast; setSeries: SetTestSeries; sheet: SheetSwitch }) {
  const result = view.result;
  const winner = result?.kind === 'win' ? result.winner : null;
  const closed = view.scene === 'closed';
  return (
    <main class="admin-main">
      <section class="panel final-admin" aria-label="The result">
        <h2>{closed ? 'Close of play' : 'The result'}</h2>
        {result ? <p class="result-line">{resultText(result, view.units)}</p> : null}
        <table class="runs-table">
          <tbody>
            {view.standings.map((s) => (
              <tr key={s.name} class={s.name === winner ? 'winner' : ''}>
                <td class="pos">{s.position}</td>
                <td class="nm">
                  {s.name === winner ? <Crown /> : null}
                  {s.name}
                </td>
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
        {result?.kind === 'superBall' && view.review === null ? (
          <p class="sub">Next starts the Super Ball on the backup list: one answer each, no DRS, most runs wins. Level again is a Tied Test.</p>
        ) : null}
        {view.series.on ? <p class="sub">Counts towards {view.series.name}.</p> : null}
        <p class="sub">
          {closed
            ? view.guest.you ? 'Close of play. Make the result card before you start another.' : 'Close of play: the Test is saved to history.'
            : result?.kind === 'superBall' || view.review !== null
              ? ''
              : 'Next closes play and saves the Test to history.'}
        </p>
        {/* The Test just closed is the newest of the past ones */}
        {closed && view.store?.past[0]?.log ? (
          <div class="row">
            <button type="button" class="primary" onClick={() => openPast(view.store!.past[0]!.id, 'card')}>
              Make the result card
            </button>
            <span class="sub">One picture of the night, to share.</span>
          </div>
        ) : null}
        <ReviewRow view={view} press={press} sheet={sheet} />
      </section>
      {closed && view.store && !view.guest.you ? <PastTestsPanel tests={view.store.past} names={view.store.seriesNames} open={openPast} setSeries={setSeries} /> : null}
    </main>
  );
}
