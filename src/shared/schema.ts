/**
 * zod schemas for every document the app reads or keeps: question sets
 * (one Test's 7 overs and its Super Ball list), the roster, the content
 * series (themes × families grid) and Test history.
 *
 * One source for the validator command, the server and the tests.
 */
import { z } from 'zod';
import { fold as foldName } from './match';
import {
  FAMILIES,
  FAMILY_CODES,
  MAX_UNITS,
  MIN_NEAR_MISSES,
  MIN_UNITS,
  OVERS,
  UNIT_NAME_MAX,
  isUnitName,
  XI,
  type Family,
} from './vocab';

const text = z.string().trim().min(1, { error: 'must not be empty' });

/**
 * An answer as the answer box and the key read it (`match.ts`), so two rows they can't tell apart
 * are refused here. One made only of signs folds to nothing there: it keeps its signs.
 */
const fold = (s: string) => foldName(s) || s.trim();

/** YYYY, YYYY-MM or YYYY-MM-DD: how fresh the data is. */
const asOf = z
  .string()
  .regex(/^\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?$/, {
    error: 'must be a date like 2026, 2026-11 or 2026-11-30',
  });

const unitName = z.string().refine(isUnitName, { error: `must be 1 to ${UNIT_NAME_MAX} characters` });

// ---------------------------------------------------------------- questions

/** One line on the list: a rank of the XI or a near miss. */
const ListEntrySchema = z.strictObject({
  rank: z.int(),
  answer: text,
  /** The number shown on reveal (a figure, or a date or label for Clock shapes). */
  figure: z.union([z.number(), text]),
  /** Unit of the figure, e.g. "crore" or "km"; empty when none. */
  unit: z.string(),
  /** Other spellings and names that count as this answer. */
  aliases: z.array(text),
  /** An optional fact for the host to say on reveal. */
  funda: text.optional(),
});

/** Everything a ranked list needs, shared by overs and the Super Ball. */
const listShape = {
  /** Read on screen as "Pick the XI: <text>". */
  text,
  /** What counts, and the tie rule. */
  smallPrint: text,
  /** The measure's column label, e.g. "Population". */
  measure: text,
  /** The on-screen source line, e.g. "Census of India 2011". */
  source: text,
  asOf,
  links: z.array(z.url({ error: 'must be a URL' })),
  ranks: z.array(ListEntrySchema).length(XI, {
    error: (iss) => `must have exactly ${XI} ranks (found ${(iss.input as unknown[]).length})`,
  }),
  nearMisses: z.array(ListEntrySchema),
};

type ListLike = {
  ranks: z.infer<typeof ListEntrySchema>[];
  nearMisses: z.infer<typeof ListEntrySchema>[];
};

/** Ranks run 1–11 in order, near misses are 12+ in order, answers are unique. */
const checkList = (q: ListLike, ctx: z.RefinementCtx) => {
  q.ranks.forEach((r, i) => {
    if (r.rank !== i + 1) {
      ctx.addIssue({ code: 'custom', path: ['ranks', i, 'rank'], message: `must be ${i + 1}` });
    }
  });
  q.nearMisses.forEach((r, i) => {
    const previous = i === 0 ? XI : q.nearMisses[i - 1]!.rank;
    if (r.rank <= XI || r.rank < previous) {
      ctx.addIssue({
        code: 'custom',
        path: ['nearMisses', i, 'rank'],
        message: `must be ${XI + 1} or more, in order`,
      });
    }
  });
  // Messages name the clashing rank, never the answer itself.
  const seen = new Map<string, number>();
  const lists = [
    ['ranks', q.ranks],
    ['nearMisses', q.nearMisses],
  ] as const;
  for (const [field, list] of lists) {
    list.forEach((r, i) => {
      const key = fold(r.answer);
      const clash = seen.get(key);
      if (clash !== undefined) {
        ctx.addIssue({
          code: 'custom',
          path: [field, i, 'answer'],
          message: `repeats the answer at rank ${clash}`,
        });
      } else {
        seen.set(key, r.rank);
      }
    });
  }
  // A name on two rows, where at least one is an alias: Lock, Fix and the key could find the
  // wrong row, and one answer must stay one team's (T22). Two answers are caught above.
  const owner = new Map<string, { rank: number; alias: boolean }>();
  for (const [field, list] of lists) {
    list.forEach((r, i) => {
      const names = [{ name: r.answer, alias: false }, ...r.aliases.map((name) => ({ name, alias: true }))];
      for (const { name, alias } of names) {
        const key = fold(name);
        const other = owner.get(key);
        if (other && other.rank !== r.rank && (alias || other.alias)) {
          ctx.addIssue({ code: 'custom', path: [field, i, alias ? 'aliases' : 'answer'], message: `a name here is also on rank ${other.rank}` });
          return;
        }
        if (!other) owner.set(key, { rank: r.rank, alias });
      }
    });
  }
};

