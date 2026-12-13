import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { decide, type Command } from '../../src/shared/game/commands';
import type { GameEvent } from '../../src/shared/game/events';
import { currentOver, initialState, reduce, replay, tallies, type GameState } from '../../src/shared/game/reducer';
import { allowedCommands, nextAction, RULE_SLIDES, SLIDES, undoLabel } from '../../src/shared/game/scenes';
import { QuestionSetSchema, type QuestionSet } from '../../src/shared/schema';

// ---------------------------------------------------------------- driver

const sampleSet = QuestionSetSchema.parse(JSON.parse(readFileSync('data/sample/test-sample.json', 'utf8')));
type Body = Command extends infer C ? (C extends Command ? Omit<C, 'seq'> : never) : never;
type Spec = number | 'W' | 'T' | { rank: number | 'W'; drs: true };

class Driver {
  events: GameEvent[] = [];
  state: GameState = initialState();
  at = 1_000;
  seed = 1;

  try(body: Body) {
    const d = decide(this.state, { ...body, seq: this.state.seq } as Command, { seed: this.seed++, at: this.at });
    if (d.ok) {
      this.events.push(d.event);
      this.state = reduce(this.state, d.event);
    }
    return d;
  }

  send(body: Body) {
    const d = this.try(body);
    if (!d.ok) throw new Error(`${body.type} rejected: ${d.reason}`);
    return this;
  }

  setup(names: string[], set: QuestionSet = sampleSet) {
    this.send({ type: 'loadSet', setId: 'test-sample', set });
    this.send({
      type: 'pickUnits',
      units: names.map((name) => ({ entry: `e-${name}`, name, kind: 'team' as const, players: [`${name} Player`] })),
    });
    this.send({ type: 'setOrder' });
    this.send({ type: 'toss' });
    return this;
  }

  lock(unit: string, spec: Spec) {
    if (spec === 'T') return this.send({ type: 'timeOut', unit });
    const { rank, drs } = typeof spec === 'object' ? spec : { rank: spec, drs: false };
    const over = currentOver(this.state)!;
    const q = this.state.set!.questions[over.theme]!;
    const text = rank === 'W' ? 'Nowhere Nagar' : q.ranks[rank - 1]!.answer;
    return this.send({ type: 'lockAnswer', unit, text, rank: rank === 'W' ? null : rank, drs });
  }

  /** Opens the next over, runs the timeout and locks every unit in batting order. */
  answer(specs: Record<string, Spec>) {
    this.send({ type: 'openOver' });
    this.send({ type: 'timeoutPlay' });
    this.at += 20_000;
    this.send({ type: 'timeoutEnd' });
    for (const unit of currentOver(this.state)!.order) this.lock(unit, specs[unit]!);
    return this;
  }

  /** Next through the reveal as the host presses it: each batch, the Wides if any, then close. */
  reveal() {
    while (nextAction(this.state)!.command === 'revealBatch') this.send({ type: 'revealBatch' });
    if (nextAction(this.state)!.command === 'showWides') this.send({ type: 'showWides' });
    return this.send({ type: 'closeOver' });
  }

  /** The batches the host steps through, as [from, to] row pairs. */
  batchesPressed(): [number, number][] {
    const out: [number, number][] = [];
    while (nextAction(this.state)!.command === 'revealBatch') {
      const from = currentOver(this.state)!.revealed + 1;
      this.send({ type: 'revealBatch' });
      out.push([from, currentOver(this.state)!.revealed]);
    }
    return out;
  }

  over(specs: Record<string, Spec>) {
    return this.answer(specs).reveal();
  }
}

const runsOf = (state: GameState) => Object.fromEntries(tallies(state).map((t) => [t.name, t.runs]));
const thalasOf = (state: GameState) => Object.fromEntries(tallies(state).map((t) => [t.name, t.thalas]));

// ---------------------------------------------------------------- the scripted Test

/** Four units, seven overs, the Powerplay on over 6. Expected runs in comments. */
function scriptedTest() {
  const d = new Driver().setup(['GULLIES', 'YORKERS', 'BOUNCER', 'SWEEPER']);
  d.over({ GULLIES: 7, YORKERS: 4, BOUNCER: 9, SWEEPER: 'W' }); // 10, 5, -5, -2
  d.over({ GULLIES: 1, YORKERS: { rank: 8, drs: true }, BOUNCER: 3, SWEEPER: 6 }); // 1, 0, 3, 8
  d.over({ GULLIES: 11, YORKERS: 7, BOUNCER: 'T', SWEEPER: 2 }); // -3, 10, -2, 2
  d.over({ GULLIES: 5, YORKERS: 2, BOUNCER: 7, SWEEPER: 10 }); // 6, 2, 10, -3
  // Tea: GULLIES 14, YORKERS 17, BOUNCER 6, SWEEPER 5 → YORKERS pick over 6.
  d.send({ type: 'pickPowerplay', over: 6 }).send({ type: 'confirmPowerplay' });
  d.over({ GULLIES: 3, YORKERS: 1, BOUNCER: 4, SWEEPER: { rank: 'W', drs: true } }); // 3, 1, 5, 0
  d.over({ GULLIES: 7, YORKERS: 9, BOUNCER: 2, SWEEPER: 5 }); // ×2: 20, -10, 4, 12
  d.over({ GULLIES: 4, YORKERS: 6, BOUNCER: { rank: 8, drs: true }, SWEEPER: 1 }); // 5, 8, 0, 1
  return d;
}

describe('a whole Test', () => {
  let d: Driver;
  beforeAll(() => {
    d = scriptedTest();
  });

  it('ends with the expected totals and Thalas', () => {
    expect(runsOf(d.state)).toEqual({ GULLIES: 42, YORKERS: 16, BOUNCER: 15, SWEEPER: 18 });
    expect(thalasOf(d.state)).toEqual({ GULLIES: 2, YORKERS: 1, BOUNCER: 1, SWEEPER: 0 });
  });

  it('reads as GULLIES win by 24 runs', () => {
    expect(d.state.scene).toBe('final');
    expect(d.state.result).toEqual({ kind: 'win', winner: 'GULLIES', margin: 24, by: 'runs' });
  });

  it('settled the Powerplay leader at Tea on runs', () => {
    expect(d.state.powerplay).toMatchObject({ leader: 'YORKERS', settledBy: 'runs', pick: 6, confirmed: true });
  });

  it('doubles only the Powerplay over', () => {
    expect(d.state.overs.map((o) => o.powerplay)).toEqual([false, false, false, false, false, true, false]);
  });

  it('rotates the batting order each over', () => {
    const leads = d.state.overs.map((o) => o.order[0]);
    expect(leads.slice(0, 4)).toEqual(d.state.toss);
    expect(leads[4]).toBe(leads[0]);
  });

  it('rebuilds the same state from its events', () => {
    expect(replay(d.events)).toEqual(d.state);
  });

  it('closes play', () => {
    const copy = new Driver();
    copy.events = [...d.events];
    copy.state = replay(d.events);
    copy.send({ type: 'closePlay' });
    expect(copy.state.scene).toBe('closed');
  });
});

