/**
 * A quiz written on the /write page: seven questions and a spare, each with a
 * category, a question, a subtitle and 11 answers. That is all anyone must give;
 * a number beside each answer, near misses and a source are there for those who
 * have them. `fillFrom` spreads a pasted list over the answers; `briefFor` asks an AI
 * for a whole quiz and `readReply` reads what it wrote back. `missing` says
 * what a question still needs, and `toSet` makes the question set QUI7 loads,
 * marked `simple` so the schema doesn't ask for research.
 */
import { fold } from './match';
import { OVERS, QUESTION_FITS, SMALL_PRINT_FITS, THEME_FITS, XI, type Family } from './vocab';

/** The categories the host's own quizzes use: suggestions only. Any will do, the same one seven times too. */
export const CATEGORIES = ['Sports', 'Pop Culture', 'Geography', 'Brands & Business', 'Words & Language', 'Food & Drink', 'History & Politics'] as const;
/** What the game's screens were checked with; the boxes stop there. */
export const LIMITS = { category: THEME_FITS, text: QUESTION_FITS, subtitle: SMALL_PRINT_FITS, answer: 40, figure: 24, source: 40 } as const;
/** The question after the seven: the spare for a tie. */
export const SUPER_BALL = OVERS;

export interface FormAnswer {
  answer: string;
  figure: string;
}

export interface FormQuestion {
  category: string;
  text: string;
  subtitle: string;
  /** Always 11 boxes. */
  answers: FormAnswer[];
  /** Ranks 12 on, best first; may be none. */
  near: FormAnswer[];
  source: string;
  /** What an AI said it was unsure of; only ever shown on the page. */
  doubt: string;
}

const none = (): FormAnswer => ({ answer: '', figure: '' });
const blank = (category: string): FormQuestion => ({ category, text: '', subtitle: '', answers: Array.from({ length: XI }, none), near: [], source: '', doubt: '' });
/** Seven questions and the Super Ball, with nothing in them. */
export const blankQuiz = (): FormQuestion[] => Array.from({ length: OVERS + 1 }, () => blank(''));

/** A draft from local storage, put right; a blank quiz if it isn't one. */
export function readDraft(raw: string): FormQuestion[] {
  // Longer than the boxes take is kept: it may have come from an AI, and the page asks for it to be shortened.
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
  const rows = (v: unknown): FormAnswer[] => (Array.isArray(v) ? v.map((a) => ({ answer: str(a?.answer, 200), figure: str(a?.figure, 100) })) : []);
  try {
    const all: unknown = JSON.parse(raw);
    if (!Array.isArray(all) || all.length !== OVERS + 1) return blankQuiz();
    const quiz: FormQuestion[] = all.map((q) => ({
      category: str(q?.category, 200),
      text: str(q?.text, 500),
      subtitle: str(q?.subtitle, 500),
      answers: Array.from({ length: XI }, (_, i) => rows(q?.answers)[i] ?? none()),
      near: rows(q?.near).slice(0, 20),
      source: str(q?.source, 300),
      doubt: str(q?.doubt, 300),
    }));
    // A category alone is no beginning: an empty question waits without one.
    return quiz.map((q) => (untouched(q) ? blank('') : q));
  } catch {
    return blankQuiz();
  }
}

