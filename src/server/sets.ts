/**
 * Question sets on disk: data/tests/ (private) and data/sample/ (test data).
 * A set is named by folder and file, e.g. "sample/test-sample". Only names
 * from the listing can be loaded, so a page can't reach other files.
 * An uploaded set (hosted, through admin) is checked by the same schema and
 * written to the data folder's tests/, under a plain file name.
 * An uploaded set's question text and small print can be edited from admin's
 * preview; the old file is copied to backups first.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fold } from '../shared/match';
import { QuestionSetSchema, describeIssues, onlyRepeats, repeatedFamilies, type QuestionSet } from '../shared/schema';
import { THEME_FITS } from '../shared/vocab';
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
  /** A family plays twice in it, and the host allowed that (`allowRepeats` in the file). */
  repeatAllowed?: boolean;
}

/** The part of a set an edit changes: an over, by its theme, or the Super Ball. */
export const SUPER_BALL_PART = 'superBall';

export type EditOutcome = { ok: true } | { ok: false; reason: string };

/** The next free `<stamp>-<name>.json` in `dir`. */
function backupPath(dir: string, stamp: string, path: string): string {
  mkdirSync(dir, { recursive: true });
  const name = `${stamp}-${basename(path, '.json')}`;
  let to = join(dir, `${name}.json`);
  for (let n = 2; existsSync(to); n += 1) to = join(dir, `${name}-${n}.json`);
  return to;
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
      const repeat = set.allowRepeats && repeatedFamilies(set.questions).length > 0 ? { repeatAllowed: true } : {};
      return { id, ok: true, notes: [`Test ${set.test}, ${set.date}`], test: set.test, sample: set.sample === true, ...removable, ...repeat };
    });
  }

  /**
   * Moves a listed set from the upload folder into `backupDir`, named `<stamp>-<file>`,
   * never deleting it. False for any other id: a sample, another folder, or no such set.
   */
  remove(id: string, backupDir: string, stamp: string): boolean {
    const path = this.files().get(id);
    if (!path || !this.inUploads(path)) return false;
    renameSync(path, backupPath(backupDir, stamp, path));
    return true;
  }

  /** Whether admin may edit this set: a listed set in the upload folder. */
  editable(id: string): boolean {
    const path = this.files().get(id);
    return !!path && this.inUploads(path);
  }

  /**
   * Sets one part's question text and small print (an over, by theme, or the
   * Super Ball) in an uploaded set's file, leaving every other field as it was.
   * `theme` renames it too; left out, the name stands. No two overs share a name.
   * The edited set must still be valid. The old file is copied into `backupDir`
   * as `<stamp>-<file>` before the new one is written. Refusals never hold an answer.
   */
  edit(id: string, part: string, { text, smallPrint, theme }: { text: unknown; smallPrint: unknown; theme?: unknown }, backupDir: string, stamp: string): EditOutcome {
    const path = this.files().get(id);
    if (!path || !this.inUploads(path)) return { ok: false, reason: 'no such uploaded question set' };
    if (typeof text !== 'string' || typeof smallPrint !== 'string' || (theme !== undefined && typeof theme !== 'string')) return { ok: false, reason: 'bad message' };
    const words = { text: text.trim(), smallPrint: smallPrint.trim() };
    if (!words.text || !words.smallPrint) return { ok: false, reason: 'the question and the small print must not be empty' };
    let raw: { questions?: Record<string, Record<string, unknown>>; superBall?: Record<string, unknown> };
    try {
      raw = JSON.parse(readFileSync(path, 'utf8'));
    } catch {
      return { ok: false, reason: 'that question set is not valid JSON' };
    }
    const target =
      part === SUPER_BALL_PART ? raw.superBall : raw.questions && Object.hasOwn(raw.questions, part) ? raw.questions[part] : undefined;
    if (!target || typeof target !== 'object') return { ok: false, reason: 'no such over in that set' };
    const was = part === SUPER_BALL_PART ? String(target.theme) : part;
    const name = theme === undefined ? was : theme.trim();
    if (name !== was) {
      if (!name) return { ok: false, reason: 'the theme needs a name' };
      if (name.length > THEME_FITS) return { ok: false, reason: `a theme's name is at most ${THEME_FITS} letters` };
      const others = Object.keys(raw.questions ?? {}).filter((t) => t !== part);
      if (part !== SUPER_BALL_PART && (name === SUPER_BALL_PART || others.some((t) => fold(t) === fold(name)))) return { ok: false, reason: 'another over has that name' };
    }
    if (target.text === words.text && target.smallPrint === words.smallPrint && name === was) return { ok: false, reason: 'nothing changed' };
    target.text = words.text;
    target.smallPrint = words.smallPrint;
    if (part === SUPER_BALL_PART) target.theme = name;
    // Renamed in its own place, so the preview keeps its order.
    else if (name !== was) raw.questions = Object.fromEntries(Object.entries(raw.questions!).map(([t, q]) => [t === part ? name : t, q]));
    if (!QuestionSetSchema.safeParse(raw).success) return { ok: false, reason: 'the edit leaves the set not valid' };
    copyFileSync(path, backupPath(backupDir, stamp, path));
    replaceFile(path, `${JSON.stringify(raw, null, 2)}\n`);
    return { ok: true };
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

/** `repeat`: a repeated family is the only problem, so the host may send the set again with `allowRepeats: true`. */
export type SaveOutcome = { ok: true; id: string } | { ok: false; problems: string[]; repeat?: true };

/**
 * Checks an uploaded set and writes it to `dir` as `<name>.json`, replacing a
 * set of that name; the one it replaces is first copied into `backupDir` as
 * `<stamp>-<file>`, unless it is the same. Refusals name the over and field, never an answer.
 */
export function saveSet(dir: string, name: unknown, raw: unknown, backupDir: string, stamp: string): SaveOutcome {
  if (typeof name !== 'string' || !SET_NAME.test(name) || name.toLowerCase().startsWith('roster')) {
    return { ok: false, problems: ['name: use letters, digits, dashes and underscores (up to 64), not starting with "roster"'] };
  }
  const parsed = QuestionSetSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, problems: describeIssues(parsed.error.issues), ...(onlyRepeats(raw) ? { repeat: true as const } : {}) };
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${name}.json`);
  const text = `${JSON.stringify(raw, null, 2)}\n`;
  if (existsSync(path) && readFileSync(path, 'utf8') !== text) copyFileSync(path, backupPath(backupDir, stamp, path));
  replaceFile(path, text);
  return { ok: true, id: `${basename(dir)}/${name}` };
}
