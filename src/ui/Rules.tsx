/**
 * The rules of QUI7 FOR A REASON, in plain words for a newcomer: one source
 * for the /rules page and the game's Playing conditions card, so the two
 * never drift apart. Keep it in step whenever a rule changes. No answers.
 * It brings its own layout styles, scoped under `.rules`, and takes its
 * colours and fonts from the shared tokens (it sits inside `.game`).
 */
import type { ComponentChildren } from 'preact';
import { JerseyIcon } from './icons';

const CSS = `
.rules { container-type: inline-size; color: var(--cream); font: 21px/1.55 var(--text-font); }
.rules * { box-sizing: border-box; }
.rules .rules-main { max-width: 1120px; margin: 0 auto; padding: 48px 32px 64px; }
.rules .rule { height: 4px; border: 0; margin: 0; background: var(--ribbon); }
.rules header { text-align: center; padding-bottom: 28px; }
.rules .kicker { font: 700 15px/1 var(--plate-font); letter-spacing: .28em; text-transform: uppercase; color: var(--gold); }
.rules h1 { font: 700 64px/1.05 var(--plate-font); letter-spacing: .04em; margin: 14px 0 12px; }
.rules h1 .seven { color: var(--gold); }
.rules .lede { font-size: 25px; color: var(--cream-dim); max-width: 780px; margin: 0 auto; }
.rules .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(480px, 1fr)); gap: 22px; margin-top: 32px; }
.rules section { background: var(--panel); border: 1px solid var(--gold-dim); border-radius: 6px; padding: 24px 28px 22px; position: relative; }
.rules section.wide { grid-column: 1 / -1; }
.rules h2 { font: 700 27px/1.2 var(--plate-font); margin: 0 0 12px; display: flex; gap: 14px; align-items: baseline; }
.rules h2 .no { flex: none; width: 40px; height: 40px; display: inline-grid; place-items: center; font-size: 20px; color: var(--ink); background: linear-gradient(var(--gold-light), var(--gold-deep)); border-radius: 4px; }
.rules p { margin: 0 0 12px; }
.rules p:last-child, .rules ul:last-child { margin-bottom: 0; }
.rules ul { margin: 0 0 12px; padding-left: 1.1em; }
.rules li { margin-bottom: 6px; }
.rules b, .rules strong { color: var(--gold); font-weight: 700; }
.rules .term { font-family: var(--plate-font); color: var(--gold); white-space: nowrap; }
.rules .aside { color: var(--cream-dim); font-size: 19px; }
.rules .board { display: grid; grid-template-columns: minmax(0, 1.55fr) minmax(0, 1fr); gap: 26px; align-items: start; margin: 6px 0 16px; }
.rules .sc { background: var(--field2); border: 1px solid var(--gold-dim); border-radius: 6px; padding: 16px 18px 18px; }
.rules .cap { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 12px; font: 700 14px/1 var(--plate-font); letter-spacing: .24em; text-transform: uppercase; color: var(--gold); }
.rules .cap span { color: var(--cream-faint); letter-spacing: .14em; }
.rules .sr { display: grid; grid-template-columns: 40px 1fr 64px; gap: 10px; align-items: center; height: 42px; margin-bottom: 5px; font-family: var(--plate-font); }
.rules .sr .rk { color: var(--cream-faint); font-size: 19px; text-align: right; }
.rules .sr .pl { height: 100%; display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 0 14px; background: var(--plate); border: 1px solid var(--plate-edge); border-radius: 3px; font-size: 17px; letter-spacing: .1em; white-space: nowrap; overflow: hidden; }
.rules .sr .pl small { font-size: 13px; letter-spacing: .06em; opacity: .85; }
.rules .sr .rn { text-align: right; font-size: 23px; font-weight: 700; }
.rules .sr.up .rn { color: var(--gold); }
.rules .sr.down .rn { color: var(--tail-ink); }
.rules .sr.down .pl { background: linear-gradient(#4a111b, #360b13); }
.rules .sr.hit .pl { background: linear-gradient(var(--gold-light), var(--gold-deep)); border-color: var(--gold-edge); color: var(--ink); }
.rules .sr.stung .pl { background: linear-gradient(var(--red), var(--red-deep)); border-color: var(--red-edge); color: var(--cream); }
.rules .sr.saved .pl { background: linear-gradient(#4a111b, #360b13); border: 1px dashed var(--gold); color: var(--cream); }
.rules .sr .icon.jersey { width: 30px; height: 30px; }
.rules .tailline { display: flex; align-items: center; gap: 12px; margin: 12px 0 10px 50px; font: 700 13px/1 var(--plate-font); letter-spacing: .3em; text-transform: uppercase; color: var(--gold); }
.rules .tailline::before, .rules .tailline::after { content: ""; flex: 1; height: 3px; background: var(--ribbon); }
.rules .sr.wides { margin-top: 12px; padding-top: 12px; height: 56px; border-top: 1px dashed var(--line); }
.rules .sr.wides .rk { font-size: 14px; letter-spacing: .1em; }
.rules .how h3 { font: 700 15px/1 var(--plate-font); letter-spacing: .22em; text-transform: uppercase; color: var(--cream-dim); margin: 6px 0 14px; }
.rules .how .line { display: grid; grid-template-columns: 1fr auto; gap: 2px 12px; padding: 10px 0; border-bottom: 1px solid var(--line); }
.rules .how .line:last-of-type { border-bottom: 0; }
.rules .how .who { font: 700 18px var(--plate-font); letter-spacing: .1em; }
.rules .how .why { grid-column: 1; font-size: 17px; color: var(--cream-dim); }
.rules .how .pts { grid-row: 1 / span 2; grid-column: 2; align-self: center; font: 700 26px var(--plate-font); }
.rules .how .pts.up { color: var(--gold); }
.rules .how .pts.down { color: var(--tail-ink); }
.rules .how .note { margin-top: 14px; font-size: 17px; color: var(--cream-dim); }
.rules .steps { counter-reset: step; list-style: none; padding: 0; }
.rules .steps li { counter-increment: step; position: relative; padding-left: 44px; margin-bottom: 10px; }
.rules .steps li::before { content: counter(step); position: absolute; left: 0; top: 2px; width: 30px; height: 30px; display: grid; place-items: center; font: 700 16px var(--plate-font); border: 1px solid var(--gold-dim); border-radius: 50%; color: var(--gold); }
.rules .example { margin-top: 14px; padding: 14px 18px; background: var(--plate); border-left: 4px solid var(--gold); border-radius: 0 4px 4px 0; font-size: 19px; }
.rules .example .q { font-family: var(--plate-font); color: var(--gold); }
.rules footer { margin-top: 36px; text-align: center; color: var(--cream-dim); font-size: 18px; }
.rules footer .rule { margin-bottom: 18px; }
.rules footer i { font-style: normal; color: var(--cream); letter-spacing: .06em; }
@container (max-width: 640px) {
  .rules .rules-main { font-size: 18px; padding: 28px 16px 40px; }
  .rules h1 { font-size: 40px; }
  .rules .lede { font-size: 20px; }
  .rules .grid { grid-template-columns: 1fr; }
  .rules .board { grid-template-columns: 1fr; }
  .rules .sc { padding: 12px; }
  .rules .sr { grid-template-columns: 28px 1fr 50px; gap: 8px; }
  .rules .sr .pl { padding: 0 10px; font-size: 15px; }
  .rules .sr .rn { font-size: 20px; }
  .rules .tailline { margin-left: 36px; }
  .rules .sr.wides .rk { font-size: 10px; letter-spacing: 0; }
  .rules .sr .pl small { font-size: 11px; }
  .rules section { padding: 20px; }
}
`;