describe('guards', () => {
  it('rejects a stale press', () => {
    const d = new Driver().setup(['GULLIES', 'YORKERS']);
    const out = decide(d.state, { type: 'openOver', seq: d.state.seq - 1 }, { seed: 1, at: 0 });
    expect(out).toMatchObject({ ok: false });
  });

  it('rejects a double press of the same command', () => {
    const d = new Driver().setup(['GULLIES', 'YORKERS']);
    const seq = d.state.seq;
    expect(d.try({ type: 'openOver' }).ok).toBe(true);
    const again = decide(d.state, { type: 'openOver', seq }, { seed: 9, at: 0 });
    expect(again.ok).toBe(false);
  });

  it('rejects commands the scene does not allow', () => {
    const d = new Driver();
    expect(d.try({ type: 'openOver' }).ok).toBe(false);
    d.setup(['GULLIES', 'YORKERS']).send({ type: 'openOver' });
    expect(d.try({ type: 'revealBatch' }).ok).toBe(false); // still in the question stage
    expect(d.try({ type: 'lockAnswer', unit: 'GULLIES', text: 'x', rank: 1, drs: false }).ok).toBe(false);
    expect(d.try({ type: 'pickPowerplay', over: 5 }).ok).toBe(false);
  });

  it('accepts 1 to 5 units and rejects 6', () => {
    const six = ['GULLIES', 'YORKERS', 'BOUNCER', 'SWEEPER', 'FLIPPER', 'SPINNER'];
    const d = new Driver();
    d.send({ type: 'loadSet', setId: 'test-sample', set: sampleSet });
    const units = (names: string[]) =>
      names.map((name) => ({ entry: `e-${name}`, name, kind: 'solo' as const, players: [`${name} P`] }));
    expect(d.try({ type: 'pickUnits', units: units(six) }).ok).toBe(false);
    expect(d.try({ type: 'pickUnits', units: [] }).ok).toBe(false);
    expect(d.try({ type: 'pickUnits', units: units(six.slice(0, 5)) }).ok).toBe(true);
  });

  it('takes names of any length up to 16, and rejects an empty, too long or repeated name', () => {
    const d = new Driver();
    d.send({ type: 'loadSet', setId: 'test-sample', set: sampleSet });
    const unit = (name: string) => ({ entry: `e-${name}`, name, kind: 'solo' as const, players: ['P'] });
    expect(d.try({ type: 'pickUnits', units: [unit(' ')] }).ok).toBe(false);
    expect(d.try({ type: 'pickUnits', units: [unit('A NAME FAR TOO LONG')] }).ok).toBe(false);
    expect(d.try({ type: 'pickUnits', units: [unit('GULLIES'), unit('gullies')] }).ok).toBe(false);
    expect(d.try({ type: 'pickUnits', units: [unit('JAI'), unit('THE GOOGLY GANG')] }).ok).toBe(true);
  });

  it('locks answers only for the unit in, in batting order', () => {
    const d = new Driver().setup(['GULLIES', 'YORKERS']);
    d.send({ type: 'openOver' }).send({ type: 'timeoutEnd' });
    const [first, second] = currentOver(d.state)!.order;
    expect(d.try({ type: 'lockAnswer', unit: second!, text: 'x', rank: null, drs: false }).ok).toBe(false);
    expect(d.try({ type: 'lockAnswer', unit: first!, text: 'x', rank: null, drs: false }).ok).toBe(true);
    expect(d.try({ type: 'lockAnswer', unit: first!, text: 'y', rank: 2, drs: false }).ok).toBe(false);
  });
});

describe('answers and DRS', () => {
  it('locks the answer and its DRS together, in one event', () => {
    const d = new Driver().setup(['GULLIES']);
    d.answer({ GULLIES: { rank: 9, drs: true } });
    const last = d.events.at(-1)!;
    expect(last).toMatchObject({ type: 'answerLocked', unit: 'GULLIES', rank: 9, drs: true });
    expect(currentOver(d.state)!.calls.GULLIES).toMatchObject({ drs: true, result: { kind: 'rank', rank: 9 } });
  });

  it('rejects a second DRS in the same Test', () => {
    const d = new Driver().setup(['GULLIES']);
    d.over({ GULLIES: { rank: 2, drs: true } }); // spent on a positive
    d.send({ type: 'openOver' }).send({ type: 'timeoutEnd' });
    expect(d.try({ type: 'lockAnswer', unit: 'GULLIES', text: 'x', rank: 8, drs: true }).ok).toBe(false);
    expect(d.try({ type: 'lockAnswer', unit: 'GULLIES', text: 'x', rank: 8, drs: false }).ok).toBe(true);
  });

  it('treats a near miss as a Wide', () => {
    const d = new Driver().setup(['GULLIES']);
    d.over({ GULLIES: 'W' });
    d.send({ type: 'openOver' }).send({ type: 'timeoutEnd' });
    d.send({ type: 'lockAnswer', unit: 'GULLIES', text: 'a near miss', rank: 12, drs: false });
    expect(currentOver(d.state)!.calls.GULLIES!.result).toEqual({ kind: 'wide' });
  });

  it('scores Timed out as −2', () => {
    const d = new Driver().setup(['GULLIES']).over({ GULLIES: 'T' });
    expect(runsOf(d.state)).toEqual({ GULLIES: -2 });
  });

  it('lets the host fix a lock-in, keeping one DRS per Test', () => {
    const d = new Driver().setup(['GULLIES', 'YORKERS']);
    d.over({ GULLIES: { rank: 1, drs: true }, YORKERS: 2 });
    d.answer({ GULLIES: 9, YORKERS: 3 });
    expect(d.try({ type: 'fixLock', unit: 'GULLIES', text: 'x', rank: 9, drs: true }).ok).toBe(false);
    d.send({ type: 'fixLock', unit: 'YORKERS', text: 'fixed', rank: 4, drs: true });
    expect(currentOver(d.state)!.calls.YORKERS).toMatchObject({ text: 'fixed', drs: true, result: { rank: 4 } });
    d.reveal();
    expect(runsOf(d.state)).toEqual({ GULLIES: 1 - 5, YORKERS: 2 + 5 });
  });
});

