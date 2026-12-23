# QUI7 FOR A REASON

The quiz driver for QUI7 FOR A REASON: a small server with a page for the host and one for the room. It is live at [qui7.aakarsh.app](https://qui7.aakarsh.app), and the [rules](https://qui7.aakarsh.app/rules/) are there to play through.

- **Game** (`/game`) is the window you share on Zoom or Meet: the order of play, the question, the card, the reveal, the runs and the result.
- **Admin** (`/admin`) is yours alone: the answer key, whose turn it is, and one Next button that always says what it will do. It opens locked, and it works on a phone.
- **Rules** (`/rules`) explains the game to newcomers in seven slides, then a sample over to play: type a country, see what it scores. The same slides appear on the game as Playing conditions, followed by that over on its real screens.

A night is a **Test** of 7 **overs**, with **Tea** after over 4 and the **Powerplay** picked blind at Tea. Each over asks the teams to **Pick the XI**, and they score **runs** by rank. Ranks 8 to 11 are **the tail**; answers not on the list are **Wides**.

## Setting up (once)

You need Node 24 and Chrome.

```
npm install
npm run check        # optional: typecheck and every test, about 7 minutes
```

## Question sets

Question sets are JSON files. They hold the answers, so they are private and never go into git: `data/` is ignored apart from `data/sample/`, which is plainly marked test data.

1. Put a set in `data/tests/`, for example `data/tests/test-1.json`.
2. Check it: `npm run validate data/tests/test-1.json`. A problem is reported by over and field, never by answer. Fix it and validate again.
3. It shows up in admin's Test setup as `tests/test-1`. On a hosted server, use **Upload question sets** in Test setup instead (pick several files at once; each runs the same check), or send them straight from the corpus picker (`selector-v2.html` in quiz-creator) with the admin key. `npm run check-corpus -- <corpus folder>` checks a whole research corpus with the same schema. Uploading over a set of the same name replaces it and keeps the old file in `data/backups/sets/`. If it is the loaded set, a Test still being set up takes the new copy; one under way keeps the copy it began with.

Each family (Clock, Measure and so on) plays once per Test, so a set that repeats one is refused. You can overrule that. When a repeat is the only problem, the upload asks "It is a repeat. Add anyway?", and **Add anyway** saves the set with `"allowRepeats": true` in it, next to `sample`. Put that field in a file yourself and it goes straight in. Test setup marks such a set "repeat allowed". It excuses nothing but the repeat.

## Three ways to run a night

### 1. On the laptop (the default)

```
npm run show
```

This builds the pages and prints three addresses, all on this laptop only:

- **Admin:** `http://127.0.0.1:7777/admin`. Keep this window private.
- **Game:** `http://127.0.0.1:7777/game`. Share only this window. Make it full screen (F11) or 16:9; any other shape leaves plain bands around the picture.
- **Rules:** `http://127.0.0.1:7777/rules`.

### 2. In person, admin on your phone (LAN mode)

```
npm run show:lan
```

The laptop shows the game, and your phone runs admin over the room's Wi-Fi.

- The terminal prints an admin link with a fresh **admin key** and a **QR code** of it. Scan it with the phone: admin opens with the key, keeps it on the phone, and clears it from the address bar.
- The terminal shows the key, so keep the terminal off the shared screen.
- **Every start makes a new key.** After a restart the phone is refused and asks for the key; scan the new QR code. If the server crashes, `show` and `show:lan` restart it by themselves (up to 3 times in 5 minutes) with the same key, so the phone stays paired.
- **Venue Wi-Fi that keeps devices apart:** if the phone can't reach the link, join the laptop to the phone's hotspot (or the reverse), restart, and scan again.
- Windows may ask whether Node can use the network the first time. Allow it on private networks.

### 3. Hosted on Railway

The service is described in `.railway/railway.ts`, Railway's config as code. It covers the build, the start, a health check on `/rules/`, one instance, a volume at `/data` holding sets, the log and the roster, and deploys that wait for the GitHub Actions check ("Wait for CI").

- **Production** deploys `main`.
- **A pull request's environment** (PR environments) deploys the branch you apply from.

Run these in **PowerShell**, not Git Bash. Git Bash breaks the Railway library's version check, and it then claims the CLI is too old.

1. Sign in and link: `railway login`, then `railway link --project qui7 --environment production`.
2. Set the admin key for that environment, once. It is a Railway variable only, never in the repo. This command makes a random one without printing it:
   ```powershell
   $b = New-Object byte[] 24; [Security.Cryptography.RandomNumberGenerator]::Fill($b); railway variable set "QUI7_ADMIN_KEY=$([Convert]::ToBase64String($b).Replace('+','-').Replace('/','_').TrimEnd('='))" --service qui7 --skip-deploys
   ```
   The server refuses to start hosted without it. To read it later: the Railway dashboard, then the qui7 service, then Variables.
3. `railway config plan`, and read it: **nothing should be destroyed or replaced**. Then `railway config apply`.
4. Give the service an address once: `railway domain --service qui7`.
5. Open `https://<domain>/admin/#key=<the key>` on your phone and unlock. Upload your question sets in Test setup. Share `https://<domain>/game` from the laptop.

Each Railway environment has its own volume, so upload sets in each one you use.

## Running a Test

1. **Admin:** Unlock. Answer **No** to "Is this window being shared?" (Yes keeps it locked; Lock admin relocks it any time).
2. **Roster:** add teams ("GULLIES" with "Asha, Bilal") or solo players (just the name). Names are up to 16 characters.
3. **Test setup:** pick the question set, tick 1 to 5 entries (4 is the sweet spot) and press **Use these**. Admin warns if anyone has already played that set. Turn on **Count towards a series** and name it if this Test counts.
4. From here, press **Next** (or Enter). It always names its step: setting the order of play, the toss, each over, Tea, the result.
5. **An over** has three stages. The question goes up with the 77 s strategic timeout paused, and the batting order across the top: who is first in, and whose DRS is still in hand (a used one is faded and struck through). Explain, then **Play** (**Bad light** pauses it). When it ends, the teams answer in batting order. Type what they said and pick the suggestion, or drag a key row (tap it on the phone, where the keyboard comes up only when you tap the box); ask them about DRS (admin's big **Ask …: DRS?** box says so until they have used it) and tick it if they call it, then **Lock**. A DRS call takes the whole game screen for a moment. Nothing reaches the game before Lock. **Timed out** (−2) needs a second press. Once everyone is in, the card arrives by itself and Next walks the reveal: Light up, 1 to 3, 4 to 7, the tail, the Wides.
6. **Fix** corrects a lock-in quietly; say so aloud. **Undo** steps back one press and says which ("Undo: JAI's answer"); if the room has already seen it, the game shows the **Third umpire** first. **Bad light** is your one pause: while the 77 runs it pauses the clock; anywhere else it puts the covers on the game until **Resume play**. **Rain stops play** shows on the game by itself if it loses the server, and lifts when the server is back.
7. **Tea:** the leaders' privilege is to choose 5, 6 or 7, blind, for the Powerplay (everything doubled); the game says so, and then what they chose. The three themes left stand at the side, "in no order", and change places. **Confirm** turns all three plates over.
8. **The result:** one table. A level finish goes to most Thalas, then the **Super Ball** (one answer each on the backup list), then a **Tied Test**. **Close of play** saves the Test to history.

**Which window to share:** only the game window. If you share admin by mistake, it shows the lock screen until you unlock it.

**Sound:** a crowd murmurs only while the 77 runs: it comes up as the clock starts, rises over the last 7 seconds with a tick for each, and cuts off when the clock ends or is paused, so it never plays under the moments. The board clanks as totals change, clatters as the flaps settle and knocks as the order of play, the card, Tea or the result arrives. A lock is a tap; a DRS call is a sting, a rising whoosh and a two-note chime made in the page. In the reveal a drum rolls before a called row, then the crowd roars for a Thala, claps for runs or a DRS save, and winces at the tail; the Wides get an "ooh", and a win the roar again. Bad light silences it all. The app can't hear Zoom, so it doesn't dip when someone speaks: use the volume. The crowd is six CC0 recordings in `src/public/sounds/` (see its `CREDITS.md`). Admin's control bar switches them: **Sound: on** or **Sound: off**, on to begin with, kept by the server through a restart, and the game window follows it, after a reload too. Chrome plays nothing until a click or key in the game window, so click it once after you open or reload it; **Sound on** on its holding screen is such a click. Only one window plays: the **show window**, the first game window opened, which stays so after a reload. Any other, such as a player's own, is silent. Beside the switch, admin always shows what the show window is doing: Sound on, Sound off, Sound blocked: click the game window once, or No game window; a light there blinks each time it plays a sound. Press that line for the **sound check**, open by itself while setting up: **Test sound**, the volume, and, with several game windows open, which one is the show window. Players who want quiet mute Zoom on their end. In Zoom, tick **Share sound** when you share the window.

**The rules:** send newcomers `/rules` before the night to click through, or show **Playing conditions** on the game from the order of play (admin's button). Next names and steps through the seven slides ("Rules 2 of 7: An over"), Undo steps back one, and after the seventh comes the sample over, in six steps: the question, the 77, the answers, a DRS call, the reveal and the runs. Next after the last comes back to the order of play; to skip the sample over, press **Back to the order of play**. Its question, countries by population, is public here, so never use it in a Test. Shown by mistake? **Back to the order of play** on admin leaves from any slide.

**Pop-ups.** While a question is being thought about or answered, admin can put one card up on the game: **Scrabble letters** (rare ones score high, common ones low; no points are shown), the **Runs ladder** (what each row pays), **A to Z** (each letter with its number) or a note you type, such as a ruling. They never appear by themselves, and go when the card arrives.

**Reloads are safe.** Either page, or the server itself, can reload mid-over: both pages come back to the same scene, the timeout resumes on the server's clock, and nothing replays.

**The next Test.** A server holds one Test at a time, in `data/runs/current.jsonl`. At Close of play, Next reads **Start the next Test**: one press moves that file into `data/backups/` (named with the date, the time and the Test, ending `-closed`) and opens a fresh setup, with no restart, on Railway too. The same teams and the series, if on, carry over; load the next question set and change the rest if you like. To drop a Test before Close of play, press **Discard Test** beside Lock admin, then **Confirm discard** within 4 seconds: its log goes into `data/backups/` too (ending `-discarded`), and it counts for neither history nor the series. Once a Test has its result, Discard says so first and offers **Close of play** beside it. Nothing is deleted, the roster and history stay, and neither can be undone.

**The answer sheet.** Between overs, at Tea and at the result, **Show the answer sheet** (under Review an over) puts every over so far on the game: the question, what each team said, the row it hit and its runs. It comes off when you hide it, review an over or start the next one.

**Past Tests.** Admin's first screen, and Close of play, list every Test this server has played, the newest first: the date, the result and the runs. **Open** shows one as its answer sheet, with each question's small print and, folded under it, the XI. It only reads what is already kept: the results in `data/store/qui7.json` and each Test's full log in `data/backups/`. If a log is gone, its result is still listed.

**Counting a past Test towards a series.** Decided later? Press **Count towards a series** under any past Test, and name it. The next Test of that series adds it up with the rest. **Change** renames it or takes it out.

**A wrong ruling found later.** Under Review an over, put the over up and press **Correct** beside the team. Give the right answer, and DRS if it applies: the runs change at once, and so does the result if it was already up. A Powerplay already picked stands, and a Super Ball played for a level that never was no longer counts. Undo takes a correction back. After Close of play, press Undo first.

**The result card.** At Close of play, **Make the result card** turns the Test into one tall picture for the group chat; **Card** beside any past Test does the same later. The app works out the facts by fixed rules: the runs over by over, the Thalas, each team's style, one award each, and the moment of the night. The lines are cricket puns that fit what happened, and they change from Test to Test. Reword anything, then **Download card**. It shows real answers, so don't send it to anyone who may still play that set. The picture is made in your browser; nothing is sent anywhere.

## A quiz by someone else

**Writing one.** Send a friend `/write/`. Seven questions, one at a time, each joining the list as it is locked in: a category (your seven are in the dropdown; any will do, and one used twice is numbered), the question, a subtitle and 11 answers. They write it by hand, or copy a brief for any AI and paste its reply, or paste a quiz or a list as they have it; all three end in the same boxes. **Preview** shows a question on the real game screen. Numbers, near misses and a source are extras. They can name the file, and download it. Nothing they type leaves their browser, and the page holds none of your questions. The file is marked `"simple": true`, which lets it in without the near misses and source links a set otherwise needs.

**Hosting one.** On a server with an admin key, admin's first screen has **Guest host**: type their name, press **Hand over** and send them the link. It opens **Guest Admin** at `/guest/`, with only the sets they upload, the teams they make and the sample; they never see your sets, roster, Past Tests or backup. It is shown once and works for 7 days. The guest's page keeps its own key, so you can open the link in your own browser without losing your admin. Hand over only between Tests: it starts from a fresh setup.

**Keeping track, and ending it.** It is all on your own `/admin/`, whichever window made the link. While they have the quiz it shows whether they are connected and where the quiz is, such as Over 3 of 7, and no answers, so you can play too. **Take it back** ends their link at once. Lost the link? **Make a new link** replaces it: the old one stops, and their sets, teams and Test stay. **Open admin, answers and all** looks in, with Take it back in the bar, and **Cover admin again** hides it. Taken back mid-Test, the Test is yours to finish. Every Test they began is kept in your Past Tests marked "Guest host" and their name.

## Rehearsal checklist

Do this once before the night, with a second device as the Zoom audience:

- [ ] `npm run validate` passes on tonight's set.
- [ ] Admin unlocks on the phone (LAN or hosted), and the game window is the only one shared.
- [ ] One over end to end on the sample set: question, Play, answers, card, reveal, runs.
- [ ] On the receiving screen, the question, the card and the runs are readable, and the animations survive the share.
- [ ] If you want the sound: admin's switch on, one click in the game window, Share sound ticked in Zoom, and the murmur, the knock and the clank are heard there.
- [ ] Reload the game mid-over: it comes back in the same place.
- [ ] Tea and the Powerplay, then the result.
- [ ] A backup of `data/` (below).

## Backups

Everything private lives in `data/`:

- `data/tests/`: question sets
- `data/runs/current.jsonl`: tonight's Test, one line per step
- `data/store/qui7.json`: the roster, the series and past Tests

**Download backup**, under Past Tests in admin, saves everything the server keeps in one `.tar.gz`: every Test, question set and team. Do it after each night. To use one, unpack it into an empty data folder and start the server there. It holds the answers, so keep it private. Or copy the whole `data/` folder somewhere safe before and after a night. On Railway it is the service's volume (Railway's volume backups, which need the Pro plan, or `railway ssh` and copy).

## Development

- `npm run check`: typecheck, unit and integration tests (Vitest), and end-to-end tests (Playwright on the installed Chrome).
- `npm run dev` plus `npm run serve:dev`: the pages from Vite with live reload, against the local server.
- `npm run validate <file>`: check a question set.
- GitHub Actions runs `npm run check` on every pull request and on `main` (`.github/workflows/ci.yml`), and CodeQL scans the code for security problems (`codeql.yml`). This repo uses SHA-256 commit IDs, so tools that assume SHA-1 can fail.
- Renovate opens dependency updates on Tuesdays (`renovate.json`): one pull request for the small ones, and one for each major version. Nothing merges by itself, because a merge to `main` redeploys the live site: merge when no Test is on.
- The end-to-end tests write screenshots of every scene to `test-results/screens/` (sample data only, not committed).
