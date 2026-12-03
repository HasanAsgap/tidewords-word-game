// Scoring for TIDEWORDS.
// One job: turn a word into points, and show the maths. Common letters are
// worth 1, rare letters more; long words double, a word using the golden
// letter triples, and quick chains multiply. Every part of the score is
// visible on the board: each tile prints its point value, and the preview
// shows the formula (base x length x golden x combo) before you submit.

export const LETTER_VALUES = {
  A: 1, B: 3, C: 3, D: 2, E: 1, F: 4, G: 2, H: 4, I: 1, J: 8, K: 5,
  L: 1, M: 3, N: 1, O: 1, P: 3, Q: 10, R: 1, S: 1, T: 1, U: 1, V: 4,
  W: 4, X: 8, Y: 4, Z: 10,
};

export function letterValue(ch) {
  if (ch === 'Qu') return LETTER_VALUES.Q; // the Qu tile is worth the Q
  return LETTER_VALUES[ch] ?? 1;
}

export function wordBase(tiles) {
  // tiles is an array of tile letters, e.g. ['S','I','R','E'] or
  // ['Qu','I','N','T']. Scoring by tile (not by character) is what makes
  // the Qu tile worth 10: spelling it as "QU" and looping per character
  // would score Q (10) + U (1) = 11, contradicting the 10 printed on the
  // tile. Callers pass the picked tiles; a plain word string still works
  // (it is split into its characters) for unit tests.
  const list = Array.isArray(tiles) ? tiles : String(tiles).split('');
  let base = 0;
  for (const ch of list) base += letterValue(ch);
  return base;
}

// Chain multiplier: a word within 5 seconds of the last one multiplies the
// whole word (x1.25, x1.5, x1.75, x2) instead of adding flat points, so a
// real, longer word always outscores 3-letter filler. chain is how many
// quick words in a row (0 for the first word, 1 for the second, ...).
// Capped at x2.0: without a cap, rapid 3-letter spamming on one static
// cluster could farm x2.5 and beyond, rewarding speed over wordplay.
export function comboMultiplier(chain) {
  return 1 + 0.25 * Math.min(Math.max(0, chain), 4);
}

export function formatMultiplier(mult) {
  return String(Math.round(mult * 100) / 100);
}

// The full score breakdown for a word. Returns the base, each multiplier,
// the points, and the formula text the preview shows, e.g. "4 x 2 x 3 = 24".
// tiles is the picked tile letters (so a Qu tile scores 10, not 11); it
// defaults to the word's characters when not given.
export function scoreBreakdown(word, usesGolden, chain, tiles) {
  const base = wordBase(tiles ?? word);
  const lengthMult = word.length >= 5 ? 2 : 1;
  const goldenMult = usesGolden ? 3 : 1;
  const comboMult = comboMultiplier(chain);
  // Rounded, not floored: "5 x 3 x 1.5 = 22" (floor of 22.5) reads like
  // broken maths at a glance. 22.5 rounds to 23, which is what the
  // formula on screen actually says.
  const points = Math.round(base * lengthMult * goldenMult * comboMult);
  const parts = [String(base)];
  if (lengthMult > 1) parts.push('x 2');
  if (goldenMult > 1) parts.push('x 3');
  if (comboMult > 1) parts.push(`x ${formatMultiplier(comboMult)}`);
  const formula = parts.length > 1 ? `${parts.join(' ')} = ${points}` : `+${points}`;
  return { base, lengthMult, goldenMult, comboMult, points, formula };
}

export function scoreWord(word, usesGolden, chain = 0, tiles) {
  return scoreBreakdown(word, usesGolden, chain, tiles).points;
}