describe('one answer, one team (T22)', () => {
  /** Over 1 open, the timeout over: GULLIES bat first, then YORKERS, then BOUNCER. */
  const opened = () => {
    const d = new Driver().setup(['GULLIES', 'YORKERS', 'BOUNCER']);
    d.send({ type: 'openOver' }).send({ type: 'timeoutEnd' });
    return d;
  };
  const list = (d: Driver) => d.state.set!.questions[currentOver(d.state)!.theme]!;

  it('refuses a rank another team holds, in Lock and in Fix, and names the holder', () => {
    const d = opened();
    const [first, second, third] = currentOver(d.state)!.order as [string, string, string];
    const q = list(d);
    d.send({ type: 'lockAnswer', unit: first, text: q.ranks[2]!.answer, rank: 3, drs: false });
    const again = d.try({ type: 'lockAnswer', unit: second, text: q.ranks[2]!.answer, rank: 3, drs: false });
    expect(again).toEqual({ ok: false, reason: `${first} have that answer` });
    d.send({ type: 'lockAnswer', unit: second, text: q.ranks[4]!.answer, rank: 5, drs: false });
    expect(d.try({ type: 'fixLock', unit: second, text: q.ranks[2]!.answer, rank: 3, drs: false }).ok).toBe(false);
    // The card comes once all are in; a Fix there is refused just the same.
    d.send({ type: 'lockAnswer', unit: third, text: q.ranks[0]!.answer, rank: 1, drs: false });
    expect(d.try({ type: 'fixLock', unit: third, text: q.ranks[4]!.answer, rank: 5, drs: false })).toEqual({ ok: false, reason: `${second} have that answer` });
    // A Fix may keep the unit's own answer, or move to a free one.
    expect(d.try({ type: 'fixLock', unit: third, text: q.ranks[0]!.answer, rank: 1, drs: false }).ok).toBe(true);
    expect(d.try({ type: 'fixLock', unit: third, text: q.ranks[8]!.answer, rank: 9, drs: false }).ok).toBe(true);
  });

  it('refuses a near miss another team called, matched by its words like the key', () => {
    const d = opened();
    const [first, second] = currentOver(d.state)!.order as [string, string];
    const miss = list(d).nearMisses[0]!;
    d.send({ type: 'lockAnswer', unit: first, text: miss.answer, rank: miss.rank, drs: false });
    expect(d.try({ type: 'lockAnswer', unit: second, text: miss.answer, rank: miss.rank, drs: false }).ok).toBe(false);
    // Typed as a Wide in other letters, it is still the same answer.
    expect(d.try({ type: 'lockAnswer', unit: second, text: ` ${miss.answer.toUpperCase()} `, rank: null, drs: false }).ok).toBe(false);
  });

  it('refuses a Wide whose words name a held row', () => {
    const d = opened();
    const [first, second] = currentOver(d.state)!.order as [string, string];
    const row = list(d).ranks[3]!;
    d.send({ type: 'lockAnswer', unit: first, text: row.answer, rank: 4, drs: false });
    expect(d.try({ type: 'lockAnswer', unit: second, text: row.answer.toLowerCase(), rank: null, drs: false }).ok).toBe(false);
  });

  it('lets Wides in the team\'s own words and Timed out through, as many as there are', () => {
    const d = opened();
    const [first, second, third] = currentOver(d.state)!.order as [string, string, string];
    d.send({ type: 'lockAnswer', unit: first, text: 'Nowhere Nagar', rank: null, drs: false });
    d.send({ type: 'lockAnswer', unit: second, text: 'Nowhere Nagar', rank: null, drs: false });
    d.send({ type: 'timeOut', unit: third });
    expect(Object.keys(currentOver(d.state)!.calls)).toHaveLength(3);
  });

  it('holds only within the over: the next over is free', () => {
    const d = new Driver().setup(['GULLIES', 'YORKERS']);
    d.over({ GULLIES: 3, YORKERS: 4 });
    d.over({ GULLIES: 4, YORKERS: 3 });
    expect(d.state.overs).toHaveLength(2);
  });
});

