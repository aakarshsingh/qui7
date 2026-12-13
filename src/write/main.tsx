/**
 * The /write page: someone writes a quiz of their own, a question at a time (each
 * joins the list at the side as it is locked in), and
 * downloads the file QUI7 loads (src/shared/quizForm.ts). A question is a
 * category, the question, a subtitle and 11 answers; a list pasted into any
 * answer fills the rest. There are three ways to start, and all end in the same
 * boxes: by hand; with an AI, a question at a time (a brief to give it, its reply
 * pasted back, checked and locked in, and then the next);
 * or by pasting a quiz or a list as it is. The card beside it is how the room will see it. The file
 * is checked by the schema the server uses, so it is never refused. Everything
 * stays in their browser: the page sends nothing, holds no question of the
 * host's, and keeps the draft in local storage.
 */
import '../styles/tokens.css';
import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { saveFile } from '../client/saveFile';
import { addReply, blankQuiz, briefFor, CATEGORIES, draftFile, EXAMPLE, fileNameOf, fillFrom, LIMITS, missing, moveAnswer, readDraft, readLine, questionOf, readReply, SUPER_BALL, themesOf, toSet, turnOver, untouched, worthALook, type FormQuestion } from '../shared/quizForm';
import { runsText } from '../shared/runs';
import { QuestionSetSchema, describeIssues } from '../shared/schema';
import { OVERS, RUNS_TAIL, RUNS_TOP, TOP_ORDER } from '../shared/vocab';
import { Preview } from './Preview';

const DRAFT = 'qui7-quiz';
/** An armed Start again stands down after this long, as admin's Discard Test does. */
const ARM_MS = 4_000;
const OTHER = 'other';
const RUNS = [...RUNS_TOP, ...RUNS_TAIL];

const kept = (): FormQuestion[] => {
  try {
    return readDraft(localStorage.getItem(DRAFT) ?? '');
  } catch {
    return blankQuiz();
  }
};
/** Whether it was kept: a private window, or one with no room, says no, and the page says so. */
const keep = (quiz: FormQuestion[]): boolean => {
  try {
    localStorage.setItem(DRAFT, JSON.stringify(quiz));
    return true;
  } catch {
    return false;
  }
};

const two = (n: number) => String(n).padStart(2, '0');
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
};
const rowClass = (i: number) => `${i >= TOP_ORDER ? 'tail' : ''} ${i === TOP_ORDER ? 'r8' : ''}`;

const nameIn = (quiz: readonly FormQuestion[], i: number): string => (i === SUPER_BALL ? 'Super Ball' : themesOf(quiz)[i] || `Question ${i + 1}`);

type Way = 'hand' | 'ai' | 'paste';
const WAYS: readonly (readonly [Way, string])[] = [
  ['hand', 'Write it myself'],
  ['ai', 'Ask an AI'],
  ['paste', 'Paste what I have'],
];

/** The box for a quiz from elsewhere, pasted or opened as a file. `take` says whether it could be read. */
/** `example`: shown beside the box, for someone who has never done this, and a press puts it in. */
function Bring({ label, button = 'Fill in the quiz', example, take }: { label: string; button?: string; example?: string; take: (text: string) => boolean }) {
  const [text, setText] = useState('');
  const [bad, setBad] = useState(false);
  const opener = useRef<HTMLInputElement>(null);
  const read = (t: string) => {
    const ok = take(t);
    setBad(!ok);
    setText(ok ? '' : t);
  };
  return (
    <div class={`bring ${example ? 'with-eg' : ''}`}>
      {example ? (
        <div class="eg-paste">
          <h3>Like this</h3>
          <pre>{example}</pre>
          <button type="button" class="link" onClick={() => setText(example)}>
            Try it with this example
          </button>
        </div>
      ) : null}
      <label>
        {label}
        <textarea rows={example ? 13 : 5} value={text} onInput={(e) => setText(e.currentTarget.value)} />
      </label>
      <div class="row">
        <button type="button" class="main" disabled={!text.trim()} onClick={() => read(text)}>
          {button}
        </button>
        <button type="button" onClick={() => opener.current?.click()}>
          Open a file
        </button>
        <input
          ref={opener}
          type="file"
          accept=".json,.txt,.md,.csv,application/json,text/*"
          aria-label="A quiz file"
          hidden
          onChange={async (e) => {
            const picked = e.currentTarget;
            const file = picked.files?.[0];
            if (file) read(await file.text());
            picked.value = '';
          }}
        />
        {bad ? <p role="alert">No questions found in that. Put each question on a line of its own, with its answers numbered under it.</p> : null}
      </div>
    </div>
  );
}

