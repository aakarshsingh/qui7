/**
 * The final: the Test result as one board, the winner's row larger and
 * yellow, the others equal, jerseys, totals on tins, and the result in words ("TEAM win by N runs").
 * Level after Thalas → the Super Ball (a mini over on the backup list, one
 * answer each, its rows turned one at a time) → a Tied Test. When the Test counts towards a
 * series, the series table follows: players ranked by runs across its Tests,
 * then Tests won, each with their team names in light. Otherwise nothing
 * about series shows.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { LAMPS_MS, ROW_INTERVAL_MS } from '../../shared/motion';
import { runsText } from '../../shared/runs';
import type { GameView } from '../../shared/views';
import { AnswersPanel } from '../../ui/AnswersPanel';
import { Jerseys } from '../../ui/icons';
import { Fit, Scorecard, useFit } from '../../ui/Scorecard';
import { Tins } from '../../ui/Tins';
import { XI, type UnitKind } from '../../shared/vocab';
import { verb } from '../../shared/words';
import { crowd } from '../sound';
import { useFlipped } from './Over';
import { Header } from './SetOrder';

type Result = NonNullable<GameView['result']>;

/** With more players than this, a series row is one line: the player, then the teams. */
const TWO_LINE_ROWS = 10;

/** `units`: who played, since a solo player "wins" and a team "win". */
export function resultText(result: Result, units: readonly { name: string; kind: UnitKind }[]): string {
  switch (result.kind) {
    case 'superBall':
      return `Level: the Super Ball decides between ${new Intl.ListFormat('en-GB').format(result.contenders)}`;
    case 'tied':
      return 'Tied Test';
    case 'win': {
      const wins = `${result.winner} ${verb('win', result.winner, units)}`;
      if (result.by === 'thalas') return `${wins} on Thalas`;
      if (result.by === 'superBall') return `${wins} the Super Ball`;
      if (result.margin === 0) return wins;
      return `${wins} by ${result.margin} run${result.margin === 1 ? '' : 's'}`;
    }
  }
}

export function Final({ view }: { view: GameView }) {
  const result = view.result;
  const winner = result?.kind === 'win' ? result.winner : null;
  const words = useRef<HTMLDivElement>(null);
  useFit(words, { strict: true });
  const series = view.series.table ?? [];
  return (
    <div class={`scene final ${view.series.on ? 'with-series' : ''}`} data-scene="final">
      <Header right={view.scene === 'closed' ? 'Close of play' : 'The result'} />
      <div class="final-table">
        {result ? (
          <div class="result" ref={words}>
            {resultText(result, view.units)}
          </div>
        ) : null}
        {view.standings.map((s) => (
          <div class={`final-row ${s.name === winner ? 'winner' : ''}`} key={s.name} data-unit={s.name}>
            <span class="board">
              <Fit class="nm">{s.name}</Fit>
              <Jerseys count={s.thalas} />
            </span>
            <Tins value={s.runs} />
          </div>
        ))}
      </div>
      {view.series.on ? (
        <div class={`series-table ${series.length > TWO_LINE_ROWS ? 'tight' : ''}`} style={{ '--rows': String(series.length) }}>
          <Fit class="series-name">{view.series.name}</Fit>
          <div class="series-head" aria-hidden="true">
            <span />
            <span>Player</span>
            <span>Runs</span>
            <span>Won</span>
          </div>
          {series.map((r) => (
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

/** The Super Ball: the backup list's question, one answer each; then the lamps, the rows one at a time, and the Wides. */
export function SuperBall({ view, live }: { view: GameView; live: boolean }) {
  const sb = view.superBall!;
  const q = sb.question;
  // Rows hang in when the reveal is seen live; on arrival they are drawn still.
  const was = useRef(sb.revealed);
  const revealedLive = useRef(false);
  if (sb.revealed && !was.current) revealedLive.current = live;
  was.current = sb.revealed;
  const runs = Object.fromEntries(view.standings.map((s) => [s.name, s.runs]));
  const { flipped, turned } = useFlipped(sb.revealed ? XI : 0, live, sb.rows, LAMPS_MS);
  // The Wides after the last row, as in an over.
  const [widesShown, setWidesShown] = useState(sb.revealed);
  useEffect(() => {
    if (!sb.revealed) return setWidesShown(false);
    if (flipped < XI) return;
    if (!live) return setWidesShown(true);
    const t = setTimeout(() => {
      setWidesShown(true);
      if (sb.wides.length > 0) crowd('ooh');
    }, ROW_INTERVAL_MS);
    return () => clearTimeout(t);
  }, [sb.revealed, flipped, live]);
  /** A team's runs go up with its row; a Wide's, and a Timed out's, at the end. */
  const landed = (unit: string) => {
    const row = sb.rows.find((r) => r.hits?.some((h) => h.unit === unit));
    return row ? row.rank <= flipped : widesShown;
  };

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
        wides={sb.wides}
        widesShown={widesShown}
        widesLit={sb.revealed && sb.wides.length > 0}
        widesLive={revealedLive.current}
        powerplay={false}
        flipped={flipped}
        lampsLive={revealedLive.current}
        flippedLive={turned}
      />
      {/* Revealed: each contender's runs on the ball beside the level totals, so the room sees why (T18) */}
      <AnswersPanel
        order={sb.order}
        calls={sb.calls}
        unitIn={sb.unitIn}
        runs={runs}
        card={sb.revealed}
        overLabel="Super Ball"
        chips={Object.fromEntries(Object.entries(sb.runs).filter(([unit]) => landed(unit)).map(([unit, r]) => [unit, [{ key: 'sb', runs: r }]]))}
        live={live}
      />
      <div class="q-source">
        Source: {q.source} · as of {q.asOf}
      </div>
    </div>
  );
}