describe('the reveal in batches (pivot 4)', () => {
  const THREE = ['GULLIES', 'YORKERS', 'BOUNCER'];
  /** Answers with these calls, one unit each, in batting order. */
  const withCalls = (calls: Spec[]) => {
    const names = THREE.slice(0, calls.length);
    const d = new Driver().setup(names);
    d.send({ type: 'openOver' }).send({ type: 'timeoutPlay' }).send({ type: 'timeoutEnd' });
    currentOver(d.state)!.order.forEach((unit, i) => d.lock(unit, calls[i]!));
    return d;
  };

  it('stops at each called row, never runs into the tail, and ends at 11', () => {
    expect(withCalls([1, 7, 11]).batchesPressed()).toEqual([[1, 1], [2, 7], [8, 11]]);
    expect(withCalls([2, 11]).batchesPressed()).toEqual([[1, 2], [3, 7], [8, 11]]);
    expect(withCalls([1, 2]).batchesPressed()).toEqual([[1, 1], [2, 2], [3, 7], [8, 11]]);
    expect(withCalls(['W', 'T']).batchesPressed()).toEqual([[1, 7], [8, 11]]);
    expect(withCalls([8, 'T']).batchesPressed()).toEqual([[1, 7], [8, 8], [9, 11]]);
  });

  it('names each batch on Next', () => {
    const d = withCalls([1, 7, 11]);
    const labels: string[] = [];
    while (nextAction(d.state)!.command === 'revealBatch') {
      labels.push(nextAction(d.state)!.label);
      d.send({ type: 'revealBatch' });
    }
    expect(labels).toEqual(['Reveal 1', 'Reveal 2 to 7', 'Reveal the tail']);
    expect(withCalls([8, 'T']).batchesPressed().length).toBe(3);
    const tail = withCalls([8, 'T']);
    tail.send({ type: 'revealBatch' });
    expect(nextAction(tail.state)!.label).toBe('Reveal 8');
    tail.send({ type: 'revealBatch' });
    expect(nextAction(tail.state)!.label).toBe('Reveal 9 to 11');
    expect(undoLabel(tail.state)).toBe('Reveal 8');
  });

  it('lights up by itself with the last lock: the host never presses Light up', () => {
    const d = withCalls([4]);
    expect(currentOver(d.state)!.lit).toBe(true);
    expect(allowedCommands(d.state)).not.toContain('lightUp');
    expect(d.try({ type: 'lightUp' }).ok).toBe(false);
    expect(nextAction(d.state)).toMatchObject({ command: 'revealBatch', label: 'Reveal 1 to 4' });
    const early = new Driver().setup(['GULLIES', 'YORKERS']);
    early.send({ type: 'openOver' }).send({ type: 'timeoutPlay' }).send({ type: 'timeoutEnd' });
    early.lock(currentOver(early.state)!.order[0]!, 3);
    expect(currentOver(early.state)!.lit, 'not before every unit is in').toBe(false);
  });

  it('has a Wides step only when the over has Wides', () => {
    const none = withCalls([4, 'T']);
    none.batchesPressed();
    expect(allowedCommands(none.state)).toEqual(['closeOver', 'coversOn']); // Bad light is always there
    expect(nextAction(none.state)!.label).toBe('Close over 1');
    const some = withCalls([4, 'W']);
    some.batchesPressed();
    expect(allowedCommands(some.state)).toContain('showWides');
    expect(some.try({ type: 'closeOver' }).ok).toBe(false);
    some.send({ type: 'showWides' });
    expect(allowedCommands(some.state)).toEqual(['closeOver', 'coversOn']);
  });

  it('lands a Timed out with the last step: the Wides when there are any, else the last batch', () => {
    const shown = (d: Driver) => Object.fromEntries(tallies(d.state, { shownOnly: true }).map((t) => [t.name, t.runs]));
    const noWides = withCalls([4, 'T']);
    const [, timedOut] = currentOver(noWides.state)!.order;
    noWides.send({ type: 'revealBatch' }).send({ type: 'revealBatch' });
    expect(shown(noWides)[timedOut!]).toBe(0);
    noWides.send({ type: 'revealBatch' });
    expect(currentOver(noWides.state)!.revealed).toBe(11);
    expect(shown(noWides)[timedOut!]).toBe(-2);

    const withWides = withCalls([4, 'T', 'W']);
    const late = currentOver(withWides.state)!.order[1]!;
    withWides.batchesPressed();
    expect(shown(withWides)[late]).toBe(0);
    withWides.send({ type: 'showWides' });
    expect(shown(withWides)[late]).toBe(-2);
  });

  it('every unit missing: nothing lamps in the XI, 1–7 and the tail, then the Wides', () => {
    const d = new Driver().setup(['GULLIES', 'YORKERS']).over({ GULLIES: 'W', YORKERS: 'T' });
    expect(runsOf(d.state)).toEqual({ GULLIES: -2, YORKERS: -2 });
  });

  it('replays an old log, with Light up and three waves, to the same state', () => {
    const d = new Driver().setup(['GULLIES', 'YORKERS']).answer({ GULLIES: 4, YORKERS: 'W' });
    const old: GameEvent[] = [
      ...d.events,
      { type: 'litUp' },
      { type: 'waveRevealed', wave: 1 },
      { type: 'waveRevealed', wave: 2 },
      { type: 'waveRevealed', wave: 3 },
      { type: 'widesShown' },
    ] as GameEvent[];
    const state = replay(old);
    expect(currentOver(state)).toMatchObject({ lit: true, revealed: 11, wides: true });
    d.batchesPressed();
    d.send({ type: 'showWides' });
    expect(tallies(state, { shownOnly: true })).toEqual(tallies(d.state, { shownOnly: true }));
  });
});

describe('Tea and the Powerplay', () => {
  const toTea = (specs: Record<string, Spec>[]) => {
    const d = new Driver().setup(['GULLIES', 'YORKERS']);
    for (const s of specs) d.over(s);
    return d;
  };

  it('opens at Tea after over 4, and over 5 waits for the confirm', () => {
    const d = toTea([{ GULLIES: 1, YORKERS: 2 }, { GULLIES: 1, YORKERS: 2 }, { GULLIES: 1, YORKERS: 2 }, { GULLIES: 1, YORKERS: 2 }]);
    expect(d.state.scene).toBe('tea');
    expect(d.try({ type: 'openOver' }).ok).toBe(false);
    expect(d.try({ type: 'confirmPowerplay' }).ok).toBe(false); // nothing picked
    expect(d.try({ type: 'pickPowerplay', over: 4 }).ok).toBe(false);
    d.send({ type: 'pickPowerplay', over: 7 }).send({ type: 'pickPowerplay', over: 5 }); // may change before confirm
    d.send({ type: 'confirmPowerplay' });
    expect(d.state.scene).toBe('board');
    expect(d.state.powerplay).toMatchObject({ pick: 5, confirmed: true, leader: 'YORKERS' });
    d.over({ GULLIES: 7, YORKERS: 8 });
    expect(runsOf(d.state)).toEqual({ GULLIES: 4 + 20, YORKERS: 8 - 10 });
  });

  it('goes to most Thalas, then a toss, when the leaders are level', () => {
    // Level on runs and on one Thala each, without sharing an answer (T22).
    const d = toTea([
      { GULLIES: 4, YORKERS: 5 },
      { GULLIES: 5, YORKERS: 4 },
      { GULLIES: 7, YORKERS: 6 },
      { GULLIES: 6, YORKERS: 7 },
    ]);
    expect(d.state.powerplay).toMatchObject({ leader: null, settledBy: 'toss', contenders: ['GULLIES', 'YORKERS'] });
    expect(d.try({ type: 'pickPowerplay', over: 6 }).ok).toBe(false); // the toss first
    d.send({ type: 'teaToss' });
    expect(['GULLIES', 'YORKERS']).toContain(d.state.powerplay!.leader);

    // 24 runs each; GULLIES got theirs with a Thala.
    const e = toTea([
      { GULLIES: 4, YORKERS: 5 },
      { GULLIES: 5, YORKERS: 4 },
      { GULLIES: 7, YORKERS: 4 },
      { GULLIES: 3, YORKERS: 6 },
    ]);
    expect(e.state.powerplay).toMatchObject({ leader: 'GULLIES', settledBy: 'thalas' });
  });
});

