// TIDEWORDS — main loop and game state.
// One job: wire everything together. Screens (start / playing / ended), the
// 2-minute timer, the 15-second tide, picking and submitting words, and the
// ?shot= modes that stage screenshots.

import { makeRng, seedFromUrl } from './random.js';
import { loadWordSet, isWord } from './words.js';
import { createBoard, washTide, redealTopRows, clearAnchors, isAdjacent, findWordOnBoard, rowOf } from './board.js';
import { createTide, tickTide, tideUrgent, tideEnterUrgent, tideFraction } from './tide.js';
import { scoreBreakdown, formatMultiplier } from './scoring.js';
import { createRenderer } from './render.js';
import { attachInput } from './input.js';
import { ensureAudio, playPick, playValid, playInvalid, playTide, playWarning, playEnd } from './audio.js';

const GAME_SECONDS = 120;
const TIDE_SECONDS = 15;
const COMBO_WINDOW_SECONDS = 5;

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
let lastSubmitAt = 0;
let comboDeadline = 0; // seconds (Date.now()/1000) until the combo window closes
let longest = '';
let best = null;
let clockId = null;
let tideAnimating = false;
let anchorIndex = -1; // the tile locked against the next tide, or -1
let anchorMode = false; // true while the player is choosing a tile to anchor
let helpOpen = false; // true while the help panel is open: the clock pauses
let helpOpenedAt = 0; // wall seconds when the help panel was opened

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

// The chain the next submit would build: a word within 5 seconds of the
// last one continues the chain, so the preview can show the live formula.
function prospectiveChain() {
  const now = Date.now() / 1000;
  return now - lastSubmitAt <= COMBO_WINDOW_SECONDS && found.length > 0 ? chain + 1 : 0;
}

