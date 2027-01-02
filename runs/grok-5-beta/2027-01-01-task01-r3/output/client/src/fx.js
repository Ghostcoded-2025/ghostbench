import * as THREE from 'three';

const boltGeo = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true).rotateX(Math.PI / 2);
const sparkGeo = new THREE.BoxGeometry(0.12, 0.12, 0.12);
const glowTex = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,.6)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();
const ringGeo = new THREE.RingGeometry(0.85, 1, 40).rotateX(-Math.PI / 2);
const mats = new Map();

export function glow(color) {
  if (!mats.has(color)) mats.set(color, new THREE.MeshBasicMaterial({ color, toneMapped: false }));
  return mats.get(color);
}

export function makeBolt(color, radius = 0.05, length = 1.4) {
  const m = new THREE.Mesh(boltGeo, glow(color));
  m.scale.set(radius, radius, length);
  return m;
}

export class Fx {
  constructor(scene) {
    this.scene = scene;
    this.items = [];
    this.light = new THREE.PointLight(0xff8833, 0, 25, 1.5);
    scene.add(this.light);
  }

  add(mesh, life, update) {
    this.scene.add(mesh);
    this.items.push({ mesh, life, max: life, update });
    return mesh;
  }

  tracer(a, b, color, radius = 0.025, life = 0.07, beam = false) {
    const dist = a.distanceTo(b);
    const len = beam ? dist : Math.min(dist, 5);
    const m = makeBolt(color, radius, len);
    const dir = b.clone().sub(a).normalize();
    const place = (k) => m.position.copy(a).addScaledVector(dir, len / 2 + (dist - len) * k);
    place(0);
    m.lookAt(b);
    this.add(m, beam ? life : Math.max(life, Math.min(0.18, dist / 150)), (k) => {
      place(k);
      if (beam) m.scale.x = m.scale.y = radius * (1 - k * 0.8);
    });
  }

  sparks(pos, color, n = 8, speed = 6, size = 1) {
    for (let i = 0; i < n; i++) {
      if (this.items.length > 400) return;
      const m = new THREE.Mesh(sparkGeo, glow(color));
      m.position.copy(pos);
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).normalize().multiplyScalar(speed * (0.4 + Math.random()));
      this.add(m, 0.3 + Math.random() * 0.4, (k, dt) => {
        v.y -= 14 * dt;
        m.position.addScaledVector(v, dt);
        if (m.position.y < 0.05) { m.position.y = 0.05; v.multiplyScalar(0.6); v.y = Math.abs(v.y); }
        m.rotation.x += dt * 10;
        m.scale.setScalar(size * (1 - k));
      });
    }
  }

  fade(geo, color, pos, life, from, to, opacity = 0.8) {
    const o = { color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false };
    const m = geo ? new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ ...o, side: THREE.DoubleSide }))
      : new THREE.Sprite(new THREE.SpriteMaterial({ ...o, map: glowTex }));
    if (!geo) { from *= 2.4; to *= 2.4; }
    m.position.copy(pos);
    m.scale.setScalar(from);
    this.add(m, life, (k) => {
      m.scale.setScalar(from + (to - from) * (1 - (1 - k) * (1 - k)));
      m.material.opacity = opacity * (1 - k);
    });
    this.items[this.items.length - 1].own = true;
  }

  flash(pos, color, size = 0.4) { this.fade(null, color, pos, 0.12, size, size * 1.6); }

  ring(pos, color, radius, life = 0.5) { this.fade(ringGeo, color, new THREE.Vector3(pos.x, 0.1, pos.z), life, 0.5, radius); }

  explosion(pos, radius = 4, color = 0xff7a20) {
    this.fade(null, color, pos, 0.5, 0.5, radius * 0.8, 0.9);
    this.fade(null, 0xffc070, pos, 0.22, 0.3, radius * 0.4, 0.8);
    this.ring(pos, color, radius * 1.2);
    this.sparks(pos, 0xffb040, 18, radius * 2.2, 1.0);
    this.light.position.set(pos.x, pos.y + 1, pos.z);
    this.light.color.set(color);
    this.light.intensity = 50;
  }

  update(dt) {
    this.light.intensity *= Math.pow(0.002, dt);
    this.items = this.items.filter((it) => {
      it.life -= dt;
      if (it.life <= 0) { this.remove(it); return false; }
      it.update(1 - it.life / it.max, dt);
      return true;
    });
  }

  remove(it) { this.scene.remove(it.mesh); if (it.own) it.mesh.material.dispose(); }
  clear() { this.items.forEach((it) => this.remove(it)); this.items = []; this.light.intensity = 0; }
}

// --- synthesized audio
let ctx, noiseBuf, master;
export function initAudio() {
  if (ctx) { ctx.resume?.(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0.35; master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  } catch { ctx = null; }
}

function tone(f0, f1, dur, vol = 0.3, type = 'sawtooth') {
  const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(master);
  o.start(t); o.stop(t + dur);
}

function noise(dur, freq, vol = 0.5) {
  const t = ctx.currentTime, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf; f.type = 'lowpass';
  f.frequency.setValueAtTime(freq, t);
  f.frequency.exponentialRampToValueAtTime(60, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(f).connect(g).connect(master);
  s.start(t); s.stop(t + dur);
}

const SOUNDS = {
  blaster: () => tone(1400, 180, 0.14, 0.18),
  shotgun: () => { noise(0.3, 3000, 0.6); tone(300, 60, 0.2, 0.3); },
  sniper: () => { tone(2400, 80, 0.4, 0.3); noise(0.3, 5000, 0.3); },
  rocket: () => { noise(0.6, 1200, 0.5); tone(120, 300, 0.3, 0.2); },
  enemy: () => tone(700, 200, 0.1, 0.05, 'square'),
  boom: () => noise(0.9, 1500, 0.8),
  kill: () => { noise(0.25, 2500, 0.3); tone(500, 90, 0.15, 0.12, 'square'); },
  hurt: () => tone(160, 70, 0.15, 0.3, 'square'),
  dodge: () => noise(0.25, 900, 0.25),
  reload: () => { tone(300, 500, 0.06, 0.15, 'square'); },
  pickup: () => tone(500, 1200, 0.2, 0.2, 'sine'),
  shield: () => { tone(1200, 60, 0.7, 0.3); noise(0.5, 4000, 0.4); },
  wave: () => tone(220, 440, 0.5, 0.15, 'triangle'),
};

export function sfx(name) { if (ctx && ctx.state === 'running') SOUNDS[name]?.(); }