describe('the final', () => {
  const levelTest = (set: QuestionSet) => {
    const d = new Driver().setup(['GULLIES', 'YORKERS'], set);
    // Level without sharing an answer (T22): rank 1 and 2 swap each over; 10 and 11 both cost 3 in the ×2 over.
    for (let i = 0; i < 4; i++) d.over(i % 2 ? { GULLIES: 2, YORKERS: 1 } : { GULLIES: 1, YORKERS: 2 });
    d.send({ type: 'teaToss' }).send({ type: 'pickPowerplay', over: 6 }).send({ type: 'confirmPowerplay' });
    d.over({ GULLIES: 1, YORKERS: 2 });
    d.over({ GULLIES: 10, YORKERS: 11 });
    d.over({ GULLIES: 2, YORKERS: 1 });
    return d;
  };

  it('goes to the Super Ball when level on runs and Thalas', () => {
    const d = levelTest(sampleSet);
    expect(d.state.result).toEqual({ kind: 'superBall', contenders: ['GULLIES', 'YORKERS'] });
    expect(d.try({ type: 'closePlay' }).ok).toBe(false);
    d.send({ type: 'startSuperBall' });
    expect(d.state.scene).toBe('superBall');
    const [first, second] = d.state.superBall!.order;
    const sb = sampleSet.superBall!;
    d.send({ type: 'lockAnswer', unit: first!, text: sb.ranks[1]!.answer, rank: 2, drs: false });
    d.send({ type: 'lockAnswer', unit: second!, text: sb.ranks[6]!.answer, rank: 7, drs: false });
    d.send({ type: 'revealSuperBall' });
    expect(d.state.scene).toBe('final');
    expect(d.state.result).toEqual({ kind: 'win', winner: second, margin: 0, by: 'superBall' });
  });

  it('refuses a Super Ball answer the other contender holds (T22)', () => {
    const d = levelTest(sampleSet).send({ type: 'startSuperBall' });
    const [first, second] = d.state.superBall!.order;
    const sb = sampleSet.superBall!;
    d.send({ type: 'lockAnswer', unit: first!, text: sb.ranks[1]!.answer, rank: 2, drs: false });
    expect(d.try({ type: 'lockAnswer', unit: second!, text: sb.ranks[1]!.answer, rank: 2, drs: false })).toEqual({ ok: false, reason: `${first} have that answer` });
  });

  it('is a Tied Test when the Super Ball is level too', () => {
    const d = levelTest(sampleSet).send({ type: 'startSuperBall' });
    // Level again: a Wide each, in their own words.
    for (const unit of d.state.superBall!.order) d.send({ type: 'lockAnswer', unit, text: `${unit}'s guess`, rank: null, drs: false });
    d.send({ type: 'revealSuperBall' });
    expect(d.state.result).toEqual({ kind: 'tied' });
  });

  it('is a Tied Test straight away with no Super Ball list', () => {
    const noList = structuredClone(sampleSet);
    delete noList.superBall;
    const d = levelTest(noList);
    expect(d.state.result).toEqual({ kind: 'tied' });
    expect(d.try({ type: 'startSuperBall' }).ok).toBe(false);
  });
});

describe("Bad light: the host's one pause", () => {
  it('puts the covers on before the order of play and between overs; only Resume play gets through', () => {
    const d = new Driver();
    d.send({ type: 'coversOn' });
    expect(d.state.covers).toBe(true);
    expect(allowedCommands(d.state)).toEqual(['coversOff']);
    expect(nextAction(d.state)).toEqual({ command: 'coversOff', label: 'Resume play' });
    d.send({ type: 'coversOff' }).setup(['GULLIES']);
    d.send({ type: 'coversOn' });
    for (const body of [{ type: 'openOver' }, { type: 'showConditions' }, { type: 'coversOn' }] as Body[]) {
      expect(d.try(body).ok, body.type).toBe(false);
    }
    d.send({ type: 'coversOff' }).send({ type: 'openOver' });
    expect(d.state.scene).toBe('over');
  });

  it('pauses a running clock as before; the covers wait until the clock is stopped', () => {
    const d = new Driver().setup(['GULLIES']).send({ type: 'openOver' }).send({ type: 'timeoutPlay' });
    expect(allowedCommands(d.state)).toContain('timeoutPause');
    expect(allowedCommands(d.state)).not.toContain('coversOn');
    d.send({ type: 'timeoutPause' });
    expect(allowedCommands(d.state)).toContain('coversOn');
  });

  it('the host can no longer call Rain stops play: it means a lost connection now', () => {
    const d = new Driver().setup(['GULLIES']);
    for (const type of ['rainStart', 'rainEnd']) expect(d.try({ type } as unknown as Body).ok).toBe(false);
  });

  it("replays an old log's Rain stops play as the covers", () => {
    const d = new Driver().setup(['GULLIES']);
    const old = [...d.events, { type: 'rainStarted' } as GameEvent];
    expect(replay(old).covers).toBe(true);
    expect(replay([...old, { type: 'rainEnded' } as GameEvent]).covers).toBe(false);
  });
});