function previewFormula(word) {
  if (!word) return '';
  return scoreBreakdown(word, usesGolden(), prospectiveChain()).formula;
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
  const now = Date.now() / 1000;
  renderer.setHud({
    score,
    timeLeft,
    tideLeft: tide ? tide.left : TIDE_SECONDS,
    tideTotal: TIDE_SECONDS,
    tideFrac: tide ? tideFraction(tide) : 1,
    tideUrgent: tide ? tideUrgent(tide) : false,
    combo: chain,
    comboLeft: Math.max(0, comboDeadline - now),
    comboTotal: COMBO_WINDOW_SECONDS,
    foundCount: found.length,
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
function setHelpOpen(open) {
  if (open === helpOpen) return;
  const now = Date.now() / 1000;
  if (open) {
    helpOpen = true;
    helpOpenedAt = now;
  } else {
    helpOpen = false;
    if (comboDeadline > 0) comboDeadline += now - helpOpenedAt;
  }
  renderer.setHelp(open);
}

// Lock one letter against the next tide: the tide becomes a decision
// (which letter is worth saving?) instead of a random wipe. The anchor is
// consumed by the tide it survives. Only the bottom two rows can be
// anchored: they are the rows the tide actually washes away, so anchoring
// a safe top-row letter would be a false promise.
function anchorTile(index) {
  if (state !== 'playing' || gameOver) return;
  if (rowOf(index) < 3) {
    renderer.setNote('Anchor only saves letters in the bottom two rows — the tide only washes those away.');
    return;
  }
  clearAnchors(board);
  board.cells[index].anchored = true;
  anchorIndex = index;
  anchorMode = false;
  renderer.setAnchorMode(false);
  renderer.paintBoard(board, picked);
  renderer.setNote(
    `⚓ "${board.cells[index].letter}" is anchored — it survives the next tide.`,
  );
}

function toggleAnchorMode() {
  if (state !== 'playing' || gameOver) return;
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
  const now = Date.now() / 1000;
  const quick = now - lastSubmitAt <= COMBO_WINDOW_SECONDS && found.length > 0;
  chain = quick ? chain + 1 : 0;
  lastSubmitAt = now;
  // Every word opens a fresh 5-second combo window; the meter drains from here.
  comboDeadline = now + COMBO_WINDOW_SECONDS;
  const breakdown = scoreBreakdown(word, usesGolden(), chain);
  const points = breakdown.points;
  score += points;
  found.push({ word, points });
  foundWords.add(word);
  if (word.length > longest.length) longest = word;
  if (!best || points > best.points) best = { word, points };
  renderer.addFoundWord(word, points);
  renderer.floatPoints(`+${points}`);
  renderer.setWordPreview(word, 'valid', breakdown.formula);
  renderer.setNote(
    chain > 0
      ? `Combo x${formatMultiplier(breakdown.comboMult)}! Another word within ${COMBO_WINDOW_SECONDS}s keeps the chain going.`
      : 'Nice! Find another word before the tide comes in.',
  );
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
  // open, so reading the rules never costs time.
  if (tideAnimating || helpOpen) return;
  timeLeft -= 0.1;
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
  lastSubmitAt = 0;
  comboDeadline = 0;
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

// Stage a deterministic state for a screenshot: start a seeded game, play
// TWO real words back to back (so the combo meter and COMBO badge show),
// then leave a 4-5 letter word ACTIVELY SELECTED through the golden tile
// (so the path line, the picked tiles and the golden x3 badge all show),
// anchor a bottom-row tile (the golden one when it sits in the washed
// rows), and leave the tide in its 5-second warning zone (so the countdown
// and the water line show).
function stagePlayShot() {
  startGame(seed);
  timeLeft = 96;
  const staged = new Set();
  for (let n = 0; n < 2; n++) {
    const path = findWordOnBoard(board, wordSet, 4, staged, -1, 7);
    if (!path) break;
    staged.add(path.map((i) => board.cells[i].letter.toLowerCase()).join(''));
    for (const index of path) pickTile(index, 'shot');
    submitWord();
  }
  // Leave a 4-5 letter word selected through the golden tile (fall back to
  // any 4-5 letter word when no word runs through it).
  let selected = findWordOnBoard(board, wordSet, 4, staged, board.goldenIndex, 5);
  if (!selected) selected = findWordOnBoard(board, wordSet, 4, staged, -1, 5);
  if (selected) {
    for (const index of selected) pickTile(index, 'shot');
  }
  // Anchor the golden tile when it sits in the washed rows; otherwise
  // anchor the first tile of the bottom row, so the anchor badge shows.
  const anchorTarget = rowOf(board.goldenIndex) >= 3 ? board.goldenIndex : 20;
  anchorTile(anchorTarget);
  tide.left = 4;
  refreshHud();
}

// Stage the end screen: play SEVEN different real words of 4-7 letters,
// the first one through the golden tile (so the end screen shows a
// golden-tripled word), then run the clock out. Three-letter filler can
// never be the best word of this round.
function stageEndShot() {
  startGame(seed);
  let played = 0;
  const staged = new Set();
  const step = () => {
    if (played >= 7 || state !== 'playing') {
      timeLeft = 0;
      refreshHud();
      endGame();
      return;
    }
    let path = null;
    if (played === 0) {
      path = findWordOnBoard(board, wordSet, 4, staged, board.goldenIndex, 7);
    }
    if (!path) path = findWordOnBoard(board, wordSet, 4, staged, -1, 7);
    if (!path) {
      timeLeft = 0;
      refreshHud();
      endGame();
      return;
    }
    staged.add(path.map((i) => board.cells[i].letter.toLowerCase()).join(''));
    for (const index of path) pickTile(index, 'shot');
    submitWord();
    played++;
    setTimeout(step, 120);
  };
  setTimeout(step, 120);
}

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

  if (shot === 'play') stagePlayShot();
  else if (shot === 'end') stageEndShot();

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
      chain,
      comboLeft: Math.max(0, comboDeadline - Date.now() / 1000),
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
