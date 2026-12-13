/** A quiz written on /write: the least it needs, what a pasted list becomes, and that what comes out is a set QUI7 takes. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { addReply, blankQuiz, briefFor, CATEGORIES, draftFile, EXAMPLE, fileNameOf, fillFrom, missing, moveAnswer, questionOf, readDraft, readLine, readReply, SUPER_BALL, themesOf, toSet, turnOver, untouched, valueOf, worthALook, type FormQuestion } from '../../src/shared/quizForm';
import { previewView } from '../../src/shared/preview';
import { QuestionSchema, QuestionSetSchema, describeIssues, type Question } from '../../src/shared/schema';

const WHEN = { test: 4, date: '2027-01-16', asOf: '2026-12' };
const letters = (n: number) => Array.from({ length: n }, (_, i) => `SAMPLE ${String.fromCharCode(65 + i)}`);
/** The least anyone must give: a question, a subtitle, 11 answers. */
const least = (category = 'Sports'): FormQuestion => ({ ...blankQuiz()[0]!, category, text: 'SAMPLE things', subtitle: 'Made up.', answers: letters(11).map((answer) => ({ answer, figure: '' })) });
const quizOf = (categories: readonly string[], spare: FormQuestion = blankQuiz()[SUPER_BALL]!) => [...categories.map(least), spare];
const problems = (set: unknown) => {
  const r = QuestionSetSchema.safeParse(set);
  return r.success ? [] : describeIssues(r.error.issues);
};

