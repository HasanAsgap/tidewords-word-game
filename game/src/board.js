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
// The wash itself returns an exact index map (see washTide) because an
// anchor in the wash zone changes where a tile above it lands — a blind
// "+10" shift is wrong whenever a pin holds a column up.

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

// Rare letters are capped: Qu, Z, J and X are worth 8-10 points each,
// so an uncapped draw can put two Zs, a Qu and a J on one board and let
// a single lucky 4-letter word (ZINC = +68) carry 40% of a whole round.
// At most 1 of each, and at most 3 rare tiles on the board at once.
const RARE_LETTERS = new Set(['Qu', 'Z', 'J', 'X']);

// Keep a board playable: at least 8 vowel tiles in 25, no letter more than
// twice in one column, no letter more than 5 times on the whole board.
// Redraws offending tiles (never the golden or anchored one) until the
// board passes, or 20 passes have run. Called after a fresh deal and after
// every tide wash, so a clumpy draw can never reach the player.
//
// mutableIndices (optional): when given, ONLY those tiles may be redrawn.
// turnOverTiles passes the tiles a word just spent, so a board-guard
// redraw can never silently swap a letter on a tile the player did not
// use — a player planning their next combo word must not have a letter
// changed under their eyes with no animation. A guard that cannot be
// satisfied inside the mutable set simply leaves the board as it is.
export function fixBoard(board, rng, mutableIndices = null) {
  const mutable = mutableIndices ? new Set(mutableIndices) : null;
  const canChange = (i) => !mutable || mutable.has(i);
  for (let pass = 0; pass < 20; pass++) {
    let changed = false;
    const vowels = board.cells.filter((c) => isVowelTile(c.letter)).length;
    if (vowels < 8) {
      const cons = board.cells
        .map((c, i) => i)
        .filter((i) => !isVowelTile(board.cells[i].letter) && !board.cells[i].anchored && !board.cells[i].golden && canChange(i));
      if (cons.length > 0) {
        board.cells[cons[rng.int(cons.length)]].letter = drawVowel(rng);
        changed = true;
      }
    }
    const rareCounts = {};
    let rareTotal = 0;
    for (let i = 0; i < CELLS; i++) {
      const letter = board.cells[i].letter;
      if (!RARE_LETTERS.has(letter)) continue;
      rareTotal++;
      rareCounts[letter] = (rareCounts[letter] || 0) + 1;
      // A second Qu/Z/J/X, or a fourth rare tile of any kind, is redrawn:
      // the board never hands the player a lucky jackpot of rare letters.
      if ((rareCounts[letter] > 1 || rareTotal > 3) && !board.cells[i].anchored && !board.cells[i].golden && canChange(i)) {
        board.cells[i].letter = drawLetter(rng);
        changed = true;
      }
    }
    for (let c = 0; c < SIZE; c++) {
      const seen = {};
      for (let r = 0; r < SIZE; r++) {
        const i = r * SIZE + c;
        const letter = board.cells[i].letter;
        seen[letter] = (seen[letter] || 0) + 1;
        if (seen[letter] > 2 && !board.cells[i].anchored && !board.cells[i].golden && canChange(i)) {
          board.cells[i].letter = drawLetter(rng);
          changed = true;
        }
      }
    }
    const counts = {};
    for (let i = 0; i < CELLS; i++) {
      const letter = board.cells[i].letter;
      counts[letter] = (counts[letter] || 0) + 1;
      if (counts[letter] > 5 && !board.cells[i].anchored && !board.cells[i].golden && canChange(i)) {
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
  const board = { cells, goldenIndex: -1, blockedAnchors: [] };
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

// The tiles touching one tile (up to 8, fewer on an edge or in a corner).
// The board solver walks these instead of scanning all 25 cells and
// testing adjacency, so a full-board enumeration stays in the single
// milliseconds.
export function neighbors(index) {
  const r = rowOf(index);
  const c = index % SIZE;
  const out = [];
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const nr = r + dr;
      const nc = c + dc;
      if (nr >= 0 && nr < SIZE && nc >= 0 && nc < SIZE) out.push(nr * SIZE + nc);
    }
  }
  return out;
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
// the whole point of anchoring it. The fresh board is validated (vowels,
// duplicates) so a wash can never leave a dead grid behind.
//
// Returns an exact index map: old cell index -> new cell index, or -1
// when the tile was washed away. The caller remaps a surviving pick with
// this single source of truth instead of predicting positions — a pick
// above an anchored tile lands wherever the column actually put it, never
// where a blind "+10" guess says it should be.
//
// A pinned anchor blocks its column: the letters above it fall until
// they stack up behind the pin, in the three contiguous slots directly
// above it — a faller never passes through a pin, and no faller is ever
// deleted. The pin flashes in the wash (see board.blockedAnchors), so
// the hold is visible instead of silent.
//
// replenishGolden: when the tide was NOT earned back by a rescue word
// (or a called tide, which counts as one), a golden tile in the wash
// zone is washed away without replacement — the tide has real teeth.
// A golden in the safe rows rides the tide down and stays golden: the
// tide only washes the bottom two rows, so it cannot take a letter it
// never touches. An anchored golden tile still survives (the anchor
// saved it), and a later rescue word re-picks a golden tile when there
// is none.
export function washTide(board, rng, anchorIndices = new Set(), replenishGolden = true) {
  const anchored = new Map();
  for (const i of anchorIndices) {
    if (!isInWashZone(i)) continue;
    anchored.set(i, { letter: board.cells[i].letter, golden: board.cells[i].golden });
  }
  const prevGolden = board.goldenIndex;
  const next = new Array(CELLS);
  const indexMap = new Map();
  // Wash-zone anchors that held a column up this tide (the pin changed
  // where the fallers landed, so the column visibly stacked behind it).
  // The renderer flashes them so the hold is visible instead of silent.
  const blocked = new Set();
  for (let c = 0; c < SIZE; c++) {
    // The three letters above the wash zone, top to bottom, that fall.
    const fallers = [board.cells[c], board.cells[SIZE + c], board.cells[2 * SIZE + c]];
    // The lowest pinned row in this column, or SIZE when there is no pin:
    // a faller can never pass through a pin, so the three fallers land
    // in the three contiguous slots directly ABOVE the lowest pin,
    // bottom-up — the lowest faller takes the slot just above the pin.
    // With no pin the slots are rows 2, 3 and 4 (the classic two-row
    // fall); with a pin at row 4 they are rows 1, 2 and 3; with a pin
    // at row 3 they are rows 0, 1 and 2 — the fallers stay put and only
    // the row below the pin is washed. Either way the three slots always
    // fit all three fallers exactly, so no faller is ever deleted and no
    // tile ever teleports through a pin.
    const pinnedRows = [];
    for (let r = WASH_START_ROW; r < SIZE; r++) {
      if (anchored.has(r * SIZE + c)) pinnedRows.push(r);
    }
    const lowestPin = pinnedRows.length > 0 ? Math.min(...pinnedRows) : SIZE;
    for (let k = 0; k < fallers.length; k++) {
      const from = (fallers.length - 1 - k) * SIZE + c;
      const to = (lowestPin - 1 - k) * SIZE + c;
      next[to] = fallers[fallers.length - 1 - k];
      indexMap.set(from, to);
    }
    // Rows above the landing zone get fresh letters.
    for (let r = 0; r < lowestPin - WASH_ROWS - 1; r++) {
      next[r * SIZE + c] = { letter: drawLetter(rng), golden: false, anchored: false };
    }
    // Wash-zone rows below the lowest pin are washed away and refilled
    // with fresh letters.
    for (let r = lowestPin + 1; r < SIZE; r++) {
      const i = r * SIZE + c;
      if (!anchored.has(i)) {
        next[i] = { letter: drawLetter(rng), golden: false, anchored: false };
        indexMap.set(i, -1);
      }
    }
    // Pinned anchors keep their letter: the slot is filled NOW, not left
    // a hole for later — the board must be complete before the golden is
    // re-picked, because placeGolden and fixBoard both walk every cell
    // (a hole crashes them). The golden flag is restored after the
    // re-pick below, when a saved golden tile is known.
    for (const [i, saved] of anchored) {
      if (i % SIZE === c) {
        next[i] = { letter: saved.letter, golden: false, anchored: true };
        indexMap.set(i, i);
      }
    }
    // Every other wash-zone tile is washed away outright.
    for (let r = WASH_START_ROW; r < SIZE; r++) {
      const i = r * SIZE + c;
      if (!anchored.has(i)) indexMap.set(i, -1);
    }
    // A pin in this column held the fallers up instead of letting them
    // fall through: flash it so the hold is visible.
    if (pinnedRows.length > 0) {
      for (const i of anchored.keys()) {
        if (i % SIZE === c) blocked.add(i);
      }
    }
  }
  board.cells = next;
  board.goldenIndex = -1;
  placeGolden(board, rng, prevGolden);
  for (const [i, saved] of anchored) {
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
  // The golden follows its tile. A golden in the safe rows rides the
  // tide down: the tide only washes the bottom two rows, so it cannot
  // take a letter it never touches — the glow moves to the tile's new
  // spot (indexMap), rescued or not. A golden in the wash zone is
  // washed away on an unrescued tide without replacement: the tide has
  // real teeth. A rescue word, a called tide, or an anchor saves it
  // (the re-pick above stands), and a later rescue word re-picks a
  // golden tile when there is none (see submitWord).
  const goldenAnchored = [...anchored.values()].some((saved) => saved.golden);
  const prevGoldenInWash = prevGolden >= WASH_START_INDEX;
  if (!goldenAnchored && prevGolden !== -1 && !prevGoldenInWash) {
    const landed = indexMap.get(prevGolden);
    for (const cell of board.cells) cell.golden = false;
    if (landed !== undefined && landed >= 0) {
      board.cells[landed].golden = true;
      board.goldenIndex = landed;
    } else {
      board.goldenIndex = -1;
    }
  } else if (!replenishGolden && !goldenAnchored) {
    for (const cell of board.cells) cell.golden = false;
    board.goldenIndex = -1;
  }
  board.blockedAnchors = [...blocked];
  fixBoard(board, rng);
  return indexMap;
}

// Redraw the slots the tide just drew (after a wash left too few
// playable words). onlyIndices is the set of freshly drawn slots from
// the wash (see doTide): only those may be redrawn, so a redeal can
// never destroy a surviving tile — a blind rewrite of Rows 0-1 would
// wipe the fallers stacked above a Row-3 anchor. The golden and
// anchored tiles are never redealt, so the golden index stays valid.
// The board is re-validated after the redeal, and the re-validation is
// restricted to the same slots, so it cannot swap a surviving letter
// either.
export function redealTopRows(board, rng, onlyIndices = null) {
  const targets = onlyIndices
    ? [...onlyIndices]
    : Array.from({ length: WASH_ROWS * SIZE }, (_, i) => i);
  for (const i of targets) {
    if (board.cells[i].golden || board.cells[i].anchored) continue;
    board.cells[i] = { letter: drawLetter(rng), golden: false, anchored: false };
  }
  fixBoard(board, rng, onlyIndices ? new Set(targets) : null);
}

// Enumerate every playable word on the board, fast. Unlike
// findWordOnBoard (one word, first hit), this walks the whole grid once
// and returns every word of minLen..maxLen letters together with its tile
// path, so callers can rank real finds instead of taking whatever the
// search stumbles on first. The walk prunes a branch the moment its
// letters stop being a prefix of any real word (the prefix set from
// words.js), so dead branches die in one step instead of burning a node
// budget: a full 5x5 enumeration takes a few milliseconds, not the
// 20,000-node budget a blind depth-first search chews through on dead
// prefixes. That is what makes this safe to call inside doTide() — the
// tide can never stall the main thread on a board search.
export function enumerateBoardWords(board, wordSet, prefixes, minLen = 4, maxLen = 12) {
  const results = [];
  const letters = board.cells.map((cell) => cell.letter.toLowerCase());
  const visited = new Array(CELLS).fill(false);
  const path = [];

  function dfs(index, current) {
    if (current.length > maxLen) return;
    visited[index] = true;
    path.push(index);
    const next = current + letters[index];
    if (next.length >= minLen && wordSet.has(next)) {
      results.push({ word: next, path: [...path] });
    }
    // Prune: if these letters do not start any real word, no longer word
    // down this branch can be real either, so stop here.
    if (next.length < maxLen && prefixes.has(next)) {
      for (const n of neighbors(index)) {
        if (!visited[n]) dfs(n, next);
      }
    }
    path.pop();
    visited[index] = false;
  }

  for (let start = 0; start < CELLS; start++) dfs(start, '');
  return results;
}
