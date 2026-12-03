// Word list loading and validation for TIDEWORDS.
// One job: fetch the hand-written word list and answer "is this a word?".

let cached = null;
let cachedPrefixes = null;

async function loadList() {
  if (cached) return { words: cached, prefixes: cachedPrefixes };
  const res = await fetch('src/words.txt');
  const text = await res.text();
  const set = new Set();
  const prefixes = new Set();
  for (const line of text.split('\n')) {
    const word = line.trim().toLowerCase();
    // Words up to 15 letters: a 5x5 grid can hold a long snake, and a
    // clever long find should count. The list itself is curated common
    // words (no proper nouns), so a long word is a real word.
    if (word.length >= 3 && word.length <= 15) {
      set.add(word);
      // Every proper prefix of the word, so a board search can prune a
      // dead branch the moment its letters stop starting any real word.
      for (let i = 1; i < word.length; i++) prefixes.add(word.slice(0, i));
    }
  }
  cached = set;
  cachedPrefixes = prefixes;
  return { words: cached, prefixes: cachedPrefixes };
}

export async function loadWordSet() {
  const { words } = await loadList();
  return words;
}

// The common-word subset for the end screen's "words you missed": the
// ~3,900 most frequent English words, in frequency order. A missed-word
// highlight is drawn from this subset whenever it yields enough finds, so
// the end screen can only ever show ordinary, recognisable words — never
// a rare-letter oddity that happens to score high. The game dictionary
// (words.txt) is wider than this list; the subset only governs what the
// end screen highlights.
let cachedCommon = null;

export async function loadCommonWords() {
  if (cachedCommon) return cachedCommon;
  const res = await fetch('src/freq.txt');
  const text = await res.text();
  const set = new Set();
  for (const line of text.split('\n')) {
    const word = line.trim().toLowerCase();
    if (word.length >= 3) set.add(word);
  }
  cachedCommon = set;
  return cachedCommon;
}

// The prefix set for the board solver: every string that starts at least
// one real word. A depth-first board walk checks it at every step and
// prunes the branch immediately when the letters stop being a prefix, so
// enumerating every playable word on the board takes milliseconds instead
// of burning a node budget on dead prefixes.
export async function loadPrefixes() {
  const { prefixes } = await loadList();
  return prefixes;
}

export function isWord(wordSet, word) {
  if (!word || word.length < 3) return false;
  return wordSet.has(word.toLowerCase());
}
