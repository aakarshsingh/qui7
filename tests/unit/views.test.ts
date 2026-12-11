import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decide, type Command } from '../../src/shared/game/commands';
import type { GameEvent } from '../../src/shared/game/events';
import { currentOver, initialState, reduce, replay, type GameState } from '../../src/shared/game/reducer';
import { QuestionSetSchema } from '../../src/shared/schema';
import { nextAction } from '../../src/shared/game/scenes';
import { adminView, gameView } from '../../src/shared/views';

// ---------------------------------------------------------------- driver (as in engine.test.ts)

const set = QuestionSetSchema.parse(JSON.parse(readFileSync('data/sample/test-sample.json', 'utf8')));
type Body = Command extends infer C ? (C extends Command ? Omit<C, 'seq'> : never) : never;
type Spec = number | 'W' | 'T';
const UNITS = ['GULLIES', 'YORKERS', 'BOUNCER', 'SWEEPER'];

class Driver {
  events: GameEvent[] = [];
  state: GameState = initialState();
  at = 1_000;
  seed = 1;
  /** Called after every accepted event. */
  onStep: (state: GameState) => void = () => {};

  send(body: Body) {
    const d = decide(this.state, { ...body, seq: this.state.seq } as Command, { seed: this.seed++, at: this.at });
    if (!d.ok) throw new Error(`${body.type} rejected: ${d.reason}`);
    this.events.push(d.event);
    this.state = reduce(this.state, d.event);
    this.onStep(this.state);
    return this;
  }

  setup(names: string[]) {
    this.send({ type: 'loadSet', setId: 'test-sample', set });
    this.send({
      type: 'pickUnits',
      units: names.map((name) => ({ entry: `e-${name}`, name, kind: 'team' as const, players: [`${name} Player`] })),
    });
    return this.send({ type: 'setOrder' }).send({ type: 'toss' });
  }

  lock(unit: string, spec: Spec) {
    if (spec === 'T') return this.send({ type: 'timeOut', unit });
    const q = set.questions[currentOver(this.state)!.theme]!;
    const text = spec === 'W' ? 'Nowhere Nagar' : q.ranks[spec - 1]!.answer;
    return this.send({ type: 'lockAnswer', unit, text, rank: spec === 'W' ? null : spec, drs: false });
  }

  over(specs: Record<string, Spec>) {
    this.send({ type: 'openOver' }).send({ type: 'timeoutPlay' });
    this.at += 20_000;
    this.send({ type: 'timeoutEnd' });
    for (const unit of currentOver(this.state)!.order) this.lock(unit, specs[unit]!);
    // Next through the reveal: each batch, the Wides if any, then close.
    while (nextAction(this.state)!.command === 'revealBatch') this.send({ type: 'revealBatch' });
    if (nextAction(this.state)!.command === 'showWides') this.send({ type: 'showWides' });
    return this.send({ type: 'closeOver' });
  }
}

const quoted = (s: string) => JSON.stringify(s);

/** Every string the game feed must not carry at this step. */
function forbidden(state: GameState): string[] {
  const out: string[] = [];
  // The over on show: the one in play, or a closed over on review (every row turned).
  const over = state.scene === 'over' ? currentOver(state) : state.review ? state.overs[state.review - 1]! : null;
  const callTexts = new Set(Object.values(over?.calls ?? {}).map((c) => c.text));
  const played = state.overs.map((o) => o.theme);
  for (const [theme, q] of Object.entries(set.questions)) {
    const revealed = over?.theme === theme ? over.revealed : 0;
    for (const r of q.ranks) {
      if (r.rank > revealed && !callTexts.has(r.answer)) out.push(r.answer);
      out.push(...r.aliases.filter((a) => !callTexts.has(a)));
    }
    for (const r of q.nearMisses) if (!callTexts.has(r.answer)) out.push(r.answer, ...r.aliases);
    if (!played.includes(theme)) out.push(q.text);
  }
  const sb = set.superBall!;
  const sbRevealed = state.superBall?.revealed ?? false;
  for (const r of [...sb.ranks, ...sb.nearMisses]) {
    if (!sbRevealed || r.rank > 11) out.push(r.answer);
    out.push(...r.aliases);
  }
  for (const name of UNITS) out.push(`${name} Player`);
  // Revealed figures are on screen by right; some sample figures share a name with another over's answer.
  const shown = new Set<string>(callTexts);
  if (over) {
    for (const r of set.questions[over.theme]!.ranks) if (r.rank <= over.revealed) shown.add(String(r.figure));
  }
  return out.filter((s) => !shown.has(s)).map(quoted);
}

