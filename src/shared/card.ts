/**
 * The result card's facts (first-game feedback 8): who won, how each team
 * played, one award each, a line, the Thalas and the moment of the night. All
 * worked out by fixed rules from the Test's log, so every word is true; the
 * host may still reword it before it is downloaded. Nobody's award is about
 * losing. Pure, so a past Test's card comes out the same every time.
 */
import { CARD_LINES, type LineTag } from './cardLines';
import type { PastCall, PastDetail } from './past';
import { THALA_RANK, TOP_ORDER } from './vocab';

type Shot = PastCall & { n: number; powerplay: boolean };

/** What one team did. */
interface Facts {
  name: string;
  label: string;
  runs: number;
  thalas: number;
  shots: Shot[];
  /** Runs after each over, from 0. */
  path: number[];
  low: number;
  best: Shot | null;
  /** Seconds an answer took on average, the host's typing included; null if the log doesn't say. */
  pace: number | null;
  wides: number;
  near: number | null;
  drsSaved: number;
  drsUsed: boolean;
  allIn: boolean;
  risky: boolean;
  safe: boolean;
  /** Given once all are known, so no two are alike. */
  style: string;
  styleTag: LineTag;
}

export interface CardUnit {
  name: string;
  label: string;
  runs: number;
  thalas: number;
  style: string;
  award: string;
  line: string;
  /** "Mizoram, +20"; null if nothing scored. */
  best: string | null;
  path: number[];
  /** The overs a Thala came in. */
  thalaOvers: number[];
}

export interface CardModel {
  title: string;
  date: string;
  headline: string;
  winner: string | null;
  units: CardUnit[];
  powerplay: number | null;
  honours: { answer: string; label: string; runs: number; theme: string; powerplay: boolean }[];
  moment: string;
}

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
const runsOf = (n: number) => `${n} run${n === 1 ? '' : 's'}`;
const PLACES = ['First', 'Second', 'Third', 'Fourth', 'Fifth'];

function factsOf({ test, overs }: PastDetail): Facts[] {
  const played = overs.filter((o) => o.n !== null);
  const facts = test.units.map((u): Facts => {
    const shots = played.flatMap((o) => o.calls.filter((c) => c.unit === u.name).map((c) => ({ ...c, n: o.n!, powerplay: o.powerplay })));
    const path = [0, ...played.map((o) => o.totals.find((t) => t.unit === u.name)?.runs ?? 0)];
    const paced = shots.flatMap((s) => (s.secs === undefined ? [] : [s.secs]));
    const wides = shots.filter((s) => s.rank === null).length;
    const deep = shots.filter((s) => s.rank !== null && s.rank >= 4).length;
    const top = shots.filter((s) => s.rank !== null && s.rank <= 3).length;
    const half = shots.length / 2;
    const best = [...shots].sort((a, b) => b.runs - a.runs)[0] ?? null;
    const solo = u.players.length === 1 && u.players[0]!.toUpperCase() === u.name;
    return {
      name: u.name,
      label: solo ? u.players[0]! : u.name,
      runs: u.runs,
      thalas: u.thalas,
      shots,
      path,
      low: Math.min(...path),
      best: best && best.runs > 0 ? best : null,
      pace: paced.length > 0 && paced.length === shots.length ? paced.reduce((a, b) => a + b, 0) / paced.length : null,
      wides,
      near: shots.reduce<number | null>((n, s) => (s.near !== undefined && (n === null || s.near < n) ? s.near : n), null),
      drsSaved: shots.reduce((n, s) => n + (s.saved ?? 0), 0),
      drsUsed: shots.some((s) => s.drs),
      allIn: u.thalas >= 1 && wides >= 2,
      risky: deep > half,
      safe: top > half,
      style: '',
      styleTag: 'steady',
    };
  });
  const winner = test.outcome.kind === 'win' ? test.outcome.winner : null;
  facts.sort((a, b) => Number(b.name === winner) - Number(a.name === winner) || b.runs - a.runs || b.thalas - a.thalas);
  giveStyles(facts, winner);
  return facts;
}

