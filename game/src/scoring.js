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

export function wordBase(word) {
  let base = 0;
  for (const ch of word) base += letterValue(ch);
  return base;
}

// Chain multiplier: a word within 5 seconds of the last one multiplies the
// whole word (x1.25, x1.5, x1.75, x2, ...) instead of adding flat points,
// so a real, longer word always outscores 3-letter filler. chain is how
// many quick words in a row (0 for the first word, 1 for the second, ...).
export function comboMultiplier(chain) {
  return 1 + 0.25 * Math.max(0, chain);
}

export function formatMultiplier(mult) {
  return String(Math.round(mult * 100) / 100);
}

// The full score breakdown for a word. Returns the base, each multiplier,
// the points, and the formula text the preview shows, e.g. "4 x 2 x 3 = 24".
export function scoreBreakdown(word, usesGolden, chain) {
  const base = wordBase(word);
  const lengthMult = word.length >= 5 ? 2 : 1;
  const goldenMult = usesGolden ? 3 : 1;
  const comboMult = comboMultiplier(chain);
  const points = Math.floor(base * lengthMult * goldenMult * comboMult);
  const parts = [String(base)];
  if (lengthMult > 1) parts.push('x 2');
  if (goldenMult > 1) parts.push('x 3');
  if (comboMult > 1) parts.push(`x ${formatMultiplier(comboMult)}`);
  const formula = parts.length > 1 ? `${parts.join(' ')} = ${points}` : `+${points}`;
  return { base, lengthMult, goldenMult, comboMult, points, formula };
}

export function scoreWord(word, usesGolden, chain = 0) {
  return scoreBreakdown(word, usesGolden, chain).points;
}
