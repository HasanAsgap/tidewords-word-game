// Input for TIDEWORDS.
// One job: turn mouse and keyboard into picks. Drag across tiles, or tap
// them one by one; Enter submits, Escape/Backspace clears. It never decides
// whether a pick is legal — the game does that.

export function attachInput(callbacks) {
  let dragging = false;

  function onDown(index, event) {
    event.preventDefault();
    dragging = true;
    callbacks.pick(index, 'start');
    try {
      event.target.setPointerCapture(event.pointerId);
    } catch {
      // Not every pointer supports capture; dragging still works via enter.
    }
  }

  function onEnter(index, event) {
    if (!dragging) return;
    if (event.buttons === 0) {
      dragging = false;
      return;
    }
    callbacks.pick(index, 'drag');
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
  document.addEventListener('pointerup', () => {
    dragging = false;
  });

  return {
    tileHandlers: { down: onDown, enter: onEnter, up: onUp },
    detach() {
      document.removeEventListener('keydown', onKey);
    },
  };
}
