// Input for TIDEWORDS.
// One job: turn mouse and keyboard into picks. Drag across tiles, or tap
// them one by one; Enter submits, Escape/Backspace clears. It never decides
// whether a pick is legal — the game does that.
//
// Dragging works by asking the document which tile sits under the pointer
// (document.elementFromPoint) on every pointer move. It deliberately does
// NOT use pointer capture: once a tile captures the pointer, Chromium
// retargets every later pointer event to that tile, so dragging across tiles
// stops working. A document-level pointerup ends a drag even if the pointer
// is released off the board.

export function attachInput(callbacks) {
  let dragging = false;

  function tileAt(x, y) {
    const el = document.elementFromPoint(x, y);
    if (!el || !el.closest) return -1;
    const tile = el.closest('.tile');
    if (!tile) return -1;
    const n = parseInt(tile.dataset.index, 10);
    return Number.isFinite(n) ? n : -1;
  }

  function onDown(index, event) {
    event.preventDefault();
    dragging = true;
    callbacks.pick(index, 'start');
  }

  function onMove(event) {
    if (!dragging) return;
    const index = tileAt(event.clientX, event.clientY);
    if (index >= 0) callbacks.pick(index, 'drag');
  }

  function onUp(index, event) {
    if (dragging) {
      dragging = false;
      callbacks.endPick();
    }
  }

  function onKey(event) {
    if (event.key === 'Enter') {
      callbacks.submit();
    } else if (event.key === 'Escape' || event.key === 'Backspace') {
      callbacks.clear();
      if (event.key === 'Backspace') event.preventDefault();
    }
  }

  document.addEventListener('keydown', onKey);
  document.addEventListener('pointermove', onMove);
  document.addEventListener('pointerup', () => {
    dragging = false;
  });

  return {
    tileHandlers: { down: onDown, up: onUp },
    detach() {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointermove', onMove);
    },
  };
}