describe('Playing conditions as slides (Phase 14A)', () => {
  it('has seven slides, the premise first (T5)', () => {
    expect(RULE_SLIDES).toEqual(['The game', 'An over', 'Runs', 'DRS', 'A Test', 'Tea and the Powerplay', 'Thalas and ties']);
  });

  it('opens on slide 1; Next names the slide it goes to, then goes back to the order of play', () => {
    const d = new Driver().setup(['GULLIES', 'YORKERS']);
    expect(d.state.slide).toBeNull();
    d.send({ type: 'showConditions' });
    expect(d.state.scene).toBe('conditions');
    expect(d.state.slide).toBe(1);
    const labels: string[] = [];
    while (nextAction(d.state)!.command === 'nextSlide') {
      labels.push(nextAction(d.state)!.label);
      d.send({ type: 'nextSlide' });
    }
    expect(labels).toEqual([
      'Rules 2 of 7: An over',
      'Rules 3 of 7: Runs',
      'Rules 4 of 7: DRS',
      'Rules 5 of 7: A Test',
      'Rules 6 of 7: Tea and the Powerplay',
      'Rules 7 of 7: Thalas and ties',
      // Then one over played through, for anyone new (first-game feedback 7).
      'Sample over 1 of 6: The question',
      'Sample over 2 of 6: The 77',
      'Sample over 3 of 6: The answers',
      'Sample over 4 of 6: A DRS call',
      'Sample over 5 of 6: The reveal',
      'Sample over 6 of 6: The runs',
    ]);
    expect(d.state.slide).toBe(SLIDES);
    expect(d.try({ type: 'nextSlide' }).ok).toBe(false);
    expect(nextAction(d.state)).toEqual({ command: 'hideConditions', label: 'Back to the order of play' });
    d.send({ type: 'hideConditions' });
    expect(d.state.scene).toBe('board');
    expect(d.state.slide).toBeNull();
  });

  it('lets the host leave from any slide, and only from the slides', () => {
    const d = new Driver().setup(['GULLIES', 'YORKERS']);
    expect(d.try({ type: 'nextSlide' }).ok).toBe(false);
    d.send({ type: 'showConditions' }).send({ type: 'nextSlide' });
    expect(allowedCommands(d.state)).toEqual(expect.arrayContaining(['nextSlide', 'hideConditions']));
    d.send({ type: 'hideConditions' });
    expect(d.state.scene).toBe('board');
  });

  it('Undo steps back a slide and names it', () => {
    const d = new Driver().setup(['GULLIES', 'YORKERS']);
    d.send({ type: 'showConditions' }).send({ type: 'nextSlide' }).send({ type: 'nextSlide' });
    expect(undoLabel(d.state)).toBe('Rules 3 of 7: Runs');
    const back = replay(d.events.slice(0, -1));
    expect(back.scene).toBe('conditions');
    expect(back.slide).toBe(2);
    expect(replay(d.events)).toEqual(d.state);
  });

  it("opens an old log's Playing conditions on slide 1", () => {
    const d = new Driver().setup(['GULLIES', 'YORKERS']);
    expect(replay([...d.events, { type: 'conditionsShown' }]).slide).toBe(1);
  });
});

describe('Over review (Phase 14B)', () => {
  const twoOvers = () => {
    const d = new Driver().setup(['GULLIES', 'YORKERS']);
    d.over({ GULLIES: 7, YORKERS: 'W' });
    d.over({ GULLIES: 2, YORKERS: { rank: 9, drs: true } });
    return d;
  };

  it('puts a closed over back on show from the board, and Next goes back', () => {
    const d = twoOvers();
    const before = structuredClone(d.state);
    expect(d.state.review).toBeNull();
    expect(allowedCommands(d.state)).toContain('showReview');
    d.send({ type: 'showReview', over: 1 });
    expect(d.state.scene).toBe('board');
    expect(d.state.review).toBe(1);
    expect(nextAction(d.state)).toEqual({ command: 'closeReview', label: 'Back to the order of play' });
    expect(undoLabel(d.state)).toBe('Review over 1');
    // Read-only: nothing else moves while an over is on review.
    for (const body of [{ type: 'openOver' }, { type: 'showConditions' }] as Body[]) expect(d.try(body).ok, body.type).toBe(false);
    d.send({ type: 'showReview', over: 2 });
    expect(d.state.review).toBe(2);
    d.send({ type: 'closeReview' });
    expect(d.state.review).toBeNull();
    expect(undoLabel(d.state)).toBe('Back to the order of play');
    const { seq: _s, last: _l, ...after } = d.state;
    const { seq: _s0, last: _l0, ...was } = before;
    expect(after).toEqual(was);
    expect(replay(d.events)).toEqual(d.state);
  });

  it('takes closed overs only, and one other than the one on show', () => {
    const d = new Driver().setup(['GULLIES', 'YORKERS']);
    expect(d.try({ type: 'showReview', over: 1 }).ok).toBe(false); // nothing closed yet
    d.over({ GULLIES: 1, YORKERS: 2 });
    for (const over of [0, 2, 1.5, '1' as unknown as number]) expect(d.try({ type: 'showReview', over }).ok, String(over)).toBe(false);
    expect(d.try({ type: 'closeReview' }).ok).toBe(false); // nothing on show
    d.send({ type: 'showReview', over: 1 });
    expect(d.try({ type: 'showReview', over: 1 }).ok).toBe(false);
    // Never mid-over, nor in Playing conditions.
    d.send({ type: 'closeReview' }).send({ type: 'openOver' });
    expect(d.try({ type: 'showReview', over: 1 }).ok).toBe(false);
    const e = new Driver().setup(['GULLIES']);
    e.over({ GULLIES: 1 });
    e.send({ type: 'showConditions' });
    expect(e.try({ type: 'showReview', over: 1 }).ok).toBe(false);
  });

  it('works at Tea, mid-pick, and Tea carries on where it was', () => {
    const d = new Driver().setup(['GULLIES', 'YORKERS']);
    for (let i = 0; i < 4; i++) d.over({ GULLIES: 1, YORKERS: 2 });
    d.send({ type: 'pickPowerplay', over: 6 });
    d.send({ type: 'showReview', over: 4 });
    expect(nextAction(d.state)).toEqual({ command: 'closeReview', label: 'Back to Tea' });
    expect(d.try({ type: 'confirmPowerplay' }).ok).toBe(false);
    d.send({ type: 'closeReview' });
    expect(d.state.scene).toBe('tea');
    expect(d.state.powerplay!.pick).toBe(6);
    expect(nextAction(d.state)!.command).toBe('confirmPowerplay');
  });

  it('works at the result and after close of play (T12)', () => {
    const d = scriptedTest();
    expect(d.state.scene).toBe('final');
    d.send({ type: 'showReview', over: 7 });
    expect(nextAction(d.state)).toEqual({ command: 'closeReview', label: 'Back to the result' });
    expect(d.try({ type: 'closePlay' }).ok).toBe(false);
    d.send({ type: 'showReview', over: 6 }).send({ type: 'closeReview' });
    expect(nextAction(d.state)!.command).toBe('closePlay');
    d.send({ type: 'closePlay' });
    // After close of play: any over, read-only, and back to Close of play, which stays closed.
    expect(allowedCommands(d.state)).toContain('showReview');
    d.send({ type: 'showReview', over: 1 });
    expect(d.state.scene).toBe('closed');
    expect(nextAction(d.state)).toEqual({ command: 'closeReview', label: 'Back to Close of play' });
    d.send({ type: 'showReview', over: 7 }).send({ type: 'closeReview' });
    expect(d.state.scene).toBe('closed');
    expect(d.state.review).toBeNull();
    expect(nextAction(d.state), 'Next starts the next Test (T25)').toEqual({ command: 'newTest', label: 'Start the next Test' });
    expect(replay(d.events)).toEqual(d.state);
  });

  it('Undo steps back to the over on show before, or off the review', () => {
    const d = twoOvers();
    d.send({ type: 'showReview', over: 1 }).send({ type: 'showReview', over: 2 });
    expect(replay(d.events.slice(0, -1)).review).toBe(1);
    expect(replay(d.events.slice(0, -2)).review).toBeNull();
    d.send({ type: 'closeReview' });
    expect(replay(d.events.slice(0, -1)).review).toBe(2);
  });
});

