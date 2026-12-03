// TIDEWORDS — main loop and game state.
// One job: wire everything together. Screens (start / playing / ended), the
// 2-minute timer, the 15-second tide, picking and submitting words, anchor
// charges and tide-rescue rewards. Screenshot staging lives in staging.js.

import { makeRng, seedFromUrl } from './random.js';
import { loadWordSet, isWord } from './words.js';
import { createBoard, washTide, redealTopRows, clearAnchors, isAdjacent, findWordOnBoard, rowOf } from './board.js';
import { createTide, tickTide, tideUrgent, tideEnterUrgent, tideFraction } from './tide.js';
import { scoreBreakdown, formatMultiplier, comboMultiplier } from './scoring.js';
import { createRenderer } from './render.js';
import { attachInput } from './input.js';
import { ensureAudio, playPick, playValid, playInvalid, playTide, playWarning, playEnd } from './audio.js';
import { stagePlayShot, stageEndShot } from './staging.js';

const GAME_SECONDS = 120;
const TIDE_SECONDS = 15;
const COMBO_WINDOW_SECONDS = 5;
const TIDE_PUSHBACK_SECONDS = 3; // a rescue word pushes the tide back this far
const MAX_ANCHOR_CHARGES = 2; // a player can bank at most two anchors

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seed = seedFromUrl();

let wordSet = null;
let renderer = null;
let state = 'loading'; // loading | start | playing | ended
let gameOver = false; // true once the game has ended: input is blocked
let board = null;
let rng = null;
let tide = null;
let picked = [];
let score = 0;
let timeLeft = GAME_SECONDS;
let found = [];
let foundWords = new Set();
let chain = 0;
// The combo window is a single paused-aware countdown, not a wall-clock
// deadline: it only drains inside tick(), and tick() returns early while
// the game is paused (help open, tide animating), so opening help can
// never silently kill a combo, and there is no second wall-clock value
// (lastSubmitAt) to drift out of sync with it. 0 means the window is shut.
let comboLeft = 0;
let anchorCharges = 1; // one free anchor to start; more are earned, never free
let longest = '';
let best = null;
let clockId = null;
let tideAnimating = false;
let anchorIndex = -1; // the tile locked against the next tide, or -1
let anchorMode = false; // true while the player is choosing a tile to anchor
let helpOpen = false; // true while the help panel is open: the clock pauses

// Stop the 2-minute clock for good. Called when the game ends so the timer
// cannot keep ticking in the background, and when a new game starts.
function stopTimer() {
  if (clockId !== null) {
    clearInterval(clockId);
    clockId = null;
  }
}

function currentWord() {
  // The Qu tile spells as QU, so the word stays one case throughout.
  return picked.map((i) => board.cells[i].letter.toUpperCase()).join('');
}

function usesGolden() {
  return picked.includes(board.goldenIndex);
}

// The chain the next submit would build: a word while the combo window
// is still open continues the chain, so the preview can show the live
// formula. 0 means the next word starts a fresh chain.
function prospectiveChain() {
  return comboLeft > 0 && found.length > 0 ? chain + 1 : 0;
}

// The picked tiles' letters, in order — scoring reads tiles, not
// characters, so the Qu tile scores 10 (not Q 10 + U 1 = 11).
function pickedLetters() {
  return picked.map((i) => board.cells[i].letter);
}

function previewFormula(word) {
  if (!word) return '';
  return scoreBreakdown(word, usesGolden(), prospectiveChain(), pickedLetters()).formula;
}

function refreshPreview() {
  const word = currentWord();
  renderer.setWordPreview(word, word ? 'picking' : '', previewFormula(word));
}

// Count the distinct playable words of at least minLen letters on the
// board (up to maxCount). A board with fewer than 3 is redealt, so every
// game — and every post-tide board — has several real words to find.
function countWords(boardToCheck, minLen, maxCount) {
  const exclude = new Set();
  let n = 0;
  while (n < maxCount) {
    const path = findWordOnBoard(boardToCheck, wordSet, minLen, exclude);
    if (!path) break;
    exclude.add(path.map((i) => boardToCheck.cells[i].letter.toLowerCase()).join(''));
    n++;
  }
  return n;
}