/** A pasted line without its trimmings: bold marks, bullets, a link's address; a table's row as cells split by tabs, its ruled line as nothing. */
function tidy(line: string): string {
  const plain = line.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\*\*|__|`/g, '');
  if (/^\s*\|.*\|\s*$/.test(plain)) {
    const cells = plain.trim().slice(1, -1).split('|').map((c) => c.trim());
    return cells.every((c) => /^:?-*:?$/.test(c)) ? '' : cells.join('\t');
  }
  return plain.replace(/^[ *_>•·–-]+(?=\S)|\s+$/g, '');
}
const NUMBER = /^#?(\d{1,2})\s*(?:[.):]\s+|[-–—]\s+|\t\s*)/;
/** A table's top row: "Rank | Country | Population". */
const HEADING = /^(?:#|no\.?|rank|position|s\.?\s?no\.?)\s*\t/i;

/** One pasted line as an answer. Its number in front is dropped; its figure follows a tab, the last dash, or a colon or bracket with a number in it. */
export function readLine(line: string): FormAnswer {
  const text = tidy(line).replace(NUMBER, '');
  const columns = text.split('\t').map((c) => c.trim()).filter(Boolean);
  if (columns.length > 1) return { answer: columns[0]!, figure: columns.slice(1).join(' ') };
  const whole = columns[0] ?? '';
  const dash = [...whole.matchAll(/\s[-–—|]\s/g)].at(-1);
  if (dash) return { answer: whole.slice(0, dash.index).trim(), figure: whole.slice(dash.index + dash[0].length).trim() };
  const tail = /^(.+?)\s*(?::\s+([^\s\d]{0,3}\d.*)|\(([^()]*\d[^()]*)\))$/.exec(whole);
  return tail ? { answer: tail[1]!.trim(), figure: (tail[2] ?? tail[3])!.trim() } : { answer: whole, figure: '' };
}

/** A line that names a list instead of being on it. */
const looksLikeTitle = (line: string): boolean => /:$|\branked\b|^(?:the )?top \d+\b|^(?:here|list of)\b/i.test(line.trim());

/** The answers in a pasted list: where most lines are numbered, a heading or a closing remark among them is not one. */
function readList(pasted: readonly string[]): FormAnswer[] {
  let lines = pasted.filter((l) => l.trim());
  // All on one line, with commas between.
  if (lines.length === 1 && lines[0]!.split(',').length >= 5) lines = lines[0]!.split(',');
  // A web page's cells, each on its own line: the number, then the name and the figure under it.
  const alone: number[] = [];
  lines.forEach((l, i) => {
    // The next number in turn, with a name since the last: a figure such as 12 is not one.
    if (/^\s*\d{1,2}[.)]?\s*$/.test(l) && parseInt(l, 10) === alone.length + 1 && i > (alone.at(-1) ?? -2) + 1) alone.push(i);
  });
  if (alone.length >= 5) {
    lines = alone.map((at, i) => lines.slice(at, alone[i + 1] ?? at + (alone[1]! - alone[0]!)).map((l) => l.trim()).join('\t'));
  }
  // A table's top row is the one over its ruled line.
  const ruled = lines.findIndex((l) => /^\s*\|[\s:|-]+\|\s*$/.test(l));
  if (ruled > 0) lines = lines.slice(ruled + 1);
  const rows = lines.map(tidy).filter((l) => l && !HEADING.test(l));
  // A title over a plain list.
  if (rows.length > 2 && !NUMBER.test(rows[0]!) && looksLikeTitle(rows[0]!)) rows.shift();
  const numbered = rows.filter((l) => NUMBER.test(l));
  return (numbered.length * 2 > rows.length ? numbered : rows).map(readLine).filter((a) => a.answer);
}

/** A list pasted into answer `at` (0 is the first). Into the first it takes the place of the whole list; lower down it fills from there. Whatever is past the 11th goes to the near misses. Null for a single answer, which is only text. */
export function fillFrom(q: FormQuestion, at: number, pasted: string): FormQuestion | null {
  const lines = readList(pasted.split(/\r?\n/));
  if (lines.length < 2) return null;
  const room = XI - at;
  return { ...q, answers: q.answers.map((a, i) => lines[i - at] ?? (at === 0 ? none() : a)), near: at === 0 || lines.length > room ? lines.slice(room, room + 20) : q.near };
}

// ---------------------------------------------------------------- from an AI

/**
 * What to ask any AI for: one question, on the host's topic and in their category. The game in a few
 * lines, what makes a list good, and the shape `readReply` reads.
 */
export const briefFor = (topic: string, category = ''): string => `Write me ONE question for QUI7, a quiz of ranked lists.

WHAT I WANT
Topic: ${topic.trim() || 'not decided yet. Suggest three first, and wait for me to choose one.'}${category.trim() ? `\nCategory: ${category.trim()}` : ''}
Only one question, and exactly on this topic. Don't add others or swap the topic for another.

HOW THE GAME WORKS
The question is a list of 11, in order. Each team names one thing they think is on it. Number 1 is the obvious answer and pays least; number 7 pays most; numbers 8 to 11 cost points. So players should know the names, and the fun is judging where they sit.

WHAT MAKES A GOOD QUESTION
- Most people can name at least 8 of the 11.
- Numbers 7 and 8 are clearly apart, never level.
- It can be checked in one named place. If it changes over time, such as ratings or prices, the subtitle says the date you read it.
- The question says what to name, what it is ranked by, and which end is number 1, like this: "Countries, ranked by population (most → least)". At most 100 characters.
- The subtitle says what counts, in one line of at most 150 characters. It must not give an answer away.
- Answers are short, the way people say them, and none appears twice.
- Figures are short too, at most 12 characters, like "1.48 billion". If some tie, the subtitle says what splits them.

BE ACCURATE
Look the list up if you can, and check the order twice. Never make up a figure. Every answer needs its figure, so the order can be checked; for an alphabetical list leave it empty. If you can't find a list you trust, find another way to rank the same topic. Name the source in a few words, with its link. Say what you are least sure of, in one short sentence.

HOW TO REPLY
Reply with one code block of JSON in exactly this shape: 11 answers in order from number 1, then the next 3 that just missed.

{
  "category": "Geography",
  "question": "Countries, ranked by population (most → least)",
  "subtitle": "UN estimates for 2026. Territories don't count.",
  "answers": [
    { "answer": "India", "figure": "1.48 billion" },
    { "answer": "China", "figure": "1.41 billion" }
  ],
  "justMissed": [
    { "answer": "Japan", "figure": "122 million" }
  ],
  "source": "Worldometer https://www.worldometers.info",
  "leastSureOf": "Whether Russia is still above Ethiopia"
}
`;

const words = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '');
const pick = (o: Record<string, unknown>, ...names: string[]): string => words(names.map((n) => o[n]).find((v) => words(v) !== ''));

/** An answer as an AI may write it: a line of text, or an answer and its figure under one name or another. */
function answerOf(v: unknown): FormAnswer {
  if (typeof v !== 'object' || v === null) return readLine(words(v));
  const o = v as Record<string, unknown>;
  const figure = [pick(o, 'figure', 'value', 'number', 'count'), words(o.unit)].filter(Boolean).join(' ');
  return { answer: pick(o, 'answer', 'name', 'text', 'item'), figure: figure === '–' ? '' : figure };
}

function readQuestion(v: unknown, category = ''): FormQuestion | null {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  const list = (...names: string[]) => {
    const found = names.map((n) => o[n]).find(Array.isArray) as unknown[] | undefined;
    return (found ?? []).map(answerOf).filter((a) => a.answer);
  };
  const q = blank(pick(o, 'category', 'theme', 'topic') || category);
  q.text = pick(o, 'question', 'text', 'title');
  q.subtitle = pick(o, 'subtitle', 'smallPrint', 'rule');
  q.source = [pick(o, 'source'), ...(Array.isArray(o.links) ? o.links.map(words) : [])].filter(Boolean).join(' ');
  if (q.source === 'The host') q.source = '';
  q.doubt = pick(o, 'leastSureOf', 'doubt');
  const answers = list('answers', 'ranks', 'list');
  q.answers = q.answers.map((a, i) => answers[i] ?? a);
  q.near = [...answers.slice(XI), ...list('justMissed', 'nearMisses', 'near')];
  // The brief's own empty shape, sent back as it was.
  return (q.text && q.text !== '...') || answers.length ? q : null;
}

/** Questions brought in at once: some or all of the seven, and the spare. */
export interface Reply {
  overs: FormQuestion[];
  spare: FormQuestion | null;
}

/** JSON anywhere in the text: in a code block, with talk round it, or a QUI7 file itself. */
function readJson(text: string): Reply | null {
  const from = text.search(/[{[]/);
  const to = Math.max(text.lastIndexOf('}'), text.lastIndexOf(']'));
  if (from < 0 || to < from) return null;
  let data: unknown;
  try {
    // A comma before a closing bracket is the slip AIs make most.
    data = JSON.parse(text.slice(from, to + 1).replace(/,(\s*[}\]])/g, '$1'));
  } catch {
    return null;
  }
  const draft = (data as { qui7Draft?: unknown } | null)?.qui7Draft;
  if (Array.isArray(draft)) {
    const quiz = readDraft(JSON.stringify(draft));
    return quiz.every(untouched) ? null : { overs: quiz.slice(0, OVERS), spare: quiz[SUPER_BALL]! };
  }
  const root = (Array.isArray(data) ? { questions: data } : data) as Record<string, unknown>;
  const all = root.questions;
  const overs = Array.isArray(all)
    ? all.map((q) => readQuestion(q))
    : typeof all === 'object' && all !== null
      ? Object.entries(all).map(([theme, q]) => readQuestion(q, theme))
      : [readQuestion(root)];
  const found = overs.filter((q) => q !== null);
  const spare = readQuestion(root.superBall);
  return found.length || spare ? { overs: found, spare } : null;
}

const LABEL = /^(category|theme|super ball|question|subtitle|source|answers|just missed)\s*(?:\d{1,2}\s*)?[:\t]\s*(.*)$/i;

/** The same thing written out with labels: "Question: …", "1. India - 1.48 billion". */
function readLabels(text: string): Reply | null {
  const overs: FormQuestion[] = [];
  let spare: FormQuestion | null = null;
  let now: FormQuestion | null = null;
  let list: 'answers' | 'near' | null = null;
  const open = (category: string) => {
    now = blank(category);
    overs.push(now);
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = tidy(raw.replace(/^\s*#+\s+/, ''));
    if (!line) continue;
    const label = LABEL.exec(line);
    if (label) {
      const name = label[1]!.toLowerCase();
      const value = label[2]!.trim();
      list = name === 'answers' ? 'answers' : name === 'just missed' ? 'near' : null;
      if (name === 'category' || name === 'theme') open(value);
      else if (name === 'super ball') now = spare = blank(value);
      else if (name === 'question') {
        if (!now || (now as FormQuestion).text) open('');
        now!.text = value;
      } else if (now && name === 'subtitle') (now as FormQuestion).subtitle = value;
      else if (now && name === 'source') (now as FormQuestion).source = value;
      continue;
    }
    if (!now) continue;
    const q: FormQuestion = now;
    const numbered = NUMBER.exec(line);
    if (!numbered && !list) continue;
    const a = readLine(line);
    if (!a.answer) continue;
    const at = list === 'near' ? -1 : numbered ? Number(numbered[1]) - 1 : q.answers.findIndex((x) => !x.answer);
    if (at >= 0 && at < XI) q.answers[at] = a;
    else q.near.push(a);
  }
  return [...overs, ...(spare ? [spare as FormQuestion] : [])].some((q) => q.text) ? { overs, spare } : null;
}

/** The plainest way to write a question down, shown where one can be pasted. Its list is the rules' own sample, already public. */
export const EXAMPLE = `Countries, ranked by population (most → least)
UN estimates for 2026. Territories don't count.
1. India - 1.48 billion
2. China - 1.41 billion
3. United States - 349 million
4. Indonesia - 288 million
5. Pakistan - 259 million
6. Nigeria - 242 million
7. Brazil - 214 million
8. Bangladesh - 178 million
9. Russia - 143 million
10. Ethiopia - 139 million
11. Mexico - 133 million`;

/** Lists with only words over each: the line that says what is ranked is the question, or else the last one; a line after it is the subtitle. */
function readHeaded(text: string): Reply | null {
  const overs: FormQuestion[] = [];
  let headings: string[] = [];
  let rows: string[] = [];
  const end = () => {
    const answers = readList(rows);
    // Fewer than five is a numbered remark, not a list.
    if (answers.length >= 5) {
      const q = blank('');
      const names = headings.map((h) => h.replace(/^(?:question|list|q)?\s*\d{0,2}\s*[.:)-]\s*/i, '').trim());
      const ranked = names.findLastIndex((h) => /\branked\b|→|^(?:the )?top \d/i.test(h));
      const at = ranked < 0 ? names.length - 1 : ranked;
      q.text = (names[at] ?? '').replace(/:$/, '').trim();
      q.subtitle = (names[at + 1] ?? '').replace(/^subtitle\s*:\s*/i, '');
      q.answers = q.answers.map((a, i) => answers[i] ?? a);
      q.near = answers.slice(XI);
      overs.push(q);
      headings = [];
    }
    rows = [];
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = tidy(raw.replace(/^\s*#+\s+/, ''));
    if (!line || HEADING.test(line)) continue;
    const n = Number(NUMBER.exec(line)?.[1] ?? 0);
    // A numbered heading looks like an answer until the list under it starts at 1 again.
    if (n === 1 && rows.length === 1) {
      headings.push(rows[0]!);
      rows = [line];
    } else if (n === rows.length + 1 && !/^\s*#+\s/.test(raw)) rows.push(line);
    else {
      end();
      if (n === 1 && !/^\s*#+\s/.test(raw)) rows = [line];
      else headings.push(line);
    }
  }
  end();
  return overs.some((q) => q.text) ? { overs, spare: null } : null;
}

/** What an AI wrote back, pasted or opened as a file; null when there is no question in it, as in plain text or a single list. */
export const readReply = (text: string): Reply | null => readJson(text) ?? readLabels(text) ?? readHeaded(text);

/** The same answers from the other end; the near misses go, since they were just past the old one. */
export const turnOver = (q: FormQuestion): FormQuestion => ({ ...q, answers: [...q.answers].reverse(), near: [] });
/** An answer moved one place up (-1) or down (1), its figure with it. */
export function moveAnswer(q: FormQuestion, from: number, by: -1 | 1): FormQuestion {
  const answers = [...q.answers];
  const to = from + by;
  if (to < 0 || to >= XI) return q;
  [answers[from], answers[to]] = [answers[to]!, answers[from]!];
  return { ...q, answers };
}

const TIMES: Record<string, number> = { k: 1e3, thousand: 1e3, lakh: 1e5, m: 1e6, mn: 1e6, million: 1e6, crore: 1e7, cr: 1e7, b: 1e9, bn: 1e9, billion: 1e9, trillion: 1e12 };
/** A figure as a number, "1.48 billion" and "12 lakh crore" too; null when it isn't one. */
export function valueOf(figure: string): number | null {
  const m = /([-−]?)(\d[\d,]*(?:\.\d+)?)\s*(.*)$/.exec(figure);
  if (!m) return null;
  const times = m[3]!.toLowerCase().match(/[a-z]+/g) ?? [];
  let n = Number(m[2]!.replace(/,/g, ''));
  for (const t of times) {
    if (!(t in TIMES)) break;
    n *= TIMES[t]!;
  }
  return m[1] ? -n : n;
}

/** What looks wrong in a question that has everything: nothing here stops it, and a person is the judge. */
export function worthALook(q: FormQuestion): string[] {
  const out: string[] = [];
  const order = /[(]\s*([^()]+?)\s*(?:→|->|–|\bto\b)\s*[^()]+[)]/i.exec(q.text);
  if (!order && !/alphabet/i.test(q.text)) out.push('Say which end is number 1, like (most → least).');
  if (looksLikeTitle(q.answers[0]!.answer)) out.push('Answer 1 looks like a heading.');
  const values = q.answers.map((a) => valueOf(a.figure));
  if (values.every((v) => v !== null)) {
    const v = values as number[];
    const steps = v.slice(1).map((x, i) => Math.sign(x - v[i]!));
    const up = steps.filter((s) => s > 0).length;
    const down = steps.filter((s) => s < 0).length;
    const way = up > down ? 1 : -1;
    const odd = steps.flatMap((s, i) => (s === -way ? [i] : []));
    if (odd.length) out.push(`The figures aren't in order: look at ${odd[0]! + 1} and ${odd[0]! + 2}.`);
    else if (order && up + down > 0) {
      const first = order[1]!.toLowerCase();
      const says = /most|highest|largest|biggest|longest|tallest|latest|newest|heaviest|richest|fastest selling/.test(first) ? -1 : /least|lowest|smallest|shortest|earliest|oldest|lightest|fewest/.test(first) ? 1 : 0;
      if (says && says !== way) out.push(`The question says ${order[1]} first, but the figures run the other way. Turn the list over?`);
    }
  }
  if (q.answers[6]!.figure && q.answers[6]!.figure === q.answers[7]!.figure) out.push('7 and 8 are level, and the game turns on that line.');
  const names = q.answers.map((a) => a.answer.trim());
  names.forEach((n, i) => {
    const full = /^[A-Z]{2,5}$/.test(n) ? names.findIndex((o) => o.split(/\s+/).length === n.length && o.split(/\s+/).map((w) => w[0]).join('').toUpperCase() === n) : -1;
    if (full >= 0) out.push(`Answers ${Math.min(i, full) + 1} and ${Math.max(i, full) + 1} may be the same thing.`);
  });
  if (q.doubt.trim()) out.push(`The AI wasn't sure: ${q.doubt.trim()}`);
  return out;
}

