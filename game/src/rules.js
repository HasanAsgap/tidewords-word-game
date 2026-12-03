// Pure game rules for TIDEWORDS.
// One job: the rules that do not depend on screens, timers or the DOM —
// what a rescue word is, how fast the tide runs, and which words the
// player missed. Extracted from main.js so the game loop stays focused
// on state, and so the rules can be read (and tested) on their own.

import { enumerateBoardWords, isInWashZone } from './board.js';
import { scoreBreakdown } from './scoring.js';

// The tide's first interval; it speeds up later (see tideIntervalFor).
export const TIDE_SECONDS = 15;

// A "rescue word" is one that fights the tide — and how hard it fights
// scales with its length: 5+ letters anywhere push the tide back 4
// seconds, 4+ letters using a tile in the wash zone push it back 2. A
// 3-letter word never rescues, however it touches the wash zone: cheap
// 3-letter spam (ARE, EAR, AIR) must not stall the tide forever. The
// rescue also earns an anchor charge, so play — not the clock — decides
// how long a letter survives.
export function rescueValue(word, indices) {
  if (word.length >= 5) return 4;
  if (word.length >= 4 && indices.some((i) => isInWashZone(i))) return 2;
  return 0;
}

// The tide speeds up as the round goes on: 15s for the first 40 seconds,
// 12s for the next 40, 10s for the last 40 — minute two builds tension
// instead of running flat on the same metronome.
export function tideIntervalFor(elapsedSeconds) {
  if (elapsedSeconds >= 80) return 10;
  if (elapsedSeconds >= 40) return 12;
  return TIDE_SECONDS;
}

// The stem of a word, for near-duplicate detection: strip the common
// inflectional endings (ING, ED, ES, S) so DANCERS, DANCER and DANCE
// collapse to the same find instead of filling the end screen with
// three clones of one word. Only strips when the stem stays at least 3
// letters, so a short word (SEA, BUS) is never mangled.
export function stem(word) {
  const w = word.toLowerCase();
  for (const suffix of ['ing', 'ed', 'es', 's']) {
    if (w.endsWith(suffix) && w.length - suffix.length >= 3) {
      return w.slice(0, -suffix.length);
    }
  }
  return w;
}

// Two words are the same find when their stems are equal, when one stem
// is a prefix of the other (DANCE / DANCER), when one stem CONTAINS the
// other (PRICE / RICE — a prefix-added pair slips past a prefix check,
// so containment counts too when the shorter stem is 4+ letters), or
// when their stems share a prefix of 4+ letters (SAND / SANDY are one
// idea, not two finds).
export function sameFind(a, b) {
  const sa = stem(a);
  const sb = stem(b);
  if (sa === sb) return true;
  if (sa.startsWith(sb) || sb.startsWith(sa)) return true;
  const shorter = Math.min(sa.length, sb.length);
  if (shorter >= 4 && (sa.includes(sb) || sb.includes(sa))) return true;
  let shared = 0;
  while (shared < Math.min(sa.length, sb.length) && sa[shared] === sb[shared]) shared++;
  return shared >= 4;
}

// The high-scoring words the player never found on the final board — the
// end screen's "words you missed", a reason to play again. Found words
// are excluded, so nothing the player already spelled shows up here. The
// whole board is enumerated once with the prefix-pruned solver (a few
// milliseconds), every find is scored, and near-duplicates are collapsed
// by stem, so the end screen shows genuinely distinct high scorers.
//
// The highlights are drawn from the common-word subset (the ~3,400 most
// frequent English words) whenever it yields enough finds: a rare-letter
// oddity that happens to score high must never top the end screen — the
// player should recognise every missed word at a glance. Only when the
// common subset is too thin for the requested count does the full
// dictionary stand in.
export function missedWords(board, wordSet, prefixes, commonWords, foundWords, count) {
  const foundLower = new Set([...foundWords].map((w) => w.toLowerCase()));
  const scored = enumerateBoardWords(board, wordSet, prefixes, 4, 12)
    .filter((entry) => !foundLower.has(entry.word))
    .map((entry) => {
      const letters = entry.path.map((i) => board.cells[i].letter);
      const usesGolden = entry.path.includes(board.goldenIndex);
      const points = scoreBreakdown(entry.word.toUpperCase(), usesGolden, 0, letters).points;
      // golden: the word ran through the golden tile, so its points are
      // tripled — the end screen marks it with a x3 tag, or a +21 next
      // to a +6 looks like broken maths once the board is hidden.
      return { word: entry.word.toUpperCase(), points, path: entry.path, golden: usesGolden };
    })
    .sort((a, b) => b.points - a.points);
  const common = scored.filter((c) => commonWords.has(c.word.toLowerCase()));
  const pool = common.length >= count ? common : scored;
  const out = [];
  for (const candidate of pool) {
    if (out.length >= count) break;
    if (out.some((kept) => sameFind(candidate.word, kept.word))) continue;
    // A candidate that reuses 75%+ of an already-kept word's tile path
    // is the same find on the board, even when the words look different
    // on paper — it wastes a highlight slot on the same tiles.
    const overlap = out.some((kept) => {
      const keptSet = new Set(kept.path);
      const shared = candidate.path.filter((i) => keptSet.has(i)).length;
      return shared / candidate.path.length >= 0.75;
    });
    if (overlap) continue;
    // The tile path rides along so the overlap check above can compare
    // the next candidate against the words already kept; the end screen
    // only reads word/points/golden and ignores it.
    out.push({ word: candidate.word, points: candidate.points, golden: candidate.golden, path: candidate.path });
  }
  return out;
}
