// The letter board for TIDEWORDS.
// One job: own the 5x5 grid — its letters, its golden tile, adjacency, and the
// tide wash that sweeps the bottom row away and drops fresh letters in.

export const SIZE = 5;
export const CELLS = SIZE * SIZE;

// The wash zone: the tide washes away the bottom two rows. Every module
// that talks about "the bottom rows" uses these constants instead of
// hardcoding 2 / 3 / 15 / 10, so the geometry lives in exactly one place.
export const WASH_ROWS = 2;
export const WASH_START_ROW = SIZE - WASH_ROWS; // 3
export const WASH_START_INDEX = WASH_START_ROW * SIZE; // 15
export function isInWashZone(index) {
  return index >= WASH_START_INDEX;
}
// Where a tile above the wash zone lands after the tide: two rows down.
export function shiftIndexAfterTide(index) {
  return index + WASH_ROWS * SIZE;
}

// Weighted letter bag, by rough English frequency. Vowels are plentiful so
// words stay findable; rare letters are scarce.
const BAG =
  'EEEEEEEEEEEE' +
  'AAAAAAAAA' +
  'IIIIIIIII' +
  'OOOOOOOO' +
  'NNNNNN' +
  'RRRRRR' +
  'TTTTTT' +
  'LLLL' +
  'SSSS' +
  'UUUU' +
  'DDDD' +
  'GGG' +
  'BB' +
  'CC' +
  'MM' +
  'PP' +
  'FF' +
  'HH' +
  'VV' +
  'WW' +
  'YY' +
  'K' +
  'J' +
  'X' +
  'Q' +
  'Z';

// Vowels for the playability check. A Qu tile counts as a vowel: it carries
// a U, so a board with Qu is never starved of vowels.
const VOWEL_BAG = 'EEEEAAAAIIIIOOOOUUUU';
const VOWELS = new Set(['A', 'E', 'I', 'O', 'U']);

function isVowelTile(letter) {
  return VOWELS.has(letter) || letter === 'Qu';
}

function drawVowel(rng) {
  return VOWEL_BAG[rng.int(VOWEL_BAG.length)];
}

export function drawLetter(rng) {
  const ch = BAG[rng.int(BAG.length)];
  // A bare Q is almost always a dead tile on a 5x5 grid, so it comes as Qu
  // (standard grid word games): the tile reads "Qu" and plays as Q+U.
  return ch === 'Q' ? 'Qu' : ch;
}

// Keep a board playable: at least 8 vowel tiles in 25, no letter more than
// twice in one column, no letter more than 5 times on the whole board.
// Redraws offending tiles (never the golden or anchored one) until the
// board passes, or 20 passes have run. Called after a fresh deal and after
// every tide wash, so a clumpy draw can never reach the player.
export function fixBoard(board, rng) {
  for (let pass = 0; pass < 20; pass++) {
    let changed = false;
    const vowels = board.cells.filter((c) => isVowelTile(c.letter)).length;
    if (vowels < 8) {
      const cons = board.cells
        .map((c, i) => i)
        .filter((i) => !isVowelTile(board.cells[i].letter) && !board.cells[i].anchored && !board.cells[i].golden);
      if (cons.length > 0) {
        board.cells[cons[rng.int(cons.length)]].letter = drawVowel(rng);
        changed = true;
      }
    }
    for (let c = 0; c < SIZE; c++) {
      const seen = {};
      for (let r = 0; r < SIZE; r++) {
        const i = r * SIZE + c;
        const letter = board.cells[i].letter;
        seen[letter] = (seen[letter] || 0) + 1;
        if (seen[letter] > 2 && !board.cells[i].anchored && !board.cells[i].golden) {
          board.cells[i].letter = drawLetter(rng);
          changed = true;
        }
      }
    }
    const counts = {};
    for (let i = 0; i < CELLS; i++) {
      const letter = board.cells[i].letter;
      counts[letter] = (counts[letter] || 0) + 1;
      if (counts[letter] > 5 && !board.cells[i].anchored && !board.cells[i].golden) {
        board.cells[i].letter = drawLetter(rng);
        changed = true;
      }
    }
    if (!changed) return;
  }
}

export function createBoard(rng) {
  const cells = [];
  for (let i = 0; i < CELLS; i++) {
    cells.push({ letter: drawLetter(rng), golden: false, anchored: false });
  }
  const board = { cells, goldenIndex: -1 };
  fixBoard(board, rng);
  placeGolden(board, rng);
  return board;
}

export function rowOf(index) {
  return Math.floor(index / SIZE);
}

export function isAdjacent(a, b) {
  if (a === b) return false;
  return Math.abs(rowOf(a) - rowOf(b)) <= 1 && Math.abs((a % SIZE) - (b % SIZE)) <= 1;
}

