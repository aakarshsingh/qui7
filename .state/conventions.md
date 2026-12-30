# Conventions

- **Tone:** Be extremely concise. Lead with answers, not reasoning.
  Full natural sentences, no AI-style framing. Work in small chunks:
  the architect reviews one piece at a time.

## Project Topography

- Standalone repo for the QUI7 FOR A REASON quiz driver: a local
  server plus two browser pages, **admin** (host only) and **game**
  (screen-shared on Zoom). Remote: `github.com/aakarshsingh/qui7`.
- v1 built 2026-12-03 to 2026-12-10 (requirements v2.11, archived in
  `.state/archive/2026-12-10-qui7-v1/`) and squash-merged to `main` as PR #1.
  Later versions followed: v2 (#9), v2.1 (#10), v3 (#11), v3.1 (#12),
  v3.2 (#13), then the Test 4 feedback (#15).
- `data/` holds everything private: question sets with answers, the
  roster, saved game state and backups. It is gitignored except
  `data/sample/`, which holds plainly marked test data only.
- Questions are researched and framed in the sibling workspace
  `C:\CODE\quiz-creator\quizzes\qui7\` (its `PLAN.md` tracks step 3)
  and arrive here as question-set JSON in `data/tests/`, validated
  with `npm run validate`. This repo never holds research notes.
  The rulebook there (`01-format.md` §0) is the source of game rules.
- The corpus picker lives there too (`corpus/selector-v3.html`, built by
  `build_selector_v3.py`). The build runs `scripts/check-corpus.ts` here and
  bundles this repo's `src/shared/` code into the page, so rebuild it after
  changing `quizForm.ts`, `preview.ts` or `schema.ts`. The page sends sets
  to a keyed server (below, Phase 12).

## Naming Conventions

- Use the game's cricket vocabulary in code, data and UI copy, so
  screens, tests and data agree:
  - **Test** = one night (not "edition"); **series** = optional set
    of Tests.
  - **over** = one question (Over 3 of 7); **Tea** = the break after
    over 4; **Powerplay** = the doubled over, picked blind by the leaders at Tea.
  - **the XI** = ranks 1–11; **the tail** = ranks 8–11; **Wides** =
    answers not on the list; **runs** = score; **Thala** = a rank-7
    hit; **strategic timeout** = the 77 s clock (Play / Bad light).
  - **Timed out** = no answer (silence or dropped off), −2; **Bad light** =
    the host's pause (the clock, or the covers); **Third umpire** = the undo
    cover; **Rain stops play** = a lost server; **Playing conditions** = the rules
    card; **setting the order of play** = the flap board at the start
    (never "the draw": in a Test that's a result); results read "TEAM
    win by N runs"; level after the Super Ball = a **Tied Test**.
  - **unit** = one team or solo player in a Test (1 to 5).
- Team and solo names are up to 16 characters, shown in capitals; the game
  cuts a long one with an ellipsis. A solo player's entry takes their name.
  (Architect, 2026-12-04; it was exactly 7 letters.)

## Patterns & Idioms

- The server is the single source of truth. Pages send commands and
  draw what the server says. Every command carries the state number
  it was pressed from; stale or double presses are ignored.
- Admin-only data (answer key, unrevealed ranks, aliases, the themes
  behind locked overs) never reaches the game feed. A test guards it.
- Scoring and game-state rules are pure functions with unit tests,
  written before any UI.
- State is saved after every event, so a reload resumes the same
  scene.
- Mockups are inspiration, not a pixel spec; motion aims at cricket and the
  old manual scoreboard, tuned from testing.
- Propose structural choices as a short trade-off table and wait for
  approval. No scope additions without asking.
- Host decisions in the requirements and the rulebook override
  defaults; when they conflict, ask.

## Tooling & Commands

- Runtime: Node 24.16, npm 12.2, git 2.54, Chrome on Windows 11.
- Language: TypeScript, strict mode. Tests from the first phase.
- Stack (approved 2026-12-03): Preact + @preact/signals, Vite, Node
  `http` + `ws` + `sirv` bound to 127.0.0.1, lowdb for the roster,
  series and history, zod schemas, @fontsource fonts.
- Tests: Vitest (unit + integration), Playwright on the installed
  Chrome (end to end). Full check: `npm run check`.
- Architecture: `.state/architecture_decisions.md` (event log + pure
  reducer; adminView full, gameView redacted).
- Fully offline once installed: no CDNs or network calls; fonts
  (Francois One, Archivo Narrow for + − ×, Literata) bundled.

## Field Notes

- Never commit question sets, answers, the roster or saved games; the
  repo has a public remote. Check `git check-ignore` when adding a
  new data path.
- Look (15): the game is a manual scoreboard (`.state/design/phase-15-scoreboard.md`; parts in `Tins`, `Shutter`,
  `tokens.css`); admin is its scorer's side in Lord's green. Filled yellow is runs won, white is live now, salmon a
  minus; in admin a box is something to press, a list is ruled. No MCC name, crest or logo, no real person's likeness.
- Phase 1: import local modules without the `.ts` extension (tsconfig
  forbids it; tsx, Vitest and Vite resolve extensionless). npm 12 skips
  esbuild's install script; tsx works regardless. Validator messages
  name the over and field but never print an answer.
- Rules (14A, T5): seven slides, premise first, in `src/ui/RulesSlides.tsx`, one source for
  `/rules` and Playing conditions (`state.slide`, `nextSlide`; titles in `RULE_SLIDES`). No
  answers; keep them in step with any rule change. Their parent is the size container.
- Phase 3: an over's stage (question, answers, card) is derived from
  state, never stored or set by a command. Every host action goes
  command → `decide` (checks seq, scene, turn, rules) → one event →
  `reduce`; undo is replaying the log minus its last event (`state.last` names
  it; admin gets `undoLabel`, never the event). Use `tallies(state, { shownOnly:
  true })` for anything the game shows.
- Phase 4 (13D): the busy window is `busyMs` in `src/server/session.ts`, built
  from `src/shared/motion.ts`; a press inside it is held (one) and run at its
  end (`tick`), so a new animation needs an entry in both. Pages never send a question set: `loadSet` carries
  a listed id and the server reads the file.
- Phase 5: `useMorph` (`src/ui/morph.ts`) needs styles in place before
  the first render and boxes that hug their text (no `right:` on a
  left-aligned piece). Size each piece's type on the piece itself, since
  it scales by its own font-size. Mark pieces whose line breaks change
  `data-morph-fade`. Game screens are drawn at their design size and
  scaled to the window. Look at a morph frame by frame by pausing
  `document.getAnimations()`, not by eye.
- Phase 6: the game page's layout CSS lives in `src/game/index.html`'s
  head (styles before the first render), on a 1280×720 screen. `styles/*.css` sit in `@layer base`: any head rule beats them, however specific. The first view
  after a socket (re)connect is drawn still; only later views animate. Under
  `npm run dev` the page talks to port 7777, whose server must list Vite's
  origins in `extraOrigins` (`npm run demo:over` does; `serve` doesn't).
- E2E pattern: build pages into a temp dir with Vite's `build()`, start the
  server on port 0 with a temp data dir, and press admin commands through
  `server.session.command`; the 77 s runs in real time. For late scenes, write
  the log first with a `Session` whose `now` jumps a minute per press.
- Phase 7 (13C, 14B): the game page puts the Third umpire up itself for an undo (`seq`
  going back), bar a rules slide or review step, and redraws still under it; it holds Tea
  and the Super Ball a moment (`main.tsx`). The server reveals a batch at once; the page turns
  rows one by one (`flipTimes`) and derives shown totals. A review (`state.review`) sits on
  top of the board, Tea or the result; the scene doesn't change, and the `Over` card draws it.
- Phase 8: the roster is a line per team plus one row to add or edit (team
  name, players as "Asha, Bilal"; no team name for a solo player). `saveEntry`
  takes names; players exist only through their teams. The roster and history live in `data/store/qui7.json` (lowdb 7
  `LowSync`, written by `replaceFile` in `server/files`, which retries a rename Windows refuses; not lowdb 8, which needs Node 26, and not
  `JSONFileSyncPreset`, which goes in-memory under `NODE_ENV=test`). They stay
  outside the event log: roster edits are their own socket message, so Undo
  never touches them; in setup a picked team's edit also writes a `unitsPicked` event, so the Test follows. History keeps player names, so past results outlive
  the roster. Check pages against the real server with `npm run serve:dev`
  plus `npm run dev`.
- Admin connects only after the share check and drops the socket and view
  on Lock admin. Next waits for the server's answer before it can be pressed
  again (one command per double click); Enter presses Next unless typing.
- Phase 9 (13F): admin presses through `press`; buttons whose command isn't in
  `view.allowed` are disabled. The entry locks the pick's spelling (typed words for
  a Wide); a pick folds the list, one letter picks nothing, and words that start no answer stay as said, a Wide (`completes` in `match.ts`; Test 4: Bat was taken for Cat); a key row drags as
  `application/x-qui7-rank`. Turn times live only in the log: `Session.turnSince()`.
- Phase 10: the server has three modes from `src/server/config.ts`: `local`
  (default, 127.0.0.1, no key), `lan` (`npm run serve:lan`, 0.0.0.0, a new key
  each start, printed as `…/admin/#key=…` with a QR code) and `hosted`
  (`QUI7_MODE=hosted`; `PORT`, `QUI7_DATA_DIR`, `QUI7_ADMIN_KEY` of 16+ characters
  or no start). With a key, an admin socket without it closes 4401 and gets
  nothing. The page's own host counts as an allowed origin only when a key is
  set, so keyless local mode still refuses a rebound hostname. `src/client/*`
  imports only types from `src/server/*` (a value import pulls Node into the
  bundle). View messages carry `now`; pages count from `serverNow()`.
  A pairing link opened in a tab already on `/admin/` only changes the fragment:
  no reload, just `hashchange`, which admin handles (take the key, reconnect).
- Phase 11: phone admin is one `@media (max-width: 640px)` block at the end of
  `src/styles/admin-layout.css`; wider screens must stay pixel-identical. The control
  bar's `.tools` and `.drive` groups are `display: contents` there and only
  split on a phone (Next, Undo and Bad light pinned at the bottom). On a mobile
  viewport an over-wide element widens the layout and zooms the page out, so
  `innerWidth` grows with it: check widths against the device's 390 px, not
  `innerWidth`. A key-row click or tap fills the entry; while one is open (`.play.entering`,
  14D) the key is two columns. Timeouts count with `serverNow()`, never `Date.now()`.
- Phase 12: question sets reach a hosted server through `POST /api/sets`
  (JSON `{ name, set }`, key in `x-qui7-admin-key`, up to 1 MB). It checks the
  method, then origin, key, content type, size, JSON and schema, and saves
  through `saveSet` to the data folder's `tests/`. A page opened as a file
  (origin `null`, the corpus picker) may upload only to a keyed server, with the
  key; it gets CORS headers, nothing else does. `tsx` is a runtime
  dependency (Railway starts `node --import tsx src/server/index.ts`, not npm,
  so a redeploy's SIGTERM exits 0 and is not reported as a crash). Edit
  TypeScript with backslashes (regex, `\n`) through the Edit tool, not Python
  heredocs, which mangle the escapes.
- Phase 12B: Railway is code in `.railway/railway.ts` (`railway/iac`; `railway.json` is
  not read): volume `qui7-volume` (5000 MB) at `/data`, key `preserve()`d, `checkSuites: true`
  so Railway waits for CI (`npm ci` + `npm run check`). The agent never runs `railway config
  apply`; the architect runs `plan`/`apply` from PowerShell (Git Bash's `$_` breaks the SDK's
  CLI check), from the environment's own branch: `branch: 'main'` is stored as unset, and
  unset builds `main`. Don't declare Railway defaults (they plan as a change forever).
  `tsconfig.json` names `.railway/*.ts`, since TypeScript skips dot-folders.
- This repo uses SHA-256 commit IDs: `actions/checkout` handles them from v6.0.3, Renovate from
  2026-12-10. Expect tools that assume SHA-1 to fail.
- Dependencies: Renovate (`renovate.json`) opens PRs on Tuesdays and never merges, since a merge to
  `main` redeploys. CI and CodeQL run on pull requests and on `main`, not on other branch pushes.
- Phase 13: e2e redaction scans compare the game page's text with the
  answers not yet turned or called, minus answers that also occur in the
  set's public text, which can't be told apart. Player names are allowed only
  in the series table on the final. Pick test player names that aren't in
  the sample. A real-time night takes about 3 minutes; the three nights run
  in parallel.
- Phase 13B: `client/socket` keeps links alive: a 3 s connect timeout, `ping`/`pong`
  every 5 s, a link quiet for 12 s is remade, and showing the page probes it. The
  game puts Rain stops play up after 2 s without the server. `show`/`show:lan` run
  `scripts/run.ts` (3 restarts in 5 min, LAN key kept). Count game `view` frames only.
- Sound (16F1, 16F8, 16F9): admin's `setSound` is the one switch, kept in the store, outside
  the log; the game follows the view's `sound` and wakes Chrome's audio on a click or key.
  A sound as long as an animation returns a stop: cut it on unmount and under covers. The
  Only the show window gets `sound` (`src/server/windows.ts`: the first page id to connect, kept in the store;
  admin can choose another), so game views differ per socket. `played` and `testSound` messages sit outside the log.
  The murmur plays only while the 77 runs (`src/game/soundscape.ts`; architect, 2026-12-15: two crowds at once clashed) and cuts
  when it ends; DRS is the page's own sting (`review`, `DRS_S` for the e2e fake). The 77's last ticks follow the server's
  clock; moments play where they are drawn. The crowd is CC0 files in `src/public/sounds/`, never hotlinked: add a source
  to `CREDITS.md` with any new one. The e2e fake keeps them, taps, flips and ticks in `extras`, apart from `sounds`.
  A sound that can't start within `LATE_MS` is dropped; sounds never depend on reduced motion. The
  e2e fake audio runs only after a trusted click or key (Playwright's evaluate counts as a
  gesture) and tells sounds apart by burst length (`CLANK_S`, `KNOCK_S`).
- One answer, one team (16F7, T22): `decide` refuses a held row, and the schema a name
  on two rows. Fixtures: swap ranks 1 and 2 across overs, use 8/9 or 10/11, or Wides in
  their own words. "Still to play" is alphabetical: any order tied to the overs leaks them.
- Sockets: every `ws` needs an `error` listener, or one bad frame from any page ends the
  process. The same goes for a request: read its address with `addressOf`, which never throws, and give a raw socket a listener before refusing it. The next Test (16F10) renames the log into `data/backups/`; carried events are
  marked `carried`, and Undo stops above them. Static files for every page: `src/public/`.
- Uploads go through `Session.saveSet` (v2.1): the file replaced is copied to `data/backups/sets/` first, and a changed copy of the loaded set
  is loaded again while setting up (`loaded: 'again'` in the answer), never once the order is set (`'old'`). The schema folds names with
  `match.ts`'s `fold`, so a set can't hold two rows the answer box reads as one.
- The quiz page (v3): `/write/` (`src/write`) is a form (`src/shared/quizForm.ts`) checked with the server's own schema. It sends nothing
  and holds no real question. Its sets carry `simple: true`, which excuses near misses and source links only; `QuestionSchema` (the corpus check) stays strict.
  A change to a question's required fields needs `toSet` changed with it.
- Guest host (v3): `src/server/guest.ts`. One pass at a time, kept in the store as a hash. A guest's socket is still role `admin`, so every new admin
  message is refused to them until it is added to `ALLOWED`, and anything new in `adminView` or `StoreView` must be safe for them: `tests/integration/guest.test.ts`
  marks the host's data HOSTONLY and looks for it. Whose a set or team is shows in its name (`guest-<pass>-…`, `g-<pass>-…`). Who hosted a Test is in the
  store's `hosts`, beside the strict history. The host's admin is covered (`covered` in `src/admin/main.tsx`) while a guest has the quiz.
- Guest Admin: `/guest/` is `src/admin/main.tsx` again, with its own key slot (`src/client/adminKey.ts`: always use it, never `localStorage` for a key) and
  the shared `src/styles/admin-layout.css`. `rightPage` sends a guest's key on `/admin/` there and refuses the host's key on it. `relinkGuest` gives the same
  pass a new hash, so a socket is checked against the hash as well as the id; `guest.link` in the view marks which link is live.
- A closed over put right (v3): `correctCall`, on review only and never after Close of play; `resettled` in the reducer holds the host's rulings (a Powerplay already
  picked stands; a Super Ball counts only while the Test is level). Anything that reads a log's events by hand (`archive.ts`) must know `callCorrected`.
- `/game/#preview` draws a `GameView` its parent page posts and never connects: keep it free of anything from the server. quiz-creator's picker uses it too, with
  `previewView`, `quizForm` and the schema bundled from here: don't rename them.
- Admin extras (v3): Discard at the result asks instead of arming (`finished` in `DiscardTest`). `QUESTION_FITS` and `SMALL_PRINT_FITS` in `vocab.ts` are the lengths
  the screens were checked with, for admin's editor and /write alike. `package.json` overrides `node-html-parser` (a build tool's dependency) for security fixes: drop it once
  `@preact/preset-vite` brings 9.0.23 or later itself.
- The log (v2.1): a last line cut short by a crash is dropped on opening and the file put right before the next event; opening never writes.
- Deleting a set (fast path, 2026-12-12): admin's `removeSet` socket message, setup only, never the
  loaded set; `SetLibrary` deletes only from its `uploadDir` (sets listed `removable`) and moves the
  file to `data/backups/sets/`. Delete, then Confirm delete, on a `.set` row (not `.team`: tests count those).
- Theme names are free text, the keys of a set's `questions` (freeform quizzes, 2026-12-20). `THEME_FITS` (20) is what stands at full size; admin and /write
  stop there, and the boards set an older file's longer name smaller. Never assume the host's seven: they are suggestions only.
- Repeated families (2026-12-12): one family per Test stays the rule; `allowRepeats: true` in the set file is the
  host's override, and it lives there because a set is checked again whenever it is read, edited or loaded.
  `POST /api/sets` answers 409 `{ ok: false, repeat: true, problems }` when `onlyRepeats` holds; admin asks, then
  sends the set again with the field. quiz-creator's Test picker sends the field itself: never rename it.
- Reveal (first-game feedback, 2026-12-12): rows turn `ROW_INTERVAL_MS` apart and a called one waits `MARK_PAUSE_MS`
  more; the Super Ball turns row by row (`superBallMs`). A DRS lock holds presses for `DRS_MOMENT_MS`, so a test that
  locks straight after one is refused as `held`: wait it out. `cardBeatMs` moves the card and its knock together.
  `.drs-hand` is DRS in hand, `.drs` the call. In hand is green (`--g-ready`, used for nothing else): in white the room took it for a call (Test 4). The pop-ups (`setPopup`, one at a time) live in memory, outside the log.
- Colour meanings (Release 6, 2026-12-12): a white tin is only ever a total, a filled yellow only runs won, filled white only live
  now. Pop-up tiles are claret (`styles/marks.css`); exceptions the architect approved: the stripe on the result card, and the score
  tins in Past Tests. Nothing on the game is seen under 15px, the scaled sample over included. A solo player "wins", a team
  "win": use `verb()` in `src/shared/words.ts`. A total has no plus, in admin too.
- Game 2 feedback (2026-12-13): `BattingStrip` stands over the question, still, and a pop-up takes its place; `.turn-tag` says In now
  and Next. Themes still to play are `ui/StillToPlay`: a shuffled handful, never in a row or column beside 5, 6, 7, which the room
  read as their order. `setTestSeries` gives a past Test a series (history only, outside the log). A Test is dated by its first
  over, not by Close of play. No two teams on a result card share a style (`giveStyles`).
- Result card (2026-12-12): `src/shared/card.ts` makes the words from a `PastDetail` (pure; lines in `cardLines.ts`, each under the
  thing that must be true), `ui/ResultCard` draws it with its own colours, and `admin/cardImage.ts` makes the PNG through an SVG
  `foreignObject`, fonts written in. Test 1 must keep its approved card. `POST /api/backup` (`src/server/backup.ts`) is admin only.
- Sample over (2026-12-12): slides past `RULE_SLIDES` are `SAMPLE_STEPS`; `src/shared/sample.ts` makes each step's view with the
  real `gameView`, and `SampleOver` feeds it to the live `Over`. /rules plays `ui/SampleGame` instead, where a player types any country
  (`src/shared/countries.ts`, all 195, so the box never gives the list away). It is the one real list in the
  repo (countries by population, the architect's exception), so it can never be a Test's question.
- Past Tests (2026-12-12): `src/server/archive.ts` joins the store's history to the `-closed` logs by id (`t-` and the
  log's first time), read only. Don't add fields to `HistorySchema`: it is strict, so an older server would refuse the
  store. `src/shared/past.ts` turns a state into overs, for the result card too; `full` (family, small print,
  XI) is for admin's `pastTest` only. The game's answer sheet (`setSheet`, in memory) takes closed overs without it. Both draw `ui/AnswerSheet`.
- Preview (fast path, 2026-12-12): every valid set row has Preview, which opens
  `screens/Preview` without loading the set: the seven overs and the Super Ball in the
  game's words, with the XI. Admin socket messages `previewSet` and `editSet` (setup only)
  are answered with `setPreview` to that socket alone. `editSet` changes only `text`, `smallPrint`
  and the theme's name (`theme`, optional) of an uploaded set's file (`SetLibrary.edit`; samples are read-only), copies
  the old file to `data/backups/sets/` first, and loads the set again if it is loaded.
  Outside the log: Undo never reverts an edit. Enter never presses Next while the preview is open.