describe('Undo says what it will undo', () => {
  it('names the last step', () => {
    const d = new Driver();
    expect(undoLabel(d.state)).toBeNull();
    d.setup(['GULLIES', 'YORKERS']);
    expect(undoLabel(d.state)).toBe('The toss');
    d.send({ type: 'openOver' });
    expect(undoLabel(d.state)).toBe('Start over 1');
    d.send({ type: 'timeoutPlay' }).send({ type: 'timeoutPause' });
    expect(undoLabel(d.state)).toBe('Bad light');
    d.send({ type: 'timeoutEnd' });
    const [first, second] = currentOver(d.state)!.order;
    d.lock(first!, 3);
    expect(undoLabel(d.state)).toBe(`${first}'s answer`);
    d.send({ type: 'timeOut', unit: second! });
    expect(undoLabel(d.state)).toBe(`${second} Timed out`);
    d.send({ type: 'revealBatch' });
    expect(undoLabel(d.state)).toBe('Reveal 1 to 3');
    d.send({ type: 'coversOn' });
    expect(undoLabel(d.state)).toBe('Bad light');
  });
});

describe('the strategic timeout', () => {
  it('starts paused at 77, runs on Play and keeps what is left on Bad light', () => {
    const d = new Driver().setup(['GULLIES']).send({ type: 'openOver' });
    expect(currentOver(d.state)!.timeout).toEqual({ status: 'paused', remainingMs: 77_000, runningSince: null });
    d.send({ type: 'timeoutPlay' });
    expect(currentOver(d.state)!.timeout).toMatchObject({ status: 'running', runningSince: d.at });
    d.at += 30_000;
    d.send({ type: 'timeoutPause' });
    expect(currentOver(d.state)!.timeout).toEqual({ status: 'paused', remainingMs: 47_000, runningSince: null });
    expect(d.try({ type: 'timeoutPause' }).ok).toBe(false);
    d.send({ type: 'timeoutEnd' });
    expect(currentOver(d.state)!.timeout.status).toBe('ended');
    expect(d.try({ type: 'timeoutPlay' }).ok).toBe(false);
  });
});

