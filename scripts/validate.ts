/**
 * npm run validate <file> [more files…]
 *
 * Checks a question set (or a roster, series or history file) against the
 * shared schema. Prints one line per problem, naming the over and field,
 * and exits 1; prints a one-line summary and exits 0 when it's valid.
 * Never prints answers.
 */
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import type { z } from 'zod';
import {
  HistorySchema,
  QuestionSetSchema,
  RosterSchema,
  SeriesSchema,
  describeIssues,
  repeatedFamilies,
  type History,
  type QuestionSet,
  type Roster,
  type Series,
} from '../src/shared/schema';

type Kind = 'question set' | 'roster' | 'series' | 'history';

/** Picks the schema from the document's top-level fields; question sets by default. */
function kindOf(doc: unknown): Kind {
  if (doc !== null && typeof doc === 'object') {
    if ('players' in doc || 'entries' in doc) return 'roster';
    if ('grid' in doc) return 'series';
    if ('tests' in doc) return 'history';
  }
  return 'question set';
}

const schemas: Record<Kind, z.ZodType> = {
  'question set': QuestionSetSchema,
  roster: RosterSchema,
  series: SeriesSchema,
  history: HistorySchema,
};

function summary(kind: Kind, data: unknown): string {
  switch (kind) {
    case 'question set': {
      const set = data as QuestionSet;
      const parts = [
        `Test ${set.test} (${set.date})`,
        `${Object.keys(set.questions).length} overs`,
        set.superBall ? 'Super Ball list' : 'no Super Ball list',
      ];
      if (set.sample) parts.push('SAMPLE data');
      const repeats = set.allowRepeats ? repeatedFamilies(set.questions) : [];
      for (const r of repeats) parts.push(`repeat allowed: ${r.family} in "${r.other}" and "${r.theme}"`);
      return parts.join(', ');
    }
    case 'roster': {
      const r = data as Roster;
      return `roster, ${r.players.length} players, ${r.entries.length} entries`;
    }
    case 'series': {
      const s = data as Series;
      return `series "${s.name}", ${s.themes.length} themes, ${s.results.length} Tests played`;
    }
    case 'history': {
      const h = data as History;
      return `history, ${h.tests.length} Tests`;
    }
  }
}

function validate(file: string): boolean {
  const name = basename(file);
  let doc: unknown;
  try {
    doc = JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    const reason = err instanceof SyntaxError ? `not valid JSON (${err.message})` : 'cannot be read';
    console.error(`${name}: ${reason}`);
    return false;
  }
  const kind = kindOf(doc);
  const result = schemas[kind].safeParse(doc);
  if (result.success) {
    console.log(`OK ${name}: ${summary(kind, result.data)}`);
    return true;
  }
  const lines = describeIssues(result.error.issues);
  console.error(`${name} (${kind}): ${lines.length} problem${lines.length === 1 ? '' : 's'}`);
  for (const line of lines) console.error(`  ${line}`);
  return false;
}

const files = process.argv.slice(2);
if (files.length === 0) {
  console.error('Usage: npm run validate <file.json> [more files…]');
  process.exit(1);
}
const results = files.map(validate);
process.exit(results.every(Boolean) ? 0 : 1);
