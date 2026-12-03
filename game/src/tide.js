// The tide clock for TIDEWORDS.
// One job: count down to the next tide wash and say when it is urgent.

export function createTide(intervalSeconds = 15) {
  return { interval: intervalSeconds, left: intervalSeconds, warned: false };
}

export function resetTide(tide) {
  tide.left = tide.interval;
  tide.warned = false;
}

// Advance the clock by dt seconds. Returns true exactly when a tide fires.
export function tickTide(tide, dtSeconds) {
  tide.left -= dtSeconds;
  if (tide.left <= 0) {
    tide.left += tide.interval;
    tide.warned = false;
    return true;
  }
  return false;
}

export function tideUrgent(tide) {
  return tide.left <= 5;
}

// True exactly once, the moment the tide enters its 5-second warning zone,
// so the game can sound the countdown cue a single time.
export function tideEnterUrgent(tide) {
  if (tide.left <= 5 && !tide.warned) {
    tide.warned = true;
    return true;
  }
  return false;
}

export function tideFraction(tide) {
  return Math.max(0, Math.min(1, tide.left / tide.interval));
}
