// Scoring for TIDEWORDS.
// One job: turn a word into points. Common letters are worth 1, rare letters
// more; long words double, a word using the golden letter triples, and quick
// chains add a bonus.

export const LETTER_VALUES = {
  A: 1, B: 3, C: 3, D: 2, E: 1, F: 4, G: 2, H: 4, I: 1, J: 8, K: 5,
  L: 1, M: 3, N: 1, O: 1, P: 3, Q: 10, R: 1, S: 1, T: 1, U: 1, V: 4,
  W: 4, X: 8, Y: 4, Z: 10,
};

export function letterValue(ch) {
  return LETTER_VALUES[ch] ?? 1;
}

export function scoreWord(word, usesGolden) {
  let base = 0;
  for (const ch of word) base += letterValue(ch);
  let mult = 1;
  if (word.length >= 5) mult *= 2;
  if (usesGolden) mult *= 3;
  return base * mult;
}

// Chain bonus: submitting another word within 5 seconds of the last one.
// chain is how many quick words in a row (1 for the second word, 2 for the
// third, ...). Returns the extra points.
export function comboBonus(chain) {
  return chain > 0 ? 5 * chain : 0;
}
