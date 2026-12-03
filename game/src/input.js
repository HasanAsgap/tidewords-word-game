// Input for TIDEWORDS.
// One job: turn mouse and keyboard into picks. Drag across tiles, or tap
// them one by one; Enter submits, Escape clears the whole pick,
// Backspace pops only the last letter. It never decides whether a pick is
// legal — the game does that.
//
// Dragging works by asking the document which tile sits under the pointer
// (document.elementFromPoint) on every pointer move. It deliberately does
// NOT use pointer capture: once a tile captures the pointer, Chromium
// retargets every later pointer event to that tile, so dragging across tiles
// stops working. A document-level pointerup finalises a drag even if the
// pointer is released off the board. Releasing a drag that spanned 3+ tiles
// submits the word (endPick gets the span); a tap, or a short drag, does
// not. Dragging off the grid never wipes the word: the pick stays intact
// until pointerup or an explicit clear.

export function attachInput(callbacks) {
  let dragging = false;
  let dragTiles = new Set(); // distinct tiles entered during this drag
  let lastTile = -1;

  // The tile under the pointer, but only when the pointer is inside the
  // inner ~70% of it: dragging diagonally across a tile's corner must not
  // snag the orthogonal neighbour it clips.
  function tileAt(x, y) {
    const el = document.elementFromPoint(x, y);
    if (!el || !el.closest) return -1;
    const tile = el.closest('.tile');
    if (!tile) return -1;
    const r = tile.getBoundingClientRect();
    const mx = r.width * 0.15;
    const my = r.height * 0.15;
    if (x < r.left + mx || x > r.right - mx || y < r.top + my || y > r.bottom - my) return -1;
    const n = parseInt(tile.dataset.index, 10);
    return Number.isFinite(n) ? n : -1;
  }

  function onDown(index, event) {
    event.preventDefault();
    lastTile = index;
    // pick() returns false when the tap was consumed (anchor mode) or
    // blocked: no drag starts from it, so a slight pointer drift after
    // anchoring can never start selecting letters.
    const ok = callbacks.pick(index, 'start');
    dragging = ok !== false;
    dragTiles = dragging ? new Set([index]) : new Set();
  }

  function onMove(event) {
    if (!dragging) return;
    const index = tileAt(event.clientX, event.clientY);
    if (index >= 0 && index !== lastTile) {
      lastTile = index;
      // Only count a tile in this drag when the game actually accepted
      // it: a tile the pick rejected (non-adjacent, or a tap-pick drift)
      // must never inflate the drag span and auto-submit a word the
      // player did not drag. A backtrack is accepted by the pick (it pops
      // a letter) but adds no NEW tile, so it is not counted either —
      // dragTiles only ever holds tiles this drag newly picked.
      const before = typeof callbacks.getPicked === 'function' ? callbacks.getPicked() : null;
      const ok = callbacks.pick(index, 'drag');
      if (ok && before && !before.includes(index)) dragTiles.add(index);
    }
  }

  function onUp(index, event) {
    if (dragging) {
      dragging = false;
      callbacks.endPick(dragTiles.size);
    }
  }

  function onKey(event) {
    if (event.key === 'Enter') {
      callbacks.submit();
    } else if (event.key === 'Escape') {
      // Escape unwinds one layer at a time: it closes the help panel
      // first, then cancels anchor mode, and only then clears the pick —
      // pressing it with help open must never wipe the word underneath.
      if (typeof callbacks.cancel === 'function') callbacks.cancel();
      else callbacks.clear();
    } else if (event.key === 'Backspace') {
      // Backspace pops only the last letter, so a typo costs one letter,
      // not the whole word. Escape still clears the whole pick.
      if (typeof callbacks.pop === 'function') callbacks.pop();
      else callbacks.clear();
      event.preventDefault();
    }
  }

  function onDocumentUp() {
    if (!dragging) return;
    dragging = false;
    callbacks.endPick(dragTiles.size);
  }

  // An OS touch interruption (incoming call, notification shade) fires
  // pointercancel, not pointerup: without this the drag stays stuck on
  // and the next tap is read as a continuation of a dead drag. A
  // cancelled gesture never submits — it simply ends.
  function onCancel() {
    dragging = false;
    dragTiles = new Set();
  }

  document.addEventListener('keydown', onKey);
  document.addEventListener('pointermove', onMove);
  document.addEventListener('pointerup', onDocumentUp);
  document.addEventListener('pointercancel', onCancel);

  return {
    tileHandlers: { down: onDown, up: onUp },
    detach() {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onDocumentUp);
      document.removeEventListener('pointercancel', onCancel);
    },
  };
}