/** What research adds, and a set from the /write page (`simple`) may leave out: a source link, and near misses for close calls. */
const checkResearch = (q: ListLike & { links: string[] }, ctx: z.RefinementCtx, at: string[] = []) => {
  if (q.links.length < 1) ctx.addIssue({ code: 'custom', path: [...at, 'links'], message: 'needs at least 1 source link' });
  if (q.nearMisses.length < MIN_NEAR_MISSES) {
    ctx.addIssue({ code: 'custom', path: [...at, 'nearMisses'], message: `must have at least ${MIN_NEAR_MISSES} near misses (found ${q.nearMisses.length})` });
  }
};

const AnyQuestionSchema = z
  .strictObject({
    family: z.enum(FAMILIES as [Family, ...Family[]], {
      error: `must be one of: ${FAMILIES.join(', ')}`,
    }),
    /** Shape code from the catalogue, e.g. M1 or K3. */
    shape: z.string().regex(/^[A-Z]\d{1,2}$/, { error: 'must be a shape code like M1 or K3' }),
    ...listShape,
  })
  .superRefine((q, ctx) => {
    const letter = FAMILY_CODES[q.family];
    if (!q.shape.startsWith(letter)) {
      ctx.addIssue({
        code: 'custom',
        path: ['shape'],
        message: `${q.shape} is not a ${q.family} shape (codes start with ${letter})`,
      });
    }
    checkList(q, ctx);
  });

/** A researched question, as the corpus holds them. */
export const QuestionSchema = AnyQuestionSchema.superRefine((q, ctx) => checkResearch(q, ctx));

/** The backup list for a level final: one answer each, most runs wins. */
export const SuperBallSchema = z
  .strictObject({ theme: text, ...listShape })
  .superRefine((q, ctx) => checkList(q, ctx));

/** Each over whose family another over already plays, by theme. Each family plays once per Test unless the host allows a repeat. */
export function repeatedFamilies(questions: Record<string, { family: Family }>): { family: Family; theme: string; other: string }[] {
  const out: { family: Family; theme: string; other: string }[] = [];
  const families = new Map<Family, string>();
  for (const [theme, { family }] of Object.entries(questions)) {
    const other = families.get(family);
    if (other !== undefined) out.push({ family, theme, other });
    families.set(family, theme);
  }
  return out;
}

/**
 * One Test's question set. Overs are keyed by theme: the order of play is
 * set on the night, so the file holds no order.
 */
