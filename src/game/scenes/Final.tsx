/**
 * The final: the Test result as one table, the winner's row larger, the
 * others equal, with jerseys, and the result in words ("TEAM win by N runs").
 * Level after Thalas → the Super Ball (a mini over on the backup list, one
 * answer each, one reveal) → a Tied Test. When the Test counts towards a
 * series, the series table follows: players ranked by runs across its Tests,
 * then Tests won, each with their team names in light. Otherwise nothing
 * about series shows.
 */
import { useRef } from 'preact/hooks';
import { runsText } from '../../shared/runs';
import type { GameView } from '../../shared/views';
import { AnswersPanel } from '../../ui/AnswersPanel';
import { JerseyIcon } from '../../ui/icons';
import { Scorecard } from '../../ui/Scorecard';
import { XI } from '../../shared/vocab';
import { Header } from './SetOrder';

type Result = NonNullable<GameView['result']>;

/** The series table's own styles (the final's layout is in the page's head). */
const SERIES_CSS = `
.series-table { display: flex; flex-direction: column; gap: 2px; overflow: hidden; }
.series-table .series-name { margin-bottom: 6px; }
.series-row { display: grid; grid-template-columns: 26px 1fr auto 28px; align-items: baseline; gap: 10px; flex: 0 1 62px; align-content: center; padding: 2px 0; border-bottom: 1px solid rgba(241, 232, 207, .12); }
.series-row .pos { font: 15px var(--plate-font); color: var(--cream-faint); }
.series-row .who { display: flex; flex-direction: column; min-width: 0; }
.series-row .player { font: 17px var(--plate-font); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.series-row .teams { font: 11px var(--plate-font); letter-spacing: .14em; color: var(--cream-faint); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.series-row .runs { font: 700 20px var(--plate-font); }
.series-row .won { font: 13px var(--plate-font); color: var(--gold); text-align: right; }
.series-head { display: grid; grid-template-columns: 26px 1fr auto 28px; gap: 10px; font: 10px var(--plate-font); letter-spacing: .2em; text-transform: uppercase; color: var(--cream-faint); }
.series-head span:nth-child(3), .series-head span:nth-child(4) { text-align: right; }
`;

export function resultText(result: Result): string {
  switch (result.kind) {
    case 'superBall':
      return `Level: the Super Ball decides between ${result.contenders.join(' and ')}`;
    case 'tied':
      return 'Tied Test';
    case 'win':
      if (result.by === 'thalas') return `${result.winner} win on Thalas`;
      if (result.by === 'superBall') return `${result.winner} win the Super Ball`;
      if (result.margin === 0) return `${result.winner} win`;
      return `${result.winner} win by ${result.margin} run${result.margin === 1 ? '' : 's'}`;
  }
}

export function Final({ view }: { view: GameView }) {
  const result = view.result;
  const winner = result?.kind === 'win' ? result.winner : null;
  return (
    <div class={`scene final ${view.series.on ? 'with-series' : ''}`} data-scene="final">
      <Header right={view.scene === 'closed' ? 'Close of play' : 'The result'} />
      <div class="final-table frame">
        <span class="cap">The Test</span>
        {result ? <div class="result">{resultText(result)}</div> : null}
        <hr class="ribbon" />
        {view.standings.map((s) => (
          <div class={`plate final-row ${s.name === winner ? 'winner' : ''}`} key={s.name} data-unit={s.name}>
            <span class="pos">{s.position}</span>
            <span class="nm">{s.name}</span>
            <span class="jerseys">
              {Array.from({ length: s.thalas }, (_, i) => (
                <JerseyIcon key={i} title="Thala" />
              ))}
            </span>
            <span class="tot">{runsText(s.runs, { plus: false })}</span>
          </div>
        ))}
      </div>
      {view.series.on ? (
        <div class="series-table frame">
          <style>{SERIES_CSS}</style>
          <span class="cap">Series</span>
          <div class="series-name">{view.series.name}</div>
          <div class="series-head" aria-hidden="true">
            <span />
            <span>Player</span>
            <span>Runs</span>
            <span>Won</span>
          </div>
          {(view.series.table ?? []).map((r) => (
            <div class="series-row" key={r.player}>
              <span class="pos">{r.position}</span>
              <span class="who">
                <span class="player">{r.player}</span>
                <span class="teams">{r.teams.join(' · ')}</span>
              </span>
              <span class="runs">{runsText(r.runs, { plus: false })}</span>
              <span class="won" title="Tests won">
                {r.won}
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** The Super Ball: the backup list's question, one answer each, then all rows at once. */
export function SuperBall({ view, live }: { view: GameView; live: boolean }) {
  const sb = view.superBall!;
  const q = sb.question;
  // Rows hang in when the reveal is seen live; on arrival they are drawn still.
  const was = useRef(sb.revealed);
  const revealedLive = useRef(false);
  if (sb.revealed && !was.current) revealedLive.current = live;
  was.current = sb.revealed;
  const runs = Object.fromEntries(view.standings.map((s) => [s.name, s.runs]));

  return (
    <div class="scene over-screen card super-ball" data-scene="superBall">
      <div class="o-head">
        <span class="plate now o-theme">The Super Ball</span>
        <span class="o-over">{sb.theme}</span>
      </div>
      <div class="o-text">
        <div class="q-text">
          <b class="xi">Pick the XI</b> {q.text}
        </div>
        <div class="q-small">{q.smallPrint}</div>
      </div>
      <Scorecard
        rows={sb.rows}
        measure={q.measure}
        wides={[]}
        widesShown={false}
        powerplay={false}
        flipped={sb.revealed ? XI : 0}
        flippedLive={revealedLive.current ? new Set(sb.rows.map((r) => r.rank)) : undefined}
      />
      <AnswersPanel order={sb.order} calls={sb.calls} unitIn={sb.unitIn} runs={runs} live={live} />
      <div class="q-source">
        Source: {q.source} · as of {q.asOf}
      </div>
    </div>
  );
}
