// The letter board for TIDEWORDS.
// One job: own the 5x5 grid — its letters, its golden tile, adjacency, and the
// tide wash that sweeps the bottom row away and drops fresh letters in.

export const SIZE = 5;
export const CELLS = SIZE * SIZE;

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

export function drawLetter(rng) {
  return BAG[rng.int(BAG.length)];
}

export function createBoard(rng) {
  const cells = [];
  for (let i = 0; i < CELLS; i++) {
    cells.push({ letter: drawLetter(rng), golden: false, anchored: false });
  }
  const board = { cells, goldenIndex: -1 };
  placeGolden(board, rng);
  return board;
}

export function rowOf(index) {
  return Math.floor(index / SIZE);
}

export function colOf(index) {
  return index % SIZE;
}

export function isAdjacent(a, b) {
  if (a === b) return false;
  return Math.abs(rowOf(a) - rowOf(b)) <= 1 && Math.abs(colOf(a) - colOf(b)) <= 1;
}

// Move the golden glow to a fresh random tile (never the same tile twice).
// Clears every tile's golden flag first: after a tide the old golden cell
// has moved down a row, so only a full clear keeps exactly one golden tile.
export function placeGolden(board, rng) {
  for (const cell of board.cells) cell.golden = false;
  let next = rng.int(CELLS);
  let guard = 0;
  while (next === board.goldenIndex && guard < 10) {
    next = rng.int(CELLS);
    guard++;
  }
  board.goldenIndex = next;
  board.cells[next].golden = true;
}

// The tide: the bottom two rows sink away, every row above falls two steps,
// and two fresh rows of letters drop in at the top. Returns the indices that
// left. The golden tile is re-picked afterwards, so it always sits on a
// letter that is still on the board. An anchored tile (anchorIndex >= 0)
// keeps its letter in place through the wash: the player chose to save it,
// so the tide cannot take it. The anchor is consumed by the tide.
export function washTide(board, rng, anchorIndex = -1) {
  const gone = [];
  for (let r = SIZE - 2; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) gone.push(r * SIZE + c);
  }
  const anchoredLetter = anchorIndex >= 0 ? board.cells[anchorIndex].letter : null;
  const next = new Array(CELLS);
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      if (r < 2) next[r * SIZE + c] = { letter: drawLetter(rng), golden: false, anchored: false };
      else next[r * SIZE + c] = board.cells[(r - 2) * SIZE + c];
    }
  }
  board.cells = next;
  board.goldenIndex = -1;
  placeGolden(board, rng);
  if (anchorIndex >= 0 && anchoredLetter !== null && anchorIndex >= (SIZE - 2) * SIZE) {
    // The anchor sat in the washed rows: pin its letter back in place so
    // the tide cannot take it. An anchor in the top rows rides the fall
    // down two rows and keeps its letter (and its flag) on its own.
    board.cells[anchorIndex].letter = anchoredLetter;
    board.cells[anchorIndex].anchored = true;
  }
  return gone;
}

// Clear every anchor flag (called once the tide has consumed the anchor).
export function clearAnchors(board) {
  for (const cell of board.cells) cell.anchored = false;
}

// Find a playable word on the board (depth-first, for the screenshot shot
// mode and for a hint). Returns tile indices, or null when nothing fits.
// Returns the FIRST word found of at least minLen letters: the search walks
// every start in turn with its own node budget, so one bushy start cannot
// starve the rest of the board. Words in `exclude` are skipped, so a caller
// staging several words gets a different one each time.
export function findWordOnBoard(board, wordSet, minLen = 4, exclude = null) {
  const maxLen = 8;
  const perStartBudget = 20000;
  const letters = board.cells.map((cell) => cell.letter.toLowerCase());

  for (let start = 0; start < CELLS; start++) {
    let budget = perStartBudget;
    let found = null;
    const walk = (path, used) => {
      if (found || budget-- <= 0) return;
      if (path.length >= minLen) {
        const word = path.map((i) => letters[i]).join('');
        if (wordSet.has(word) && !(exclude && exclude.has(word))) {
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