/** How each team played: the first description that is true of it and nobody above it has taken, so no two on a card are alike. */
function giveStyles(units: Facts[], winner: string | null): void {
  const taken = new Set<string>();
  const slowest = units.length > 1 ? most(units, (f) => f.pace) : null;
  for (const f of units) {
    const others = units.filter((u) => u !== f);
    const ledAfter = (over: number) => others.length > 0 && others.every((u) => (f.path[over] ?? 0) > (u.path[over] ?? 0));
    const last = f.shots.at(-1)?.runs ?? 0;
    const styles: [string, LineTag, boolean][] = [
      ['All or nothing', 'allIn', f.allIn],
      ['Never in the red', 'neverRed', f.shots.length > 0 && f.shots.every((s) => s.runs > 0)],
      ['The fast starter', 'fastStart', f.name !== winner && ledAfter(1) && ledAfter(2)],
      ['The risk-taker', 'risky', f.risky],
      ['Safe hands', 'safe', f.safe],
      ['The fightback', 'comeback', f.low <= -5 && f.runs > 0],
      ['The slow burner', 'slow', f === slowest && f.name !== winner],
      ['The finisher', 'steady', last > 0 && others.every((u) => last > (u.shots.at(-1)?.runs ?? 0))],
      ['The all-rounder', 'steady', true],
      ['The entertainer', 'steady', true],
      ['The wildcard', 'steady', true],
      ['The team player', 'steady', true],
      ['The crowd’s pick', 'steady', true],
    ];
    const [style, tag] = styles.find(([name, , is]) => is && !taken.has(name))!;
    taken.add(style);
    f.style = style;
    f.styleTag = tag;
  }
}

/** The one with the most of something, if it counts for anything; the higher-placed on a tie. */
const most = (units: Facts[], of: (f: Facts) => number | null, from = -Infinity) =>
  units.reduce<Facts | null>((top, f) => {
    const n = of(f);
    return n !== null && n >= from && (top === null || n > of(top)!) ? f : top;
  }, null);

/** The awards, the first to fit winning; each goes once, and a team has one. `players`: how many the winners are. */
function awards(units: Facts[], winner: string | null, players: number): Map<string, string> {
  const out = new Map<string, string>();
  const slowest = units.length > 1 ? most(units, (f) => f.pace) : null;
  const quickest = units.length > 1 ? most(units, (f) => (f.pace === null ? null : -f.pace)) : null;
  const powerplay = (f: Facts) => f.shots.find((s) => s.powerplay)?.runs ?? null;
  const list: [string, (free: Facts[]) => Facts | null | undefined][] = [
    ['Captain Cool', (free) => free.find((f) => f.name === winner && f === slowest)],
    [players > 1 ? 'Players of the Match' : 'Player of the Match', (free) => free.find((f) => f.name === winner)],
    ['Comeback Star', (free) => most(free.filter((f) => f.low <= -5 && f.runs > 0), (f) => f.runs - f.low)],
    ['Quickest Draw', (free) => free.find((f) => f === quickest)],
    ['Thala Club', (free) => most(free, (f) => f.thalas, 2)],
    ['The Wall', (free) => free.find((f) => f.shots.length > 0 && f.shots.every((s) => s.rank !== null && s.rank <= TOP_ORDER))],
    ['Powerplay Pro', (free) => most(free, powerplay, 10)],
    ["The Third Umpire's Friend", (free) => most(free, (f) => f.drsSaved, 1)],
    ['Biggest Hitter', (free) => most(free, (f) => f.best?.runs ?? null, 8)],
    ['So Near', (free) => free.find((f) => f.near !== null && f.near <= 13)],
    ['Slow and Steady', (free) => free.find((f) => f === slowest)],
  ];
  for (const [award, pick] of list) {
    const f = pick(units.filter((u) => !out.has(u.name)));
    if (f) out.set(f.name, award);
  }
  const spare = ['Spirit of Cricket', 'Nets Legend', 'Best Dressed in the Pavilion', 'Tea Break Champion', 'Crowd Favourite'];
  for (const f of units) if (!out.has(f.name)) out.set(f.name, spare.shift()!);
  return out;
}

/** The lines that are true of a team, its award's and style's first. */
function linesFor(f: Facts, award: string, units: Facts[], winner: string | null, margin: number | null): string[] {
  const won = f.name === winner;
  const slowest = units.length > 1 && most(units, (u) => u.pace) === f;
  const ahead = won && units.length > 1 ? (f.path.at(-2) ?? 0) - Math.max(...units.filter((u) => u !== f).map((u) => u.path.at(-2) ?? 0)) : 0;
  const truths: [LineTag, boolean][] = [
    ['cool', award === 'Captain Cool'],
    ['quick', award === 'Quickest Draw'],
    [f.styleTag, true],
    ['comeback', f.low <= -5 && f.runs > 0],
    ['twoThalas', f.thalas >= 2],
    ['ppThala', f.shots.some((s) => s.powerplay && s.rank === THALA_RANK)],
    ['drsSaved', f.drsSaved > 0],
    ['thala', f.thalas >= 1],
    ['slow', slowest && !won],
    ['photo', margin === 1 && units.indexOf(f) < 2],
    ['close', margin !== null && margin > 0 && margin <= 5 && units.indexOf(f) < 2],
    ['lap', ahead >= 10],
    ['bigWin', won && margin !== null && margin >= 10],
    ['near', f.near !== null && f.near <= 13],
    ['wides', f.wides >= 2],
    ['drsUnused', !f.drsUsed],
    ['always', true],
  ];
  return [...new Set(truths.filter(([, is]) => is).flatMap(([tag]) => CARD_LINES[tag]))];
}

