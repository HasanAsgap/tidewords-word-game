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

export function playPick() {
  tone(520, 0.05, 'sine', 0.04);
}

export function playValid() {
  tone(660, 0.12);
  setTimeout(() => tone(880, 0.16), 90);
}

export function playInvalid() {
  tone(160, 0.18, 'sawtooth', 0.05);
}

export function playTide() {
  tone(440, 0.1);
  setTimeout(() => tone(330, 0.12), 90);
  setTimeout(() => tone(523, 0.16), 190);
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