/** A draft to carry to another device or a friend: opened again on the page like any reply. */
export const draftFile = (quiz: readonly FormQuestion[]): string => `${JSON.stringify({ qui7Draft: quiz }, null, 2)}\n`;

/**
 * A reply put into the quiz. All seven take its place; fewer join it, in the question that is open if
 * nothing is written there and then in the other empty ones, so a quiz can be built a question at a
 * time. A category already chosen for a place stays.
 * `first`: where the first one went; `left`: how many found no room.
 */
export function addReply(quiz: readonly FormQuestion[], { overs, spare }: Reply, open: number): { quiz: FormQuestion[]; first: number; left: number } {
  if (overs.length >= OVERS) return { quiz: [...overs.slice(0, OVERS), spare ?? blank('')], first: 0, left: overs.length - OVERS };
  const next = [...quiz];
  const free = quiz.flatMap((q, i) => (i < OVERS && untouched(q) ? [i] : [])).sort((a, b) => Number(b === open) - Number(a === open) || a - b);
  const places = free.slice(0, overs.length);
  places.forEach((at, i) => (next[at] = { ...overs[i]!, category: quiz[at]!.category || overs[i]!.category }));
  let left = overs.length - places.length;
  if (spare && untouched(quiz[SUPER_BALL]!)) next[SUPER_BALL] = spare;
  else if (spare) left += 1;
  return { quiz: next, first: places[0] ?? (spare ? SUPER_BALL : open), left };
}

