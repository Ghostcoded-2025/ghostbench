// Tiny procedural WebAudio sound effects.
let ctx, noiseBuf, master;

export function initAudio() {
  if (ctx) return ctx.resume?.();
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 0.25;
  master.connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}

function env(g, vol, dur) {
  const t = ctx.currentTime;
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  g.connect(master);
}

function tone(f0, f1, dur, vol = 0.4, type = 'sawtooth') {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, ctx.currentTime);
  o.frequency.exponentialRampToValueAtTime(f1, ctx.currentTime + dur);
  o.connect(g);
  env(g, vol, dur);
  o.start();
  o.stop(ctx.currentTime + dur);
}

function noise(freq, dur, vol = 0.6) {
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf;
  f.type = 'lowpass';
  f.frequency.setValueAtTime(freq, ctx.currentTime);
  f.frequency.exponentialRampToValueAtTime(60, ctx.currentTime + dur);
  s.connect(f).connect(g);
  env(g, vol, dur);
  s.start();
  s.stop(ctx.currentTime + dur);
}

const SFX = {
  blaster: () => tone(1400, 180, 0.14, 0.25, 'square'),
  shotgun: () => { noise(3000, 0.35, 0.9); tone(500, 60, 0.2, 0.3); },
  sniper: () => { tone(2400, 80, 0.45, 0.35); noise(5000, 0.3, 0.5); },
  rocket: () => { noise(1200, 0.6, 0.8); tone(120, 300, 0.4, 0.2); },
  enemy: () => tone(700, 150, 0.12, 0.06, 'square'),
  boom: () => noise(1500, 0.9, 1),
  kill: () => { noise(2500, 0.3, 0.5); tone(300, 50, 0.2, 0.2, 'square'); },
  hit: () => tone(1800, 1200, 0.04, 0.12, 'sine'),
  hurt: () => tone(160, 70, 0.2, 0.5),
  reload: () => { tone(400, 600, 0.06, 0.2, 'square'); setTimeout(() => tone(600, 900, 0.06, 0.2, 'square'), 250); },
  dodge: () => noise(900, 0.3, 0.5),
  pickup: () => tone(500, 1200, 0.2, 0.3, 'sine'),
  shield: () => { tone(1200, 100, 0.6, 0.3, 'sine'); noise(6000, 0.5, 0.4); },
  rage: () => tone(90, 220, 1.0, 0.5),
  wave: () => { tone(220, 440, 0.5, 0.25, 'triangle'); },
};

let last = {};
export function sfx(name) {
  if (!ctx || ctx.state !== 'running') return;
  const now = performance.now();
  if (now - (last[name] || 0) < 50) return;
  last[name] = now;
  SFX[name]?.();
}
