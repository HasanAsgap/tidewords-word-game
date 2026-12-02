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
    if (word.length >= 3 && word.length <= 8) set.add(word);
  }
  cached = set;
  return set;
}

export function isWord(wordSet, word) {
  if (!word || word.length < 3) return false;
  return wordSet.has(word.toLowerCase());
}
