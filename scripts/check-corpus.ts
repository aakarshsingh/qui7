/**
 * npm run check-corpus -- <corpus folder> [--json]
 *
 * Checks every question in a research corpus (one folder per theme, one
 * <id>.json per question, as in quiz-creator's quizzes/qui7/corpus) against
 * QUI7's own schema, the same check an upload runs. The corpus selector calls
 * it with --json so it never keeps a copy of the rules that could drift.
 * Prints one line per problem, naming the question and field, never an answer.
 * Exits 1 when any question has a problem.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { QuestionSchema, describeIssues } from '../src/shared/schema';

const args = process.argv.slice(2);
const json = args.includes('--json');
const dir = args.find((a) => !a.startsWith('--'));
if (!dir) {
  console.error('Usage: npm run check-corpus -- <corpus folder> [--json]');
  process.exit(2);
}

const problems: Record<string, string[]> = {};
let checked = 0;
for (const folder of readdirSync(dir).sort()) {
  const path = join(dir, folder);
  if (!statSync(path).isDirectory()) continue;
  for (const file of readdirSync(path).filter((f) => f.endsWith('.json')).sort()) {
    const id = file.replace(/\.json$/, '');
    checked += 1;
    let question: unknown;
    try {
      question = JSON.parse(readFileSync(join(path, file), 'utf8').replace(/^﻿/, ''));
    } catch {
      problems[id] = ['not valid JSON'];
      continue;
    }
    const result = QuestionSchema.safeParse(question);
    if (!result.success) problems[id] = describeIssues(result.error.issues);
  }
}

if (json) {
  console.log(JSON.stringify({ checkedBy: 'QUI7 schema', checked, problems }));
} else {
  for (const [id, lines] of Object.entries(problems)) for (const line of lines) console.log(`${id}: ${line}`);
  console.log(`${checked} questions checked, ${Object.keys(problems).length} with problems`);
}
process.exit(Object.keys(problems).length ? 1 : 0);