function refreshHud() {
  const pc = prospectiveChain();
  renderer.setHud({
    score,
    timeLeft,
    tideLeft: tide ? tide.left : TIDE_SECONDS,
    tideTotal: TIDE_SECONDS,
    tideFrac: tide ? tideFraction(tide) : 1,
    tideUrgent: tide ? tideUrgent(tide) : false,
    combo: chain,
    // The badge shows the ACTUAL multiplier the next word would get
    // (e.g. "COMBO x1.5"), the same number the preview formula shows —
    // never the chain count dressed up as a multiplier.
    comboLabel: pc > 0 ? `COMBO ×${formatMultiplier(comboMultiplier(pc))}` : '',
    comboLeft,
    comboTotal: COMBO_WINDOW_SECONDS,
    foundCount: found.length,
    anchorCharges,
  });
}

function clearPick(silent = false) {
  picked = [];
  renderer.paintBoard(board, picked);
  if (!silent) {
    renderer.setWordPreview('', '');
    renderer.setNote('');
  }
}

// Open or close the help panel. The clock (and the tide, and the combo
// window) pauses while it is open, so reading the rules never costs time.
// The pause is enforced by tick() returning early while helpOpen is true,
// so there is nothing to shift or resync when the panel closes: the
// comboLeft countdown simply does not drain while the player is reading.
function setHelpOpen(open) {
  if (open === helpOpen) return;
  helpOpen = open;
  renderer.setHelp(open);
}

// A "rescue word" is one that fights the tide: 5+ letters, or any word
// using a tile in the bottom two rows (the rows the tide washes away).
// Spelling one pushes the tide back and earns an anchor charge, so play
// — not the clock — decides how long a letter survives.
function isRescueWord(word, indices) {
  return word.length >= 5 || indices.some((i) => rowOf(i) >= 3);
}

// Lock one letter against the next tide: the tide becomes a decision
// (which letter is worth saving?) instead of a random wipe. The anchor is
// consumed by the tide it survives, and it COSTS one anchor charge — a
// charge is earned by spelling a rescue word, and every game starts with
// exactly one. Only the bottom two rows can be anchored: they are the
// rows the tide actually washes away, so anchoring a safe top-row letter
// would be a false promise.
function anchorTile(index) {
  if (state !== 'playing' || gameOver) return;
  if (rowOf(index) < 3) {
    renderer.setNote('Anchor only saves letters in the bottom two rows — the tide only washes those away.');
    return;
  }
  if (anchorCharges <= 0) {
    renderer.setNote('No anchor charges left — spell a rescue word (5+ letters, or a word using the bottom rows) to earn one.');
    return;
  }
  anchorCharges -= 1;
  clearAnchors(board);
  board.cells[index].anchored = true;
  anchorIndex = index;
  anchorMode = false;
  renderer.setAnchorMode(false);
  renderer.paintBoard(board, picked);
  renderer.setNote(
    `⚓ "${board.cells[index].letter}" is anchored — it survives the next tide.`,
  );
  refreshHud();
}

function toggleAnchorMode() {
  if (state !== 'playing' || gameOver) return;
  if (!anchorMode && anchorCharges <= 0) {
    renderer.setNote('No anchor charges left — spell a rescue word (5+ letters, or a word using the bottom rows) to earn one.');
    return;
  }
  anchorMode = !anchorMode;
  renderer.setAnchorMode(anchorMode);
  if (anchorMode) {
    renderer.setNote('Tap a letter to anchor it — it survives the next tide.');
  } else {
    renderer.setNote('');
  }
}

function pickTile(index, kind) {
  if (state !== 'playing' || gameOver || tideAnimating) return;
  ensureAudio();
  // Anchor mode: tapping a tile locks it against the next tide instead of
  // picking a letter. One letter per tide; tapping another tile moves it.
  if (anchorMode) {
    anchorTile(index);
    return;
  }
  const at = picked.indexOf(index);
  if (at >= 0) {
    // Dragging back over the tile before the last one steps back one
    // letter, so a drag can correct itself; dragging over any other
    // already-picked tile does nothing.
    if (kind === 'drag') {
      if (at === picked.length - 2) {
        picked.pop();
        playPick();
      }
    } else if (at === picked.length - 1) {
      // Tapping the last picked tile steps back one letter.
      picked.pop();
      playPick();
    }
    renderer.paintBoard(board, picked);
    refreshPreview();
    return;
  }
  if (picked.length > 0 && !isAdjacent(picked[picked.length - 1], index)) return;
  picked.push(index);
  playPick();
  renderer.paintBoard(board, picked);
  refreshPreview();
}