// Move the golden glow to a fresh random tile (never the same tile twice).
// Clears every tile's golden flag first: after a tide the old golden cell
// has moved down a row, so only a full clear keeps exactly one golden tile.
// avoidIndex is the tile the new golden must not be (the previous golden):
// pass it before resetting goldenIndex, or the guard below compares
// against -1 and never fires.
export function placeGolden(board, rng, avoidIndex = -1) {
  for (const cell of board.cells) cell.golden = false;
  let next = rng.int(CELLS);
  let guard = 0;
  while (next === avoidIndex && guard < 10) {
    next = rng.int(CELLS);
    guard++;
  }
  board.goldenIndex = next;
  board.cells[next].golden = true;
}

// The tide: the bottom two rows sink away, every row above falls two steps,
// and two fresh rows of letters drop in at the top. The golden tile is
// re-picked afterwards, so it always sits on a letter that is still on the
// board. Anchored tiles (a Set of indices, usually 0-2) keep their letters
// in place through the wash: the player chose to save them, so the tide
// cannot take them. The anchors are consumed by the tide. If an anchored
// tile was golden, it keeps its golden status: saving the golden letter is
// the whole point of anchoring it. An anchor in the top rows rides the fall
// down two rows and keeps its letter (and its flag) on its own, so only
// wash-zone anchors need pinning. The fresh board is validated (vowels,
// duplicates) so a wash can never leave a dead grid behind.
export function washTide(board, rng, anchorIndices = new Set()) {
  const anchored = new Map();
  for (const i of anchorIndices) {
    anchored.set(i, { letter: board.cells[i].letter, golden: board.cells[i].golden });
  }
  const prevGolden = board.goldenIndex;
  const next = new Array(CELLS);
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      if (r < WASH_ROWS) next[r * SIZE + c] = { letter: drawLetter(rng), golden: false, anchored: false };
      else next[r * SIZE + c] = board.cells[(r - WASH_ROWS) * SIZE + c];
    }
  }
  board.cells = next;
  board.goldenIndex = -1;
  placeGolden(board, rng, prevGolden);
  for (const [i, saved] of anchored) {
    if (!isInWashZone(i)) continue;
    // The anchor sat in the washed rows: pin its letter back in place so
    // the tide cannot take it.
    board.cells[i].letter = saved.letter;
    board.cells[i].anchored = true;
    if (saved.golden) {
      for (const cell of board.cells) cell.golden = false;
      board.cells[i].golden = true;
      board.goldenIndex = i;
    }
  }
  fixBoard(board, rng);
}

// Redraw the two fresh top rows (after a tide left too few playable
// words). The golden and anchored tiles are never redealt, so the golden
// index stays valid. The board is re-validated after the redeal.
export function redealTopRows(board, rng) {
  for (let i = 0; i < WASH_ROWS * SIZE; i++) {
    if (board.cells[i].golden || board.cells[i].anchored) continue;
    board.cells[i] = { letter: drawLetter(rng), golden: false, anchored: false };
  }
  fixBoard(board, rng);
}

// Find a playable word on the board (depth-first, for the screenshot shot
// mode and for a hint). Returns tile indices, or null when nothing fits.
// Returns the FIRST word found of at least minLen and at most maxLen
// letters: the search walks every start in turn with its own node budget,
// so one bushy start cannot starve the rest of the board. Words in
// `exclude` are skipped, so a caller staging several words gets a different
// one each time. mustInclude forces the word through one tile (the golden
// tile, for a staged shot that shows a golden-tripled word).
export function findWordOnBoard(board, wordSet, minLen = 4, exclude = null, mustInclude = -1, maxLen = 8) {
  const perStartBudget = 20000;
  const letters = board.cells.map((cell) => cell.letter.toLowerCase());

  for (let start = 0; start < CELLS; start++) {
    let budget = perStartBudget;
    let found = null;
    const walk = (path, used) => {
      if (found || budget-- <= 0) return;
      if (path.length >= minLen && path.length <= maxLen) {
        const word = path.map((i) => letters[i]).join('');
        if (wordSet.has(word) && !(exclude && exclude.has(word)) && (mustInclude < 0 || path.includes(mustInclude))) {
          found = [...path];
          return;
        }
      }
      if (path.length >= maxLen) return;
      const last = path[path.length - 1];
      for (let n = 0; n < CELLS; n++) {
        if (used.has(n)) continue;
        if (path.length > 0 && !isAdjacent(last, n)) continue;
        used.add(n);
        path.push(n);
        walk(path, used);
        path.pop();
        used.delete(n);
        if (found || budget <= 0) return;
      }
    };
    walk([start], new Set([start]));
    if (found) return found;
  }
  return null;
}
