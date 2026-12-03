// TIDEWORDS — main loop and game state.
// One job: wire everything together. Screens (start / playing / ended), the
// 2-minute timer, the 15-second tide, picking and submitting words, anchor
// charges and tide-rescue rewards. Screenshot staging lives in staging.js.

import { makeRng, seedFromUrl } from './random.js';
import { loadWordSet, loadPrefixes, loadCommonWords, isWord } from './words.js';
import { createBoard, washTide, redealTopRows, placeGolden, isAdjacent, enumerateBoardWords, drawLetter, fixBoard, isInWashZone, CELLS } from './board.js';
import { createTide, tickTide, tideUrgent, tideEnterUrgent, tideFraction, tidePushBack } from './tide.js';
import { rescueValue, tideIntervalFor, missedWords, TIDE_SECONDS } from './rules.js';
import { loadBest, saveBest } from './best.js';
import { scoreBreakdown, formatMultiplier, comboMultiplier } from './scoring.js';
import { createRenderer } from './render.js';
import { attachInput } from './input.js';
import { ensureAudio, playPick, playValid, playInvalid, playTide, playWarning, playEnd, playRescue, playGolden, playAnchor, playSpeedUp, toggleMute } from './audio.js';
// Screenshot staging is NOT imported statically: it is only needed when
// ?shot= is present, so it loads lazily in init() and stays out of the
// main game bundle the player downloads.

const GAME_SECONDS = 120;
const COMBO_WINDOW_SECONDS = 5;
const MAX_ANCHOR_CHARGES = 2; // a player can bank at most two anchors

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seed = seedFromUrl();

let wordSet = null;
let prefixes = null; // every string that starts at least one real word (words.js)
let commonWords = null; // the ~3,400 most frequent words (words.js): the
// end screen's missed-word highlights are drawn from this subset, so the
// player only ever sees ordinary, recognisable words there.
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
let rescues = 0; // rescue words spelled this round (for the end screen)
let maxCombo = 0; // highest chain level reached this round
let clockId = null;
let tideAnimating = false;
let anchorIndices = new Set(); // tiles locked against the next tide
let anchorMode = false; // true while the player is choosing a tile to anchor
// Anchor mode freezes the combo window, but only for a short grace: the
// player gets time to make the signature tactical decision without the
// 5-second clock draining, and cannot abuse the freeze as an infinite
// pause. 2.5s of freeze, then the window drains normally again.
let anchorFreezeLeft = 0;
const ANCHOR_FREEZE_SECONDS = 2.5;
let helpOpen = false; // true while the help panel is open: the clock pauses
// Whether the tide has been fought back since the last wash. An
// unrescued tide has real teeth: it breaks the active combo chain, and a
// golden tile in the wash zone is washed away without replacement (a
// golden in the safe rows rides the tide down and stays golden — see
// washTide). A rescue word sets this; a called tide sets it too (the
// player already paid 2s of clock + their combo + an 8s cooldown, so
// calling the tide to escape a dead board must not secretly punish its
// intended use). The wash clears it.
let tideRescued = false;
// Calling the tide early is a trade-off, not a free reroll: it resets
// the combo chain, costs 2 seconds of round clock, and needs 8 seconds
// to recharge before it can be called again — so it escapes a truly dead
// board instead of farming fresh letters and golden tiles.
let callTideCooldown = 0;
const CALL_TIDE_COOLDOWN_SECONDS = 8;
const CALL_TIDE_CLOCK_COST_SECONDS = 2;
// Every setTimeout this file schedules is tagged with the round it belongs
// to. Starting a new game bumps roundId, so a stale callback (a wash
// finishing after a restart, an anchor clearing after a new game) can never
// touch the new round's board: it checks the tag first and bails out.
let roundId = 0;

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
  // Compact pills next to the formula, so the player sees at a glance
  // what this word is worth and whether it rescues: the length bonus, the
  // golden triple, the combo multiplier, the rescue, or that it was
  // already found (no points for repeats).
  const pills = [];
  if (word) {
    if (word.length >= 5) pills.push({ label: '5+ ×2', kind: '' });
    if (usesGolden()) pills.push({ label: 'GOLD ×3', kind: 'gold' });
    const pc = prospectiveChain();
    if (pc > 0) pills.push({ label: `COMBO ×${formatMultiplier(comboMultiplier(pc))}`, kind: '' });
    if (rescueValue(word, picked) > 0) pills.push({ label: 'RESCUE', kind: 'rescue' });
    if (foundWords.has(word)) pills.push({ label: 'USED', kind: 'used' });
  }
  renderer.setWordPreview(word, word ? 'picking' : '', previewFormula(word), pills);
}