describe('a closed over put right (v3)', () => {
  const correct = (d: Driver, over: number, unit: string, rank: number | 'W', drs = false) => {
    if (d.state.review !== over) d.send({ type: 'showReview', over });
    const q = d.state.set!.questions[d.state.overs[over - 1]!.theme]!;
    return d.try({ type: 'correctCall', unit, text: rank === 'W' ? 'Nowhere Nagar' : q.ranks[rank - 1]!.answer, rank: rank === 'W' ? null : rank, drs });
  };
  const runs = (d: Driver) => Object.fromEntries(tallies(d.state).map((t) => [t.name, t.runs]));
  const overs = (d: Driver, n: number, specs: Record<string, Spec>) => {
    for (let i = 0; i < n; i += 1) d.answer(specs).reveal();
    return d;
  };
  /** Tea's steps to the Powerplay, then overs 5 to 7 of the same. */
  const afterTea = (d: Driver, specs: Record<string, Spec>) => {
    if (d.state.powerplay!.leader === null) d.send({ type: 'teaToss' });
    if (d.state.powerplay!.pick === null) d.send({ type: 'pickPowerplay', over: 5 });
    d.send({ type: 'confirmPowerplay' });
    return overs(d, 3, specs);
  };

  it('changes the runs, the Thalas and the Wides line, names itself for Undo, and comes back with it', () => {
    const d = new Driver().setup(['ASH', 'BEE']).answer({ ASH: 2, BEE: 3 }).reveal();
    expect(correct(d, 1, 'ASH', 7).ok).toBe(true);
    expect(tallies(d.state).find((t) => t.name === 'ASH')).toEqual({ name: 'ASH', runs: 10, thalas: 1 });
    expect(undoLabel(d.state)).toBe("The correction to ASH's answer in over 1");
    expect(d.state.review, 'still on review').toBe(1);
    correct(d, 1, 'BEE', 'W');
    expect(d.state.overs[0]).toMatchObject({ wides: true, closed: true });
    expect(runs(d)).toEqual({ ASH: 10, BEE: -2 });
    correct(d, 1, 'BEE', 9, true);
    expect(d.state.overs[0]!.wides).toBe(false);
    expect(runs(d).BEE, 'DRS with it').toBe(0);
    expect(replay(d.events)).toEqual(d.state);
    expect(runs({ state: replay(d.events.slice(0, -2)) } as Driver)).toEqual({ ASH: 10, BEE: 3 });
  });

  it('is refused off review, for another team\'s answer, a second DRS, no such team, and once play is closed', () => {
    const d = new Driver().setup(['ASH', 'BEE']).answer({ ASH: 2, BEE: { rank: 9, drs: true } }).reveal().answer({ ASH: 2, BEE: 3 }).reveal();
    const now = { type: 'correctCall', unit: 'ASH', text: 'x', rank: null, drs: false } as const;
    expect(d.try(now).ok).toBe(false);
    d.send({ type: 'showReview', over: 2 });
    expect(correct(d, 2, 'ASH', 3)).toMatchObject({ ok: false, reason: expect.stringContaining('that answer') });
    expect(correct(d, 2, 'BEE', 10, true)).toMatchObject({ ok: false, reason: expect.stringContaining('DRS in another over') });
    expect(correct(d, 1, 'BEE', 10, true).ok, 'the over it was called in').toBe(true);
    expect(d.try({ ...now, unit: 'CAT' }).ok).toBe(false);
    expect(d.try({ ...now, text: ' ' }).ok).toBe(false);
    d.send({ type: 'closeReview' });
    overs(d, 2, { ASH: 2, BEE: 3 });
    afterTea(d, { ASH: 1, BEE: 2 }).send({ type: 'closePlay' });
    expect(correct(d, 1, 'ASH', 7)).toMatchObject({ ok: false });
  });

  it('at Tea: before the pick the right team leads; a pick already made stands', () => {
    const tea = () => overs(new Driver().setup(['ASH', 'BEE']), 4, { ASH: 2, BEE: 3 });
    const before = tea();
    expect(before.state.powerplay!.leader).toBe('BEE');
    correct(before, 1, 'ASH', 7);
    expect(before.state.powerplay).toMatchObject({ leader: 'ASH', pick: null });

    const after = tea().send({ type: 'pickPowerplay', over: 6 });
    correct(after, 1, 'ASH', 7);
    expect(after.state.powerplay).toMatchObject({ leader: 'BEE', pick: 6 });
    after.send({ type: 'closeReview' }).send({ type: 'confirmPowerplay' });
    expect(after.state.powerplay).toMatchObject({ pick: 6, confirmed: true });
  });

  it('at Tea: a toss stands while the same teams are level, and is held again when others are', () => {
    const d = overs(new Driver().setup(['ASH', 'BEE', 'CAT']), 1, { ASH: 2, BEE: 3, CAT: 4 });
    overs(d, 1, { ASH: 3, BEE: 2, CAT: 'T' });
    overs(d, 2, { ASH: 'T', BEE: 'T', CAT: 'T' });
    expect(d.state.powerplay).toMatchObject({ leader: null, settledBy: 'toss', contenders: ['ASH', 'BEE'] });
    d.send({ type: 'teaToss' });
    const { leader } = d.state.powerplay!;
    correct(d, 2, 'CAT', 8);
    expect(d.state.powerplay, 'CAT is no nearer').toMatchObject({ leader, settledBy: 'toss' });
    correct(d, 1, 'ASH', 1);
    expect(d.state.powerplay).toMatchObject({ leader: 'BEE', settledBy: 'runs' });
  });

  it('at the result: the winner follows the runs, and a level it makes calls for the Super Ball', () => {
    const d = overs(new Driver().setup(['ASH', 'BEE']), 4, { ASH: 2, BEE: 3 });
    afterTea(d, { ASH: 2, BEE: 3 });
    expect(d.state.result).toMatchObject({ kind: 'win', winner: 'BEE', by: 'runs' });
    // BEE led by 8: 24 to 16. Over 1 from 2 to 10 makes it level on runs, and the Thala decides it.
    correct(d, 1, 'ASH', 7);
    expect(runs(d)).toEqual({ ASH: 24, BEE: 24 });
    expect(d.state.result).toMatchObject({ kind: 'win', winner: 'ASH', by: 'thalas' });
    // Level with no Thala either way (two overs from 2 to 6): the Super Ball is called for.
    correct(d, 1, 'ASH', 5);
    correct(d, 2, 'ASH', 5);
    expect(runs(d)).toEqual({ ASH: 24, BEE: 24 });
    expect(d.state.result).toEqual({ kind: 'superBall', contenders: ['ASH', 'BEE'] });
    d.send({ type: 'closeReview' });
    expect(nextAction(d.state)).toMatchObject({ command: 'startSuperBall' });
    expect(replay(d.events)).toEqual(d.state);
  });

  /** Level at the end, the Super Ball played and won by BEE. */
  const decided = (names = ['ASH', 'BEE']) => {
    const d = new Driver().setup(names);
    const rest = Object.fromEntries(names.slice(2).map((n) => [n, 'T' as Spec]));
    const turn = (i: number): Record<string, Spec> => (i % 2 ? { ASH: 2, BEE: 3, ...rest } : { ASH: 3, BEE: 2, ...rest });
    for (let i = 0; i < 4; i += 1) d.answer(turn(i)).reveal();
    d.send({ type: 'teaToss' }).send({ type: 'pickPowerplay', over: 7 }).send({ type: 'confirmPowerplay' });
    d.answer(turn(0)).reveal().answer(turn(1)).reveal();
    d.answer({ ASH: 'T', BEE: 'T', ...rest }).reveal();
    expect(d.state.result).toMatchObject({ kind: 'superBall', contenders: ['ASH', 'BEE'] });
    d.send({ type: 'startSuperBall' });
    const ranks = d.state.set!.superBall!.ranks;
    for (const unit of d.state.superBall!.order) d.send({ type: 'lockAnswer', unit, text: ranks[unit === 'BEE' ? 6 : 0]!.answer, rank: unit === 'BEE' ? 7 : 1, drs: false });
    return d.send({ type: 'revealSuperBall' });
  };

  it('a Super Ball for a level that never was no longer counts; one still level does', () => {
    const d = decided();
    expect(d.state.result).toMatchObject({ kind: 'win', winner: 'BEE', by: 'superBall' });
    correct(d, 1, 'ASH', 6);
    expect(d.state.result).toMatchObject({ kind: 'win', winner: 'ASH', by: 'runs', margin: 5 });
    // Put back as it was, the Super Ball decides it again.
    correct(d, 1, 'ASH', 3);
    expect(d.state.result).toMatchObject({ kind: 'win', winner: 'BEE', by: 'superBall' });
    d.send({ type: 'closeReview' });
    expect(allowedCommands(d.state)).toContain('closePlay');
  });

  it('level teams who did not all play the Super Ball are tied: its list has been seen', () => {
    const d = decided(['ASH', 'BEE', 'CAT']);
    expect(runs(d)).toMatchObject({ ASH: 11, BEE: 11 });
    // CAT, Timed out all night (−4 in the Powerplay), is brought to 15 − 4 by plain answers.
    for (const [over, rank] of [[1, 5], [2, 4], [3, 1], [4, 1], [5, 1], [6, 1]] as const) expect(correct(d, over, 'CAT', rank).ok).toBe(true);
    expect(runs(d).CAT).toBe(11);
    expect(d.state.result).toEqual({ kind: 'tied' });
  });
});