// Releasing a drag that spanned 3+ tiles submits the word, so dragging a
// word and letting go scores it. A tap, or a short drag, never submits:
// tap-to-pick plus the SUBMIT button still works as before.
function endPick(dragSpan) {
  if (state !== 'playing' || gameOver || tideAnimating) return;
  if ((dragSpan || 0) >= 3 && picked.length >= 3) submitWord();
}

function submitWord() {
  if (state !== 'playing' || gameOver || tideAnimating) return;
  const word = currentWord();
  if (picked.length < 3) {
    renderer.setNote('Too short — words need 3 or more letters.');
    return;
  }
  if (!isWord(wordSet, word)) {
    renderer.setWordPreview(word, 'invalid');
    renderer.setNote(`"${word}" is not in the dictionary — try another word.`);
    playInvalid();
    picked = [];
    renderer.paintBoard(board, picked);
    setTimeout(() => {
      if (state === 'playing' && picked.length === 0) {
        renderer.setWordPreview('', '');
        renderer.setNote('');
      }
    }, 900);
    return;
  }
  if (foundWords.has(word)) {
    renderer.setWordPreview(word, 'invalid');
    renderer.setNote(`"${word}" was ALREADY FOUND — no points for repeats.`);
    playInvalid();
    picked = [];
    renderer.paintBoard(board, picked);
    setTimeout(() => {
      if (state === 'playing' && picked.length === 0) {
        renderer.setWordPreview('', '');
        renderer.setNote('');
      }
    }, 900);
    return;
  }
  // A quick word (while the combo window is open) extends the chain; a
  // slow one restarts it. Either way the submit opens a fresh 5-second
  // combo window, counted down by tick(), not by the wall clock.
  const quick = comboLeft > 0 && found.length > 0;
  chain = quick ? chain + 1 : 0;
  comboLeft = COMBO_WINDOW_SECONDS;
  const rescue = isRescueWord(word, picked);
  const breakdown = scoreBreakdown(word, usesGolden(), chain, pickedLetters());
  const points = breakdown.points;
  score += points;
  found.push({ word, points });
  foundWords.add(word);
  if (word.length > longest.length) longest = word;
  if (!best || points > best.points) best = { word, points };
  renderer.addFoundWord(word, points);
  renderer.floatPoints(`+${points}`);
  renderer.setWordPreview(word, 'valid', breakdown.formula);
  // A rescue word fights the tide: it pushes the tide back 3 seconds and
  // earns an anchor charge (up to the 2-charge bank), so the player who
  // spells well gets to decide which letters live.
  let note;
  if (rescue) {
    tide.left = Math.min(tide.left + TIDE_PUSHBACK_SECONDS, TIDE_SECONDS);
    const before = anchorCharges;
    anchorCharges = Math.min(anchorCharges + 1, MAX_ANCHOR_CHARGES);
    const gain = anchorCharges > before ? ' +1 anchor charge' : ' (anchor bank full)';
    note = `🌊 TIDE RESCUE! The tide is pushed back ${TIDE_PUSHBACK_SECONDS}s${gain}.`;
    if (chain > 0) note += ` Combo ×${formatMultiplier(breakdown.comboMult)}!`;
  } else if (chain > 0) {
    note = `Combo ×${formatMultiplier(breakdown.comboMult)}! Another word within ${COMBO_WINDOW_SECONDS}s keeps the chain going.`;
  } else {
    note = 'Nice! Find another word before the tide comes in.';
  }
  renderer.setNote(note);
  playValid();
  picked = [];
  renderer.paintBoard(board, picked);
  refreshHud();
}