describe('a quiz from the page', () => {
  it('is a set QUI7 takes with nothing but a question, a subtitle and 11 answers each', () => {
    const set = toSet(quizOf(CATEGORIES), WHEN);
    expect(problems(set)).toEqual([]);
    expect(Object.keys(set.questions)).toEqual([...CATEGORIES]);
    expect(set).toMatchObject({ simple: true, allowRepeats: true, test: 4, date: '2027-01-16' });
    expect(set).not.toHaveProperty('superBall');
    expect(set.questions.Sports).toMatchObject({ text: 'SAMPLE things', smallPrint: 'Made up.', source: 'The host', links: [], nearMisses: [] });
    expect(set.questions.Sports!.ranks[10]).toEqual({ rank: 11, answer: 'SAMPLE K', figure: '–', unit: '', aliases: [] });
  });

  it('takes any categories, the same one seven times too: they are numbered', () => {
    expect(themesOf(quizOf(Array(7).fill('Sports')))).toEqual(['Sports', 'Sports 2', 'Sports 3', 'Sports 4', 'Sports 5', 'Sports 6', 'Sports 7']);
    expect(themesOf(quizOf(['Sports', 'Sports 2', 'sports', 'Cats', 'CATS!', 'Dogs', 'Birds']))).toEqual(['Sports', 'Sports 2', 'sports 3', 'Cats', 'CATS! 2', 'Dogs', 'Birds']);
    for (const same of ['Sports', 'constructor', '7']) {
      const set = toSet(quizOf(Array(7).fill(same)), WHEN);
      expect(problems(set), same).toEqual([]);
      expect(Object.keys(set.questions), same).toHaveLength(7);
    }
  });

  it('keeps the extras: figures, near misses, a source and its link, a finished Super Ball', () => {
    const q = { ...least(), answers: letters(11).map((answer, i) => ({ answer, figure: `${99 - i} runs` })), near: [{ answer: 'SAMPLE L', figure: '1' }], source: 'Sample Office https://example.com/a' };
    const set = toSet([q, ...quizOf(CATEGORIES, least('')).slice(1)], WHEN);
    expect(problems(set)).toEqual([]);
    expect(set.questions.Sports).toMatchObject({ source: 'Sample Office', links: ['https://example.com/a'], nearMisses: [{ rank: 12, answer: 'SAMPLE L', figure: '1' }] });
    expect(set.questions.Sports!.ranks[0]!.figure).toBe('99 runs');
    expect(set).toMatchObject({ superBall: { theme: 'Super Ball' } });
  });

  it('says what a question still needs', () => {
    expect(missing(blankQuiz()[0]!)).toEqual(['a category', 'the question', 'a subtitle', 'its 11 answers']);
    expect(missing(least())).toEqual([]);
    expect(missing(least(''))).toEqual(['a category']);
    expect(missing(least(''), true), 'the Super Ball needs none').toEqual([]);
    const twice = { ...least(), answers: least().answers.map((a, i) => (i === 4 ? { answer: 'sámple a', figure: '' } : i === 9 ? { answer: ' ', figure: '' } : a)) };
    expect(missing(twice)).toEqual(['1 more answer', 'different answers at 1 and 5']);
    expect(missing({ ...least(), near: [{ answer: 'SAMPLE B', figure: '' }] })).toEqual(['different answers at 2 and 12']);
    expect(blankQuiz().every(untouched)).toBe(true);
  });

  it('spreads a pasted list down from where it lands, however it was written, and the rest just missed', () => {
    const want = letters(11).map((answer, i) => ({ answer, figure: String(99 - i) }));
    const lines = letters(13).map((a, i) => [a, 99 - i] as const);
    const ways = {
      dashes: lines.map(([a, f]) => `${a} - ${f}`),
      numbered: lines.map(([a, f], i) => `${i + 1}. ${a} – ${f}`),
      spreadsheet: lines.map(([a, f]) => `${a}\t${f}`),
      'spreadsheet with ranks': lines.map(([a, f], i) => `${i + 1}\t${a}\t${f}`),
      'a chat': lines.flatMap(([a, f]) => [`• *${a}* - ${f}`.replace('*', ''), '']),
    };
    for (const [how, pasted] of Object.entries(ways)) {
      const q = fillFrom(blankQuiz()[0]!, 0, pasted.join('\r\n'))!;
      expect(q.answers.map((a) => a.figure), how).toEqual(want.map((a) => a.figure));
      expect(q.near, how).toHaveLength(2);
    }
    expect(fillFrom(blankQuiz()[0]!, 0, ways.numbered.join('\n'))!.answers).toEqual(want);
    const part = fillFrom(least(), 9, 'X\nY\nZ')!;
    expect(part.answers.slice(8).map((a) => a.answer)).toEqual(['SAMPLE I', 'X', 'Y']);
    expect(part.near.map((a) => a.answer)).toEqual(['Z']);
    expect(fillFrom(least(), 0, 'one line'), 'one line is only text').toBeNull();
  });

  it('leaves a dash or a number inside a name alone', () => {
    expect(['Spider-Man - 3', '7UP - 1', '99 Problems', 'A - B - 5', '24'].map(readLine).map((a) => [a.answer, a.figure])).toEqual([['Spider-Man', '3'], ['7UP', '1'], ['99 Problems', ''], ['A - B', '5'], ['24', '']]);
  });

  it('takes a list as a chat or a web page gives it', () => {
    const names = letters(11);
    const ways: Record<string, string[]> = {
      'bold, with a heading and a remark': ['Here are the top 11:', '', ...names.map((a, i) => `${i + 1}. **${a}** – ${99 - i}`), '', 'Let me know if you want more!'],
      'a table': ['| Rank | Thing | Count |', '|------|:-----:|------:|', ...names.map((a, i) => `| ${i + 1} | ${a} | ${99 - i} |`)],
      'a table with links': ['| # | Thing | Count |', '|---|---|---|', ...names.map((a, i) => `| ${i + 1} | [${a}](https://example.com/${i}) | ${99 - i} |`)],
      colons: names.map((a, i) => `- ${a}: ${99 - i}`),
      brackets: names.map((a, i) => `${i + 1}) ${a} (${99 - i})`),
      'a plain list under a title': ['Top 11 samples in 2026', ...names.map((a, i) => `${a} - ${99 - i}`)],
      'a table with no ranks': ['| Thing | Count |', '|---|---|', ...names.map((a, i) => `| ${a} | ${99 - i} |`)],
      'cells a line each': names.flatMap((a, i) => [`${i + 1}`, a, `${99 - i}`]),
      'copied cells under their headings': ['Rank\tThing\tCount', ...names.map((a, i) => `${i + 1}\t${a}\t${99 - i}`)],
    };
    for (const [how, lines] of Object.entries(ways)) {
      const q = fillFrom(blankQuiz()[0]!, 0, lines.join('\n'))!;
      expect(q.answers, how).toEqual(names.map((answer, i) => ({ answer, figure: String(99 - i) })));
      expect(q.near, how).toEqual([]);
    }
    expect(['Fast Five (2011)', 'India: 1.48 billion', 'Tata: ₹12 lakh crore', 'Avengers: Endgame', 'Prince (band)', '2001: A Space Odyssey'].map(readLine).map((a) => [a.answer, a.figure])).toEqual([
      ['Fast Five', '2011'], ['India', '1.48 billion'], ['Tata', '₹12 lakh crore'], ['Avengers: Endgame', ''], ['Prince (band)', ''], ['2001: A Space Odyssey', ''],
    ]);
  });

  it('a list pasted at the top takes the old one\'s place, near misses and all; commas will do', () => {
    const old = { ...least(), near: [{ answer: 'OLD', figure: '' }] };
    const q = fillFrom(old, 0, letters(10).map((a) => `NEW ${a}`).join(', '))!;
    expect(q.answers.map((a) => a.answer)).toEqual([...letters(10).map((a) => `NEW ${a}`), '']);
    expect(q.near).toEqual([]);
    expect(missing(q)).toEqual(['1 more answer']);
  });

  const figured = (figures: string[], text = 'SAMPLE things (most → least)') => ({ ...least(), text, answers: letters(11).map((answer, i) => ({ answer, figure: figures[i]! })) });
  const falling = Array.from({ length: 11 }, (_, i) => String(99 - i));

  it('points out what looks wrong, and says nothing of a list in order', () => {
    expect(worthALook(figured(falling))).toEqual([]);
    expect(worthALook(figured(['1.48 billion', '1.41 billion', '349 million', '288 million', '259 million', '242 million', '214 million', '178 million', '143 million', '139 million', '133 million']))).toEqual([]);
    expect(worthALook(figured([...falling.slice(0, 4), '12', ...falling.slice(5)]))).toEqual(["The figures aren't in order: look at 5 and 6."]);
    expect(worthALook(turnOver(figured(falling)))).toEqual([expect.stringContaining('run the other way')]);
    expect(worthALook(figured([...falling].reverse(), 'SAMPLE things (earliest → latest)'))).toEqual([]);
    expect(worthALook(figured(falling.map((f, i) => (i === 7 ? falling[6]! : f))))).toEqual([expect.stringContaining('7 and 8 are level')]);
    expect(worthALook(figured(falling, 'SAMPLE things'))).toEqual([expect.stringContaining('which end is number 1')]);
    expect(worthALook({ ...least(), text: 'SAMPLE, ranked alphabetically' }), 'no figures, none needed').toEqual([]);
    const same = figured(falling);
    same.answers[0]!.answer = 'US';
    same.answers[4]!.answer = 'United States';
    expect(worthALook({ ...same, doubt: 'number 9' })).toEqual(['Answers 1 and 5 may be the same thing.', "The AI wasn't sure: number 9"]);
    expect(['₹12 lakh crore', '1,02,300', '−5', '2.5m', 'about 40 km', 'gold'].map(valueOf)).toEqual([12e12, 102300, -5, 2.5e6, 40, null]);
  });

  it('moves an answer with its figure, and turns a list over', () => {
    const q = figured(falling);
    expect(moveAnswer(q, 1, -1).answers.slice(0, 3)).toEqual([q.answers[1], q.answers[0], q.answers[2]]);
    expect(moveAnswer(q, 0, -1)).toBe(q);
    expect(moveAnswer(q, 10, 1)).toBe(q);
    expect(turnOver(turnOver(q))).toEqual(q);
  });

  it('a draft saved half-way opens as it was, each question in its place', () => {
    const quiz = blankQuiz();
    quiz[3] = { ...least('Cats'), answers: least().answers.map((a, i) => (i > 4 ? { answer: '', figure: '' } : a)), doubt: 'all of it' };
    const { overs, spare } = readReply(draftFile(quiz))!;
    expect([...overs, spare]).toEqual(quiz);
    expect(readReply(draftFile(blankQuiz()))).toBeNull();
  });

  /** A whole quiz as an AI that followed the brief would send it. */
  const asked = (over: object = {}) => ({
    questions: CATEGORIES.map((category) => ({
      category, question: `SAMPLE ${category}`, subtitle: 'Made up.', answers: letters(11).map((answer, i) => ({ answer, figure: `${99 - i}` })), justMissed: [{ answer: 'SAMPLE L', figure: '1' }], source: 'Sample https://example.com/a', ...over,
    })),
    superBall: { question: 'SAMPLE spare', subtitle: 'Made up.', answers: letters(11) },
  });

  it('reads an AI\'s reply: the JSON asked for, in a code block with talk round it, or with a stray comma', () => {
    const json = JSON.stringify(asked(), null, 2);
    for (const reply of [json, `Sure! Here is your quiz:\n\n\`\`\`json\n${json}\n\`\`\`\n\nEnjoy the {night}!`.replace('{night}', 'night'), json.replace(/\}\n(\s*)\]/g, '},\n$1]')]) {
      const { overs, spare } = readReply(reply)!;
      expect(overs.map((q) => missing(q))).toEqual(Array(7).fill([]));
      expect(overs[1]).toMatchObject({ category: 'Pop Culture', near: [{ answer: 'SAMPLE L', figure: '1' }], source: 'Sample https://example.com/a' });
      expect(missing(spare!, true)).toEqual([]);
      expect(problems(toSet([...overs, spare!], WHEN))).toEqual([]);
    }
    expect(readReply('{"superBall": {}, "questions": []}'), 'the brief\'s own empty shape').toBeNull();
  });

  it('reads the brief\'s example, and opens a QUI7 file again as it was', () => {
    expect(readReply(briefFor('cats'))!.overs[0]).toMatchObject({ category: 'Geography', answers: expect.arrayContaining([{ answer: 'India', figure: '1.48 billion' }]) });
    expect(readReply(briefFor('cats'))).toMatchObject({ spare: null, overs: [{ doubt: 'Whether Russia is still above Ethiopia' }] });
    expect(briefFor('  Cats and 90s cricket ')).toContain('Topic: Cats and 90s cricket\n');
    const quiz = quizOf(CATEGORIES, least('Music'));
    const { overs, spare } = readReply(JSON.stringify(toSet(quiz, WHEN)))!;
    expect([...overs, spare]).toEqual(quiz);
  });

  it('reads a quiz typed out: with labels, or only a line over each list', () => {
    const labelled = ['**Category:** Cats', '**Question 1:** SAMPLE', '**Subtitle:** Made up.', '**Answers:**', ...letters(11).map((a, i) => `${i + 1}. **${a}** - 5`), '**Just missed:**', '12. SAMPLE L', '', 'Question 2: SAMPLE two', ...letters(3).map((a, i) => `${i + 1}. ${a}`)].join('\n');
    const { overs } = readReply(labelled)!;
    expect(overs[0]).toMatchObject({ category: 'Cats', text: 'SAMPLE', subtitle: 'Made up.', near: [{ answer: 'SAMPLE L', figure: '' }] });
    expect(missing(overs[0]!)).toEqual([]);
    expect(overs[1]!.answers.map((a) => a.answer).filter(Boolean)).toEqual(letters(3));

    const headed = readReply(['Here you go!', '', '## 1. Big SAMPLES, ranked by size (most → least)', ...letters(12).map((a, i) => `${i + 1}. ${a}`), '', '## 2. Old SAMPLES', ...letters(11).map((a, i) => `${i + 1}. ${a} (${1900 + i})`)].join('\n'))!;
    expect(headed.overs.map((q) => q.text)).toEqual(['Big SAMPLES, ranked by size (most → least)', 'Old SAMPLES']);
    expect(headed.overs[0]!.near.map((a) => a.answer)).toEqual(['SAMPLE L']);
    expect(headed.overs[1]!.answers[10]).toEqual({ answer: 'SAMPLE K', figure: '1910' });
    for (const lone of ['India\t1.48 billion\nChina\t1.41 billion', 'Countries, ranked by population', '{"a":', letters(11).map((a, i) => `${i + 1}. ${a}`).join('\n')]) expect(readReply(lone)).toBeNull();
  });

  it('the brief asks for one question, on the topic and in the category given, and nothing more', () => {
    const brief = briefFor(' Highest rated TV shows ', 'Pop Culture');
    expect(brief).toContain('Topic: Highest rated TV shows\nCategory: Pop Culture\nOnly one question');
    expect(brief).not.toMatch(/seven|7 questions|superBall|"questions"/i);
    expect(briefFor('x')).not.toContain('Category:');
    expect(briefFor(' ')).toContain('Suggest three first');
  });

  it('a few questions join the quiz in its empty places, the open one first; all seven take its place', () => {
    const reply = (n: number, spare = false) => readReply(JSON.stringify({ questions: asked().questions.slice(0, n), ...(spare ? { superBall: asked().superBall } : {}) }))!;
    const started = blankQuiz();
    started[0] = least('Mine');
    const two = addReply(started, reply(2), 3);
    expect(two).toMatchObject({ first: 3, left: 0 });
    expect(two.quiz.map((q) => q.category)).toEqual(['Mine', 'Pop Culture', '', 'Sports', '', '', '', '']);
    // The open one is written already: it is left alone.
    const beside = addReply(started, reply(1), 0);
    expect(beside).toMatchObject({ first: 1, left: 0 });
    expect(beside.quiz.slice(0, 3).map((q) => q.category)).toEqual(['Mine', 'Sports', '']);
    const nearly = [...quizOf(CATEGORIES).slice(0, 6), blankQuiz()[0]!, least('Spare')];
    const over = addReply(nearly, reply(3, true), 0);
    expect(over).toMatchObject({ first: 6, left: 3 });
    expect(over.quiz[7]!.category, 'its own Super Ball is kept').toBe('Spare');
    const chosen = blankQuiz();
    chosen[0] = { ...chosen[0]!, category: 'Telly' };
    expect(addReply(chosen, reply(1), 0).quiz[0], 'the category already chosen stays').toMatchObject({ category: 'Telly', text: 'SAMPLE Sports' });
    expect(addReply(started, reply(7), 2).quiz.map((q) => q.category)).toEqual([...CATEGORIES, '']);
    expect(started.slice(1).every(untouched), 'the quiz given is not changed').toBe(true);
  });

  it('reads its own example, subtitle and all, and the question among other lines', () => {
    const { overs } = readReply(EXAMPLE)!;
    expect(overs).toHaveLength(1);
    expect(missing({ ...overs[0]!, category: 'Geography' })).toEqual([]);
    expect(worthALook(overs[0]!)).toEqual([]);
    expect(overs[0]).toMatchObject({ text: 'Countries, ranked by population (most → least)', subtitle: "UN estimates for 2026. Territories don't count." });
    const chat = readReply(`Sure, here is one:\n\n**${EXAMPLE.replace('\n', '**\n\n')}\n\nWant another?\n\n${EXAMPLE.replace('Countries', 'Places')}`)!;
    expect(chat.overs.map((q) => [q.text.split(',')[0], q.subtitle.slice(0, 12)])).toEqual([['Countries', 'UN estimates'], ['Places', 'UN estimates']]);
  });

  it('a long source is never cut mid-word on screen', () => {
    const shown = (source: string) => questionOf({ ...least('Pop Culture'), source }, WHEN.asOf).source;
    expect(shown("IMDb's official ratings dataset (title.ratings and title.basics, dated 12 Dec 2026) https://datasets.imdbws.com")).toBe("IMDb's official ratings dataset");
    expect(shown('The very long name of a statistical yearbook of somewhere')).toBe('The very long name of a statistical');
    expect(shown('Census of India (2011)')).toBe('Census of India (2011)');
  });

  it('keeps what is too long, and asks for it to be shortened', () => {
    const { overs } = readReply(JSON.stringify(asked({ question: 'x'.repeat(130), subtitle: 'y'.repeat(151), answers: ['z'.repeat(41), ...letters(10)] })))!;
    expect(overs[0]!.text).toHaveLength(130);
    expect(missing(overs[0]!)).toEqual(['a shorter question (130 letters, 100 at most)', 'a shorter subtitle (151 letters, 150 at most)', 'a shorter answer at 1']);
    expect(readDraft(JSON.stringify([...overs, blankQuiz()[7]]))[0]!.text).toHaveLength(130);
  });

  it('previews a question on the game\'s own view: the question, then all 11, finished or not', () => {
    const q = questionOf(least(), '2026-12') as Question;
    const asking = previewView('Sports', q, 'question');
    expect(asking).toMatchObject({ scene: 'over', overStage: 'question', sound: false, over: { theme: 'Sports', revealed: 0, question: { text: 'SAMPLE things' } } });
    expect(JSON.stringify(asking), 'no answers while it is asked').not.toContain('SAMPLE K');
    const card = previewView('Sports', q, 'card');
    expect(card.overStage).toBe('card');
    expect(card.over!.rows.map((r) => r.answer)).toEqual(letters(11));
    expect(previewView('', questionOf(blankQuiz()[0]!, '2026-12') as Question, 'card').over!.rows).toHaveLength(11);
  });

  it('puts a spoilt draft right, and a file name to what QUI7 takes', () => {
    expect(readDraft('nonsense')).toEqual(blankQuiz());
    expect(readDraft('[1]')).toEqual(blankQuiz());
    const quiz = quizOf(CATEGORIES);
    expect(readDraft(JSON.stringify(quiz))).toEqual(quiz);
    // An older page put a category on every empty question.
    expect(readDraft(JSON.stringify(blankQuiz().map((q, i) => ({ ...q, category: CATEGORIES[i] ?? '' }))))).toEqual(blankQuiz());
    expect(readDraft(JSON.stringify(quiz.map(() => ({ category: 5, answers: 'x' }))))[0]).toMatchObject({ category: '', text: '', near: [] });
    expect(fileNameOf(' Rohan’s quiz, Jan 2027.json ')).toBe('Rohan-s-quiz-Jan-2027');
    expect(fileNameOf('…')).toBe('');
  });
});

describe('research is asked for everywhere else', () => {
  const sample = () => JSON.parse(readFileSync('data/sample/test-sample.json', 'utf8'));
  it('a set not marked simple still needs near misses and links, and simple excuses nothing more', () => {
    const { simple: _, ...plain } = toSet(quizOf(CATEGORIES, least('')), WHEN);
    const said = problems(plain);
    expect(said.filter((p) => p.includes('near misses'))).toHaveLength(8);
    expect(said.filter((p) => p.includes('source link'))).toHaveLength(8);
    const short = sample();
    (Object.values(short.questions)[0] as any).ranks.pop();
    expect(problems({ ...short, simple: true })).toEqual([expect.stringContaining('exactly 11 ranks')]);
    const bare = { ...(Object.values(sample().questions)[0] as any), nearMisses: [], links: [] };
    expect(QuestionSchema.safeParse(bare).success, 'the corpus check').toBe(false);
  });
});