/** Themes behind overs 5–7 may appear only in the unordered still-to-play list. */
function lockedThemes(state: GameState): string[] {
  if (!state.order || state.powerplay?.confirmed) return [];
  return state.order.overs.slice(4);
}

function checkFeed(state: GameState) {
  const view = gameView(state);
  const text = JSON.stringify(view);
  for (const s of forbidden(state)) expect(text, `scene ${state.scene} seq ${state.seq}`).not.toContain(s);
  const { stillToPlay: _list, ...rest } = view;
  const restText = JSON.stringify(rest);
  for (const theme of lockedThemes(state)) expect(restText, `locked theme at seq ${state.seq}`).not.toContain(quoted(theme));
  for (const row of view.over?.rows ?? []) {
    expect('answer' in row, `row ${row.rank} at seq ${state.seq}`).toBe(row.revealed);
    expect('figure' in row).toBe(row.revealed);
  }
}

// ---------------------------------------------------------------- redaction

describe('the game feed', () => {
  it('never carries admin-only data at any step of a whole Test', () => {
    const d = new Driver();
    let steps = 0;
    d.onStep = (state) => {
      checkFeed(state);
      steps++;
    };
    d.setup(UNITS);
    d.over({ GULLIES: 7, YORKERS: 4, BOUNCER: 9, SWEEPER: 'W' });
    d.send({ type: 'showReview', over: 1 }).send({ type: 'closeReview' });
    d.over({ GULLIES: 1, YORKERS: 8, BOUNCER: 3, SWEEPER: 6 });
    d.over({ GULLIES: 11, YORKERS: 7, BOUNCER: 'T', SWEEPER: 2 });
    d.over({ GULLIES: 5, YORKERS: 2, BOUNCER: 7, SWEEPER: 10 });
    // Over review at Tea, before the pick (Phase 14B).
    d.send({ type: 'showReview', over: 3 }).send({ type: 'showReview', over: 1 }).send({ type: 'closeReview' });
    d.send({ type: 'pickPowerplay', over: 6 }).send({ type: 'confirmPowerplay' });
    for (let i = 0; i < 3; i++) d.over({ GULLIES: 3, YORKERS: 1, BOUNCER: 4, SWEEPER: 5 });
    d.send({ type: 'showReview', over: 6 }).send({ type: 'showReview', over: 2 }).send({ type: 'closeReview' });
    d.send({ type: 'closePlay' });
    // Every event of the Test was checked: setup, each over's steps, Tea, close of play.
    expect(steps).toBe(d.events.length);
    expect(steps).toBeGreaterThan(4 + 7 * 10);
  });

  it('carries the Super Ball list only once it is revealed', () => {
    const d = new Driver();
    d.onStep = checkFeed;
    d.setup(['GULLIES', 'YORKERS']);
    // Level without sharing an answer (T22): ranks 1 and 2 swap; 10 and 11 both cost 3 in the ×2 over.
    for (let i = 0; i < 4; i++) d.over(i % 2 ? { GULLIES: 2, YORKERS: 1 } : { GULLIES: 1, YORKERS: 2 });
    d.send({ type: 'teaToss' }).send({ type: 'pickPowerplay', over: 5 }).send({ type: 'confirmPowerplay' });
    d.over({ GULLIES: 10, YORKERS: 11 });
    d.over({ GULLIES: 1, YORKERS: 2 });
    d.over({ GULLIES: 2, YORKERS: 1 });
    d.send({ type: 'startSuperBall' });
    d.state.superBall!.order.forEach((unit, i) => d.send({ type: 'lockAnswer', unit, text: 'a guess', rank: 4 + i, drs: false }));
    expect(JSON.stringify(gameView(d.state))).not.toContain(quoted(set.superBall!.ranks[3]!.answer));
    d.send({ type: 'revealSuperBall' });
    expect(JSON.stringify(gameView(d.state))).toContain(quoted(set.superBall!.ranks[3]!.answer));
  });

  it("puts a closed over on review as it ended: every row turned, its plates' runs that over, totals as they stood", () => {
    const d = new Driver().setup(['GULLIES', 'YORKERS']);
    d.over({ GULLIES: 7, YORKERS: 'W' }); // 10, -2
    d.over({ GULLIES: 2, YORKERS: 'T' }); // 2, -2
    expect(gameView(d.state).review).toBeNull();
    d.send({ type: 'showReview', over: 1 });
    const view = gameView(d.state);
    expect(view.scene).toBe('board');
    expect(view.over).toBeNull();
    const review = view.review!;
    expect(review.over.n).toBe(1);
    expect(review.over.theme).toBe(d.state.overs[0]!.theme);
    expect(review.over.revealed).toBe(11);
    expect(review.over.rows.every((r) => r.revealed && 'answer' in r)).toBe(true);
    expect(review.over.rows[6]!.hits).toEqual([{ unit: 'GULLIES', runs: 10, drs: false }]);
    expect(review.over.wides).toEqual([{ unit: 'YORKERS', text: 'Nowhere Nagar', runs: -2 }]);
    expect(review.over.calls.GULLIES).toEqual({ text: set.questions[d.state.overs[0]!.theme]!.ranks[6]!.answer, drs: false, timedOut: false });
    // The totals as they stood after over 1, not now.
    expect(Object.fromEntries(review.standings.map((s) => [s.name, s.runs]))).toEqual({ GULLIES: 10, YORKERS: -2 });
    expect(Object.fromEntries(view.standings.map((s) => [s.name, s.runs]))).toEqual({ GULLIES: 12, YORKERS: -4 });
    // Admin sees which over is on review.
    expect(adminView(d.state).review).toBe(1);
    d.send({ type: 'closeReview' });
    expect(gameView(d.state).review).toBeNull();
  });

  it('carries the press the server is holding, for admin only', () => {
    const d = new Driver().setup(['GULLIES']);
    expect(adminView(d.state).held).toBeNull();
    expect(adminView(d.state, null, 'Start over 1').held).toBe('Start over 1');
    expect('held' in gameView(d.state)).toBe(false);
  });

  it('puts the Super Ball winner first on the final, alone on 1', () => {
    const d = new Driver();
    d.setup(['GULLIES', 'YORKERS']);
    // Level without sharing an answer (T22): ranks 1 and 2 swap; 10 and 11 both cost 3 in the ×2 over.
    for (let i = 0; i < 4; i++) d.over(i % 2 ? { GULLIES: 2, YORKERS: 1 } : { GULLIES: 1, YORKERS: 2 });
    d.send({ type: 'teaToss' }).send({ type: 'pickPowerplay', over: 5 }).send({ type: 'confirmPowerplay' });
    d.over({ GULLIES: 10, YORKERS: 11 });
    d.over({ GULLIES: 1, YORKERS: 2 });
    d.over({ GULLIES: 2, YORKERS: 1 });
    d.send({ type: 'startSuperBall' });
    // YORKERS, second in the roster, call the higher rank and win.
    for (const unit of d.state.superBall!.order) {
      const rank = unit === 'YORKERS' ? 4 : 1;
      d.send({ type: 'lockAnswer', unit, text: set.superBall!.ranks[rank - 1]!.answer, rank, drs: false });
    }
    d.send({ type: 'revealSuperBall' });
    expect(d.state.result).toMatchObject({ kind: 'win', winner: 'YORKERS', by: 'superBall' });
    for (const view of [gameView(d.state), adminView(d.state)]) {
      expect(view.standings.map((s) => [s.name, s.position])).toEqual([
        ['YORKERS', 1],
        ['GULLIES', 2],
      ]);
    }
  });

  it('shows units by name only', () => {
    const d = new Driver().setup(['GULLIES', 'YORKERS']);
    expect(gameView(d.state).units).toEqual(
      expect.arrayContaining([{ name: 'GULLIES', kind: 'team' }, { name: 'YORKERS', kind: 'team' }]),
    );
  });

  it('lists the seven themes alphabetically while setting up, and only then', () => {
    const d = new Driver();
    expect(gameView(d.state).themes, 'no set yet').toBeNull();
    d.send({ type: 'loadSet', setId: 'test-sample', set });
    const themes = Object.keys(set.questions).sort((a, b) => a.localeCompare(b));
    expect(gameView(d.state).themes).toEqual(themes);
    d.send({ type: 'pickUnits', units: [{ entry: 'e-G', name: 'GULLIES', kind: 'team', players: ['G Player'] }] });
    expect(gameView(d.state).themes, 'with the teams picked').toEqual(themes);
    d.send({ type: 'setOrder' });
    expect(gameView(d.state).themes, 'gone once the order of play is set').toBeNull();
  });

  it('hides the themes behind 5–7 until the Powerplay is confirmed', () => {
    const d = new Driver().setup(['GULLIES']);
    const before = gameView(d.state);
    expect(before.order!.overs.slice(4)).toEqual([null, null, null]);
    expect(before.order!.overs.slice(0, 4).every((t) => typeof t === 'string')).toBe(true);
    // Alphabetical, and the same at every showing: it says nothing about which over is which (pentest 2026-12-10).
    expect(before.stillToPlay).toEqual([...d.state.order!.overs.slice(4)].sort((a, b) => a.localeCompare(b)));
    for (let i = 0; i < 4; i++) d.over({ GULLIES: 2 });
    expect(gameView(d.state).stillToPlay, 'the same at Tea').toEqual(before.stillToPlay);
    d.send({ type: 'pickPowerplay', over: 7 });
    expect(gameView(d.state).order!.overs.slice(4)).toEqual([null, null, null]);
    d.send({ type: 'confirmPowerplay' });
    expect(gameView(d.state).order!.overs).toEqual(d.state.order!.overs);
  });

  it('lamps rows once every unit is in (Light up by itself), without saying whose', () => {
    const d = new Driver().setup(['GULLIES', 'YORKERS']);
    d.send({ type: 'openOver' }).send({ type: 'timeoutEnd' });
    const [a, b] = currentOver(d.state)!.order;
    d.lock(a!, 2);
    expect(gameView(d.state).over!.rows.some((r) => r.lit)).toBe(false);
    d.lock(b!, 'W');
    const rows = gameView(d.state).over!.rows;
    expect(rows.filter((r) => r.lit).map((r) => r.rank)).toEqual([2]);
    expect(rows.every((r) => !('hits' in r))).toBe(true);
  });

  it('counts runs on the scoreboard only as rows are revealed', () => {
    const d = new Driver().setup(['GULLIES', 'YORKERS']);
    d.send({ type: 'openOver' }).send({ type: 'timeoutEnd' });
    const [a, b] = currentOver(d.state)!.order;
    d.lock(a!, 2).lock(b!, 6);
    const runs = () => Object.fromEntries(gameView(d.state).standings.map((s) => [s.name, s.runs]));
    expect(runs()).toEqual({ [a!]: 0, [b!]: 0 });
    d.send({ type: 'revealBatch' }); // 1 to 2
    expect(runs()).toEqual({ [a!]: 2, [b!]: 0 });
    d.send({ type: 'revealBatch' }); // 3 to 6
    expect(runs()).toEqual({ [a!]: 2, [b!]: 8 });
    expect(gameView(d.state).over!.rows[1]).toMatchObject({ revealed: true, hits: [{ unit: a, runs: 2 }] });
  });

  it('shows a locked answer and its DRS together, and nothing before the lock', () => {
    const d = new Driver().setup(['GULLIES']);
    d.send({ type: 'openOver' }).send({ type: 'timeoutEnd' });
    expect(gameView(d.state).over!.calls).toEqual({});
    d.send({ type: 'lockAnswer', unit: 'GULLIES', text: 'My Guess', rank: 9, drs: true });
    expect(gameView(d.state).over!.calls.GULLIES).toEqual({ text: 'My Guess', drs: true, timedOut: false });
  });

  it('gives admin the whole key', () => {
    const d = new Driver().setup(['GULLIES']);
    const text = JSON.stringify(adminView(d.state));
    const q = Object.values(set.questions)[0]!;
    expect(text).toContain(quoted(q.ranks[10]!.answer));
    expect(text).toContain(quoted(q.nearMisses[0]!.answer));
    expect(text).toContain('GULLIES Player');
  });
});

