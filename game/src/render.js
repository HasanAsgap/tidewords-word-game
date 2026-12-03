// Rendering for TIDEWORDS.
// One job: turn game state into pixels. It owns the DOM and nothing else —
// no rules, no scoring, no timing. Every id it touches lives in index.html.
// Each tile prints its letter plus its point value, and the picked tiles are
// joined by a numbered path line, so the scoring and the word are visible
// at a glance instead of hidden in the code.

import { letterValue } from './scoring.js';

export function createRenderer() {
  const $ = (id) => document.getElementById(id);
  const els = {
    start: $('screen-start'),
    game: $('screen-game'),
    end: $('screen-end'),
    board: $('board'),
    boardWrap: $('board-wrap'),
    waterline: $('waterline'),
    pathSvg: $('path-svg'),
    preview: $('word-preview'),
    note: $('word-note'),
    score: $('score'),
    timer: $('timer'),
    tideFill: $('tide-fill'),
    tideLabel: $('tide-label'),
    combo: $('combo'),
    comboMeter: $('combo-meter'),
    comboFill: $('combo-fill'),
    anchorBtn: $('btn-anchor'),
    foundList: $('found-list'),
    foundCount: $('found-count'),
    help: $('help-panel'),
    floatLayer: $('float-layer'),
    endScore: $('end-score'),
    endWords: $('end-words'),
    endLongest: $('end-longest'),
    endBest: $('end-best'),
    endWordsList: $('end-words-list'),
  };

  // The letter + point-value spans inside each tile, kept so paintBoard can
  // update them without a query on every repaint.
  let tileSpans = [];

  function showScreen(name) {
    els.start.classList.toggle('hidden', name !== 'start');
    els.game.classList.toggle('hidden', name !== 'game');
    els.end.classList.toggle('hidden', name !== 'end');
  }

  function setHelp(open) {
    els.help.classList.toggle('hidden', !open);
  }

  // Build the 25 tile buttons once. Each tile holds a letter span and a
  // small point-value pip, so the score of every letter is on the board.
  // The handlers get the tile index.
  function buildBoard(handlers) {
    els.board.innerHTML = '';
    tileSpans = [];
    for (let i = 0; i < 25; i++) {
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = 'tile';
      tile.dataset.index = String(i);
      tile.setAttribute('aria-label', `tile ${i + 1}`);
      const letter = document.createElement('span');
      letter.className = 'tile-letter';
      const pts = document.createElement('span');
      pts.className = 'tile-pts';
      tile.appendChild(letter);
      tile.appendChild(pts);
      tileSpans.push({ letter, pts });
      tile.addEventListener('pointerdown', (e) => handlers.down(i, e));
      tile.addEventListener('pointerup', (e) => handlers.up(i, e));
      els.board.appendChild(tile);
    }
  }

  // Draw the path that joins the picked tiles, so a zigzag word reads at
  // a glance. The overlay sits above the board and never takes pointer
  // events. The line is thin and translucent and the step order lives in
  // small badges tucked into the top-left corner of each picked tile
  // (opposite the x3 badge top-right and the point pip bottom-right), so
  // the letter itself is never covered: an opaque dot dead-centre over a
  // tile hides the very letter the player is spelling.
  function drawPath(picked) {
    const svg = els.pathSvg;
    if (!svg) return;
    svg.replaceChildren();
    if (picked.length < 2) return;
    const svgRect = svg.getBoundingClientRect();
    const pts = picked.map((i) => {
      const r = els.board.children[i].getBoundingClientRect();
      return [r.left + r.width / 2 - svgRect.left, r.top + r.height / 2 - svgRect.top];
    });
    const NS = 'http://www.w3.org/2000/svg';
    const line = document.createElementNS(NS, 'polyline');
    line.setAttribute('points', pts.map((p) => p.join(',')).join(' '));
    line.setAttribute('class', 'path-line');
    svg.appendChild(line);
    pts.forEach((p, k) => {
      const tileRect = els.board.children[picked[k]].getBoundingClientRect();
      const step = document.createElementNS(NS, 'g');
      step.setAttribute('class', 'path-step');
      const badge = document.createElementNS(NS, 'circle');
      badge.setAttribute('cx', tileRect.left - svgRect.left + 11);
      badge.setAttribute('cy', tileRect.top - svgRect.top + 11);
      badge.setAttribute('r', 8);
      badge.setAttribute('class', 'path-step-dot');
      step.appendChild(badge);
      const num = document.createElementNS(NS, 'text');
      num.setAttribute('x', tileRect.left - svgRect.left + 11);
      num.setAttribute('y', tileRect.top - svgRect.top + 14);
      num.setAttribute('class', 'path-step-num');
      num.textContent = String(k + 1);
      step.appendChild(num);
      svg.appendChild(step);
    });
  }

  // Paint letters, point values, golden glow, anchor mark and picked state
  // onto the tiles, then redraw the path line over the picked ones.
  function paintBoard(board, picked) {
    const tiles = els.board.children;
    for (let i = 0; i < 25; i++) {
      const tile = tiles[i];
      const cell = board.cells[i];
      const spans = tileSpans[i];
      if (spans) {
        spans.letter.textContent = cell.letter;
        spans.letter.classList.toggle('two', cell.letter.length > 1);
        spans.pts.textContent = String(letterValue(cell.letter));
      } else {
        tile.textContent = cell.letter;
      }
      tile.classList.toggle('golden', cell.golden);
      tile.classList.toggle('anchored', !!cell.anchored);
      tile.classList.toggle('picked', picked.includes(i));
      tile.classList.toggle('washed', false);
    }
    drawPath(picked);
  }

  // Flash the bottom two rows as they are washed away, then repaint. An
  // anchored tile does not sink: it is the one letter the tide cannot take,
  // so it stays put while the rest of the row washes out.
  function washFlash(board, done) {
    const tiles = els.board.children;
    for (let i = 15; i < 25; i++) {
      if (!board.cells[i].anchored) tiles[i].classList.add('washed');
    }
    setTimeout(() => {
      for (let i = 15; i < 25; i++) tiles[i].classList.remove('washed');
      done();
    }, 450);
  }

  // After a wash, the settled board drops in: every tile that is not
  // anchored lands with a short slide, so the new rows arrive visibly
  // instead of snapping into place.
  function dropIn(board) {
    const tiles = els.board.children;
    for (let i = 0; i < 25; i++) {
      if (!board.cells[i].anchored) tiles[i].classList.add('dropped');
    }
    setTimeout(() => {
      for (let i = 0; i < 25; i++) tiles[i].classList.remove('dropped');
    }, 450);
  }

  // Pulse the new golden tile for a second so the player sees it moved.
  function pulseGolden(index) {
    const tiles = els.board.children;
    const tile = tiles[index];
    if (!tile) return;
    tile.classList.add('golden-new');
    setTimeout(() => tile.classList.remove('golden-new'), 1000);
  }

  // The word being built, plus its score formula when one applies
  // (e.g. "SETS  4 x 1.25 = 5"), so the player sees the maths live.
  function setWordPreview(text, state, formula) {
    els.preview.innerHTML = '';
    els.preview.dataset.state = state || '';
    if (!text) {
      els.preview.textContent = 'Pick letters to spell a word';
      return;
    }
    const word = document.createElement('span');
    word.className = 'preview-word';
    word.textContent = text;
    els.preview.appendChild(word);
    if (formula) {
      const f = document.createElement('span');
      f.className = 'preview-formula';
      f.textContent = formula;
      els.preview.appendChild(f);
    }
  }

  function setNote(text) {
    els.note.textContent = text || '';
  }

  function setHud(hud) {
    els.score.textContent = String(hud.score);
    const total = Math.max(0, Math.ceil(hud.timeLeft));
    els.timer.textContent = `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
    els.timer.classList.toggle('low', total <= 15);
    const frac = hud.tideFrac ?? Math.max(0, Math.min(1, hud.tideLeft / hud.tideTotal));
    els.tideFill.style.width = `${Math.round(frac * 100)}%`;
    els.tideFill.classList.toggle('urgent', hud.tideUrgent);
    els.tideLabel.textContent = hud.tideUrgent
      ? `TIDE IN ${Math.ceil(hud.tideLeft)}s!`
      : `Next tide in ${Math.ceil(hud.tideLeft)}s`;
    els.tideLabel.classList.toggle('countdown', hud.tideUrgent);
    // The water line rises over the bottom two rows while the tide is
    // urgent, so the wash is visible on the board itself, not just in the
    // label above it.
    if (els.boardWrap) els.boardWrap.classList.toggle('tide-urgent', hud.tideUrgent);
    // The combo badge shows the ACTUAL multiplier the next word would
    // get (e.g. "COMBO x1.5"), passed in from the game as comboLabel —
    // formatting the chain count as a multiplier ("COMBO x2" when the
    // formula says x1.5) is a contradiction on the same screen.
    els.combo.textContent = hud.comboLabel || '';
    // The combo meter drains over the 5-second combo window after each
    // word, so the player can see how long the chain stays open.
    if (els.comboMeter && els.comboFill) {
      const left = Math.max(0, Math.min(1, (hud.comboLeft ?? 0) / (hud.comboTotal || 5)));
      els.comboMeter.classList.toggle('hidden', left <= 0);
      els.comboFill.style.width = `${Math.round(left * 100)}%`;
    }
    els.foundCount.textContent = String(hud.foundCount);
    // The ANCHOR button shows how many anchor charges are left and is
    // disabled when there are none: anchoring is earned, not free.
    if (els.anchorBtn && typeof hud.anchorCharges === 'number') {
      els.anchorBtn.textContent = `⚓ ANCHOR ×${hud.anchorCharges}`;
      els.anchorBtn.disabled = hud.anchorCharges <= 0;
    }
  }

  // Highlight the ANCHOR button while the player is choosing a tile to save.
  function setAnchorMode(on) {
    if (els.anchorBtn) els.anchorBtn.classList.toggle('active', !!on);
  }

  function addFoundWord(word, points) {
    const item = document.createElement('li');
    item.innerHTML = '';
    const w = document.createElement('span');
    w.textContent = word;
    const p = document.createElement('span');
    p.className = 'pts';
    p.textContent = `+${points}`;
    item.appendChild(w);
    item.appendChild(p);
    els.foundList.prepend(item);
    // Every word stays listed: the panel scrolls instead of silently
    // deleting words past 8, so the player can see the whole round.
  }

  function clearFound() {
    els.foundList.innerHTML = '';
  }

  // A floating "+N" that rises and fades above the board.
  function floatPoints(text) {
    const el = document.createElement('div');
    el.className = 'float-points';
    el.textContent = text;
    els.floatLayer.appendChild(el);
    setTimeout(() => el.remove(), 1200);
  }

  function fillEndStats(stats) {
    els.endScore.textContent = String(stats.score);
    els.endWords.textContent = String(stats.words);
    els.endLongest.textContent = stats.longest || '—';
    els.endBest.textContent = stats.best ? `${stats.best.word} (+${stats.best.points})` : '—';
    els.endWordsList.innerHTML = '';
    for (const entry of stats.found || []) {
      const item = document.createElement('li');
      const w = document.createElement('span');
      w.textContent = entry.word;
      const p = document.createElement('span');
      p.className = 'pts';
      p.textContent = `+${entry.points}`;
      item.appendChild(w);
      item.appendChild(p);
      els.endWordsList.appendChild(item);
    }
    if ((stats.found || []).length === 0) {
      const item = document.createElement('li');
      item.textContent = 'No words found — the tide was faster this time.';
      els.endWordsList.appendChild(item);
    }
  }

  return {
    showScreen,
    setHelp,
    buildBoard,
    paintBoard,
    washFlash,
    dropIn,
    pulseGolden,
    setWordPreview,
    setNote,
    setHud,
    setAnchorMode,
    addFoundWord,
    clearFound,
    floatPoints,
    fillEndStats,
  };
}