export const QuestionSetSchema = z
  .strictObject({
    /** True only for plainly marked test data. */
    sample: z.boolean().optional(),
    /** The host's OK for a family played twice; it lives in the file, since a set is checked again each time it is read. Excuses nothing else. */
    allowRepeats: z.boolean().optional(),
    /** Written on the /write page: near misses and source links may be missing. Excuses nothing else. */
    simple: z.boolean().optional(),
    test: z.int().min(1),
    date: z.iso.date({ error: 'must be a date like 2026-12-31' }),
    questions: z.record(text, AnyQuestionSchema),
    superBall: SuperBallSchema.optional(),
  })
  .superRefine((set, ctx) => {
    const overs = Object.values(set.questions);
    if (overs.length !== OVERS) {
      ctx.addIssue({
        code: 'custom',
        path: ['questions'],
        message: `must have exactly ${OVERS} overs, one per theme (found ${overs.length})`,
      });
    }
    if (!set.simple) {
      for (const [theme, q] of Object.entries(set.questions)) checkResearch(q, ctx, ['questions', theme]);
      if (set.superBall) checkResearch(set.superBall, ctx, ['superBall']);
    }
    if (set.allowRepeats) return;
    for (const { family, theme, other } of repeatedFamilies(set.questions)) {
      ctx.addIssue({
        code: 'custom',
        path: ['questions', theme, 'family'],
        message: `${family} is already used by "${other}"; each family plays once per Test`,
      });
    }
  });

/** Whether a refused set has nothing wrong but a repeated family, so the host may allow it (`allowRepeats`). */
export function onlyRepeats(raw: unknown): boolean {
  if (typeof raw !== 'object' || raw === null || QuestionSetSchema.safeParse(raw).success) return false;
  const { allowRepeats } = raw as { allowRepeats?: unknown };
  if (allowRepeats !== undefined && allowRepeats !== false) return false;
  return QuestionSetSchema.safeParse({ ...raw, allowRepeats: true }).success;
}

export type ListEntry = z.infer<typeof ListEntrySchema>;
export type Question = z.infer<typeof QuestionSchema>;
export type SuperBall = z.infer<typeof SuperBallSchema>;
export type QuestionSet = z.infer<typeof QuestionSetSchema>;

// ---------------------------------------------------------------- roster

export const PlayerSchema = z.strictObject({ id: text, name: text });

/** A team (one or more players) or a solo player, under a name of up to 16 characters. */
export const EntrySchema = z
  .strictObject({
    id: text,
    kind: z.enum(['team', 'solo']),
    name: unitName,
    members: z.array(text).min(1, { error: 'needs at least 1 player' }),
  })
  .superRefine((e, ctx) => {
    if (e.kind === 'solo' && e.members.length !== 1) {
      ctx.addIssue({ code: 'custom', path: ['members'], message: 'a solo entry has exactly 1 player' });
    }
  });

const uniqueIds = (items: { id: string }[], field: string, ctx: z.RefinementCtx) => {
  const seen = new Set<string>();
  items.forEach((item, i) => {
    if (seen.has(item.id)) {
      ctx.addIssue({ code: 'custom', path: [field, i, 'id'], message: `"${item.id}" is used twice` });
    }
    seen.add(item.id);
  });
};

export const RosterSchema = z
  .strictObject({
    players: z.array(PlayerSchema),
    entries: z.array(EntrySchema),
  })
  .superRefine((roster, ctx) => {
    uniqueIds(roster.players, 'players', ctx);
    uniqueIds(roster.entries, 'entries', ctx);
    const ids = new Set(roster.players.map((p) => p.id));
    roster.entries.forEach((e, i) => {
      e.members.forEach((m, j) => {
        if (!ids.has(m)) {
          ctx.addIssue({
            code: 'custom',
            path: ['entries', i, 'members', j],
            message: `"${m}" is not a player on the roster`,
          });
        }
      });
    });
  });

export type Player = z.infer<typeof PlayerSchema>;
export type Entry = z.infer<typeof EntrySchema>;
export type Roster = z.infer<typeof RosterSchema>;

// ---------------------------------------------------------------- results

/** A unit's line in a finished Test. Player names are copied so they outlive the roster. */
export const UnitResultSchema = z.strictObject({
  /** Roster entry id. */
  entry: text,
  name: unitName,
  players: z.array(text).min(1),
  runs: z.int(),
  thalas: z.int().min(0),
});

/** "TEAM win by N runs", settled on runs, Thalas or the Super Ball; or a Tied Test. */
export const OutcomeSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('win'),
    winner: unitName,
    margin: z.int().min(0),
    by: z.enum(['runs', 'thalas', 'superBall']).optional(),
  }),
  z.strictObject({ kind: z.literal('tied') }),
]);

