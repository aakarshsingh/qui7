/**
 * The final: the Test result as one table, the winner's row larger, the
 * others equal, with jerseys, and the result in words ("TEAM win by N runs").
 * Level after Thalas → the Super Ball (a mini over on the backup list, one
 * answer each, one reveal) → a Tied Test. When the Test counts towards a
 * series, the series panel follows; otherwise nothing about series shows.
 */
import { useRef } from 'preact/hooks';
import type { GameView } from '../../shared/views';
import { AnswersPanel } from '../../ui/AnswersPanel';
import { JerseyIcon } from '../../ui/icons';
import { Scorecard } from '../../ui/Scorecard';
import { XI } from '../../shared/vocab';
import { Header } from './SetOrder';

type Result = NonNullable<GameView['result']>;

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
            <span class="tot">{s.runs < 0 ? `−${-s.runs}` : s.runs}</span>
          </div>
        ))}
      </div>
      {view.series.on ? (
        <div class="series-table frame">
          <span class="cap">Series</span>
          <div class="series-name">{view.series.name}</div>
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