function doTide() {
  playTide();
  // A word picked entirely above the waterline rides the tide down two
  // rows instead of being wiped: its tiles fall, so its indices move +10.
  // A word that touched the washed rows is broken and cleared. The
  // anchored tile, if it was picked, stays where it is.
  const hadPick = picked.length > 0;
  const wordBefore = hadPick ? currentWord() : '';
  let pickSurvives = false;
  if (hadPick) {
    const mapped = [];
    pickSurvives = true;
    for (const i of picked) {
      if (i === anchorIndex && i >= 15) mapped.push(i);
      else if (i < 15) mapped.push(i + 10);
      else pickSurvives = false;
    }
    if (pickSurvives) picked = mapped;
    else picked = [];
  }
  const savedAnchor = anchorIndex;
  const savedLetter = savedAnchor >= 0 ? board.cells[savedAnchor].letter : null;
  tideAnimating = true;
  renderer.washFlash(board, () => {
    washTide(board, rng, savedAnchor);
    // A wash must never leave a dead board: if fewer than 3 real words of
    // 4+ letters survive, redeal the two fresh rows and check again.
    for (let attempt = 0; attempt < 3 && countWords(board, 4, 3) < 3; attempt++) {
      redealTopRows(board, rng);
    }
    // The wash and the redeal can rewrite a tile the surviving pick was
    // standing on (a picked tile mapping onto the anchored tile, or a
    // tile redrawn by the board fixer). If the word no longer reads the
    // same, the pick is broken and must be cancelled — otherwise the
    // player is holding a word that silently mutated.
    if (pickSurvives && hadPick) {
      const wordAfter = picked.map((i) => board.cells[i].letter.toUpperCase()).join('');
      if (wordAfter !== wordBefore) {
        picked = [];
        pickSurvives = false;
        renderer.setWordPreview('', '');
        renderer.setNote('The tide washed your letters away — pick a fresh word! New golden letter on the board.');
      }
    }
    renderer.paintBoard(board, picked);
    renderer.dropIn(board);
    if (pickSurvives) refreshPreview();
    tideAnimating = false;
    renderer.pulseGolden(board.goldenIndex);
    // The anchor is consumed by the tide it survived: clear it a moment
    // later, once the player has seen the saved letter stay put. Only
    // clear when no newer anchor was placed in the meantime.
    if (savedAnchor >= 0) {
      anchorIndex = -1;
      setTimeout(() => {
        if (board && anchorIndex === -1) {
          clearAnchors(board);
          renderer.paintBoard(board, picked);
        }
      }, 1200);
    }
  });
  // The wash ends any anchor-mode selection: a tap after the wash must
  // pick a letter, not silently anchor one the player did not mean to.
  anchorMode = false;
  renderer.setAnchorMode(false);
  renderer.setWordPreview('', '');
  renderer.setNote(
    pickSurvives
      ? 'Your word rode the tide down — keep spelling!'
      : hadPick
        ? 'The tide washed your letters away — pick a fresh word! New golden letter on the board.'
        : savedAnchor >= 0
          ? `The tide washed in — your anchored "${savedLetter}" survived! New golden letter on the board.`
          : 'The tide washed in — fresh letters on top! New golden letter on the board.',
  );
}

function endGame() {
  state = 'ended';
  gameOver = true;
  stopTimer();
  playEnd();
  renderer.fillEndStats({ score, words: found.length, longest, best, found });
  renderer.showScreen('end');
}

function tick() {
  if (state !== 'playing') return;
  // The clock freezes while the tide animation runs, so the wash never
  // eats into the player's remaining time, and while the help panel is
  // open, so reading the rules never costs time. The combo window is
  // counted down here too, so it freezes with the same pause — there is
  // exactly one countdown, and it is paused-aware by construction.
  if (tideAnimating || helpOpen) return;
  timeLeft -= 0.1;
  if (comboLeft > 0) {
    comboLeft = Math.max(0, comboLeft - 0.1);
    // The moment the window shuts, the chain is gone: the badge never
    // stays frozen on screen after the bar disappears.
    if (comboLeft <= 0) chain = 0;
  }
  if (timeLeft <= 0) {
    timeLeft = 0;
    refreshHud();
    endGame();
    return;
  }
  if (tickTide(tide, 0.1)) doTide();
  else if (tideEnterUrgent(tide)) playWarning();
  refreshHud();
}