export const untouched = (q: FormQuestion): boolean => !q.text.trim() && !q.subtitle.trim() && q.answers.every((a) => !a.answer.trim());

/**
 * Each question's name on the game. QUI7 keeps its questions by theme, so a category used again is
 * numbered: Sports, Sports 2, Sports 3.
 */
export function themesOf(quiz: readonly FormQuestion[]): string[] {
  const taken = new Set<string>();
  return quiz.slice(0, OVERS).map((q) => {
    const name = q.category.trim();
    if (!name) return '';
    let theme = name;
    for (let n = 2; taken.has(fold(theme) || theme); n += 1) theme = `${name} ${n}`;
    taken.add(fold(theme) || theme);
    return theme;
  });
}

/** What a question still needs, in words; empty when it is ready. `spare`: the Super Ball, which needs no category. */
export function missing(q: FormQuestion, spare = false): string[] {
  const out: string[] = [];
  if (!spare && !q.category.trim()) out.push('a category');
  if (!q.text.trim()) out.push('the question');
  if (!q.subtitle.trim()) out.push('a subtitle');
  for (const [what, text, max] of [['category', q.category, LIMITS.category], ['question', q.text, LIMITS.text], ['subtitle', q.subtitle, LIMITS.subtitle]] as const) {
    if (text.trim().length > max) out.push(`a shorter ${what} (${text.trim().length} letters, ${max} at most)`);
  }
  const long = q.answers.flatMap((a, i) => (a.answer.trim().length > LIMITS.answer ? [i + 1] : []));
  if (long.length) out.push(`a shorter answer at ${long.join(', ')}`);
  const left = q.answers.filter((a) => !a.answer.trim()).length;
  if (left) out.push(left === XI ? 'its 11 answers' : `${left} more answer${left > 1 ? 's' : ''}`);
  const seen = new Map<string, number>();
  [...q.answers, ...q.near].forEach((a, i) => {
    const name = fold(a.answer) || a.answer.trim();
    if (!name) return;
    const other = seen.get(name);
    if (other !== undefined) out.push(`different answers at ${other} and ${i + 1}`);
    else seen.set(name, i + 1);
  });
  return out;
}

