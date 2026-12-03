// Rendering for TIDEWORDS.
// One job: turn game state into pixels. It owns the DOM and nothing else —
// no rules, no scoring, no timing. Every id it touches lives in index.html.
// Each tile prints its letter plus its point value, and the picked tiles are
// joined by a numbered path line, so the scoring and the word are visible
// at a glance instead of hidden in the code.

import { letterValue, formatMultiplier, comboMultiplier } from './scoring.js';
import { WASH_START_INDEX, CELLS, SIZE, rowOf } from './board.js';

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
    anchorCount: $('anchor-count'),
    tideBtn: $('btn-tide'),
    foundList: $('found-list'),
    foundCount: $('found-count'),
    sideRescues: $('side-rescues'),
    sideCombo: $('side-combo'),
    help: $('help-panel'),
    helpBackdrop: $('help-backdrop'),
    floatLayer: $('float-layer'),
    endScore: $('end-score'),
    endWords: $('end-words'),
    endLongest: $('end-longest'),
    endBest: $('end-best'),
    endRescues: $('end-rescues'),
    endMaxCombo: $('end-max-combo'),
    endWordsList: $('end-words-list'),
    endMissedList: $('end-missed-list'),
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
    // The backdrop is a full-screen dimmed overlay behind the panel: it
    // blocks pointer events to the board while help is open, so the
    // paused clock cannot be played around.
    if (els.helpBackdrop) els.helpBackdrop.classList.toggle('hidden', !open);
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
  // events. The segments join tile EDGES, not centres: each one stops
  // short of the letter at both ends, so the line lives in the gap
  // between tiles and never strikes through a letter or a badge.
  //
  // The centres come from LAYOUT geometry (offsetLeft / offsetTop /
  // offsetWidth / offsetHeight, relative to #board-wrap) — never from
  // getBoundingClientRect(). A freshly dropped tile carries
  // .tile.dropped (translateY(-18px) for 450ms), and a fast player
  // chasing the 5-second combo can pick it mid-animation: measuring the
  // rect then puts the step badge 18px too high on the waterline and
  // misclassifies an orthogonal neighbour as a diagonal, erasing the
  // segment. Layout offsets are untouched by transforms, so the path is
  // right even while tiles are still sliding in. Diagonal is decided
  // from GRID indices (different row AND different column), for the same
  // reason.
  //
  // Insets are measured from the tile centre: an orthogonal segment
  // stops 0.30 of a tile short of each centre, so it lives in the gap
  // and never reaches the top-centre x3 badge or the bottom-centre
  // anchor badge, which both sit on the tile's centre lines. A diagonal
  // segment is different: it runs straight through the shared corner,
  // and the corners hold the step badge (top-left, centre 11px in,
  // radius 8) and the point pip (bottom-right, bottom 2px, right 5px).
  // A fixed inset cannot clear them — the line passes through the
  // corner whatever the inset — so each end of a diagonal segment is
  // pulled back past the far edge of whatever sits in that corner
  // (cornerClearance, measured from the live tile size), and the visible
  // line is the short connector in the gutter between the two tiles. A
  // vertical segment is the same shape of problem on the centre lines:
  // it runs through the top-centre x3 pill and the bottom-centre anchor
  // pill, so its ends are pulled back past the pill in the corner they
  // cross (edgeClearance), but only when that tile actually carries the
  // badge. A horizontal segment meets no badge on the row centre line,
  // so the default inset stands.
  // The step order lives in small badges tucked into the top-left corner
  // of each picked tile (opposite the x3 badge top-centre and the point
  // pip bottom-right), so the letter itself is never covered: an opaque
  // dot dead-centre over a tile hides the very letter the player is
  // spelling. The last pick is remembered so a window resize redraws the
  // path at the new tile positions instead of leaving it stale.
  let lastPicked = [];

  // A tile's centre in the path overlay's coordinates, from layout
  // geometry: offsetLeft/offsetTop are measured from #board-wrap's
  // padding edge, which is exactly where the absolutely-positioned
  // overlay (inset: 0) starts — and transforms never move them.
  function tileCentre(i) {
    const el = els.board.children[i];
    return [
      el.offsetLeft + el.offsetWidth / 2,
      el.offsetTop + el.offsetHeight / 2,
      el.offsetWidth,
      el.offsetHeight,
    ];
  }

  // How far a diagonal segment's end must be pulled back from a tile's
  // centre to clear the badge or pip in the corner it passes through.
  // The step badge (top-left corner, centre 11px in, outer radius ~9.5
  // with its stroke) and the point pip (bottom-right corner, bottom 2px,
  // right 5px) both sit on the tile's main diagonal, so a diagonal
  // segment runs straight through them. The pull is the distance from
  // the centre to the far edge of the further of the two, plus a 6px
  // margin — the line is 4px wide with a round cap, so a 2px margin
  // leaves its edge kissing the pip's box; 6px leaves a visible gap.
  // Measured from the live tile size, never a magic fraction.
  function cornerClearance(w, h) {
    const badgeFar = Math.hypot(w / 2 - 11, h / 2 - 11) + 9.5;
    const pipFar = Math.hypot(w / 2 - 5, h / 2 - 2);
    return Math.max(badgeFar, pipFar) + 6;
  }

  // How far a vertical segment's end must be pulled back to clear the
  // centre-line badge it crosses: the x3 pill (top-centre, 7px from the
  // edge) or the anchor pill (bottom-centre, 7px from the edge). The
  // pull must pass the pill's far edge, 7px from the tile's edge, plus
  // a 2px margin.
  function edgeClearance(h) {
    return h / 2 - 7 + 2;
  }

  function drawPath(picked) {
    const svg = els.pathSvg;
    if (!svg) return;
    svg.replaceChildren();
    if (picked.length < 2) return;
    const centres = picked.map(tileCentre);
    const NS = 'http://www.w3.org/2000/svg';
    for (let k = 0; k < centres.length - 1; k++) {
      const [x1, y1, w1, h1] = centres[k];
      const [x2, y2, w2, h2] = centres[k + 1];
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      const diagonal = rowOf(picked[k]) !== rowOf(picked[k + 1])
        && (picked[k] % SIZE) !== (picked[k + 1] % SIZE);
      const vertical = (picked[k] % SIZE) === (picked[k + 1] % SIZE);
      // Each end is pulled back separately. The default 0.30 of a tile
      // keeps the line in the gap and clear of the letter. A diagonal
      // segment passes through a corner at each end: down-right leaves
      // through the point pip and enters through the step badge, up-left
      // the other way round, and the other two diagonals pass through
      // clear corners — so only the badge/pip corners get the large
      // pull. A vertical segment runs down the column's centre line,
      // through the top-centre x3 pill and the bottom-centre anchor
      // pill, so its ends are pulled back past the pill they cross —
      // but only when that tile actually carries the badge. A horizontal
      // segment meets no badge on the row centre line.
      let inset1 = 0.30 * Math.min(w1, w2);
      let inset2 = 0.30 * Math.min(w1, w2);
      if (diagonal) {
        if (dx > 0 && dy > 0) {
          // Down-right: leaves through the point pip, enters through
          // the step badge.
          inset1 = Math.max(inset1, cornerClearance(w1, h1));
          inset2 = Math.max(inset2, cornerClearance(w2, h2));
        } else if (dx < 0 && dy < 0) {
          // Up-left: leaves through the step badge, enters through
          // the point pip.
          inset1 = Math.max(inset1, cornerClearance(w1, h1));
          inset2 = Math.max(inset2, cornerClearance(w2, h2));
        }
      } else if (vertical) {
        const tile1 = els.board.children[picked[k]];
        const tile2 = els.board.children[picked[k + 1]];
        if (dy < 0) {
          // Leaving upward through tile1's top-centre (x3 if golden),
          // entering tile2 from below through its bottom-centre
          // (anchor if anchored).
          if (tile1.classList.contains('golden')) inset1 = Math.max(inset1, edgeClearance(h1));
          if (tile2.classList.contains('anchored')) inset2 = Math.max(inset2, edgeClearance(h2));
        } else if (dy > 0) {
          // Leaving downward through tile1's bottom-centre (anchor if
          // anchored), entering tile2 from above through its
          // top-centre (x3 if golden).
          if (tile1.classList.contains('anchored')) inset1 = Math.max(inset1, edgeClearance(h1));
          if (tile2.classList.contains('golden')) inset2 = Math.max(inset2, edgeClearance(h2));
        }
      }
      // Never let the two pulls meet: the segment keeps at least a 4px
      // stub in the gutter, however small the tiles are.
      const maxPull = Math.max(0, (len - 4) / 2);
      inset1 = Math.min(inset1, maxPull);
      inset2 = Math.min(inset2, maxPull);
      const line = document.createElementNS(NS, 'line');
      line.setAttribute('x1', x1 + ux * inset1);
      line.setAttribute('y1', y1 + uy * inset1);
      line.setAttribute('x2', x2 - ux * inset2);
      line.setAttribute('y2', y2 - uy * inset2);
      line.setAttribute('class', 'path-line');
      svg.appendChild(line);
    }
    centres.forEach(([,], k) => {
      const tile = els.board.children[picked[k]];
      const bx = tile.offsetLeft + 11;
      const by = tile.offsetTop + 11;
      const step = document.createElementNS(NS, 'g');
      step.setAttribute('class', 'path-step');
      const badge = document.createElementNS(NS, 'circle');
      badge.setAttribute('cx', bx);
      badge.setAttribute('cy', by);
      badge.setAttribute('r', 8);
      badge.setAttribute('class', 'path-step-dot');
      step.appendChild(badge);
      const num = document.createElementNS(NS, 'text');
      num.setAttribute('x', bx);
      num.setAttribute('y', by + 3);
      num.setAttribute('class', 'path-step-num');
      num.textContent = String(k + 1);
      step.appendChild(num);
      svg.appendChild(step);
    });
  }

  window.addEventListener('resize', () => drawPath(lastPicked));

  // Paint letters, point values, golden glow, anchor mark and picked state
  // onto the tiles, then redraw the path line over the picked ones.
  function paintBoard(board, picked) {
    lastPicked = [...picked];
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
      // The wash-zone mark drives the anchor-mode highlight: in anchor
      // mode the bottom two rows light up and the safe rows dim.
      tile.classList.toggle('wash-row', i >= WASH_START_INDEX);
      tile.classList.toggle('washed', false);
    }
    drawPath(picked);
  }

  // Flash the bottom two rows as they are washed away, then repaint. An
  // anchored tile does not sink: it is the one letter the tide cannot take,
  // so it stays put while the rest of the row washes out.
  function washFlash(board, done) {
    const tiles = els.board.children;
    for (let i = WASH_START_INDEX; i < CELLS; i++) {
      if (!board.cells[i].anchored) tiles[i].classList.add('washed');
    }
    setTimeout(() => {
      for (let i = WASH_START_INDEX; i < CELLS; i++) tiles[i].classList.remove('washed');
      done();
    }, 450);
  }

  // After a wash, the settled board drops in: every tile that is not
  // anchored lands with a short slide, so the new rows arrive visibly
  // instead of snapping into place. The path is redrawn when the slide
  // finishes: the centres come from layout geometry and never move with
  // the transform, but a resize mid-animation would leave a stale line.
  function dropIn(board) {
    const tiles = els.board.children;
    for (let i = 0; i < 25; i++) {
      if (!board.cells[i].anchored) tiles[i].classList.add('dropped');
    }
    setTimeout(() => {
      for (let i = 0; i < 25; i++) tiles[i].classList.remove('dropped');
      drawPath(lastPicked);
    }, 450);
  }

  // After a word is spelled, only the tiles the word used drop in with
  // fresh letters: the rest of the board stays put, so the player sees
  // exactly which letters turned over. The path is redrawn when the
  // slide finishes, for the same reason as dropIn.
  function dropInTiles(indices) {
    const tiles = els.board.children;
    for (const i of indices) {
      if (tiles[i]) tiles[i].classList.add('dropped');
    }
    setTimeout(() => {
      for (const i of indices) {
        if (tiles[i]) tiles[i].classList.remove('dropped');
      }
      drawPath(lastPicked);
    }, 450);
  }

  // Flash the anchored tiles that held a column up in the wash: the pin
  // kept the fallers stacked behind it instead of letting them fall
  // through, so the hold is shown, not silent. board.blockedAnchors is
  // set by washTide; a board that never washed has none.
  function flashBlocked(board) {
    const blocked = board.blockedAnchors || [];
    if (blocked.length === 0) return;
    const tiles = els.board.children;
    for (const i of blocked) {
      if (tiles[i]) tiles[i].classList.add('anchor-block');
    }
    setTimeout(() => {
      for (const i of blocked) {
        if (tiles[i]) tiles[i].classList.remove('anchor-block');
      }
    }, 900);
  }

  // Flash the tiles whose anchors were spent by the wash: the anchor is
  // consumed the moment the wash lands (its board flag clears at once),
  // but the saved letter stays marked for a moment through this CSS
  // class — an anchor badge plus a gold ring — so the player still sees
  // which letters the tide could not take. The class is purely visual:
  // it never touches board state, so calling the tide again immediately
  // can never skip a wash flash on a tile whose anchor is already gone.
  function flashSpentAnchors(indices) {
    if (!indices || indices.length === 0) return;
    const tiles = els.board.children;
    for (const i of indices) {
      if (tiles[i]) tiles[i].classList.add('anchor-spent');
    }
    setTimeout(() => {
      for (const i of indices) {
        if (tiles[i]) tiles[i].classList.remove('anchor-spent');
      }
    }, 1200);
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
  // (e.g. "SETS  4 x 1.25 = 5"), so the player sees the maths live. The
  // pills say what the word is worth at a glance: the length bonus, the
  // golden triple, the combo multiplier, a rescue, or that it was already
  // found (no points for repeats).
  function setWordPreview(text, state, formula, pills) {
    els.preview.innerHTML = '';
    els.preview.dataset.state = state || '';
    if (!text) {
      // The placeholder is a muted 15px span, not the 30px/800 word
      // style: the hint must never wrap to two lines and shift the board
      // mid-drag. The preview box itself has a fixed height (see CSS), so
      // swapping between hint and word cannot move anything below it.
      const ph = document.createElement('span');
      ph.className = 'preview-placeholder';
      ph.textContent = 'Pick letters to spell a word';
      els.preview.appendChild(ph);
      return;
    }
    const word = document.createElement('span');
    // A long word (9+ letters) drops a size so word + formula + pills
    // still fit on one line without wrapping the preview.
    word.className = text.length > 8 ? 'preview-word long' : 'preview-word';
    word.textContent = text;
    els.preview.appendChild(word);
    if (formula) {
      const f = document.createElement('span');
      f.className = 'preview-formula';
      f.textContent = formula;
      els.preview.appendChild(f);
    }
    for (const pill of pills || []) {
      const s = document.createElement('span');
      s.className = `preview-pill${pill.kind ? ` ${pill.kind}` : ''}`;
      s.textContent = pill.label;
      els.preview.appendChild(s);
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
    // The under-board badge shows the PROSPECTIVE multiplier the next
    // word would get, labelled NEXT (e.g. "NEXT ×1.5") — never the bare
    // "COMBO ×1.5", which reads as a second, contradictory Best combo
    // next to the sidebar's "Best combo: ×1.25". The value is passed in
    // from the game as comboLabel.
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
    // disabled when there are none: anchoring is earned, not free. Only
    // the count span is rewritten — the button's icon stays put.
    if (els.anchorBtn && typeof hud.anchorCharges === 'number') {
      if (els.anchorCount) els.anchorCount.textContent = `×${hud.anchorCharges}`;
      els.anchorBtn.disabled = hud.anchorCharges <= 0;
    }
    // CALL TIDE shows its recharge: while it cools down the button is
    // disabled and counts down, so the cost of the last wash is visible
    // instead of a silently dead button.
    if (els.tideBtn && typeof hud.tideCooldown === 'number') {
      const cd = hud.tideCooldown;
      els.tideBtn.disabled = cd > 0;
      els.tideBtn.textContent = cd > 0 ? `CALL TIDE (${Math.ceil(cd)}s)` : 'CALL TIDE';
    }
    // The round guide in the side column stays live: how many rescue
    // words this round has earned, and the best combo multiplier so far.
    if (els.sideRescues && typeof hud.rescues === 'number') {
      els.sideRescues.textContent = String(hud.rescues);
    }
    if (els.sideCombo && typeof hud.maxCombo === 'number') {
      els.sideCombo.textContent = hud.maxCombo > 0
        ? `×${formatMultiplier(comboMultiplier(hud.maxCombo))}`
        : '—';
    }
  }

  // Highlight the ANCHOR button while the player is choosing a tile to
  // save, and mark the board: the bottom two rows light up and the safe
  // rows dim, so the restriction is visible before the player taps.
  function setAnchorMode(on) {
    if (els.anchorBtn) els.anchorBtn.classList.toggle('active', !!on);
    if (els.board) els.board.classList.toggle('anchor-picking', !!on);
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
    // A new record shows as an inline NEW BEST badge next to the number
    // it beats — Total score and Longest word are not repeated in their
    // own rows. Old badges are cleared first so a second round cannot
    // inherit the first round's badge.
    for (const el of [els.endScore, els.endLongest]) {
      for (const badge of el.querySelectorAll('.new-best')) badge.remove();
    }
    if (stats.isNewBest && els.endScore) {
      const badge = document.createElement('span');
      badge.className = 'new-best';
      badge.textContent = 'NEW BEST';
      els.endScore.appendChild(badge);
    }
    if (stats.isNewLongest && stats.longest && els.endLongest) {
      const badge = document.createElement('span');
      badge.className = 'new-best';
      badge.textContent = 'NEW BEST';
      els.endLongest.appendChild(badge);
    }
    if (els.endRescues) els.endRescues.textContent = String(stats.rescues ?? 0);
    if (els.endMaxCombo) {
      els.endMaxCombo.textContent = (stats.maxCombo ?? 0) > 0
        ? `×${formatMultiplier(comboMultiplier(stats.maxCombo))}`
        : '—';
    }
    els.endWordsList.innerHTML = '';
    // Newest first, matching the play screen's found list (which prepends).
    for (const entry of [...(stats.found || [])].reverse()) {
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
    // The words the player missed, best first — a reason to play again.
    // A missed word that ran through the golden tile carries a x3 tag:
    // its points are tripled, and without the tag a +21 next to a +6
    // looks like broken maths once the board is hidden.
    if (els.endMissedList) {
      els.endMissedList.innerHTML = '';
      for (const entry of stats.missed || []) {
        const item = document.createElement('li');
        const w = document.createElement('span');
        w.textContent = entry.word;
        if (entry.golden) {
          const g = document.createElement('span');
          g.className = 'gold-tag';
          g.textContent = ' ×3';
          w.appendChild(g);
        }
        const p = document.createElement('span');
        p.className = 'pts';
        p.textContent = `+${entry.points}`;
        item.appendChild(w);
        item.appendChild(p);
        els.endMissedList.appendChild(item);
      }
      if ((stats.missed || []).length === 0) {
        const item = document.createElement('li');
        item.textContent = 'None — you found every good word on the board.';
        els.endMissedList.appendChild(item);
      }
    }
  }

  return {
    showScreen,
    setHelp,
    buildBoard,
    paintBoard,
    washFlash,
    dropIn,
    dropInTiles,
    flashBlocked,
    flashSpentAnchors,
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