// ---------------------------------------------------------------- over stages

describe('the over stage', () => {
  const open = () => new Driver().setup(['GULLIES', 'YORKERS']).send({ type: 'openOver' });

  it('is the question while the timeout is paused or running', () => {
    const d = open();
    expect(gameView(d.state).overStage).toBe('question');
    d.send({ type: 'timeoutPlay' });
    expect(gameView(d.state).overStage).toBe('question');
    expect(adminView(d.state).overStage).toBe('question');
  });

  it('is the answers once the timeout ends, until the last unit locks', () => {
    const d = open().send({ type: 'timeoutEnd' });
    expect(gameView(d.state).overStage).toBe('answers');
    d.lock(currentOver(d.state)!.order[0]!, 3);
    expect(gameView(d.state).overStage).toBe('answers');
    d.lock(currentOver(d.state)!.order[1]!, 5);
    expect(gameView(d.state).overStage).toBe('card');
    expect(adminView(d.state).overStage).toBe('card');
  });

  it('is the card when every unit is Timed out', () => {
    const d = open().send({ type: 'timeoutEnd' });
    for (const unit of currentOver(d.state)!.order) d.lock(unit, 'T');
    expect(gameView(d.state).overStage).toBe('card');
  });

  it('stays the card after a Fix', () => {
    const d = open().send({ type: 'timeoutEnd' });
    const [a, b] = currentOver(d.state)!.order;
    d.lock(a!, 3).lock(b!, 5);
    d.send({ type: 'fixLock', unit: a!, text: 'fixed', rank: 4, drs: false });
    expect(gameView(d.state).overStage).toBe('card');
  });

  it('goes back to the answers when the last lock is undone', () => {
    const d = open().send({ type: 'timeoutEnd' });
    const [a, b] = currentOver(d.state)!.order;
    d.lock(a!, 3).lock(b!, 5);
    expect(gameView(replay(d.events.slice(0, -1))).overStage).toBe('answers');
  });

  it('asks for the first batch next, with no press in between (Light up is by itself)', () => {
    const d = open();
    expect(adminView(d.state).next).toMatchObject({ command: 'timeoutPlay' });
    d.send({ type: 'timeoutPlay' });
    expect(adminView(d.state).next).toMatchObject({ command: 'timeoutEnd' });
    d.send({ type: 'timeoutEnd' });
    const [a, b] = currentOver(d.state)!.order;
    expect(adminView(d.state).next).toMatchObject({ command: 'lockAnswer', unit: a });
    d.lock(a!, 3);
    expect(adminView(d.state).next).toMatchObject({ command: 'lockAnswer', unit: b });
    d.lock(b!, 5);
    expect(adminView(d.state).next).toEqual({ command: 'revealBatch', label: 'Reveal 1 to 3' });
  });

  it('is null outside an over', () => {
    const d = new Driver().setup(['GULLIES']);
    expect(gameView(d.state).overStage).toBeNull();
  });
});