/** Asking an AI for one question: its category and topic, the brief to copy, and the box for the reply. */
function AskAi({ q, used, spare, name, set, take }: { q: FormQuestion; used: readonly string[]; spare: boolean; name: string; set: (q: FormQuestion) => void; take: (text: string) => boolean }) {
  const [topic, setTopic] = useState('');
  const [said, setSaid] = useState('');
  const brief = briefFor(topic, q.category);
  return (
    <div class="ask-ai">
      <h2>{name}</h2>
      <ol class="steps">
        <li>
          <div class="two">
            <CategoryPick q={q} spare={spare} used={used} set={set} />
            <label>
              Topic
              <input type="text" maxLength={200} placeholder="Highest rated TV shows" value={topic} onInput={(e) => setTopic(e.currentTarget.value)} />
            </label>
          </div>
        </li>
        <li>
          <p>Copy the brief and give it to any AI. It explains the game and how to reply.</p>
          <div class="row">
            <button type="button" class="main" onClick={() => navigator.clipboard.writeText(brief).then(() => setSaid('Copied. Paste it to your AI.'), () => setSaid('Copying was refused: download it instead.'))}>
              Copy the brief
            </button>
            <button type="button" onClick={() => saveFile(new Blob([brief], { type: 'text/plain' }), 'qui7-brief.txt')}>
              Download it
            </button>
            <p role="status">{said}</p>
          </div>
        </li>
        <li>
          <Bring label="Paste its reply here" button="Use this question" take={take} />
        </li>
      </ol>
    </div>
  );
}

/** The question as the room will read it, and what each row pays. */
function Card({ q }: { q: FormQuestion }) {
  return (
    <figure class={`card ${untouched(q) ? 'eg' : ''}`} aria-label="How the room will see it">
      <p class="ask">
        <b>Pick the XI</b> {q.text || 'Countries, ranked by population (most → least)'}
      </p>
      <p class="small">{q.subtitle || 'UN estimates for 2026. Territories don’t count.'}</p>
      <ol>
        {q.answers.map((a, i) => (
          <li key={i} class={rowClass(i)}>
            <span class="n">{i + 1}</span>
            <span>{a.answer}</span>
            <span class="fig">{a.figure}</span>
            <span class="run">{runsText(RUNS[i]!)}</span>
          </li>
        ))}
      </ol>
    </figure>
  );
}

/** Answers as lines of text; its own words are kept while it is being typed in. */
function Lines({ rows, set }: { rows: FormQuestion['near']; set: (rows: FormQuestion['near']) => void }) {
  const write = (all: FormQuestion['near']) => all.map((a) => (a.figure ? `${a.answer} - ${a.figure}` : a.answer)).join('\n');
  const read = (text: string) => text.split('\n').map(readLine).filter((a) => a.answer).slice(0, 20);
  const [text, setText] = useState(write(rows));
  useEffect(() => {
    if (JSON.stringify(read(text)) !== JSON.stringify(rows)) setText(write(rows));
  }, [rows]);
  return (
    <textarea
      rows={3}
      value={text}
      onInput={(e) => {
        setText(e.currentTarget.value);
        set(read(e.currentTarget.value));
      }}
    />
  );
}

