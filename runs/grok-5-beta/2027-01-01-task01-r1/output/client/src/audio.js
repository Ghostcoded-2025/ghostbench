// Tiny synthesized sound effects; no audio files needed.
let ctx = null, master = null, noise = null, muted = false;

export function unlockAudio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.35;
    master.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
}

export function toggleMute() {
  muted = !muted;
  if (master) master.gain.value = muted ? 0 : 0.35;
}

function env(g, vol, dur, t) {
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
}

function tone(type, f0, f1, dur, vol, delay = 0) {
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  env(g, vol, dur, t);
  o.connect(g).connect(master);
  o.start(t); o.stop(t + dur);
}

function hiss(freq, dur, vol, delay = 0) {
  const t = ctx.currentTime + delay;
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noise; s.loop = true;
  f.type = 'lowpass';
  f.frequency.setValueAtTime(freq, t);
  f.frequency.exponentialRampToValueAtTime(60, t + dur);
  env(g, vol, dur, t);
  s.connect(f).connect(g).connect(master);
  s.start(t); s.stop(t + dur);
}

const SFX = {
  blaster: () => { tone('sawtooth', 900, 120, 0.15, 0.18); tone('square', 1400, 200, 0.08, 0.06); },
  shotgun: () => { hiss(3000, 0.4, 0.6); tone('sawtooth', 300, 50, 0.25, 0.3); },
  sniper: () => { tone('sawtooth', 2000, 60, 0.5, 0.3); hiss(5000, 0.3, 0.3); },
  rocket: () => { hiss(1500, 0.7, 0.5); tone('sine', 120, 40, 0.4, 0.4); },
  enemy: (v) => tone('square', 600, 150, 0.12, 0.05 * v),
  boom: (v) => { hiss(1200, 1.2, 0.9 * v); tone('sine', 90, 25, 0.8, 0.6 * v); },
  kill: () => { hiss(2500, 0.3, 0.3); tone('square', 200, 50, 0.2, 0.1); },
  hit: () => tone('triangle', 1800, 1200, 0.05, 0.12),
  hurt: () => tone('sawtooth', 160, 70, 0.2, 0.3),
  reload: () => { tone('square', 400, 300, 0.05, 0.1); tone('square', 500, 700, 0.06, 0.1, 0.25); },
  dodge: () => hiss(2000, 0.3, 0.25),
  pickup: () => { tone('sine', 600, 900, 0.1, 0.2); tone('sine', 900, 1300, 0.15, 0.2, 0.08); },
  shield: () => { tone('sine', 1200, 80, 0.8, 0.4); hiss(6000, 0.6, 0.3); },
  alarm: () => { for (let i = 0; i < 3; i++) tone('sawtooth', 220, 440, 0.4, 0.2, i * 0.5); },
  wave: () => { tone('triangle', 330, 330, 0.2, 0.2); tone('triangle', 495, 495, 0.4, 0.2, 0.18); },
  charge: () => tone('sine', 300, 1500, 1.0, 0.06),
};

export function sfx(name, v = 1) {
  if (ctx && !muted && ctx.state === 'running' && v > 0.05) SFX[name]?.(v);
}
