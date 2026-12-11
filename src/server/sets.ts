/**
 * Question sets on disk: data/tests/ (private) and data/sample/ (test data).
 * A set is named by folder and file, e.g. "sample/test-sample". Only names
 * from the listing can be loaded, so a page can't reach other files.
 * An uploaded set (hosted, through admin) is checked by the same schema and
 * written to the data folder's tests/, under a plain file name.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { QuestionSetSchema, describeIssues, type QuestionSet } from '../shared/schema';
import { replaceFile } from './files';

export interface SetListing {
  id: string;
  ok: boolean;
  /** One line when valid; the validator's lines when not. Never answers. */
  notes: string[];
  test?: number;
  sample?: boolean;
  /** In the upload folder (data/tests/), so admin may delete it; never a sample. */
  removable?: boolean;
}

export class SetLibrary {
  private readonly uploadDir: string | null;

  /** `uploadDir`: the folder whose sets admin may delete (the data folder's tests/). */
  constructor(
    private readonly dirs: readonly string[],
    { uploadDir = null }: { uploadDir?: string | null } = {},
  ) {
    this.uploadDir = uploadDir === null ? null : resolve(uploadDir);
  }

  private inUploads(path: string): boolean {
    return this.uploadDir !== null && resolve(dirname(path)) === this.uploadDir;
  }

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
    return [...this.files()].map(([id, path]): SetListing => {
      const removable = this.inUploads(path) ? { removable: true } : {};
      const parsed = this.parse(path);
      if (!parsed) return { id, ok: false, notes: ['not valid JSON'], ...removable };
      if (!parsed.success) return { id, ok: false, notes: describeIssues(parsed.error.issues), ...removable };
      const set = parsed.data;
      return { id, ok: true, notes: [`Test ${set.test}, ${set.date}`], test: set.test, sample: set.sample === true, ...removable };
    });
  }

  /**
   * Moves a listed set from the upload folder into `backupDir`, named `<stamp>-<file>`,
   * never deleting it. False for any other id: a sample, another folder, or no such set.
   */
  remove(id: string, backupDir: string, stamp: string): boolean {
    const path = this.files().get(id);
    if (!path || !this.inUploads(path)) return false;
    mkdirSync(backupDir, { recursive: true });
    const name = `${stamp}-${basename(path, '.json')}`;
    let to = join(backupDir, `${name}.json`);
    for (let n = 2; existsSync(to); n += 1) to = join(backupDir, `${name}-${n}.json`);
    renameSync(path, to);
    return true;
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
  replaceFile(join(dir, `${name}.json`), `${JSON.stringify(raw, null, 2)}\n`);
  return { ok: true, id: `${basename(dir)}/${name}` };
}