/** A question's category: the host's seven to choose from, those used already last, or one of their own. */
function CategoryPick({ q, spare, used, set }: { q: FormQuestion; spare: boolean; used: readonly string[]; set: (q: FormQuestion) => void }) {
  const [own, setOwn] = useState(q.category !== '' && !(CATEGORIES as readonly string[]).includes(q.category));
  return (
    <div class="pick">
      <label>
        Category
        <select
          value={own ? OTHER : q.category}
          onChange={(e) => {
            const v = e.currentTarget.value;
            setOwn(v === OTHER);
            set({ ...q, category: v === OTHER ? '' : v });
          }}
        >
          <option value="">{spare ? 'Any' : 'Choose one'}</option>
          {CATEGORIES.filter((c) => !used.includes(c)).map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
          <option value={OTHER}>Something else…</option>
          {used.length ? (
            <optgroup label="Used already">
              {CATEGORIES.filter((c) => used.includes(c)).map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </optgroup>
          ) : null}
        </select>
      </label>
      {own ? (
        <input type="text" aria-label="Your own category" placeholder="Your own category" maxLength={LIMITS.category} value={q.category} onInput={(e) => set({ ...q, category: e.currentTarget.value })} />
      ) : null}
    </div>
  );
}

/** One question's boxes. */
function Form({ q, spare, used, set, replace }: { q: FormQuestion; spare: boolean; /** Categories other questions have: still there to pick, but last. */ used: readonly string[]; set: (q: FormQuestion) => void; replace: (q: FormQuestion) => void }) {
  const list = useRef<HTMLOListElement>(null);
  const answer = (i: number, part: 'answer' | 'figure', value: string) => set({ ...q, answers: q.answers.map((a, n) => (n === i ? { ...a, [part]: value } : a)) });
  return (
    <div class="form">
      <CategoryPick q={q} spare={spare} used={used} set={set} />
      <label>
        Question
        <small>Pick something your friends can mostly name, with 7 clearly ahead of 8.</small>
        <textarea rows={2} aria-label="Question" maxLength={LIMITS.text} placeholder="Countries, ranked by population (most → least)" value={q.text} onInput={(e) => set({ ...q, text: e.currentTarget.value.replace(/\n/g, ' ') })} />
      </label>
      <label>
        Subtitle
        <textarea rows={2} maxLength={LIMITS.subtitle} placeholder="What counts, in a line" value={q.subtitle} onInput={(e) => set({ ...q, subtitle: e.currentTarget.value.replace(/\n/g, ' ') })} />
      </label>
      <div class="answers">
        <div class="cols">
          <span>11 answers, number 1 first</span>
          <button type="button" class="link" disabled={q.answers.every((a) => !a.answer)} onClick={() => replace(turnOver(q))}>
            Turn the list over
          </button>
          <span>Figure, if any</span>
        </div>
        <ol ref={list}>
          {q.answers.map((a, i) => (
            <li key={i} class={rowClass(i)}>
              <span class="n">{i + 1}</span>
              <input
                type="text"
                class="a"
                aria-label={`Answer ${i + 1}`}
                maxLength={LIMITS.answer}
                value={a.answer}
                placeholder={i === 0 ? 'Type it, or paste the whole list here' : ''}
                onInput={(e) => answer(i, 'answer', e.currentTarget.value)}
                onPaste={(e) => {
                  const filled = fillFrom(q, i, e.clipboardData?.getData('text/plain') ?? '');
                  if (!filled) return;
                  e.preventDefault();
                  replace(filled);
                }}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  e.preventDefault();
                  list.current?.querySelectorAll<HTMLInputElement>('input.a')[i + 1]?.focus();
                }}
              />
              <input type="text" class="f" aria-label={`Figure for answer ${i + 1}`} maxLength={LIMITS.figure} value={a.figure} onInput={(e) => answer(i, 'figure', e.currentTarget.value)} />
              <span class="move">
                <button type="button" aria-label={`Move answer ${i + 1} up`} disabled={i === 0} onClick={() => set(moveAnswer(q, i, -1))}>
                  ↑
                </button>
                <button type="button" aria-label={`Move answer ${i + 1} down`} disabled={i === q.answers.length - 1} onClick={() => set(moveAnswer(q, i, 1))}>
                  ↓
                </button>
              </span>
            </li>
          ))}
        </ol>
      </div>
      <details open={q.near.length > 0 || q.source !== ''}>
        <summary>Extras, if you have them</summary>
        <label>
          Just missed: 12th, 13th and so on, one on each line
          <Lines rows={q.near} set={(near) => set({ ...q, near })} />
        </label>
        <label>
          Where the list is from
          <input type="text" placeholder="Worldometer, or a link" value={q.source} onInput={(e) => set({ ...q, source: e.currentTarget.value })} />
        </label>
      </details>
    </div>
  );
}