export function Rules() {
  return (
    <div class="rules">
      <style>{CSS}</style>
      <hr class="rule" />
      <div class="rules-main">
        <header>
          <div class="kicker">Playing conditions</div>
          <h1>
            QUI<span class="seven">7</span> FOR A REASON
          </h1>
          <p class="lede">A quiz in cricket clothing. Name things from a hidden top-11 list. Aim high, stay out of the tail, and keep your nerve.</p>
        </header>
        <hr class="rule" />

        <div class="grid">
          <section class="wide">
            <h2>
              <span class="no">1</span>The idea in one minute
            </h2>
            <p>
              Every question is a <b>real ranked list</b>, like the most populous cities or the biggest films of a year. Its top 11 are hidden on a
              scorecard called <span class="term">the XI</span>.
            </p>
            <p>
              Your team calls <b>one answer</b>. If it's on the XI, you score <b>runs</b>: the higher it ranks, up to No. 7, the more runs. But ranks 8 to
              11 are <span class="term">the tail</span>, and they <b>cost</b> runs. An answer that isn't on the list at all is a <span class="term">Wide</span>.
            </p>
            <p>So the game isn't only "what's on the list?" It's "how high is it, and is it safely above the tail?"</p>
            <div class="example">
              <span class="q">Pick the XI:</span> the most populous states of India.
              <br />
              Saying the No. 1 is safe but scores little. A state you think is around No. 7 scores big, unless it's really No. 9.
            </div>
          </section>

          <section class="wide">
            <h2>
              <span class="no">2</span>The runs
            </h2>
            <p>
              Every row on the XI is worth runs. Rows 1 to 7 <b>score</b>, and the further down you dare, the more you get. Rows 8 to 11 are the tail, and
              they <b>cost</b>. Here's the scoreboard after an example over with five teams:
            </p>
            <div class="board">
              <div
                class="sc"
                role="img"
                aria-label="Example scoreboard: rows 1 to 7 score 1, 2, 3, 5, 6, 8 and 10 runs; rows 8 to 11, the tail, cost 5, 5, 3 and 3; a Wide costs 2."
              >
                <div class="cap">
                  Scorecard · the XI <span>Runs</span>
                </div>
                <Row rank="1" runs="+1" />
                <Row rank="2" runs="+2" />
                <Row rank="3" runs="+3" />
                <Row rank="4" runs="+5" tone="hit">
                  GULLIES
                </Row>
                <Row rank="5" runs="+6" />
                <Row rank="6" runs="+8" />
                <Row rank="7" runs="+10" tone="hit">
                  YORKERS <JerseyIcon />
                </Row>
                <div class="tailline">The tail</div>
                <Row rank="8" runs="−5" down />
                <Row rank="9" runs="−5" down tone="stung">
                  BOUNCER
                </Row>
                <Row rank="10" runs="−3" down tone="saved">
                  FLIPPER <small>DRS · scores 0</small>
                </Row>
                <Row rank="11" runs="−3" down />
                <Row rank="Wides" runs="−2" down tone="wides">
                  SWEEPER <small>not on the list</small>
                </Row>
              </div>
              <div class="how">
                <h3>How that over scored</h3>
                <Line who="YORKERS" why="Hit No. 7: a Thala, and the jersey" pts="+10" tone="up" />
                <Line who="GULLIES" why="Hit No. 4" pts="+5" tone="up" />
                <Line who="FLIPPER" why="No. 10 is in the tail, but DRS made it 0" pts="0" />
                <Line who="SWEEPER" why="Not on the list: a Wide" pts="−2" tone="down" />
                <Line who="BOUNCER" why="Landed at No. 9, in the tail" pts="−5" tone="down" />
                <p class="note">
                  Staying silent, or dropping off the call, is <span class="term">Timed out</span>: −2, the same as a Wide.
                </p>
              </div>
            </div>
            <p>Every tail rank costs more than a Wide, so a wild guess near the bottom is a real risk.</p>
          </section>

          <section>
            <h2>
              <span class="no">3</span>How a Test runs
            </h2>
            <p>
              One night is a <span class="term">Test</span> of <b>7 overs</b>. Each over is one question, from a different theme.
            </p>
            <ul>
              <li>
                At the start the host <b>sets the order of play</b>. Overs 1 to 4 are shown. Overs 5 to 7 stay <b>locked</b>: you see their three themes,
                but not which is which.
              </li>
              <li>
                <span class="term">Tea</span> comes after over 4.
              </li>
              <li>
                1 to 5 teams or solo players take part. Every name is exactly <b>7 letters</b>.
              </li>
            </ul>
          </section>

          <section>
            <h2>
              <span class="no">4</span>How an over runs
            </h2>
            <ol class="steps">
              <li>
                The host reads the question and the <b>small print</b>: what counts, and how ties are ranked. The data's source is on screen.
              </li>
              <li>
                The <span class="term">strategic timeout</span>: <b>77 seconds</b> for every team to think at once.
              </li>
              <li>
                Teams answer <b>one at a time</b>, in batting order. A bat shows who's in. Answers already called are on screen, so don't repeat one.
              </li>
              <li>The host locks each answer onto the screen. Once locked, it stands.</li>
            </ol>
            <p class="aside">The batting order moves round by one each over. A toss decides who bats first in over 1.</p>
          </section>

          <section>
            <h2>
              <span class="no">5</span>The reveal
            </h2>
            <ol class="steps">
              <li>
                <b>Light up:</b> the rows holding your answers glow red, still hidden and with no names. You'll see how many are on the board, and how many
                are in the tail.
              </li>
              <li>
                Ranks <b>1 to 3</b> turn over, then <b>4 to 7</b>, then <b>the tail</b>, each with its real figure. A hit turns gold and the runs go straight
                onto the scoreboard.
              </li>
              <li>
                Last come the <b>Wides</b>, at −2 each.
              </li>
            </ol>
          </section>

          <section>
            <h2>
              <span class="no">6</span>Thalas
            </h2>
            <p>
              Hit <b>No. 7</b> exactly and that's a <span class="term">Thala</span>: +10 runs and a <b>No. 7 jersey</b>, blue with an orange 7, next to your
              name.
            </p>
            <p>
              Thalas don't add extra runs, but they <b>break ties</b>, so they matter at Tea and at the end.
            </p>
          </section>

          <section>
            <h2>
              <span class="no">7</span>DRS: your one safety net
            </h2>
            <p>
              Each team gets <b>one DRS per Test</b>. Call it <b>with</b> your answer when you're unsure.
            </p>
            <ul>
              <li>
                If that answer lands in the tail or is a Wide, it scores <b>0</b> instead of losing runs.
              </li>
              <li>If it scores runs, you keep them, but the DRS is still used up.</li>
            </ul>
            <p class="aside">It's insurance, not a challenge: you can't call it after the reveal.</p>
          </section>

          <section>
            <h2>
              <span class="no">8</span>Tea and the Powerplay
            </h2>
            <p>
              At Tea the leaders pick the <span class="term">Powerplay</span>: over 5, 6 or 7, <b>blind</b>. They know the three themes left, but not which
              number hides which.
            </p>
            <p>
              Once the pick is confirmed, all three themes are revealed. In the Powerplay over <b>every team's runs count double</b>, good and bad: from
              +20 for a Thala down to −10 in the tail.
            </p>
            <p class="aside">Level at the top at Tea? Most Thalas leads. Still level, a toss.</p>
          </section>

          <section class="wide">
            <h2>
              <span class="no">9</span>Winning
            </h2>
            <p>
              After over 7, the most runs wins: "<span class="term">GULLIES win by 12 runs</span>".
            </p>
            <ul>
              <li>
                Level on runs? <b>Most Thalas</b> wins.
              </li>
              <li>
                Still level? The <span class="term">Super Ball</span>: one more list, one answer each, most runs wins.
              </li>
              <li>
                Still level after that? It's a <span class="term">Tied Test</span>, shared by the teams still level.
              </li>
            </ul>
            <p class="aside">Some Tests count towards a series. A series table then adds up each player's runs across Tests, then Tests won.</p>
          </section>
        </div>

        <footer>
          <hr class="rule" />
          The host's word on answers and spellings is final. Obvious misspellings count.
          <br />
          Inspired by <i>TENS10N</i>, Ian Leighfield's YouTube quiz.
        </footer>
      </div>
    </div>
  );
}

type Tone = 'hit' | 'stung' | 'saved' | 'wides';

function Row({ rank, runs, down = false, tone, children }: { rank: string; runs: string; down?: boolean; tone?: Tone; children?: ComponentChildren }) {
  return (
    <div class={`sr ${down ? 'down' : 'up'} ${tone ?? ''}`}>
      <span class="rk">{rank}</span>
      <span class="pl">{children}</span>
      <span class="rn">{runs}</span>
    </div>
  );
}

function Line({ who, why, pts, tone }: { who: string; why: string; pts: string; tone?: 'up' | 'down' }) {
  return (
    <div class="line">
      <span class="who">{who}</span>
      <span class="why">{why}</span>
      <span class={`pts ${tone ?? ''}`}>{pts}</span>
    </div>
  );
}
