// Tiny sounds for TIDEWORDS.
// One job: short WebAudio blips, generated in code — no audio files, no
// network. Silent until the player first interacts with the page.

let ctx = null;
let muted = false; // the mute toggle beside the help button silences all blips

export function toggleMute() {
  muted = !muted;
  return muted;
}

export function isMuted() {
  return muted;
}

export function ensureAudio() {
  if (!ctx) {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      ctx = new AC();
    } catch {
      ctx = null;
    }
  }
  if (ctx && ctx.state === 'suspended') ctx.resume();
}

function tone(freq, durationSeconds, type = 'sine', volume = 0.07) {
  if (!ctx || muted) return;
  try {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(volume, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + durationSeconds);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + durationSeconds);
  } catch {
    // Sound is garnish; a failure here must never break the game.
  }
}

// The pick note climbs a pentatonic scale with each letter of the word
// being built (C5 D5 E5 G5 A5 C6), so spelling a word sounds like a little
// melody rising instead of the same flat blip on every tile. `step` is the
// count of picked letters so far (1 for the first tile).
const PICK_SCALE = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];

export function playPick(step = 1) {
  const freq = PICK_SCALE[(Math.max(1, step) - 1) % PICK_SCALE.length];
  tone(freq, 0.06, 'sine', 0.05);
}

export function playValid() {
  tone(660, 0.12);
  setTimeout(() => tone(880, 0.16), 90);
}

export function playInvalid() {
  tone(160, 0.18, 'sawtooth', 0.05);
}

// The tide arrives as a wave, not a beep: a brief band-pass-filtered
// noise sweep (400 Hz up to 2400 Hz), so it sounds like water rushing in.
export function playTide() {
  if (!ctx || muted) return;
  try {
    const duration = 0.5;
    const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * duration), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.2;
    filter.frequency.setValueAtTime(400, ctx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(2400, ctx.currentTime + duration);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start();
    src.stop(ctx.currentTime + duration);
  } catch {
    // Sound is garnish; a failure here must never break the game.
  }
}

// Short attention blip when the 5-second tide countdown starts.
export function playWarning() {
  tone(880, 0.08, 'square', 0.04);
  setTimeout(() => tone(660, 0.08, 'square', 0.04), 120);
}

export function playEnd() {
  tone(523, 0.15);
  setTimeout(() => tone(659, 0.15), 140);
  setTimeout(() => tone(784, 0.3), 280);
}
