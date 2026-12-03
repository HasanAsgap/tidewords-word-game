// Word list loading and validation for TIDEWORDS.
// One job: fetch the hand-written word list and answer "is this a word?".

let cached = null;

export async function loadWordSet() {
  if (cached) return cached;
  const res = await fetch('src/words.txt');
  const text = await res.text();
  const set = new Set();
  for (const line of text.split('\n')) {
    const word = line.trim().toLowerCase();
    // Words up to 15 letters: a 5x5 grid can hold a long snake, and a
    // clever long find should count. The list itself is curated common
    // words (no proper nouns), so a long word is a real word.
    if (word.length >= 3 && word.length <= 15) set.add(word);
  }
  cached = set;
  return set;
}

export function isWord(wordSet, word) {
  if (!word || word.length < 3) return false;
  return wordSet.has(word.toLowerCase());
}