function WritePage() {
  const [quiz, setQuiz] = useState(kept);
  const [at, setAt] = useState(0);
  const [test, setTest] = useState('1');
  const [date, setDate] = useState(today);
  /** The file's name as typed; null leaves it to the number and the night. */
  const [typed, setTyped] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const [sure, setSure] = useState(false);
  /** The quiz as it was before another came in, for Undo; and what came of it. */
  const [before, setBefore] = useState<FormQuestion[] | null>(null);
  const [came, setCame] = useState('');
  /** Goes up when a quiz comes in, so the open question's boxes start afresh. */
  const [round, setRound] = useState(0);
  const [way, setWay] = useState<Way>('hand');
  /** Where the boxes came from: an AI's lists want checking. */
  const [fromAi, setFromAi] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [stored, setStored] = useState(true);
  const opener = useRef<HTMLInputElement>(null);
  useEffect(() => setStored(keep(quiz)), [quiz]);
  useEffect(() => {
    if (!sure) return;
    const t = setTimeout(() => setSure(false), ARM_MS);
    return () => clearTimeout(t);
  }, [sure]);

  const q = quiz[at]!;
  const set = (to: FormQuestion) => {
    setQuiz(quiz.map((x, i) => (i === at ? to : x)));
    setSaid('');
  };
  /** Puts something in the open question's place, with Undo. */
  const replace = (to: FormQuestion, what = 'The answers are in.') => {
    setBefore(quiz);
    set(to);
    setFromAi(false);
    setCame(what);
  };
  /** A quiz from elsewhere: all seven questions take its place, fewer join it (`addReply`), and a lone list is the open question's answers. False when nothing in it could be read. */
  const bringIn = (text: string): boolean => {
    const reply = readReply(text);
    const alone = reply ? null : fillFrom(q, 0, text);
    if (!reply && !alone) return false;
    setRound((n) => n + 1);
    if (way === 'paste') setWay('hand');
    if (alone) {
      replace(alone, `${nameOf(at)} has its answers.`);
      return true;
    }
    const { quiz: now, first, left } = addReply(quiz, reply!, at);
    const came = now.filter((x, i) => x !== quiz[i] && !untouched(x));
    const full = came.filter((x) => missing(x, x === now[SUPER_BALL]).length === 0).length;
    setBefore(quiz);
    setQuiz(now);
    setAt(first);
    setSaid('');
    setFromAi(way === 'ai' && came.length > 0);
    setCame(
      [
        came.length ? `${came.length} question${came.length === 1 ? '' : 's'} came in, ${full} with everything.` : '',
        left ? `No room for ${left}: the quiz has its ${OVERS}. Start again, or clear one first.` : '',
      ]
        .filter(Boolean)
        .join(' '),
    );
    return true;
  };
  const nameOf = (i: number) => nameIn(quiz, i);
  const used = quiz.filter((x) => x !== q && !untouched(x)).map((x) => x.category);
  const needs = quiz.map((x, i) => missing(x, i === SUPER_BALL));
  /** What looks wrong in the ones that have everything. */
  const looks = quiz.map((x, i) => (needs[i]!.length ? [] : worthALook(x)));
  const toCheck = looks.filter((l) => l.length).length;
  const ready = needs.slice(0, OVERS).filter((n) => n.length === 0).length;
  /** The next one to write: an empty question, then the Super Ball; null when all eight are begun. */
  const empty = quiz.findIndex((x, i) => i !== at && untouched(x));
  const nextUp = empty < 0 ? null : empty;
  const open = (i: number) => {
    setAt(i);
    setCame('');
    setBefore(null);
    setFromAi(false);
    scrollTo(0, 0);
  };
  /** Another way to start. An AI is asked for a question that isn't written yet. */
  const choose = (id: Way) => {
    setWay(id);
    if (id === 'ai' && !untouched(q) && nextUp !== null) open(nextUp);
  };
  const spareStarted = !untouched(quiz[SUPER_BALL]!) && needs[SUPER_BALL]!.length > 0;
  const number = Number(test);
  const can = ready === OVERS && Number.isInteger(number) && number >= 1 && /^\d{4}-\d{2}-\d{2}$/.test(date);
  const name = (typed !== null && fileNameOf(typed)) || `test-${test || 1}-${date}`;

  const download = () => {
    const made = toSet(quiz, { test: number, date, asOf: today().slice(0, 7) });
    // The same schema as the server's upload, so nothing it would refuse is ever handed out.
    const verdict = QuestionSetSchema.safeParse(made);
    if (!verdict.success) return setSaid(`QUI7 would refuse it: ${describeIssues(verdict.error.issues)[0]}`);
    saveFile(new Blob([`${JSON.stringify(made, null, 2)}\n`], { type: 'application/json' }), `${name}.json`);
    setSaid(`Saved ${name}.json to your downloads. Send that file to whoever is running the quiz. If that is you, upload it in admin.`);
  };
  const again = () => {
    if (sure) {
      setQuiz(blankQuiz());
      setAt(0);
      setSaid('');
      setCame('');
      setBefore(null);
      setFromAi(false);
      setRound((n) => n + 1);
    }
    setSure(!sure);
  };

  return (
    <div class="write">
      <header class="head">
        <a href="/" aria-label="QUI7, the front page">
          QUI<i>7</i>
        </a>
        <a class="how" href="/rules/">
          How to play
        </a>
      </header>
      <main>
        <div class="lead">
          <h1>Write a quiz</h1>
          <p>Seven questions, 11 ranked answers each. The trick is the line under 7: that answer pays most, and the next one costs.</p>
          <div class="draft" role="group" aria-label="Your draft">
            <span>{!stored ? 'This browser keeps no drafts: save a copy before you leave.' : quiz.every(untouched) ? 'Your draft saves in this browser as you type.' : 'Draft saved in this browser.'}</span>
            <button type="button" class="link" disabled={quiz.every(untouched)} onClick={() => saveFile(new Blob([draftFile(quiz)], { type: 'application/json' }), 'qui7-draft.json')}>
              Save a copy
            </button>
            <button type="button" class="link" onClick={() => opener.current?.click()}>
              Open a copy
            </button>
            <input
              ref={opener}
              type="file"
              accept=".json,application/json"
              aria-label="A saved draft"
              hidden
              onChange={async (e) => {
                const picked = e.currentTarget;
                const file = picked.files?.[0];
                if (file && !bringIn(await file.text())) setCame('That file has no quiz in it.');
                picked.value = '';
              }}
            />
            <button type="button" class="link" disabled={quiz.every(untouched)} onClick={again}>
              {sure ? 'Press again to clear it all' : 'Start again'}
            </button>
          </div>
        </div>
        <section class="ways" aria-label="How to start">
          <div class="row" role="group" aria-label="Ways to start">
            {WAYS.map(([id, name]) => (
              <button type="button" key={id} aria-pressed={way === id} onClick={() => choose(id)}>
                {name}
              </button>
            ))}
          </div>
          {way === 'ai' ? <p class="dim">One question at a time: ask for it, check it, lock it in. Then we go again.</p> : null}
          {way === 'paste' ? <p class="dim">The question, a line on what counts, then 11 answers with number 1 first. One question or several. Tables, bare lists and a saved quiz file work too.</p> : null}
          {way === 'paste' ? <Bring label="Paste yours here" example={EXAMPLE} take={bringIn} /> : null}
          {came ? (
            <p class="came" role="status">
              {came}{' '}
              {before ? (
                <button
                  type="button"
                  class="link"
                  onClick={() => {
                    setQuiz(before);
                    setBefore(null);
                    setFromAi(false);
                    setRound((n) => n + 1);
                    setCame('Back to how it was.');
                  }}
                >
                  Undo
                </button>
              ) : null}
              {fromAi ? <strong>AIs get lists wrong, above all the order. Check each against its source, answers 6 to 9 first: that is where the runs are.</strong> : null}
            </p>
          ) : null}
        </section>
        <div class="desk">
          <nav aria-label="Questions">
            <p class="count">
              {ready} of {OVERS} ready
            </p>
            {quiz.map((x, i) => {
              // Only what has been begun, and the one that is open: the rest come as they are written.
              if (i !== at && untouched(x)) return null;
              const state = i === at ? '' : needs[i]!.length ? 'Started' : looks[i]!.length ? 'Check' : 'Locked';
              return (
                <button type="button" key={i} aria-current={i === at ? 'true' : undefined} onClick={() => setAt(i)}>
                  <span>{nameOf(i)}</span>
                  <small class={state === 'Locked' ? 'ok' : state === 'Check' ? 'look' : ''}>{state}</small>
                </button>
              );
            })}
            {nextUp !== null && !untouched(q) ? (
              <button type="button" class="add" onClick={() => open(nextUp)}>
                {nextUp === SUPER_BALL ? '+ Super Ball, if you like' : '+ Another question'}
              </button>
            ) : null}
          </nav>
          <section aria-label={nameOf(at)}>
            {at === SUPER_BALL ? <p class="dim">A spare question, only for a tie. Leave it out if you like.</p> : null}
            {way === 'ai' && untouched(q) ? (
              <AskAi key={`${at}-${round}`} q={q} used={used} spare={at === SUPER_BALL} name={at === SUPER_BALL ? 'The Super Ball' : `Question ${ready + 1} of ${OVERS}`} set={set} take={bringIn} />
            ) : (
              <>
                <Form key={`${at}-${round}`} q={q} spare={at === SUPER_BALL} used={used} set={set} replace={(to) => replace(to, to.answers[0]!.answer === q.answers.at(-1)!.answer ? 'Turned over.' : undefined)} />
                {looks[at]!.length ? (
                  <ul class="looks" aria-label="Worth a look">
                    {looks[at]!.map((l) => (
                      <li key={l}>{l}</li>
                    ))}
                  </ul>
                ) : null}
                <div class="row">
                  <p role="status">{needs[at]!.length ? `Still needs ${needs[at]!.join(', ')}.` : 'This one is filled in.'}</p>
                  <button type="button" disabled={untouched(q)} onClick={() => setPreviewing(true)}>
                    Preview
                  </button>
                  <button
                    type="button"
                    class="main"
                    disabled={needs[at]!.length > 0}
                    onClick={() => {
                      if (nextUp !== null && nextUp !== SUPER_BALL) return open(nextUp);
                      // All seven: on to the file.
                      document.querySelector('.file')?.scrollIntoView({ block: 'center' });
                    }}
                  >
                    Lock it in
                  </button>
                </div>
              </>
            )}
          </section>
          <aside>
            <Card q={q} />
          </aside>
        </div>
        <section class="file" aria-label="Download">
          <button type="button" class="main" disabled={!can} onClick={download}>
            Download the quiz
          </button>
          <p role="status">
            {said || [ready < OVERS ? `${ready} of ${OVERS} ready.` : 'All seven are ready.', toCheck ? `${toCheck} worth a look.` : '', ready === OVERS && spareStarted ? 'The Super Ball isn’t finished, so it is left out.' : ''].filter(Boolean).join(' ')}
          </p>
          <details>
            <summary>Its name, number and night</summary>
            <div class="fields">
              <label>
                Test number
                <input type="number" min="1" value={test} onInput={(e) => setTest(e.currentTarget.value)} />
              </label>
              <label>
                Night
                <input type="date" value={date} onInput={(e) => setDate(e.currentTarget.value)} />
              </label>
              <label class="grow">
                File name
                <input type="text" maxLength={48} placeholder={name} value={typed ?? ''} onInput={(e) => setTyped(e.currentTarget.value || null)} />
              </label>
            </div>
          </details>
        </section>
        <p class="dim foot">Nothing you write leaves this browser. A copy is for another device, or a friend to check.</p>
      </main>
      {previewing ? <Preview theme={nameOf(at)} question={questionOf(q, today().slice(0, 7))} close={() => setPreviewing(false)} /> : null}
    </div>
  );
}

render(<WritePage />, document.getElementById('app')!);
