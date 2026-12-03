// TIDEWORDS — screenshot staging.
// One job: put the game into a deterministic state for a screenshot.
// (Extracted from main.js so the game loop stays focused on game state.)
// The functions take an `api` object from main.js so they can start games,
// pick and submit words, anchor tiles, and read the board without owning
// any game state themselves.

import { enumerateBoardWords, isInWashZone, WASH_START_INDEX, CELLS } from './board.js';

// Find a playable word's tile path on the board, using the prefix-pruned
// enumerator (the old blind depth-first search is gone — it burned a
// 20,000-node budget on dead prefixes). minLen/maxLen are counted in
// TILES, matching the old search: the enumerator counts characters, and a
// Qu tile spells two, so the enumeration runs wide (3..15 characters)
// and the tile count is filtered here. Returns the first word found of at
// least minLen and at most maxLen tiles: the search walks every start in
// turn, so one bushy start cannot starve the rest of the board. Words in
// `exclude` are skipped, so a caller staging several words gets a
// different one each time. mustInclude forces the word through one tile
// (the golden tile, for a staged shot that shows a golden-tripled word).
function findWordPath(board, wordSet, prefixes, minLen, exclude = null, mustInclude = -1, maxLen = 8) {
  const entries = enumerateBoardWords(board, wordSet, prefixes, 3, 15);
  for (const entry of entries) {
    if (entry.path.length < minLen || entry.path.length > maxLen) continue;
    if (exclude && exclude.has(entry.word)) continue;
    if (mustInclude >= 0 && !entry.path.includes(mustInclude)) continue;
    return entry.path;
  }
  return null;
}

// Stage a deterministic state for a screenshot: start a seeded game, play
// TWO real words back to back (so the combo meter and COMBO badge show),
// then leave a 4-5 letter word ACTIVELY SELECTED through the golden tile
// (so the path line, the picked tiles and the golden x3 badge all show),
// anchor a bottom-row tile (the golden one when it sits in the washed
// rows), and leave the tide in its 5-second warning zone (so the countdown
// and the water line show). The second staged word is a rescue word when
// one exists (it uses a bottom-row tile), so the anchor charge and the
// "TIDE RESCUE!" note show too.
export function stagePlayShot(api) {
  api.startGame(api.seed);
  api.setTimeLeft(96);
  const staged = new Set();
  const board = api.getBoard();
  const wordSet = api.getWordSet();
  for (let n = 0; n < 2; n++) {
    let path = null;
    if (n === 0) {
      // First word: through the golden tile (so it scores triple).
      path = findWordPath(board, wordSet, api.getPrefixes(), 4, staged, board.goldenIndex, 7);
    } else {
      // Second word: a rescue word if one exists — try each bottom-row
      // tile in turn until one yields a word through the wash zone, then
      // try a 5+ letter word (long words are rescue words wherever they
      // sit). Either one earns an anchor charge, so the anchor button
      // still shows a charge after the staging anchors a tile.
      for (let tile = WASH_START_INDEX; tile < CELLS && !path; tile++) {
        path = findWordPath(board, wordSet, api.getPrefixes(), 4, staged, tile, 7);
      }
      if (!path) path = findWordPath(board, wordSet, api.getPrefixes(), 5, staged, -1, 7);
    }
    if (!path) path = findWordPath(board, wordSet, api.getPrefixes(), 4, staged, -1, 7);
    if (!path) break;
    staged.add(path.map((i) => board.cells[i].letter.toLowerCase()).join(''));
    for (const index of path) api.pickTile(index, 'shot');
    api.submitWord();
  }
  // Leave a 4-5 letter word selected through the golden tile (fall back to
  // any 4-5 letter word when no word runs through it).
  let selected = findWordPath(board, wordSet, api.getPrefixes(), 4, staged, board.goldenIndex, 5);
  if (!selected) selected = findWordPath(board, wordSet, api.getPrefixes(), 4, staged, -1, 5);
  if (selected) {
    for (const index of selected) api.pickTile(index, 'shot');
  }
  // Anchor the golden tile when it sits in the washed rows; otherwise
  // anchor the first tile of the bottom row, so the anchor badge shows.
  const anchorTarget = isInWashZone(board.goldenIndex) ? board.goldenIndex : WASH_START_INDEX;
  api.anchorTile(anchorTarget);
  api.setTideLeft(4);
  api.refreshHud();
}

// Stage the end screen: play SEVEN different real words of 4-7 letters,
// the first one through the golden tile (so the end screen shows a
// golden-tripled word), then run the clock out. Three-letter filler can
// never be the best word of this round: a longer word's length and combo
// multipliers always outscore it.
export function stageEndShot(api) {
  api.startGame(api.seed);
  let played = 0;
  const staged = new Set();
  const step = () => {
    if (played >= 7 || api.getState() !== 'playing') {
      api.setTimeLeft(0);
      api.refreshHud();
      api.endGame();
      return;
    }
    const board = api.getBoard();
    const wordSet = api.getWordSet();
    let path = null;
    if (played === 0) {
      path = findWordPath(board, wordSet, api.getPrefixes(), 4, staged, board.goldenIndex, 7);
    }
    if (!path) path = findWordPath(board, wordSet, api.getPrefixes(), 4, staged, -1, 7);
    if (!path) {
      api.setTimeLeft(0);
      api.refreshHud();
      api.endGame();
      return;
    }
    staged.add(path.map((i) => board.cells[i].letter.toLowerCase()).join(''));
    for (const index of path) api.pickTile(index, 'shot');
    api.submitWord();
    played++;
    setTimeout(step, 120);
  };
  setTimeout(step, 120);
}