/** The source as the game shows it: no link, and when it is too long, no aside in brackets and no half a word. */
function sourceLine(source: string): string {
  const trim = (t: string) => t.replace(/\s+/g, ' ').replace(/^[\s,:(–-]+|[\s,:(–-]+$/g, '');
  const whole = trim(source.replace(/https?:\/\/\S+/g, ''));
  if (whole.length <= LIMITS.source) return whole;
  const short = trim(whole.replace(/\([^)]*\)?/g, ''));
  if (short && short.length <= LIMITS.source) return short;
  const cut = (short || whole).slice(0, LIMITS.source + 1);
  return trim(cut.includes(' ') ? cut.slice(0, cut.lastIndexOf(' ')) : cut.slice(0, LIMITS.source));
}

/** QUI7's family and shape, worked out from the question; only admin shows them. */
export function kindOf(text: string): { family: Family; shape: string } {
  if (/alphabet|\ba\s*(?:to|→|-)\s*z\b|\bz\s*(?:to|→|-)\s*a\b/i.test(text)) return { family: 'Alphabet', shape: 'L1' };
  if (/\b(earliest|latest|oldest|newest|first|most recent)\b/i.test(text)) return { family: 'Clock', shape: 'K1' };
  return { family: 'Measure', shape: 'M1' };
}

function listOf(q: FormQuestion, asOf: string) {
  const entry = (a: FormAnswer, i: number) => ({ rank: i + 1, answer: a.answer.trim(), figure: a.figure.trim() || '–', unit: '', aliases: [] });
  const link = /https?:\/\/\S+/.exec(q.source)?.[0].replace(/[.,;)]+$/, '') ?? '';
  const said = sourceLine(q.source);
  const links = URL.canParse(link) ? [link] : [];
  return {
    text: q.text.trim(),
    smallPrint: q.subtitle.trim(),
    measure: 'Figure',
    source: said || (links[0] ? new URL(links[0]).hostname.replace(/^www\./, '') : 'The host'),
    asOf,
    links,
    ranks: q.answers.map(entry),
    nearMisses: q.near.filter((a) => a.answer.trim()).map((a, i) => entry(a, XI + i)),
  };
}