function momentOf(units: Facts[], overs: PastDetail['overs'], winner: string | null): string {
  const calls = units.filter((f) => f.drsUsed).length;
  // A DRS that changed a place: without it, the team just behind would have been ahead.
  for (const [i, f] of units.entries()) {
    const next = units[i + 1];
    if (!next || f.drsSaved === 0 || f.name === winner && f.runs === next.runs) continue;
    const gap = f.runs - next.runs;
    if (gap >= 0 && f.drsSaved > gap) {
      return `${calls === 1 ? 'The only DRS of the Test' : 'A DRS call'} saved ${f.label} ${runsOf(f.drsSaved)}. ${PLACES[i]} place came down to ${gap === 0 ? 'Thalas' : gap === 1 ? 'a single run' : runsOf(gap)}.`;
    }
  }
  const top = units[0];
  if (!top) return '';
  const before = (f: Facts) => f.path.at(-2) ?? 0;
  if (winner && units.length > 1 && units.slice(1).some((f) => before(f) > before(top))) return `${top.label} took the lead with the very last over.`;
  const big = units.flatMap((f) => f.shots.map((s) => ({ f, s }))).sort((a, b) => b.s.runs - a.s.runs)[0];
  if (big && big.s.rank === THALA_RANK && big.s.powerplay) return `${big.f.label} saved a Thala for the Powerplay: “${big.s.text}”, for ${big.s.runs} runs in one go.`;
  if (big && big.s.runs > 0) return `The shot of the night: ${big.f.label} with “${big.s.text}” in ${overs.find((o) => o.n === big.s.n)?.theme ?? 'the middle'}, for ${runsOf(big.s.runs)}.`;
  return 'A bowlers’ night: nobody got the ball past the ring.';
}

/** The card for one Test. `detail.ordinal`, how many Tests came before, turns the lines round from one to the next. */
export function cardOf(detail: PastDetail): CardModel {
  const { test, overs, ordinal } = detail;
  const units = factsOf(detail);
  const winner = test.outcome.kind === 'win' ? test.outcome.winner : null;
  const margin = units.length > 1 ? units[0]!.runs - units[1]!.runs : null;
  const given = awards(units, winner, test.units.find((u) => u.name === winner)?.players.length ?? 1);
  const used = new Set<string>();
  const themes = new Map(overs.map((o) => [o.n, o.theme]));
  const first = units[0];
  const solo = first !== undefined && test.units.find((u) => u.name === first.name)?.players.length === 1;
  const win = solo ? 'wins' : 'win';
  const headline =
    test.outcome.kind === 'tied' || !first
      ? 'Tied Test'
      : test.outcome.by === 'thalas'
        ? `${first.label} ${win} on Thalas`
        : test.outcome.by === 'superBall'
          ? `${first.label} ${win} the Super Ball`
          : test.outcome.margin === 0
            ? `${first.label} ${win}`
            : `${first.label} ${win} by ${runsOf(test.outcome.margin)}`;
  return {
    title: `Test ${test.test}`,
    date: new Date(`${test.date}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }),
    headline,
    winner,
    units: units.map((f): CardUnit => {
      const award = given.get(f.name)!;
      const pool = linesFor(f, award, units, winner, margin);
      // The next Test starts one further down the same list; never the same line twice on a card.
      const line = pool.map((_, i) => pool[(ordinal + i) % pool.length]!).find((l) => !used.has(l)) ?? pool[0]!;
      used.add(line);
      return {
        name: f.name,
        label: f.label,
        runs: f.runs,
        thalas: f.thalas,
        style: f.style,
        award,
        line,
        best: f.best ? `${f.best.text}, ${signed(f.best.runs)}` : null,
        path: f.path,
        thalaOvers: f.shots.filter((s) => s.rank === THALA_RANK).map((s) => s.n),
      };
    }),
    powerplay: overs.find((o) => o.powerplay)?.n ?? null,
    honours: units
      .flatMap((f) => f.shots.filter((s) => s.rank === THALA_RANK).map((s) => ({ answer: s.text, label: f.label, runs: s.runs, theme: themes.get(s.n) ?? '', powerplay: s.powerplay, n: s.n })))
      .sort((a, b) => b.runs - a.runs || a.n - b.n)
      .map(({ n: _, ...h }) => h),
    moment: momentOf(units, overs, winner),
  };
}
