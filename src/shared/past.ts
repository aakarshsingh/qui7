/**
 * Overs read back from a Test's state: who said what, what it scored, and the
 * totals after each. Pure, so one set of facts serves admin's Past Tests, the
 * answer sheet on the game and, later, the result card. `full` adds what only
 * admin may see: the family, the small print and the whole XI.
 */
import { tallies, type GameState, type LockedCall, type OverState } from './game/reducer';
import type { History, Question, SuperBall } from './schema';
import { runsFor, standings } from './scoring';
import { XI } from './vocab';

/** A Test in history. `log`: its full log is here too, so it can be opened. `guestHost`: who hosted it, when a guest did. */
export type PastTest = History['tests'][number] & { log: boolean; guestHost?: string };

export interface PastCall {
  unit: string;
  text: string;
  kind: 'rank' | 'wide' | 'timedOut';
  /** The row hit, 1 to 11; null for a Wide or Timed out. */
  rank: number | null;
  runs: number;
  drs: boolean;
  /** What DRS saved, when it saved anything. */
  saved?: number;
  /** From the log, for admin: how long the team took, in seconds, and where a near miss stood on the list. */
  secs?: number;
  near?: number;
}

export interface PastOver {
  /** 1 to 7; null for the Super Ball. */
  n: number | null;
  theme: string;
  question: string;
  powerplay: boolean;
  /** In batting order. */
  calls: PastCall[];
  /** Every team's runs after this over, in pick order; empty for the Super Ball, which adds none. */
  totals: { unit: string; runs: number }[];
  /** Admin only. */
  full?: { family: string | null; smallPrint: string; xi: { rank: number; answer: string; figure: string }[]; minutes: number | null };
}

export interface PastDetail {
  test: PastTest;
  /** How many Tests were played before it. */
  ordinal: number;
  overs: PastOver[];
}

/** A team on the sheet: its runs and Thalas, the leader first. */
export interface SheetUnit {
  name: string;
  runs: number;
  thalas: number;
}

const callOf = (unit: string, call: LockedCall, powerplay: boolean): PastCall => {
  const runs = runsFor(call, { powerplay });
  const saved = call.drs ? runs - runsFor({ ...call, drs: false }, { powerplay }) : 0;
  return {
    unit,
    text: call.text,
    kind: call.result.kind,
    rank: call.result.kind === 'rank' ? call.result.rank : null,
    runs,
    drs: call.drs,
    ...(saved > 0 ? { saved } : {}),
  };
};

const fullOf = (q: Question | SuperBall) => ({
  family: 'family' in q ? q.family : null,
  smallPrint: q.smallPrint,
  xi: q.ranks.slice(0, XI).map((r) => ({ rank: r.rank, answer: r.answer, figure: `${r.figure} ${r.unit}`.trim() })),
  minutes: null,
});

/** The overs `keep` lets through, then the Super Ball once it is revealed. */
export function pastOvers(state: GameState, { full = false, keep = () => true }: { full?: boolean; keep?: (over: OverState) => boolean } = {}): PastOver[] {
  const set = state.set;
  if (!set) return [];
  const overs = state.overs.filter(keep).map((o): PastOver => {
    const q = set.questions[o.theme]!;
    return {
      n: o.n,
      theme: o.theme,
      question: q.text,
      powerplay: o.powerplay,
      calls: o.order.flatMap((u) => (o.calls[u] ? [callOf(u, o.calls[u], o.powerplay)] : [])),
      totals: tallies({ ...state, overs: state.overs.slice(0, o.n) }).map((t) => ({ unit: t.name, runs: t.runs })),
      ...(full ? { full: fullOf(q) } : {}),
    };
  });
  const sb = state.superBall;
  if (!sb?.revealed || !set.superBall) return overs;
  const calls = sb.order.flatMap((u) => (sb.calls[u] ? [callOf(u, sb.calls[u], false)] : []));
  return [...overs, { n: null, theme: set.superBall.theme, question: set.superBall.text, powerplay: false, calls, totals: [], ...(full ? { full: fullOf(set.superBall) } : {}) }];
}

/** The answer sheet for the game: closed overs only, so nothing the room hasn't seen. */
export function answerSheet(state: GameState): { overs: PastOver[]; units: SheetUnit[] } {
  const closed = { ...state, overs: state.overs.filter((o) => o.closed) };
  return { overs: pastOvers(closed), units: standings(tallies(closed)).map(({ name, runs, thalas }) => ({ name, runs, thalas })) };
}
