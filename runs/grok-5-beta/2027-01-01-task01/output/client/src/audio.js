// Tiny WebAudio synth so the game needs no audio files.
let ctx, master, noiseBuf;

export function initAudio() {
  if (ctx) { ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 0.35;
  master.connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}

function env(vol, dur, delay = 0) {
  const g = ctx.createGain(), t = ctx.currentTime + delay;
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  g.connect(master);
  return [g, t];
}

function tone(type, f0, f1, dur, vol = 0.3, delay = 0) {
  const [g, t] = env(vol, dur, delay);
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  o.connect(g);
  o.start(t);
  o.stop(t + dur);
}

function noise(freq, dur, vol = 0.4) {
  const [g, t] = env(vol, dur);
  const s = ctx.createBufferSource();
  s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.setValueAtTime(freq, t);
  f.frequency.exponentialRampToValueAtTime(60, t + dur);
  s.connect(f).connect(g);
  s.start(t);
  s.stop(t + dur);
}

const SOUNDS = {
  blaster: () => tone('sawtooth', 1100, 120, 0.14, 0.18),
  shotgun: () => { noise(3000, 0.35, 0.6); tone('square', 300, 50, 0.2, 0.2); },
  sniper: () => { tone('sawtooth', 2200, 60, 0.4, 0.25); noise(5000, 0.3, 0.3); },
  rocket: () => { noise(1200, 0.6, 0.5); tone('sawtooth', 120, 300, 0.3, 0.15); },
  enemy: () => tone('square', 600, 150, 0.1, 0.04),
  hit: () => tone('triangle', 1800, 1400, 0.05, 0.12),
  kill: () => { noise(2500, 0.25, 0.3); tone('square', 400, 80, 0.15, 0.1); },
  explode: () => { noise(1500, 1.0, 0.9); tone('sine', 120, 30, 0.6, 0.6); },
  hurt: () => tone('sawtooth', 160, 70, 0.2, 0.3),
  dodge: () => noise(1800, 0.25, 0.25),
  reload: () => { tone('square', 500, 700, 0.05, 0.1); tone('square', 700, 1000, 0.06, 0.1, 0.15); },
  pickup: () => { tone('sine', 600, 900, 0.1, 0.25); tone('sine', 900, 1300, 0.15, 0.25, 0.08); },
  shield: () => { tone('sine', 1200, 100, 0.6, 0.3); noise(6000, 0.4, 0.3); },
  wave: () => [220, 330, 440].forEach((f, i) => tone('sawtooth', f, f, 0.3, 0.12, i * 0.15)),
  boss: () => [110, 104, 98].forEach((f, i) => tone('sawtooth', f, f * 0.9, 0.6, 0.3, i * 0.4)),
  over: () => [330, 262, 196, 131].forEach((f, i) => tone('triangle', f, f, 0.5, 0.3, i * 0.25)),
};

export function sfx(name) {
  if (ctx && ctx.state === 'running') SOUNDS[name]?.();
}
