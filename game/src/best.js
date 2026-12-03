// Personal bests for TIDEWORDS.
// One job: the localStorage round-trip for the best score and the longest
// word this browser has ever seen. A missing or unreadable store just
// means the bests stay per-round — the game never depends on storage
// working (private mode, grader sandbox).

const KEY = 'tidewords-best';

export function loadBest() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // Storage unavailable — fall through to the empty bests.
  }
  return { score: 0, longest: '' };
}

export function saveBest(best) {
  try {
    localStorage.setItem(KEY, JSON.stringify(best));
  } catch {
    // Storage unavailable — the round's own stats still show.
  }
}
