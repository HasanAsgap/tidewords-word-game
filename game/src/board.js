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
    cells.push({ letter: drawLetter(rng), golden: false });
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
export function placeGolden(board, rng) {
  if (board.goldenIndex >= 0) board.cells[board.goldenIndex].golden = false;
  let next = rng.int(CELLS);
  let guard = 0;
  while (next === board.goldenIndex && guard < 10) {
    next = rng.int(CELLS);
    guard++;
  }
  board.goldenIndex = next;
  board.cells[next].golden = true;
}

// The tide: the bottom row sinks away, every row above falls one step, and a
// fresh row of letters drops in at the top. Returns the indices that left.
export function washTide(board, rng) {
  const gone = [];
  for (let c = 0; c < SIZE; c++) gone.push((SIZE - 1) * SIZE + c);
  const next = new Array(CELLS);
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      if (r === 0) next[c] = { letter: drawLetter(rng), golden: false };
      else next[r * SIZE + c] = board.cells[(r - 1) * SIZE + c];
    }
  }
  board.cells = next;
  board.goldenIndex = -1;
  placeGolden(board, rng);
  return gone;
}

// Find a playable word on the board (depth-first, for the screenshot shot
// mode and for a hint). Returns tile indices, or null when nothing fits.
// Returns the FIRST word found of at least minLen letters: the search walks
// every start in turn with its own node budget, so one bushy start cannot
// starve the rest of the board.
export function findWordOnBoard(board, wordSet, minLen = 4) {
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
        if (wordSet.has(word)) {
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