export const TestResultSchema = z.strictObject({
  test: z.int().min(1),
  /** Which question set was played (its file name without .json). */
  set: text,
  date: z.iso.date({ error: 'must be a date like 2026-12-31' }),
  units: z
    .array(UnitResultSchema)
    .min(MIN_UNITS)
    .max(MAX_UNITS, { error: `a Test has at most ${MAX_UNITS} units` }),
  outcome: OutcomeSchema,
});

// ---------------------------------------------------------------- series

/**
 * The content plan across Tests: 7 themes, each meeting every family once
 * over 7 Tests (a Latin square), plus results of Tests already played.
 */
export const SeriesSchema = z
  .strictObject({
    name: text,
    themes: z.array(text).length(OVERS, { error: `must list exactly ${OVERS} themes` }),
    /** theme → the family it plays in Test 1, 2… 7. */
    grid: z.record(text, z.array(z.enum(FAMILIES as [Family, ...Family[]])).length(OVERS)),
    results: z.array(TestResultSchema),
  })
  .superRefine((s, ctx) => {
    if (new Set(s.themes).size !== s.themes.length) {
      ctx.addIssue({ code: 'custom', path: ['themes'], message: 'themes must be unique' });
    }
    const keys = Object.keys(s.grid);
    if (keys.length !== s.themes.length || !s.themes.every((t) => keys.includes(t))) {
      ctx.addIssue({ code: 'custom', path: ['grid'], message: 'must have one row per theme' });
      return;
    }
    for (const theme of s.themes) {
      if (new Set(s.grid[theme]).size !== OVERS) {
        ctx.addIssue({
          code: 'custom',
          path: ['grid', theme],
          message: 'a theme must meet each family once',
        });
      }
    }
    for (let t = 0; t < OVERS; t++) {
      if (new Set(s.themes.map((theme) => s.grid[theme]![t])).size !== OVERS) {
        ctx.addIssue({
          code: 'custom',
          path: ['grid'],
          message: `Test ${t + 1} must use each family once`,
        });
      }
    }
  });

// ---------------------------------------------------------------- history

/** Every Test played: which set, who played, the result, and its series if any. */
export const HistorySchema = z
  .strictObject({
    tests: z.array(
      TestResultSchema.extend({
        id: text,
        /** Series name, or null when the Test doesn't count towards one. */
        series: text.nullable(),
      }),
    ),
  })
  .superRefine((h, ctx) => uniqueIds(h.tests, 'tests', ctx));

export type UnitResult = z.infer<typeof UnitResultSchema>;
export type Outcome = z.infer<typeof OutcomeSchema>;
export type TestResult = z.infer<typeof TestResultSchema>;
export type Series = z.infer<typeof SeriesSchema>;
export type History = z.infer<typeof HistorySchema>;

// ---------------------------------------------------------------- messages

/**
 * Turns zod issues into one plain line each, naming the over (by theme)
 * and the field, e.g. `Over "Geography", field ranks: must have exactly
 * 11 ranks (found 10)`.
 */
export function describeIssues(issues: readonly z.core.$ZodIssue[]): string[] {
  return issues.map((issue) => {
    const message =
      issue.code === 'invalid_type' && issue.message.endsWith('received undefined')
        ? 'is missing'
        : issue.code === 'unrecognized_keys'
          ? `has unknown field${issue.keys.length > 1 ? 's' : ''} ${issue.keys.join(', ')}`
          : issue.message;
    const path = issue.path.map(String);
    if (path[0] === 'questions' && path.length > 1) {
      const [, theme, ...field] = path;
      return field.length > 0
        ? `Over "${theme}", field ${field.join('.')}: ${message}`
        : `Over "${theme}": ${message}`;
    }
    if (path[0] === 'superBall') {
      const field = path.slice(1);
      return field.length > 0 ? `Super Ball, field ${field.join('.')}: ${message}` : `Super Ball: ${message}`;
    }
    return path.length > 0 ? `Field ${path.join('.')}: ${message}` : message;
  });
}
