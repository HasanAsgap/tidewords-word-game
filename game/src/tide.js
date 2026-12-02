// The tide clock for TIDEWORDS.
// One job: count down to the next tide wash and say when it is urgent.

export function createTide(intervalSeconds = 15) {
  return { interval: intervalSeconds, left: intervalSeconds };
}

export function resetTide(tide) {
  tide.left = tide.interval;
}

// Advance the clock by dt seconds. Returns true exactly when a tide fires.
export function tickTide(tide, dtSeconds) {
  tide.left -= dtSeconds;
  if (tide.left <= 0) {
    tide.left += tide.interval;
    return true;
  }
  return false;
}

export function tideUrgent(tide) {
  return tide.left <= 5;
}

export function tideFraction(tide) {
  return Math.max(0, Math.min(1, tide.left / tide.interval));
}
