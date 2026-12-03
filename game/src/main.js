// TIDEWORDS — main loop and game state.
// One job: wire everything together. Screens (start / playing / ended), the
// 2-minute timer, the 15-second tide, picking and submitting words, and the
// ?shot= modes that stage screenshots.

import { makeRng, seedFromUrl } from './random.js';
import { loadWordSet, isWord } from './words.js';
import { createBoard, washTide, isAdjacent, findWordOnBoard, SIZE } from './board.js';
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
let longest = '';
let best = null;
let clockId = null;
let tideAnimating = false;

function currentWord() {
  return picked.map((i) => board.cells[i].letter).join('');
}

function usesGolden() {
  return picked.includes(board.goldenIndex);
}

function refreshHud() {
  renderer.setHud({
    score,
    timeLeft,
    tideLeft: tide ? tide.left : TIDE_SECONDS,
    tideTotal: TIDE_SECONDS,
    tideUrgent: tide ? tideUrgent(tide) : false,
    combo: chain,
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

function pickTile(index, kind) {
  if (state !== 'playing') return;
  ensureAudio();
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
  if (state !== 'playing') return;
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
  tideAnimating = true;
  renderer.washFlash(() => {
    washTide(board, rng);
    renderer.paintBoard(board, picked);
    tideAnimating = false;
    renderer.pulseGolden(board.goldenIndex);
  });
  renderer.setWordPreview('', '');
  renderer.setNote(
    hadPick
      ? 'The tide washed your letters away — pick a fresh word! New golden letter on the board.'
      : 'The tide washed in — fresh letters on top! New golden letter on the board.',
  );
}

function endGame() {
  state = 'ended';
  if (clockId !== null) {
    clearInterval(clockId);
    clockId = null;
  }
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
  longest = '';
  best = null;
  tideAnimating = false;
  renderer.clearFound();
  renderer.paintBoard(board, picked);
  renderer.setWordPreview('', '');
  renderer.setNote('Pick adjacent letters to spell a word, then SUBMIT.');
  renderer.setHelp(false);
  renderer.showScreen('game');
  state = 'playing';
  refreshHud();
  if (clockId !== null) clearInterval(clockId);
  clockId = setInterval(tick, 100);
}

// Stage a deterministic state for a screenshot: start a seeded game, play
// one real word, and leave its feedback on screen.
function stagePlayShot() {
  startGame(seed);
  timeLeft = 96;
  tide.left = 7;
  refreshHud();
  const path = findWordOnBoard(board, wordSet, 4) ?? findWordOnBoard(board, wordSet, 3);
  if (!path) return;
  for (const index of path) pickTile(index, 'shot');
  submitWord();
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

  if (shot === 'play') stagePlayShot();
  else if (shot === 'end') stageEndShot();

  // A small handle for automated playtesting (not part of the game UI).
  window.__tidewords = {
    getState: () => ({
      state,
      score,
      timeLeft: Math.round(timeLeft),
      tideLeft: tide ? Math.round(tide.left) : 0,
      found: found.map((f) => f.word),
      picked: [...picked],
      board: board.cells.map((c) => c.letter).join(''),
      golden: board.goldenIndex,
    }),
    startGame,
    submitWord,
    pickTile,
  };
}

init();
