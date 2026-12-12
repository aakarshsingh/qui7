/**
 * The result card's lines: cricket puns, each under the thing that must have
 * happened for it to be true. The card picks by what a team did and by how
 * many Tests came before, so the next Test never opens with the same ones
 * (src/shared/card.ts). No names, so nothing private is in here.
 */
export type LineTag =
  | 'neverRed' | 'fastStart' | 'cool' | 'slow' | 'quick' | 'twoThalas' | 'ppThala' | 'thala' | 'safe' | 'risky' | 'allIn' | 'steady'
  | 'wides' | 'near' | 'drsSaved' | 'comeback' | 'photo' | 'close' | 'lap' | 'bigWin' | 'drsUnused' | 'always';

export const CARD_LINES: Record<LineTag, readonly string[]> = {
  // Won, and took the longest over answers.
  cool: ['Took it deep, then finished it. Sound familiar?', 'Let the clock sweat first.'],
  slow: ['Took guard, adjusted the gloves, checked the field, then answered.', 'Played Test cricket in a T20 world.', 'The over rate will be looked into.'],
  quick: ['Soft hands, quick feet, no fuss.', 'Answered before the bowler had finished the run-up.', 'Barely troubled the timer.'],
  twoThalas: ['Once is luck. Twice is Thala.', 'Kept finding row seven like it had a homing signal.'],
  ppThala: ['Field up, shoulders loose, straight into row seven.', 'Saved the biggest shot for when it counted double.'],
  thala: ['Seven. Of course it was seven.', 'Thala for a reason.', 'Found the one row everyone came for.', 'Right number, right time, crowd on its feet.'],
  // Mostly rows 1 to 3.
  safe: ['Nudged it for singles and kept the board ticking.', 'Straight bat, head down, nothing silly.', 'Played the percentages, and every ball on its merits.', 'The coaching manual would like a word of thanks.'],
  // Mostly row 4 or deeper.
  risky: ['Walked past the singles, looking for the boundary.', 'Came down the track early and stayed there.', 'Saw a man on the boundary and took it personally.', 'The straight drive was available. It was not considered.'],
  // Thalas and Wides.
  allIn: ['Swung hard. When it landed, it landed in the stands.', 'Highlights reel and bloopers reel, same innings.', 'Six or sitting down.'],
  steady: ['A bit of everything, like a good tiffin.', 'Read the pitch, picked the moments.'],
  // Runs from every answer.
  neverRed: ['Scored every single time. The minus sign never got a look-in.', 'Not one backward step all night.'],
  // Ahead on its own after each of the first two overs.
  fastStart: ['Out of the blocks before anyone had padded up.', 'Set the pace early and made them chase.'],
  wides: ["The umpire's arms are getting tired.", 'Kept the wicketkeeper honest.'],
  // A Wide that was number 12 or 13.
  near: ['A coat of varnish away from the stumps.', 'Beaten by the width of a bail.'],
  drsSaved: ['Three reds? Not today. Decision overturned.', 'Best use of a T signal all night.'],
  // Five or more under, then back above nought.
  comeback: ['Follow-on? No, thank you.', 'Wrote off the first session and batted all day.'],
  // One run in it.
  photo: ['One more single and this is a different card.'],
  close: ["It went down to the last ball, and so did everyone's nerves."],
  // Ten or more ahead going into the last over.
  lap: ['The last over was a lap of honour.'],
  bigWin: ['Declared with plenty in the bank.'],
  drsUnused: ['Went home with a review still in the pocket.'],
  always: ['Turned up, padded up, and played the lot.', 'Will be back for the next one. So will the excuses.'],
};