// Count the distinct playable words of at least minLen letters on the
// board (up to maxCount). A board with fewer than 3 is redealt, so every
// game — and every post-tide board — has several real words to find.
// Enumerating the whole board with the prefix-pruned solver takes a few
// milliseconds, so this is safe to call inside doTide(): the tide can
// never stall the main thread on a board search.
function countWords(boardToCheck, minLen, maxCount) {
  return Math.min(enumerateBoardWords(boardToCheck, wordSet, prefixes, minLen).length, maxCount);
}

function refreshHud() {
  const pc = prospectiveChain();
  renderer.setHud({
    score,
    timeLeft,
    tideLeft: tide ? tide.left : TIDE_SECONDS,
    // The tide interval only changes when a wash resets the clock (see
    // doTide), so the bar is measured against the interval in force,
    // not the opening 15s — and it can never stall mid-countdown.
    tideTotal: tide ? tide.interval : TIDE_SECONDS,
    tideFrac: tide ? tideFraction(tide) : 1,
    tideUrgent: tide ? tideUrgent(tide) : false,
    combo: chain,
    // The badge shows the PROSPECTIVE multiplier the next word would
    // get, labelled NEXT (e.g. "NEXT ×1.5") — the same number the
    // preview formula shows — never a bare "COMBO ×1.5", which reads as
    // a second, contradictory Best combo next to the sidebar's
    // "Best combo: ×1.25".
    comboLabel: pc > 0 ? `NEXT ×${formatMultiplier(comboMultiplier(pc))}` : '',
    comboLeft,
    comboTotal: COMBO_WINDOW_SECONDS,
    foundCount: found.length,
    anchorCharges,
    rescues,
    maxCombo,
    tideCooldown: callTideCooldown,
  });
}

function clearPick(silent = false) {
  // Blocked while help is open: the panel freezes the game, and the
  // player must not be able to act around it.
  if (helpOpen) return;
  picked = [];
  renderer.paintBoard(board, picked);
  if (!silent) {
    renderer.setWordPreview('', '');
    renderer.setNote('');
  }
}

