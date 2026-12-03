// TIDEWORDS — main loop and game state.
// One job: wire everything together. Screens (start / playing / ended), the
// 2-minute timer, the 15-second tide, picking and submitting words, and the
// ?shot= modes that stage screenshots.

import { makeRng, seedFromUrl } from './random.js';
import { loadWordSet, isWord } from './words.js';
import { createBoard, washTide, clearAnchors, isAdjacent, findWordOnBoard, SIZE } from './board.js';
import { createTide, resetTide, tickTide, tideUrgent, tideEnterUrgent } from './tide.js';
import { scoreWord, comboBonus } from './scoring.js';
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

// Stop the 2-minute clock for good. Called when the game ends so the timer
// cannot keep ticking in the background, and when a new game starts.
function stopTimer() {
  if (clockId !== null) {
    clearInterval(clockId);
    clockId = null;
  }
}

function currentWord() {
  return picked.map((i) => board.cells[i].letter).join('');
}

function usesGolden() {
  return picked.includes(board.goldenIndex);
}

function refreshHud() {
  const now = Date.now() / 1000;
  renderer.setHud({
    score,
    timeLeft,
    tideLeft: tide ? tide.left : TIDE_SECONDS,
    tideTotal: TIDE_SECONDS,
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

// Lock one letter against the next tide: the tide becomes a decision
// (which letter is worth saving?) instead of a random wipe. The anchor is
// consumed by the tide it survives.
function anchorTile(index) {
  if (state !== 'playing' || gameOver) return;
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
  if (state !== 'playing' || gameOver) return;
  ensureAudio();
  // Anchor mode: tapping a tile locks it against the next tide instead of
  // picking a letter. One letter per tide; tapping another tile moves it.
  if (anchorMode) {
    anchorTile(index);
    return;
  }
  const at = picked.indexOf(index);
  if (at >= 0) {
    // Dragging over a tile that is already picked does nothing: without this
    // guard a lingering drag would pop the last tile again and again.
    if (kind === 'drag') return;
    // Tapping the last picked tile steps back one letter.
    if (at === picked.length - 1) {
      picked.pop();
      playPick();
    }
    renderer.paintBoard(board, picked);
    renderer.setWordPreview(currentWord(), picked.length ? 'picking' : '');
    return;
  }
  if (picked.length > 0 && !isAdjacent(picked[picked.length - 1], index)) return;
  picked.push(index);
  playPick();
  renderer.paintBoard(board, picked);
  renderer.setWordPreview(currentWord(), 'picking');
}

function submitWord() {
  if (state !== 'playing' || gameOver) return;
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
  const points = scoreWord(word, usesGolden()) + comboBonus(chain);
  score += points;
  found.push({ word, points });
  foundWords.add(word);
  if (word.length > longest.length) longest = word;
  if (!best || points > best.points) best = { word, points };
  renderer.addFoundWord(word, points);
  renderer.floatPoints(`+${points}`);
  renderer.setWordPreview(`${word}  +${points}`, 'valid');
  renderer.setNote(
    chain > 0
      ? `Combo x${chain + 1}! Another word within ${COMBO_WINDOW_SECONDS}s keeps the chain going.`
      : 'Nice! Find another word before the tide comes in.',
  );
  playValid();
  picked = [];
  renderer.paintBoard(board, picked);
  refreshHud();
}

function doTide() {
  playTide();
  const hadPick = picked.length > 0;
  picked = [];
  const savedAnchor = anchorIndex;
  const savedLetter = savedAnchor >= 0 ? board.cells[savedAnchor].letter : null;
  tideAnimating = true;
  renderer.washFlash(() => {
    washTide(board, rng, savedAnchor);
    renderer.paintBoard(board, picked);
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
    hadPick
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
  // eats into the player's remaining time.
  if (tideAnimating) return;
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
// anchor the golden letter (so the anchor mark shows), and leave the tide
// in its 5-second warning zone (so the countdown and the water line show).
function stagePlayShot() {
  startGame(seed);
  timeLeft = 96;
  const staged = new Set();
  for (let n = 0; n < 2; n++) {
    const path = findWordOnBoard(board, wordSet, 3, staged);
    if (!path) break;
    staged.add(path.map((i) => board.cells[i].letter).join('').toLowerCase());
    for (const index of path) pickTile(index, 'shot');
    submitWord();
  }
  anchorTile(board.goldenIndex);
  tide.left = 4;
  refreshHud();
}

// Stage the end screen: play three DIFFERENT real words, then run the clock out.
function stageEndShot() {
  startGame(seed);
  let played = 0;
  const staged = new Set();
  const step = () => {
    if (played >= 3 || state !== 'playing') {
      timeLeft = 0;
      refreshHud();
      endGame();
      return;
    }
    const path = findWordOnBoard(board, wordSet, 3, staged);
    if (!path) {
      timeLeft = 0;
      refreshHud();
      endGame();
      return;
    }
    staged.add(path.map((i) => board.cells[i].letter).join('').toLowerCase());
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
    endPick: () => {},
    cancelPick: () => clearPick(),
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
    renderer.setHelp(true);
  });
  document.getElementById('btn-close-help').addEventListener('click', () => {
    renderer.setHelp(false);
  });
  document.getElementById('btn-submit').addEventListener('click', submitWord);
  document.getElementById('btn-clear').addEventListener('click', () => clearPick());
  document.getElementById('btn-anchor').addEventListener('click', toggleAnchorMode);

  if (shot === 'play') stagePlayShot();
  else if (shot === 'end') stageEndShot();

  // A small handle for automated playtesting (not part of the game UI).
  window.__tidewords = {
    getState: () => ({
      state,
      gameOver,
      score,
      timeLeft: Math.round(timeLeft),
      tideLeft: tide ? Math.round(tide.left) : 0,
      found: found.map((f) => f.word),
      picked: [...picked],
      board: board.cells.map((c) => c.letter).join(''),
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