function startGame(gameSeed) {
  rng = makeRng(gameSeed);
  board = createBoard(rng);
  // A fresh board must have several real words to find: redeal until at
  // least 3 words of 4+ letters are on it (at most 10 deals).
  for (let attempt = 0; attempt < 10 && countWords(board, 4, 3) < 3; attempt++) {
    board = createBoard(rng);
  }
  tide = createTide(TIDE_SECONDS);
  picked = [];
  score = 0;
  timeLeft = GAME_SECONDS;
  found = [];
  foundWords = new Set();
  chain = 0;
  comboLeft = 0;
  anchorCharges = 1; // every game starts with exactly one anchor charge
  longest = '';
  best = null;
  tideAnimating = false;
  anchorIndex = -1;
  anchorMode = false;
  gameOver = false;
  helpOpen = false;
  renderer.setAnchorMode(false);
  renderer.clearFound();
  renderer.paintBoard(board, picked);
  renderer.setWordPreview('', '');
  renderer.setNote('Pick adjacent letters to spell a word, then SUBMIT.');
  renderer.setHelp(false);
  renderer.showScreen('game');
  state = 'playing';
  refreshHud();
  stopTimer();
  clockId = setInterval(tick, 100);
}

// The staging API: the small surface staging.js needs to stage a
// screenshot (start games, pick and submit words, anchor tiles, read the
// board) without owning any game state. The staging functions live in
// staging.js; main.js stays focused on game state.
const stagingApi = {
  seed,
  startGame,
  pickTile,
  submitWord,
  anchorTile,
  endGame,
  refreshHud,
  getBoard: () => board,
  getWordSet: () => wordSet,
  getState: () => state,
  setTimeLeft: (n) => { timeLeft = n; },
  setTideLeft: (n) => { if (tide) tide.left = n; },
};

async function init() {
  renderer = createRenderer();
  wordSet = await loadWordSet();

  // A fresh board behind the start screen so the game is ready instantly.
  rng = makeRng(seed);
  board = createBoard(rng);
  tide = createTide(TIDE_SECONDS);
  renderer.buildBoard(attachInput({
    pick: pickTile,
    endPick,
    submit: submitWord,
    clear: () => clearPick(),
    // Escape unwinds one layer at a time: close help first, then cancel
    // anchor mode, and only then clear the pick.
    cancel: () => {
      if (helpOpen) setHelpOpen(false);
      else if (anchorMode) {
        anchorMode = false;
        renderer.setAnchorMode(false);
        renderer.setNote('');
      } else clearPick();
    },
  }).tileHandlers);
  renderer.paintBoard(board, picked);
  renderer.setWordPreview('', '');
  renderer.showScreen('start');
  state = 'start';

  document.getElementById('btn-play').addEventListener('click', () => {
    ensureAudio();
    startGame((Date.now() % 2147483647) >>> 0);
  });
  document.getElementById('btn-again').addEventListener('click', () => {
    ensureAudio();
    startGame((Date.now() % 2147483647) >>> 0);
  });
  document.getElementById('btn-help').addEventListener('click', () => {
    setHelpOpen(true);
  });
  document.getElementById('btn-close-help').addEventListener('click', () => {
    setHelpOpen(false);
  });
  document.getElementById('btn-submit').addEventListener('click', submitWord);
  document.getElementById('btn-clear').addEventListener('click', () => clearPick());
  document.getElementById('btn-anchor').addEventListener('click', toggleAnchorMode);

  if (shot === 'play') stagePlayShot(stagingApi);
  else if (shot === 'end') stageEndShot(stagingApi);

  // A small handle for automated playtesting (not part of the game UI).
  // The board is an array of tile letters (25 entries; a Qu tile is one
  // entry, "Qu"), so a test can map tile indices to letters exactly.
  window.__tidewords = {
    getState: () => ({
      state,
      gameOver,
      score,
      timeLeft: Math.round(timeLeft),
      tideLeft: tide ? Math.round(tide.left) : 0,
      found: found.map((f) => f.word),
      picked: [...picked],
      board: board.cells.map((c) => c.letter),
      golden: board.goldenIndex,
      anchor: anchorIndex,
      anchorMode,
      anchorCharges,
      chain,
      comboLeft,
    }),
    startGame,
    submitWord,
    pickTile,
    anchorTile,
    toggleAnchorMode,
    stopTimer,
  };
}

init();
