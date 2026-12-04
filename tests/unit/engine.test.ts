import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { decide, type Command } from '../../src/shared/game/commands';
import type { GameEvent } from '../../src/shared/game/events';
import { currentOver, initialState, reduce, replay, tallies, type GameState } from '../../src/shared/game/reducer';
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

  reveal() {
    this.send({ type: 'lightUp' });
    for (const wave of [1, 2, 3] as const) this.send({ type: 'revealWave', wave });
    this.send({ type: 'showWides' });
    return this.send({ type: 'closeOver' });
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
    expect(d.try({ type: 'lightUp' }).ok).toBe(false); // still in the question stage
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

describe('the reveal', () => {
  it('runs the waves in order, then Wides, then closes the over', () => {
    const d = new Driver().setup(['GULLIES']).answer({ GULLIES: 4 });
    expect(d.try({ type: 'revealWave', wave: 1 }).ok).toBe(false); // not lit yet
    d.send({ type: 'lightUp' });
    expect(d.try({ type: 'revealWave', wave: 2 }).ok).toBe(false);
    d.send({ type: 'revealWave', wave: 1 });
    expect(currentOver(d.state)!.revealed).toBe(3);
    expect(d.try({ type: 'showWides' }).ok).toBe(false);
    d.send({ type: 'revealWave', wave: 2 }).send({ type: 'revealWave', wave: 3 });
    expect(currentOver(d.state)!.revealed).toBe(11);
    expect(d.try({ type: 'closeOver' }).ok).toBe(false);
    d.send({ type: 'showWides' }).send({ type: 'closeOver' });
    expect(d.state.scene).toBe('board');
  });

  it('runs all three waves even when every unit misses', () => {
    const d = new Driver().setup(['GULLIES', 'YORKERS']).over({ GULLIES: 'W', YORKERS: 'T' });
    expect(runsOf(d.state)).toEqual({ GULLIES: -2, YORKERS: -2 });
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
    const level = { GULLIES: 4, YORKERS: 4 };
    const d = toTea([level, level, level, { GULLIES: 7, YORKERS: 7 }]);
    expect(d.state.powerplay).toMatchObject({ leader: null, settledBy: 'toss', contenders: ['GULLIES', 'YORKERS'] });
    expect(d.try({ type: 'pickPowerplay', over: 6 }).ok).toBe(false); // the toss first
    d.send({ type: 'teaToss' });
    expect(['GULLIES', 'YORKERS']).toContain(d.state.powerplay!.leader);

    // 21 runs each; GULLIES got theirs with a Thala.
    const e = toTea([level, level, { GULLIES: 7, YORKERS: 4 }, { GULLIES: 1, YORKERS: 5 }]);
    expect(e.state.powerplay).toMatchObject({ leader: 'GULLIES', settledBy: 'thalas' });
  });
});

describe('the final', () => {
  const levelTest = (set: QuestionSet) => {
    const d = new Driver().setup(['GULLIES', 'YORKERS'], set);
    for (let i = 0; i < 4; i++) d.over({ GULLIES: 3, YORKERS: 3 });
    d.send({ type: 'teaToss' }).send({ type: 'pickPowerplay', over: 6 }).send({ type: 'confirmPowerplay' });
    for (let i = 0; i < 3; i++) d.over({ GULLIES: 3, YORKERS: 3 });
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

  it('is a Tied Test when the Super Ball is level too', () => {
    const d = levelTest(sampleSet).send({ type: 'startSuperBall' });
    for (const unit of d.state.superBall!.order) d.send({ type: 'lockAnswer', unit, text: 'x', rank: 5, drs: false });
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

describe('Rain stops play', () => {
  it('blocks everything but its own end', () => {
    const d = new Driver().setup(['GULLIES']).send({ type: 'rainStart' });
    expect(d.state.rain).toBe(true);
    expect(d.try({ type: 'openOver' }).ok).toBe(false);
    d.send({ type: 'rainEnd' }).send({ type: 'openOver' });
    expect(d.state.scene).toBe('over');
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
