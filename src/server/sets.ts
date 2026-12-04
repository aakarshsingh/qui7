/**
 * Question sets on disk: data/tests/ (private) and data/sample/ (test data).
 * A set is named by folder and file, e.g. "sample/test-sample". Only names
 * from the listing can be loaded, so a page can't reach other files.
 * An uploaded set (hosted, through admin) is checked by the same schema and
 * written to the data folder's tests/, under a plain file name.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { QuestionSetSchema, describeIssues, type QuestionSet } from '../shared/schema';

export interface SetListing {
  id: string;
  ok: boolean;
  /** One line when valid; the validator's lines when not. Never answers. */
  notes: string[];
  test?: number;
  sample?: boolean;
}

export class SetLibrary {
  constructor(private readonly dirs: readonly string[]) {}

  private files(): Map<string, string> {
    const out = new Map<string, string>();
    for (const dir of this.dirs) {
      if (!existsSync(dir)) continue;
      for (const file of readdirSync(dir).sort()) {
        if (file.endsWith('.json') && !file.startsWith('roster')) {
          out.set(`${basename(dir)}/${file.slice(0, -'.json'.length)}`, join(dir, file));
        }
      }
    }
    return out;
  }

  private parse(path: string) {
    try {
      return QuestionSetSchema.safeParse(JSON.parse(readFileSync(path, 'utf8')));
    } catch {
      return null;
    }
  }

  list(): SetListing[] {
    return [...this.files()].map(([id, path]) => {
      const parsed = this.parse(path);
      if (!parsed) return { id, ok: false, notes: ['not valid JSON'] };
      if (!parsed.success) return { id, ok: false, notes: describeIssues(parsed.error.issues) };
      const set = parsed.data;
      return { id, ok: true, notes: [`Test ${set.test}, ${set.date}`], test: set.test, sample: set.sample === true };
    });
  }

  /** The set with this id, validated; null if there's no such set or it isn't valid. */
  load(id: string): QuestionSet | null {
    const path = this.files().get(id);
    if (!path) return null;
    const parsed = this.parse(path);
    return parsed?.success ? parsed.data : null;
  }
}

/** A name an uploaded set may take: letters, digits, dashes and underscores, up to 64. */
const SET_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

export type SaveOutcome = { ok: true; id: string } | { ok: false; problems: string[] };

/**
 * Checks an uploaded set and writes it to `dir` as `<name>.json`, replacing a
 * set of that name. Refusals name the over and field, never an answer.
 */
export function saveSet(dir: string, name: unknown, raw: unknown): SaveOutcome {
  if (typeof name !== 'string' || !SET_NAME.test(name) || name.toLowerCase().startsWith('roster')) {
    return { ok: false, problems: ['name: use letters, digits, dashes and underscores (up to 64), not starting with "roster"'] };
  }
  const parsed = QuestionSetSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, problems: describeIssues(parsed.error.issues) };
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${name}.json`);
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, `${JSON.stringify(raw, null, 2)}\n`);
  renameSync(temp, path);
  return { ok: true, id: `${basename(dir)}/${name}` };
}