/** One question as the game takes it, finished or not: for the preview. */
export const questionOf = (q: FormQuestion, asOf: string) => ({ ...kindOf(q.text), ...listOf(q, asOf) });

/** The question set, once no question is missing anything; QuestionSetSchema has the last word. The spare goes in only when it is ready. */
export function toSet(quiz: readonly FormQuestion[], { test, date, asOf }: { test: number; date: string; asOf: string }) {
  const overs = quiz.slice(0, OVERS);
  const themes = themesOf(quiz);
  const questions = Object.fromEntries(overs.map((q, i) => [themes[i]!, questionOf(q, asOf)]));
  // Nobody writing a quiz needs to know of families: one played twice is allowed for them.
  const repeats = new Set(Object.values(questions).map((q) => q.family)).size < overs.length;
  const sb = quiz[SUPER_BALL];
  const spare = sb && missing(sb, true).length === 0 ? { superBall: { theme: sb.category.trim() || 'Super Ball', ...listOf(sb, asOf) } } : {};
  return { simple: true, test, date, ...(repeats ? { allowRepeats: true } : {}), questions, ...spare };
}

/** A file name as typed, kept to what QUI7 takes for a set: letters, digits, dashes and underscores. */
export const fileNameOf = (typed: string): string =>
  typed
    .trim()
    .replace(/\.json$/i, '')
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^[-_]+|-+$/g, '')
    .slice(0, 48);