// Backspace pops only the last letter, so a typo costs one letter, not
// the whole word. (Dragging back over the previous tile does the same;
// see pickTile.)
function popPick() {
  if (state !== 'playing' || gameOver || tideAnimating) return;
  if (helpOpen) return;
  if (picked.length === 0) return;
  picked.pop();
  playPick(picked.length);
  renderer.paintBoard(board, picked);
  refreshPreview();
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

// Lock letters against the next tide: the tide becomes a decision (which
// letters are worth saving?) instead of a random wipe. Anchoring COSTS one
// anchor charge — a charge is earned by spelling a rescue word, and every
// game starts with exactly one (bank max 2). Several tiles can be anchored
// at once: the anchors live in a Set, so saving a second tile never
// destroys the first, and tapping an already-anchored tile costs nothing.
// Only the bottom two rows can be anchored: they are the rows the tide
// actually washes away, so anchoring a safe top-row letter would be a
// false promise.
function anchorTile(index) {
  if (state !== 'playing' || gameOver || tideAnimating) return;
  if (helpOpen) return;
  if (!isInWashZone(index)) {
    renderer.setNote('Anchor only saves letters in the bottom two rows — the tide only washes those away.');
    return;
  }
  if (anchorIndices.has(index)) {
    renderer.setNote(`"${board.cells[index].letter}" is already anchored — tap a different letter to save another one.`);
    return;
  }
  if (anchorCharges <= 0) {
    renderer.setNote('No anchor charges left — spell a rescue word (5+ letters, or 4+ letters using the bottom rows) to earn one.');
    return;
  }
  anchorCharges -= 1;
  board.cells[index].anchored = true;
  anchorIndices.add(index);
  anchorMode = false;
  renderer.setAnchorMode(false);
  renderer.paintBoard(board, picked);
  renderer.setNote(
    `"${board.cells[index].letter}" is anchored — it survives the next tide.`,
  );
  playAnchor();
  refreshHud();
}

function toggleAnchorMode() {
  if (state !== 'playing' || gameOver || tideAnimating) return;
  if (helpOpen) return;
  if (!anchorMode && anchorCharges <= 0) {
    renderer.setNote('No anchor charges left — spell a rescue word (5+ letters, or 4+ letters using the bottom rows) to earn one.');
    return;
  }
  anchorMode = !anchorMode;
  renderer.setAnchorMode(anchorMode);
  if (anchorMode) {
    // Entering anchor mode freezes the combo window for a short grace
    // (2.5s): the player is making the signature tactical decision, and
    // the 5-second clock must not drain while they choose a tile.
    anchorFreezeLeft = ANCHOR_FREEZE_SECONDS;
    renderer.setNote('Tap a bottom-row letter to anchor it — it survives the next tide.');
  } else {
    anchorFreezeLeft = 0;
    renderer.setNote('');
  }
}

function pickTile(index, kind) {
  // Returns false when the tap must not start a drag: the game is not
  // running, the tide is animating, help is open, or the tap was consumed
  // by anchor mode (a tap that anchors a tile must never also start
  // selecting letters if the pointer drifts). Anything else returns true.
  if (state !== 'playing' || gameOver || tideAnimating) return false;
  if (helpOpen) return false;
  ensureAudio();
  // Anchor mode: tapping a tile locks it against the next tide instead of
  // picking a letter. The tap is consumed here — no drag starts from it.
  if (anchorMode) {
    anchorTile(index);
    return false;
  }
  const at = picked.indexOf(index);
  if (at >= 0) {
    // Dragging back over the tile before the last one steps back one
    // letter, so a drag can correct itself; dragging over any other
    // already-picked tile does nothing.
    if (kind === 'drag') {
      if (at === picked.length - 2) {
        picked.pop();
        playPick(picked.length);
      }
    } else if (at === picked.length - 1) {
      // Tapping the last picked tile steps back one letter.
      picked.pop();
      playPick(picked.length);
    }
    renderer.paintBoard(board, picked);
    refreshPreview();
    return true;
  }
  if (picked.length > 0 && !isAdjacent(picked[picked.length - 1], index)) return false;
  picked.push(index);
  playPick(picked.length);
  renderer.paintBoard(board, picked);
  refreshPreview();
  return true;
}

// Releasing a drag that spelled a word submits it, so dragging a word and
// letting go scores it. A tap, or a short drag, never submits: tap-to-pick
// plus the SUBMIT button still works as before. The length is measured on
// the word, not the tile count — a 2-tile drag spelling "QUI" (the Qu tile
// plus one letter) is a real 3-letter word and submits too.
function endPick(dragSpan) {
  if (state !== 'playing' || gameOver || tideAnimating) return;
  if (helpOpen) return;
  if ((dragSpan || 0) >= 2 && currentWord().length >= 3) submitWord();
}

// Spelling a word turns the board over: every tile the word used is
// replaced by a fresh letter dropping in. Letters are finite now —
// spelling a word spends its tiles, so a good cluster drains and fresh
// letters arrive because the player spelled, not because they waited for
// the tide. Stalling the tide protects an active setup instead of freezing
// a dead grid, and camping one static cluster to spam morphological
// variants stops working (the variants' tiles are gone after the first
// word). A used anchored tile loses its anchor: the anchor was spent
// saving it once. The fresh letters respect the board guards (fixBoard:
// vowel ratio, duplicate caps), and the board must still hold several
// playable 4+ letter words — if the first redraw leaves fewer than 3, the
// replaced tiles are drawn once more.
function turnOverTiles(usedIndices) {
  for (const i of usedIndices) {
    if (anchorIndices.has(i)) {
      anchorIndices.delete(i);
      board.cells[i].anchored = false;
    }
  }
  // The fresh letters respect the board guards (fixBoard: vowel ratio,
  // duplicate caps, rare-letter caps), and the board must still hold
  // several playable 4+ letter words — if a redraw leaves fewer than 3,
  // the replaced tiles are drawn again, up to 4 attempts (matching the
  // post-tide redeal in doTide()).
  for (let attempt = 0; attempt < 4; attempt++) {
    for (const i of usedIndices) {
      board.cells[i] = { letter: drawLetter(rng), golden: false, anchored: false };
    }
    // The board-guard redraws only touch the tiles this word just spent:
    // a guard that cannot be satisfied inside the spent set leaves the
    // rest of the board alone, so a letter the player is planning around
    // is never silently swapped with no animation.
    fixBoard(board, rng, usedIndices);
    if (countWords(board, 4, 3) >= 3) break;
  }
}

function submitWord() {
  if (state !== 'playing' || gameOver || tideAnimating) return;
  if (helpOpen) return;
  const word = currentWord();
  // The minimum is measured on the word's letters, not the tile count: a
  // 2-tile word built on the Qu tile ("QUI") is 3 letters and counts.
  if (word.length < 3) {
    renderer.setNote('Too short — words need 3 or more letters.');
    return;
  }
  if (!isWord(wordSet, word)) {
    renderer.setWordPreview(word, 'invalid');
    renderer.setNote(`"${word}" is not in the dictionary — try another word.`);
    playInvalid();
    picked = [];
    renderer.paintBoard(board, picked);
    const round = roundId;
    setTimeout(() => {
      if (round !== roundId) return;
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
    const round = roundId;
    setTimeout(() => {
      if (round !== roundId) return;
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
  if (chain > maxCombo) maxCombo = chain;
  comboLeft = COMBO_WINDOW_SECONDS;
  const usedGolden = usesGolden();
  const rescueSecs = rescueValue(word, picked);
  const rescue = rescueSecs > 0;
  const breakdown = scoreBreakdown(word, usedGolden, chain, pickedLetters());
  const points = breakdown.points;
  score += points;
  found.push({ word, points });
  foundWords.add(word);
  if (word.length > longest.length) longest = word;
  if (!best || points > best.points) best = { word, points };
  renderer.addFoundWord(word, points);
  renderer.floatPoints(`+${points}`);
  renderer.setWordPreview(word, 'valid', breakdown.formula);
  const usedIndices = [...picked];
  // The word's tiles turn over first: a used golden tile is consumed
  // (its fresh letter is drawn here, golden flag cleared), and only then
  // does the golden move to a fresh tile — never the same tile twice, and
  // never onto a tile that was just spent.
  turnOverTiles(usedIndices);
  // The golden tile is consumed by the word that used it: it moves to a
  // fresh tile right away (never the same tile twice), so one golden tile
  // can never be farmed forever by spamming anagrams around it. The new
  // golden pulses so the player sees it move.
  if (usedGolden) {
    placeGolden(board, rng, board.goldenIndex);
    renderer.pulseGolden(board.goldenIndex);
  }
  // A rescue word fights the tide: it pushes the tide back (2s for a
  // 4-letter wash-zone word, 4s for a 5+ letter word) and earns an anchor
  // charge (up to the 2-charge bank), so the player who spells well gets
  // to decide which letters live. It also marks the tide as rescued: the
  // next wash keeps the combo alive and re-picks the golden tile (see
  // doTide). And when an earlier unrescued tide washed the golden away,
  // a rescue word brings it back right away.
  let note;
  if (rescue) {
    rescues++;
    tideRescued = true;
    tidePushBack(tide, rescueSecs);
    if (board.goldenIndex === -1) {
      placeGolden(board, rng);
      renderer.pulseGolden(board.goldenIndex);
    }
    const before = anchorCharges;
    anchorCharges = Math.min(anchorCharges + 1, MAX_ANCHOR_CHARGES);
    const gain = anchorCharges > before ? ' +1 anchor charge' : ' (anchor bank full)';
    note = `TIDE RESCUE! The tide is pushed back ${rescueSecs}s${gain}.`;
    if (chain > 0) note += ` Combo ×${formatMultiplier(breakdown.comboMult)}!`;
  } else if (chain > 0) {
    note = `Combo ×${formatMultiplier(breakdown.comboMult)}! Another word within ${COMBO_WINDOW_SECONDS}s keeps the chain going.`;
  } else {
    note = 'Nice! Find another word before the tide comes in.';
  }
  renderer.setNote(note);
  // Every valid word sounds like what it was: a rescue word gets the
  // rising triad, a golden word the chime, and only an ordinary word
  // the plain two-note blip — so a TIDE RESCUE! and a GOLD ×3 bomb are
  // heard, not just read.
  if (rescue) playRescue();
  else if (usedGolden) playGolden();
  else playValid();
  picked = [];
  renderer.paintBoard(board, picked);
  renderer.dropInTiles(usedIndices);
  refreshHud();
}

// Call the tide early: wash the board now, when the player wants fresh
// letters, instead of waiting for the countdown to end. Spelling turns
// the board over tile by tile; calling the tide turns the whole board
// over at once. The wash runs IMMEDIATELY (doTide, right now) — the
// tide timer is reset by the wash itself, so there is no 1s "TIDE IN
// 1s!" flash, no urgent waterline flicker, and input locks at once
// (doTide sets tideAnimating before the animation starts).
//
// Calling the tide is a trade-off, not a free reroll: it resets the
// combo chain, costs 2 seconds of round clock, and needs 8 seconds to
// recharge. A player who spams it to fish for golden tiles pays for
// every wash in combo and clock, so it escapes a truly dead board
// instead of farming fresh letters. It counts as a rescue (the player
// already paid for the wash), so the golden tile is kept.
function callTide() {
  if (state !== 'playing' || gameOver || tideAnimating) return;
  if (helpOpen) return;
  if (callTideCooldown > 0) {
    renderer.setNote(`CALL TIDE is recharging — ${Math.ceil(callTideCooldown)}s left.`);
    return;
  }
  chain = 0;
  comboLeft = 0;
  timeLeft = Math.max(0, timeLeft - CALL_TIDE_CLOCK_COST_SECONDS);
  callTideCooldown = CALL_TIDE_COOLDOWN_SECONDS;
  // A called tide counts as a rescue: the player paid for the wash, so
  // the golden tile is kept instead of washed away (see doTide).
  tideRescued = true;
  refreshHud();
  if (timeLeft <= 0) {
    endGame();
    return;
  }
  doTide();
}

function doTide() {
  playTide();
  // The tide clock resets HERE, on the wash — never mid-countdown.
  // The interval is set from the elapsed time, so the next wash comes
  // sooner in minute two (15s, then 12s after 40s, then 10s after 80s).
  // Setting it every tick instead would shrink the interval under a
  // running countdown and stall the tide bar (left can exceed the new
  // interval, so the fraction clamps to 100% while the label still
  // counts down). A shorter interval is announced: the speed-up cue
  // sounds now and the wash note says so, so the faster metronome is
  // never silent.
  const newInterval = tideIntervalFor(GAME_SECONDS - timeLeft);
  const spedUp = newInterval < tide.interval;
  tide.interval = newInterval;
  tide.left = newInterval;
  if (spedUp) playSpeedUp();
  // The tide has real teeth: a wash nobody fought back for breaks the
  // active combo chain, and a golden tile in the wash zone is washed
  // away without replacement (a golden in the safe rows rides the tide
  // down and stays golden — see washTide). A rescued tide — or a tide
  // the player called themselves, who already paid 2s + combo + 8s
  // cooldown for it — keeps the combo alive and the golden. The combo
  // break is decided now, before the wash lands, so the note can say
  // so — the chain is already gone by the time the new board paints.
  const rescued = tideRescued;
  const comboBroken = !rescued && chain > 0;
  if (!rescued) {
    chain = 0;
    comboLeft = 0;
  }
  tideRescued = false;
  // A word picked entirely above the waterline rides the tide down
  // instead of being wiped: its tiles fall, so their indices move. A
  // word that touched the washed rows is broken and cleared. An anchored
  // tile in the wash zone stays where it is. The exact landing spots are
  // only known once the wash runs (an anchor in the wash zone changes
  // where the tiles above it land), so the pick is remapped INSIDE the
  // wash callback from the index map washTide returns — never from a
  // blind "+10" prediction made before the wash.
  const hadPick = picked.length > 0;
  const wordBefore = hadPick ? currentWord() : '';
  const pickedBefore = [...picked];
  const savedAnchors = [...anchorIndices];
  const savedLetters = savedAnchors.map((i) => board.cells[i].letter);
  anchorIndices = new Set();
  const round = roundId;
  tideAnimating = true;
  renderer.washFlash(board, () => {
    if (round !== roundId) return;
    const indexMap = washTide(board, rng, new Set(savedAnchors), rescued);
    // The wash's fresh letters are the cells no faller or anchor landed
    // on (the complement of the index map's landing spots). A wash must
    // never leave a dead board: if fewer than 3 real words of 4+ letters
    // survive, redeal those fresh slots and check again — never the
    // whole top rows, which would destroy surviving tiles stacked above
    // a Row-3 anchor.
    const landed = new Set();
    for (const to of indexMap.values()) if (to >= 0) landed.add(to);
    const freshIndices = new Set();
    for (let i = 0; i < CELLS; i++) if (!landed.has(i)) freshIndices.add(i);
    for (let attempt = 0; attempt < 3 && countWords(board, 4, 3) < 3; attempt++) {
      redealTopRows(board, rng, freshIndices);
    }
    // Remap the pick from the wash's own index map: every surviving tile
    // lands exactly where the column put it, and a tile the wash took
    // breaks the word. The redeal only touches the two fresh top rows,
    // so it can never move a picked tile — but the board fixer inside
    // the wash can redraw a letter, so the word is still checked
    // afterwards: if it no longer reads the same, the pick is broken
    // and must be cancelled, otherwise the player is holding a word
    // that silently mutated.
    let pickSurvives = false;
    if (hadPick) {
      const mapped = [];
      pickSurvives = true;
      for (const i of pickedBefore) {
        const target = indexMap.get(i);
        if (target === undefined || target === -1) {
          pickSurvives = false;
          break;
        }
        mapped.push(target);
      }
      if (pickSurvives) {
        picked = mapped;
        const wordAfter = picked.map((i) => board.cells[i].letter.toUpperCase()).join('');
        if (wordAfter !== wordBefore) pickSurvives = false;
      }
      if (!pickSurvives) picked = [];
    }
    // The anchors are consumed by the tide they survived: their flags
    // clear right now, the moment the wash lands — the anchor is spent.
    // The saved letters stay visible for a moment through a CSS flash
    // class on the tile (not through the board flag), so calling the
    // tide again immediately can never skip the wash flash on a tile
    // whose anchor is already gone.
    for (const i of savedAnchors) board.cells[i].anchored = false;
    renderer.paintBoard(board, picked);
    renderer.dropIn(board);
    renderer.flashBlocked(board);
    renderer.flashSpentAnchors(savedAnchors);
    if (pickSurvives) refreshPreview();
    else renderer.setWordPreview('', '');
    tideAnimating = false;
    renderer.pulseGolden(board.goldenIndex);
    // The preview is only cleared when the pick was broken by the wash.
    // A pick that rode the tide down keeps its word on screen through
    // the 450ms wash — clearing it first would flash an empty preview
    // mid-drag. The note says what the wash did, and appends the stakes:
    // an unrescued tide broke the combo, and the golden letter washed
    // away with it.
    let note;
    if (pickSurvives) note = 'Your word rode the tide down — keep spelling!';
    else if (hadPick) note = 'The tide washed your letters away — pick a fresh word!';
    else if (savedAnchors.length > 0) note = `The tide washed in — your anchored ${savedLetters.map((l) => `"${l}"`).join(' and ')} survived!`;
    else note = 'The tide washed in — fresh letters on top!';
    if (comboBroken) note += ' The unrescued tide broke your combo!';
    if (!rescued && board.goldenIndex === -1) note += ' The golden letter washed away — it was in the bottom rows. A rescue word brings it back.';
    if (spedUp) note += ` The tide is speeding up — next wash in ${newInterval}s!`;
    renderer.setNote(note);
    refreshHud();
  });
  // The wash ends any anchor-mode selection: a tap after the wash must
  // pick a letter, not silently anchor one the player did not mean to.
  anchorMode = false;
  anchorFreezeLeft = 0;
  renderer.setAnchorMode(false);
}

function endGame() {
  state = 'ended';
  gameOver = true;
  stopTimer();
  playEnd();
  // Personal bests survive across rounds in localStorage: the best score
  // and the longest word this browser has ever seen (see best.js — a
  // missing or unreadable store just means the bests stay per-round).
  const personalBest = loadBest();
  // The badges are computed BEFORE the stored bests are updated, so a
  // new record is still visible as one: the end screen shows "NEW BEST"
  // next to Total score / Longest word instead of repeating the same
  // numbers twice in their own rows.
  const isNewBest = score > (personalBest.score || 0);
  const isNewLongest = longest.length > (personalBest.longest || '').length;
  if (isNewBest) personalBest.score = score;
  if (isNewLongest) personalBest.longest = longest;
  saveBest(personalBest);
  renderer.fillEndStats({
    score,
    words: found.length,
    longest,
    best,
    found,
    isNewBest,
    isNewLongest,
    rescues,
    maxCombo,
    missed: missedWords(board, wordSet, prefixes, commonWords, foundWords, 3),
  });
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
  // The Call Tide recharge drains with the game clock: it pauses during
  // the wash animation and while help is open, like everything else the
  // clock owns, so 8 seconds of recharge means 8 seconds of play.
  if (callTideCooldown > 0) callTideCooldown = Math.max(0, callTideCooldown - 0.1);
  if (comboLeft > 0) {
    // Anchor mode freezes the combo window for a short grace (2.5s) while
    // the player chooses a tile to save — the tide clock above keeps
    // running, only the combo countdown pauses, and only while the grace
    // budget lasts, so it cannot be abused as an infinite pause.
    if (anchorMode && anchorFreezeLeft > 0) {
      anchorFreezeLeft = Math.max(0, anchorFreezeLeft - 0.1);
    } else {
      comboLeft = Math.max(0, comboLeft - 0.1);
    }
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
  // The tide interval is NOT set here: it only changes when a wash
  // resets the clock (see doTide), so the bar can never stall
  // mid-countdown.
  if (tickTide(tide, 0.1)) doTide();
  else if (tideEnterUrgent(tide)) playWarning();
  refreshHud();
}

function startGame(gameSeed) {
  roundId++; // stale timeouts from the previous round can no longer fire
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
  rescues = 0;
  maxCombo = 0;
  tideAnimating = false;
  anchorIndices = new Set();
  anchorMode = false;
  anchorFreezeLeft = 0;
  tideRescued = false;
  callTideCooldown = 0;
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
  getPrefixes: () => prefixes,
  getState: () => state,
  setTimeLeft: (n) => { timeLeft = n; },
  setTideLeft: (n) => { if (tide) tide.left = n; },
};

async function init() {
  renderer = createRenderer();
  wordSet = await loadWordSet();
  prefixes = await loadPrefixes();
  commonWords = await loadCommonWords();

  // A fresh board behind the start screen so the game is ready instantly.
  rng = makeRng(seed);
  board = createBoard(rng);
  tide = createTide(TIDE_SECONDS);
  renderer.buildBoard(attachInput({
    pick: pickTile,
    endPick,
    submit: submitWord,
    clear: () => clearPick(),
    pop: popPick,
    // The input layer needs the current pick to count a drag accurately:
    // a tile only joins the drag when the pick accepted it AND it was
    // not already picked (a backtrack adds no new tile).
    getPicked: () => [...picked],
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
  document.getElementById('btn-tide').addEventListener('click', callTide);
  // Mute toggle: silences every blip until pressed again.
  const muteBtn = document.getElementById('btn-mute');
  if (muteBtn) {
    muteBtn.addEventListener('click', () => {
      muteBtn.classList.toggle('muted', toggleMute());
    });
  }

  // Screenshot staging loads lazily, only when ?shot= is present: the
  // staging module is not part of the main game bundle the player
  // downloads.
  if (shot === 'play' || shot === 'end') {
    const { stagePlayShot, stageEndShot } = await import('./staging.js');
    if (shot === 'play') stagePlayShot(stagingApi);
    else stageEndShot(stagingApi);
  }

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
      anchor: [...anchorIndices],
      anchorMode,
      anchorCharges,
      chain,
      comboLeft,
      tideInterval: tide ? tide.interval : 0,
      rescues,
      maxCombo,
      tideRescued,
      callTideCooldown: Math.round(callTideCooldown * 10) / 10,
    }),
    startGame,
    submitWord,
    pickTile,
    anchorTile,
    toggleAnchorMode,
    callTide,
    stopTimer,
    setTideLeft: (n) => { if (tide) tide.left = n; },
    setTimeLeft: (n) => { timeLeft = n; },
  };
}

init();
