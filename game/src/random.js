// Seeded random numbers for TIDEWORDS.
// One tiny job: a deterministic generator so a game (and a screenshot) can be
// replayed from a seed. Uses the mulberry32 recipe, written here from scratch.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeRng(seed) {
  const next = mulberry32(seed);
  return {
    next,
    int(n) {
      return Math.floor(next() * n);
    },
    pick(list) {
      return list[Math.floor(next() * list.length)];
    },
  };
}

// A seed from the page URL (?seed=12) or from the clock when none is given.
export function seedFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('seed');
  const parsed = raw === null ? NaN : parseInt(raw, 10);
  if (Number.isFinite(parsed)) return parsed >>> 0;
  return (Date.now() % 2147483647) >>> 0;
}
