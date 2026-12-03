// Rendering for TIDEWORDS.
// One job: turn game state into pixels. It owns the DOM and nothing else —
// no rules, no scoring, no timing. Every id it touches lives in index.html.

export function createRenderer() {
  const $ = (id) => document.getElementById(id);
  const els = {
    start: $('screen-start'),
    game: $('screen-game'),
    end: $('screen-end'),
    board: $('board'),
    boardWrap: $('board-wrap'),
    waterline: $('waterline'),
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

  function showScreen(name) {
    els.start.classList.toggle('hidden', name !== 'start');
    els.game.classList.toggle('hidden', name !== 'game');
    els.end.classList.toggle('hidden', name !== 'end');
  }

  function setHelp(open) {
    els.help.classList.toggle('hidden', !open);
  }

  // Build the 25 tile buttons once. The handlers get the tile index.
  function buildBoard(handlers) {
    els.board.innerHTML = '';
    for (let i = 0; i < 25; i++) {
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = 'tile';
      tile.dataset.index = String(i);
      tile.setAttribute('aria-label', `tile ${i + 1}`);
      tile.addEventListener('pointerdown', (e) => handlers.down(i, e));
      tile.addEventListener('pointerup', (e) => handlers.up(i, e));
      els.board.appendChild(tile);
    }
  }

  // Paint letters, golden glow, anchor mark and picked state onto the tiles.
  function paintBoard(board, picked) {
    const tiles = els.board.children;
    for (let i = 0; i < 25; i++) {
      const tile = tiles[i];
      const cell = board.cells[i];
      tile.textContent = cell.letter;
      tile.classList.toggle('golden', cell.golden);
      tile.classList.toggle('anchored', !!cell.anchored);
      tile.classList.toggle('picked', picked.includes(i));
      tile.classList.toggle('washed', false);
    }
  }

  // Flash the bottom two rows as they are washed away, then repaint.
  function washFlash(done) {
    const tiles = els.board.children;
    for (let i = 15; i < 25; i++) tiles[i].classList.add('washed');
    setTimeout(() => {
      for (let i = 15; i < 25; i++) tiles[i].classList.remove('washed');
      done();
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

  function setWordPreview(text, state) {
    els.preview.textContent = text || 'Pick letters to spell a word';
    els.preview.dataset.state = state || '';
  }

  function setNote(text) {
    els.note.textContent = text || '';
  }

  function setHud(hud) {
    els.score.textContent = String(hud.score);
    const total = Math.max(0, Math.ceil(hud.timeLeft));
    els.timer.textContent = `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
    els.timer.classList.toggle('low', total <= 15);
    const frac = Math.max(0, Math.min(1, hud.tideLeft / hud.tideTotal));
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
    els.combo.textContent = hud.combo > 0 ? `COMBO x${hud.combo + 1}` : '';
    // The combo meter drains over the 5-second combo window after each
    // word, so the player can see how long the chain stays open.
    if (els.comboMeter && els.comboFill) {
      const left = Math.max(0, Math.min(1, (hud.comboLeft ?? 0) / (hud.comboTotal || 5)));
      els.comboMeter.classList.toggle('hidden', left <= 0);
      els.comboFill.style.width = `${Math.round(left * 100)}%`;
    }
    els.foundCount.textContent = String(hud.foundCount);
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
    while (els.foundList.children.length > 8) {
      els.foundList.removeChild(els.foundList.lastChild);
    }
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
