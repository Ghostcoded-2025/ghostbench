import * as THREE from 'three';
import { ARENA_R, ENEMIES, WEAPONS, killScore, waveComposition, hpScale, dmgScale } from './config.js';
import { buildWorld, loadModels, model, collide, insideObstacle, rayWorld, hasLOS, obstacles } from './world.js';
import { FX } from './fx.js';
import { initAudio, sfx } from './audio.js';

const $ = (id) => document.getElementById(id);
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ------------------------------------------------------------------ setup
// Detect software rasterizers and drop expensive effects there.
const lowGfx = (() => {
  const q = new URLSearchParams(location.search).get('gfx');
  if (q) return q === 'low';
  const gl = document.createElement('canvas').getContext('webgl2');
  const ext = gl?.getExtension('WEBGL_debug_renderer_info');
  const name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '';
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return /swiftshader|llvmpipe|software/i.test(name);
})();
const renderer = new THREE.WebGLRenderer({ antialias: !lowGfx, powerPreference: 'high-performance' });
renderer.setPixelRatio(lowGfx ? 0.75 : Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = !lowGfx;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
$('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.05, 600);
camera.rotation.order = 'YXZ';
scene.add(camera);
buildWorld(scene, lowGfx);
const fx = new FX(scene);

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});

// View model
const view = new THREE.Group();
view.scale.setScalar(0.7);
camera.add(view);
const noShadow = (m) => m.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
const arms = model('fp_arms', noShadow);
arms.rotation.y = Math.PI;
view.add(arms);
const guns = WEAPONS.map((w) => {
  const g = model(w.model, noShadow);
  g.rotation.y = Math.PI;
  view.add(g);
  return g;
});
const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: fx.tex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
flash.visible = false;
view.add(flash);

// ------------------------------------------------------------------ state
const param = new URLSearchParams(location.search).get('wave');
const urlWave = /^\d+$/.test(param ?? '') && +param >= 1 ? Math.min(+param, 9999) : null;

const G = { state: 'playing', menu: true, wave: 1, score: 0, kills: 0, enemies: [], shots: [], hazards: [], pickups: [], boss: null, intermission: 0, time: 0, shake: 0, hurt: 0, hitT: 0 };
const P = { pos: V(), vel: V(), yaw: 0, pitch: 0, hp: 100, maxHp: 100, dodgeT: 0, dodgeCd: 0, dodgeDir: V(), weapon: 0, ammo: [], cd: 0, reloadT: 0, kick: 0, zoom: false, bob: 0, swapT: 0 };
const keys = new Set();
let mouseDown = false, locked = false, lockFailed = false;

const api = {
  wave: 1, score: 0, playerHealth: 100, state: 'playing', enemies: [], boss: null,
  debug: {
    killEnemy() {
      if (G.menu) begin();
      if (G.state !== 'playing') return;
      if (!G.enemies.length) startWave(G.wave + 1);
      const e = G.enemies.find((e) => !e.def.boss) || G.enemies[0];
      killEnemy(e);
      sync();
    },
    killPlayer() { if (G.menu) begin(); gameOver(); sync(); },
    restart() { newRun(1); begin(); sync(); },
  },
};
window.__ghostbench = api;

function sync() {
  api.wave = G.wave;
  api.score = G.score;
  api.playerHealth = Math.max(0, Math.round(P.hp * 10) / 10);
  api.state = G.state;
  api.enemies = G.enemies.map((e) => (e.def.shield ? { type: e.type, shielded: e.shield > 0 } : { type: e.type }));
  api.boss = G.boss ? { type: G.boss.type, shielded: G.boss.shield > 0 } : null;
}

// ------------------------------------------------------------------ shared geometry
const boltGeo = new THREE.CapsuleGeometry(0.09, 1.1, 2, 6).rotateX(Math.PI / 2);
const boltMats = {};
const boltMat = (c) => (boltMats[c] ??= new THREE.MeshBasicMaterial({ color: c, toneMapped: false }));
const shieldGeo = new THREE.SphereGeometry(1, 24, 16);
const shieldMat = () => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  uniforms: { t: { value: 0 }, hit: { value: 0 }, col: { value: new THREE.Color(0x3a9cff) } },
  vertexShader: 'varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ vP=position; vec4 mv=modelViewMatrix*vec4(position,1.); vN=normalize(normalMatrix*normal); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }',
  fragmentShader: `varying vec3 vN; varying vec3 vV; varying vec3 vP; uniform float t; uniform float hit; uniform vec3 col;
    void main(){ float f = pow(1.-abs(dot(normalize(vN),normalize(vV))), 2.5);
      float g = .5+.5*sin(vP.y*28.-t*4.); float h = step(.92, fract(atan(vP.z,vP.x)*3.+vP.y*2.+t*.3));
      gl_FragColor = vec4(col*(1.+hit), f*.9 + g*.06 + h*.08 + hit*.35 + .04); }`,
});
const hazardGeo = new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2);
const hazardRing = new THREE.RingGeometry(0.92, 1, 40).rotateX(-Math.PI / 2);

// ------------------------------------------------------------------ flow
function clearWorld() {
  for (const e of G.enemies) removeEnemy(e);
  for (const s of G.shots) scene.remove(s.mesh);
  for (const h of G.hazards) scene.remove(h.mesh);
  for (const p of G.pickups) scene.remove(p.mesh);
  G.enemies = []; G.shots = []; G.hazards = []; G.pickups = []; G.boss = null;
  fx.clear();
  $('feed').innerHTML = '';
}

function newRun(wave) {
  clearWorld();
  Object.assign(G, { state: 'playing', score: 0, kills: 0, intermission: 0, shake: 0, hurt: 0, nextShot: 0 });
  Object.assign(P, { yaw: 0, pitch: 0, hp: P.maxHp, dodgeT: 0, dodgeCd: 0, weapon: 0, cd: 0, reloadT: 0, kick: 0, zoom: false, swapT: 0.3 });
  P.pos.set(0, 0, 4); P.vel.set(0, 0, 0);
  P.ammo = WEAPONS.map((w) => ({ clip: w.clip, reserve: w.reserve }));
  $('gameover').classList.add('hidden');
  startWave(wave);
  sync();
}

function begin() {
  G.menu = false;
  $('title').classList.add('hidden');
  $('hud').classList.remove('hidden');
  view.visible = true;
}

function gameOver() {
  if (G.state === 'gameover') return;
  G.state = 'gameover';
  P.hp = 0; P.zoom = false; mouseDown = false;
  $('go-wave').textContent = G.wave;
  $('go-score').textContent = G.score.toLocaleString();
  $('go-kills').textContent = G.kills;
  $('gameover').classList.remove('hidden');
  $('hud').classList.add('hidden');
  $('scope').classList.add('hidden');
  view.visible = false;
  if (document.pointerLockElement) document.exitPointerLock();
  sfx('boom');
  sync();
}

let bannerTimer;
function banner(title, sub = '', warn = false) {
  $('banner-title').textContent = title;
  $('banner-sub').textContent = sub;
  $('banner').classList.toggle('warn', warn);
  $('banner').classList.add('show');
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => $('banner').classList.remove('show'), 2600);
}

function feed(text) {
  const d = document.createElement('div');
  d.textContent = text;
  $('feed').prepend(d);
  while ($('feed').children.length > 5) $('feed').lastChild.remove();
  setTimeout(() => d.remove(), 2500);
}

function spawnPoint(i, n, front) {
  const facing = Math.atan2(-Math.cos(P.yaw), -Math.sin(P.yaw));
  for (let tries = 0; tries < 30; tries++) {
    const a = front ? facing + rand(-0.6, 0.6) : facing + (i / n) * Math.PI * 2 + rand(-0.3, 0.3);
    const d = front ? rand(16, 28) : rand(22, 34);
    const p = V(P.pos.x + Math.cos(a) * d, 0, P.pos.z + Math.sin(a) * d);
    if (Math.hypot(p.x, p.z) > ARENA_R - 3) continue;
    if (obstacles.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < o.r + 2)) continue;
    return p;
  }
  const a = rand(0, Math.PI * 2);
  return V(Math.cos(a) * 40, 0, Math.sin(a) * 40);
}

function startWave(n) {
  G.wave = n;
  G.intermission = 0;
  const list = waveComposition(n);
  list.forEach((type, i) => {
    let p;
    if (ENEMIES[type].boss) {
      const f = V(-Math.sin(P.yaw), 0, -Math.cos(P.yaw));
      p = P.pos.clone().addScaledVector(f, 20).setY(0);
      if (Math.hypot(p.x, p.z) > ARENA_R - 6) p = P.pos.clone().multiplyScalar(-0.3).setY(0);
      collide(p, 3);
    } else p = spawnPoint(i, list.length, i < 8 && !G.boss);
    spawnEnemy(type, p);
  });
  for (let i = 0; i < (G.boss ? 5 : 2); i++) dropPickup(V(rand(-20, 20), 0, rand(-20, 20)), i % 2 ? 'health' : 'ammo');
  if (G.boss) banner(G.boss.def.name.toUpperCase(), `Wave ${n} · Break the shield`, true);
  else banner(`WAVE ${n}`, `${list.length} hostiles inbound`);
  sfx('wave');
  sync();
}

// ------------------------------------------------------------------ enemies
function spawnEnemy(type, p) {
  const def = ENEMIES[type];
  const scale = def.boss ? 1 + (G.wave / 5 - 1) * 0.5 : hpScale(G.wave);
  const e = {
    type, def, pos: p.clone(), hp: def.hp * scale, maxHp: def.hp * scale,
    shield: (def.shield || 0) * scale, maxShield: (def.shield || 0) * scale,
    cd: rand(2.5, 5), burst: 0, burstT: 0, t: rand(0, 10), strafe: Math.random() < 0.5 ? 1 : -1, strafeT: rand(1, 3),
    mode: 'move', modeT: 0, dir: V(), parts: {}, flashT: 0, enraged: false, special: 4, special2: 8, lastHit: 0, spawnT: 0.6,
    mesh: new THREE.Group(),
  };
  if (type === 'droideka') e.mode = 'roll';
  if (type === 'crab') e.cd = 0;
  if (def.fly) e.pos.y = def.fly;
  e.body = model(type, (m) => {
    m.traverse((o) => { if (o.parent === m) e.parts[o.name] = o; });
    if (def.boss) {
      e.mats = [];
      const mat = m.children.flatMap((c) => c.children).find((o) => o.material.emissive)?.material.clone();
      if (mat) { e.mats.push(mat); m.traverse((o) => { if (o.isMesh && o.material.emissive) o.material = mat; }); }
      if (e.enraged) rageLook(e);
    }
  });
  e.body.scale.setScalar(def.scale || 1);
  e.mesh.add(e.body);
  e.mesh.position.copy(e.pos);
  if (def.shield) {
    e.bubble = new THREE.Mesh(shieldGeo, shieldMat());
    e.shieldR = def.boss ? def.h * 0.68 : 1.8;
    e.bubble.scale.setScalar(e.shieldR);
    e.bubble.position.y = def.h * 0.45;
    e.mesh.add(e.bubble);
  }
  if (type === 'sniper') {
    e.laser = new THREE.Mesh(fx.beamGeo, new THREE.MeshBasicMaterial({ color: 0xff2010, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }));
    e.laser.visible = false;
    scene.add(e.laser);
  }
  scene.add(e.mesh);
  G.enemies.push(e);
  if (def.boss) G.boss = e;
  return e;
}

function removeEnemy(e) {
  scene.remove(e.mesh);
  if (e.laser) scene.remove(e.laser);
  e.bubble?.material.dispose();
  e.aura?.material.dispose();
  e.mats?.forEach((m) => m.dispose());
}

const center = (e) => V(e.pos.x, e.pos.y + (e.def.fly ? 0 : e.def.h * 0.55), e.pos.z);
const eye = () => V(P.pos.x, P.pos.y + 1.7, P.pos.z);

function rageLook(e) {
  e.mats?.forEach((m) => { m.emissive.set(0xff2000); m.emissiveIntensity = 0.15; });
}

function damageEnemy(e, dmg, shieldDmg, at) {
  if (e.dead) return;
  e.lastHit = G.time;
  if (e.shield > 0) {
    e.shield -= shieldDmg;
    e.bubble.material.uniforms.hit.value = 1;
    if (at) fx.sparks(at, 0x60b0ff, 3, 5);
    hitmark('shield');
    if (e.shield <= 0) {
      e.shield = 0;
      e.bubble.visible = false;
      fx.explosion(center(e), e.shieldR * 1.3, 0x3a9cff);
      sfx('shield');
      if (e.def.boss) enrage(e);
      sync();
    }
  } else {
    e.hp -= dmg;
    e.flashT = 0.1;
    if (at) fx.sparks(at, 0xffc060, 3, 5);
    hitmark(e.hp <= 0 ? 'kill' : '');
    if (e.hp <= 0) killEnemy(e);
  }
  sfx('hit');
}

function enrage(e) {
  e.enraged = true;
  e.special = 1.5; e.special2 = 3; e.cd = 1;
  e.mode = 'move';
  rageLook(e);
  e.aura = new THREE.Sprite(new THREE.SpriteMaterial({ map: fx.tex, color: 0xff3010, blending: THREE.AdditiveBlending, transparent: true, opacity: 0.55, depthWrite: false }));
  e.aura.scale.setScalar(e.def.h * 2);
  e.aura.position.y = e.def.h * 0.5;
  e.mesh.add(e.aura);
  fx.ring(e.pos, 0xff3010, 14, 0.8);
  banner('ENRAGED!', `${e.def.name} is going all out`, true);
  G.shake = 0.6;
  sfx('rage');
}

function killEnemy(e, credit = true) {
  if (e.dead) return;
  e.dead = true;
  G.enemies = G.enemies.filter((x) => x !== e);
  removeEnemy(e);
  const c = center(e);
  if (credit) {
    const pts = killScore(G.wave, e.def.boss);
    G.score += pts; G.kills++;
    feed(`${e.def.name}  +${pts}`);
  }
  if (e.def.boss) {
    G.boss = null;
    for (let i = 0; i < 6; i++) setTimeout(() => fx.explosion(c.clone().add(V(rand(-3, 3), rand(-2, 3), rand(-3, 3))), 6), i * 150);
    fx.debris(c, 30, 14);
    G.shake = 1;
    sfx('boom');
    banner(`${e.def.name.toUpperCase()} DEFEATED`, `+${killScore(G.wave, true)} points`);
    for (const h of G.hazards) scene.remove(h.mesh);
    G.hazards = [];
  } else if (e.type === 'bomber') {
    fx.explosion(c, e.def.blast * 0.8);
    fx.debris(c, 8, 10);
    sfx('boom');
    const d = e.pos.distanceTo(P.pos);
    if (d < e.def.blast) hurt(e.def.dmg * (credit ? 0.5 : 1) * (1 - (d / e.def.blast) * 0.5));
    G.shake = Math.max(G.shake, clamp(1 - d / 25, 0, 0.8));
    if (credit) for (const o of [...G.enemies]) if (o.pos.distanceTo(e.pos) < e.def.blast) damageEnemy(o, 80, 60);
  } else {
    fx.explosion(c, 1.6);
    fx.debris(c, 8);
    sfx('kill');
  }
  if (credit && !e.def.boss && Math.random() < 0.4) dropPickup(e.pos, P.hp < 60 && Math.random() < 0.6 ? 'health' : 'ammo');
  if (!G.enemies.length && G.state === 'playing') {
    G.intermission = 3.5;
    P.hp = Math.min(P.maxHp, P.hp + 25);
    if (!e.def.boss) banner(`WAVE ${G.wave} CLEARED`, (G.wave + 1) % 5 === 0 ? 'Warning: massive signature approaching' : '+25 health · Get ready', (G.wave + 1) % 5 === 0);
    for (const s of G.shots) if (!s.rocket) s.life = 0;
  }
  sync();
}

function hitmark(kind) {
  G.hitT = 0.15;
  $('hitmarker').className = kind;
}

function hurt(dmg) {
  if (G.state !== 'playing' || P.dodgeT > 0) return;
  P.hp -= dmg * dmgScale(G.wave);
  P.calm = 0;
  G.hurt = Math.min(0.8, G.hurt + 0.35);
  G.shake = Math.max(G.shake, 0.25);
  sfx('hurt');
  if (P.hp <= 0) gameOver();
}

// ------------------------------------------------------------------ projectiles
function fireBolt(from, target, speed, dmg, { color = 0xff3020, size = 1, spread = 0.6, angle = 0 } = {}) {
  const dir = target.clone().add(V(rand(-spread, spread), rand(-spread, spread) * 0.5, rand(-spread, spread))).sub(from).normalize();
  if (angle) dir.applyAxisAngle(V(0, 1, 0), angle);
  const mesh = new THREE.Mesh(boltGeo, boltMat(color));
  mesh.scale.set(size * 0.8, size * 0.8, Math.min(size, 1.2));
  mesh.position.copy(from);
  mesh.lookAt(from.clone().add(dir));
  scene.add(mesh);
  G.shots.push({ mesh, vel: dir.multiplyScalar(speed), dmg, life: 5, r: 0.4 + size * 0.12, color });
  sfx('enemy');
}

function addHazard(pos, r, delay, dmg) {
  const mesh = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color: 0xff3010, transparent: true, opacity: 0.3, depthWrite: false });
  const fill = new THREE.Mesh(hazardGeo, mat);
  const ring = new THREE.Mesh(hazardRing, new THREE.MeshBasicMaterial({ color: 0xff5020, side: THREE.DoubleSide }));
  ring.scale.setScalar(r);
  mesh.add(fill, ring);
  mesh.position.set(pos.x, 0.08, pos.z);
  scene.add(mesh);
  G.hazards.push({ mesh, fill, r, t: delay, max: delay, dmg });
}

function explodeAt(pos, w) {
  fx.explosion(pos, w.splash * 0.8);
  sfx('boom');
  G.shake = Math.max(G.shake, clamp(1 - pos.distanceTo(P.pos) / 30, 0, 0.6));
  for (const e of [...G.enemies]) {
    const d = Math.max(0, center(e).distanceTo(pos) - e.def.r);
    if (d < w.splash) { const k = 1 - (d / w.splash) * 0.6; damageEnemy(e, w.dmg * k, w.shield * k); }
  }
}

function updateShots(dt) {
  const pc = V(P.pos.x, P.pos.y + 1.1, P.pos.z);
  for (const s of G.shots) {
    if (s.life <= 0) continue;
    s.life -= dt;
    const p = s.mesh.position, prev = p.clone();
    p.addScaledVector(s.vel, dt);
    const seg = new THREE.Line3(prev, p), q = V();
    if (s.rocket) {
      if (Math.random() < 0.8) fx.glow(prev, 0xff8030, 0.7, 0.3, 0.5);
      const hit = G.enemies.some((e) => seg.closestPointToPoint(center(e), true, q).distanceTo(center(e)) < (e.shield > 0 ? e.shieldR : Math.max(e.def.r, e.def.h * 0.5)));
      if (hit || p.y < 0.1 || insideObstacle(p) || Math.hypot(p.x, p.z) > ARENA_R + 3 || s.life <= 0) { explodeAt(p.clone(), s.rocket); s.life = 0; }
      continue;
    }
    seg.closestPointToPoint(pc, true, q);
    if (Math.hypot(q.x - pc.x, q.z - pc.z) < s.r && Math.abs(q.y - pc.y) < 1.1) {
      if (P.dodgeT <= 0) { hurt(s.dmg); s.life = 0; }
    } else if (p.y < 0 || insideObstacle(p)) { fx.glow(p, s.color, 1, 0.15); s.life = 0; }
  }
  G.shots = G.shots.filter((s) => s.life > 0 || (scene.remove(s.mesh), false));

  G.hazards = G.hazards.filter((h) => {
    h.t -= dt;
    h.fill.scale.setScalar(Math.max(0.01, h.r * (1 - h.t / h.max)));
    if (h.t > 0) return true;
    const p = h.mesh.position;
    fx.explosion(V(p.x, 0.8, p.z), h.r * 1.2, 0xff4010);
    sfx('boom');
    if (Math.hypot(p.x - P.pos.x, p.z - P.pos.z) < h.r && P.pos.y < 2.5) hurt(h.dmg);
    scene.remove(h.mesh);
    return false;
  });
}

// ------------------------------------------------------------------ AI
function move(e, dir, speed, dt) {
  if (!e.def.fly && e.mode !== 'dash') {
    // Steer around obstacles ahead.
    for (const o of obstacles) {
      const ox = o.x - e.pos.x, oz = o.z - e.pos.z, ahead = ox * dir.x + oz * dir.z, clear = o.r + e.def.r + 0.3;
      if (ahead < 0 || ahead > clear + 3) continue;
      const lat = ox * -dir.z + oz * dir.x;
      if (Math.abs(lat) < clear) {
        const push = (lat > 0 ? -1 : 1) * 1.5;
        dir = V(dir.x - dir.z * push, 0, dir.z + dir.x * push).normalize();
        break;
      }
    }
  }
  e.pos.addScaledVector(dir, speed * dt);
  if (!e.def.fly) collide(e.pos, Math.min(e.def.r, 1.5));
  else { const d = Math.hypot(e.pos.x, e.pos.z); if (d > ARENA_R) { e.pos.x *= ARENA_R / d; e.pos.z *= ARENA_R / d; } }
}

function updateEnemy(e, dt) {
  const d = e.def;
  e.t += dt; e.cd -= dt; e.strafeT -= dt; e.modeT -= dt; e.flashT -= dt; e.spawnT -= dt;
  if (e.strafeT <= 0) { e.strafe *= -1; e.strafeT = rand(1.5, 4); }
  const to = V(P.pos.x - e.pos.x, 0, P.pos.z - e.pos.z);
  const dist = to.length();
  to.normalize();
  const side = V(-to.z * e.strafe, 0, to.x * e.strafe);
  const target = V(P.pos.x, P.pos.y + 1.2, P.pos.z);
  const muzzle = (off = 0, h = 0.7) => center(e).setY(e.pos.y + (d.fly ? 0 : d.h * h)).addScaledVector(to, d.r).addScaledVector(V(-to.z, 0, to.x), off);
  const keepRange = (speed = d.speed) => {
    if ((e.losT = (e.losT || 0) - dt) <= 0) { e.losT = 0.5; e.blind = !hasLOS(center(e), target); }
    const fwd = dist > d.range + 4 || e.blind ? 1 : dist < d.range - 5 ? -0.6 : 0;
    move(e, to.clone().multiplyScalar(fwd).addScaledVector(side, 0.6).normalize(), speed * (fwd ? 1 : 0.6), dt);
  };
  const canSee = () => dist < 60 && hasLOS(muzzle(), target);
  const rateMul = Math.max(0.6, 1 - (G.wave - 1) * 0.04);
  let moving = 1, face = to;

  // Shared burst fire
  if (e.burst > 0 && (e.burstT -= dt) <= 0) {
    e.burst--; e.burstT = 0.14;
    if (e.type === 'droideka') { fireBolt(muzzle(0.55, 0.53), target, d.bolt, d.dmg, { spread: 1.3 }); fireBolt(muzzle(-0.55, 0.53), target, d.bolt, d.dmg, { spread: 1.3 }); }
    else fireBolt(muzzle(e.burst % 2 ? 0.6 : -0.6, 0.63), target, d.bolt, d.dmg, { spread: 1.4 });
  }
  const tryFire = () => {
    if (e.cd > 0) return;
    // Global fire budget keeps crowds fair; it loosens as waves climb.
    if (G.time < G.nextShot || !canSee()) { e.cd = rand(0.3, 0.8); return; }
    G.nextShot = G.time + Math.max(0.25, 0.9 - G.wave * 0.07);
    e.cd = d.fire * rateMul * rand(0.8, 1.3);
    if (d.burst) { e.burst = d.burst; e.burstT = 0; }
    else fireBolt(muzzle(0, 0.68), target, d.bolt, d.dmg, { color: d.fly ? 0xd060ff : 0xff3020, spread: 1.3 });
  };

  switch (e.type) {
    case 'battle_droid':
    case 'super_battle_droid':
      keepRange(); tryFire(); break;

    case 'swarm': {
      const orbit = to.clone().multiplyScalar(dist > d.range ? 1 : -0.2).addScaledVector(side, 1.1);
      orbit.x += Math.sin(e.t * 2.3) * 0.6; orbit.z += Math.cos(e.t * 1.7) * 0.6;
      move(e, orbit.normalize(), d.speed, dt);
      e.pos.y = d.fly + Math.sin(e.t * 2) * 1.1;
      tryFire(); break;
    }

    case 'droideka':
      if (e.mode === 'roll') {
        move(e, to, d.speed, dt);
        if (dist < d.range + 2 || e.modeT < -4) { e.mode = 'deployed'; e.modeT = 0; e.cd = 0.8; }
      } else {
        moving = 0;
        if (dist > 28) { e.mode = 'roll'; e.modeT = 0; }
        if (e.shield > 0 && G.time - e.lastHit > 4) e.shield = Math.min(e.maxShield, e.shield + 10 * dt);
        tryFire();
      }
      break;

    case 'charging_droid':
      if (e.mode === 'move') {
        move(e, to.clone().addScaledVector(side, 0.3).normalize(), d.speed, dt);
        if (dist < 16 && e.cd <= 0 && canSee()) { e.mode = 'wind'; e.modeT = 0.6; }
      } else if (e.mode === 'wind') {
        moving = 0;
        if (Math.random() < 0.5) fx.glow(center(e), 0xff8020, 2, 0.1);
        if (e.modeT <= 0) { e.mode = 'dash'; e.modeT = 0.9; e.dir.copy(to); e.hitDone = false; }
      } else if (e.mode === 'dash') {
        face = e.dir;
        move(e, e.dir, 24, dt);
        fx.glow(center(e), 0xff6020, 1.4, 0.25);
        if (!e.hitDone && dist < 1.6) { e.hitDone = true; hurt(d.melee); P.vel.addScaledVector(e.dir, 14); }
        if (e.modeT <= 0) { e.mode = 'move'; e.cd = 3.5; }
      }
      break;

    case 'bomber':
      if (e.mode === 'fuse') {
        moving = 0;
        fx.glow(center(e), 0xff3010, 3, 0.08);
        if (e.modeT <= 0) { killEnemy(e, false); return; }
        break;
      }
      move(e, to.clone().addScaledVector(side, dist > 6 ? Math.sin(e.t * 3) * 0.9 : 0).normalize(), d.speed, dt);
      if (dist < 12 && Math.random() < 0.3) fx.glow(center(e).setY(2), 0xff3010, 1.5, 0.12);
      if (dist < 3) { e.mode = 'fuse'; e.modeT = 0.6; }
      break;

    case 'crab':
      if (dist > 2.2) move(e, to.clone().addScaledVector(side, dist > 6 ? 0.7 : 0).normalize(), d.speed, dt);
      else { moving = 0; if (e.cd <= 0) { e.cd = 1.5; e.modeT = 0.25; hurt(d.melee); } }
      break;

    case 'sniper':
      if (e.mode === 'move') {
        keepRange();
        if (e.cd <= 0) {
          if (canSee()) { e.mode = 'aim'; e.modeT = 1.8; e.aim = target.clone(); } else e.cd = 0.5;
        }
      } else {
        moving = 0;
        if (e.modeT > 0.35) e.aim.lerp(target, Math.min(1, dt * 6));
        const m = muzzle(-0.08, 0.66);
        e.laser.visible = true;
        e.laser.position.copy(m); e.laser.lookAt(e.aim);
        const w = e.modeT > 0.35 ? 0.015 : 0.05;
        e.laser.scale.set(w, w, m.distanceTo(e.aim) + 5);
        if (e.modeT <= 0) {
          fireBolt(m, e.aim, d.bolt, d.dmg, { spread: 0, size: 1.4, color: 0xff6040 });
          fx.glow(m, 0xff4020, 2.5, 0.2);
          e.laser.visible = false; e.mode = 'move'; e.cd = d.fire * rateMul;
        }
      }
      break;

    case 'grievous':
    case 'commander':
      ({ moving, face } = updateBoss(e, dt, { to, side, dist, target, muzzle, keepRange }));
      break;
  }

  // Separation
  for (const o of G.enemies) {
    if (o === e || o.def.fly !== d.fly) continue;
    const dx = e.pos.x - o.pos.x, dz = e.pos.z - o.pos.z, min = d.r + o.def.r, dd = Math.hypot(dx, dz);
    if (dd < min && dd > 0.01 && !d.boss) { e.pos.x += (dx / dd) * (min - dd) * 0.5; e.pos.z += (dz / dd) * (min - dd) * 0.5; }
  }

  animate(e, dt, moving, face);
}

function updateBoss(e, dt, { to, side, dist, target, muzzle, keepRange }) {
  const d = e.def, rage = e.enraged, g = e.type === 'grievous';
  const speed = d.speed * (rage ? 1.6 : 1);
  const color = g ? (rage ? 0x40ff70 : 0x40a0ff) : 0xff4020;
  let moving = 1, face = to;
  e.special -= dt; e.special2 -= dt;

  const fan = (n, arc, sp = d.bolt) => {
    for (let i = 0; i < n; i++) fireBolt(muzzle(0, 0.5), target, sp, d.dmg, { color, size: 1.5, spread: 0, angle: n > 1 ? (i / (n - 1) - 0.5) * arc : 0 });
  };
  const nova = (n) => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, from = V(e.pos.x, 1.2, e.pos.z);
      fireBolt(from, V(e.pos.x + Math.cos(a) * 10, 1.2, e.pos.z + Math.sin(a) * 10), 18, d.dmg, { color, size: 1.5, spread: 0 });
    }
    fx.ring(e.pos, color, 10, 0.6);
  };

  if (e.mode === 'wind') {
    moving = 0;
    fx.glow(center(e), color, 6, 0.1);
    if (e.modeT <= 0) { e.mode = 'dash'; e.modeT = 0.8; e.dir.copy(to); e.hitDone = false; }
    return { moving, face };
  }
  if (e.mode === 'dash') {
    move(e, e.dir, rage ? 34 : 26, dt);
    fx.glow(center(e), color, 5, 0.25);
    if (!e.hitDone && dist < 4.5) { e.hitDone = true; e.modeT = 0; hurt(d.melee); P.vel.addScaledVector(e.dir, 22); fx.ring(e.pos, color, 6); }
    if (e.modeT <= 0) { e.mode = 'move'; if (rage) nova(16); }
    return { moving, face: e.dir };
  }

  if (g) {
    const hold = rage ? 7 : 11;
    move(e, to.clone().multiplyScalar(dist > hold ? 1 : dist < hold - 3 ? -0.8 : 0).addScaledVector(side, 0.7).normalize(), speed, dt);
    if (dist < 5.5 && e.cd <= 0) { hurt(d.melee); e.cd = rage ? 1.1 : 1.6; P.vel.addScaledVector(to, 12); }
    else if (e.cd <= 0) { e.cd = d.fire * (rage ? 0.6 : 1); fan(rage ? 5 : 3, rage ? 0.7 : 0.35); }
    if (e.special <= 0 && dist > 6) { e.special = rage ? 4 : 7; e.mode = 'wind'; e.modeT = rage ? 0.7 : 1; }
    if (rage && e.special2 <= 0) {
      e.special2 = 5;
      for (let i = 1; i <= 6; i++) addHazard(e.pos.clone().addScaledVector(to, i * 5), 3, 0.8 + i * 0.12, 10);
    }
  } else {
    keepRange(speed);
    if (e.cd <= 0) {
      e.cd = d.fire * (rage ? 0.65 : 1);
      if (rage) fan(7, 0.9);
      else for (const o of [-1.3, 1.3]) fireBolt(muzzle(o, 0.55), target, d.bolt, d.dmg, { color, size: 1.6, spread: 1.2 });
    }
    if (e.special <= 0) {
      e.special = rage ? 3.5 : 5;
      const n = rage ? 7 : 3;
      addHazard(P.pos, 3.5, 1.6, 10);
      for (let i = 1; i < n; i++) addHazard(V(P.pos.x + rand(-9, 9), 0, P.pos.z + rand(-9, 9)), 3.5, 1.6 + i * 0.15, 10);
    }
    if (rage && e.special2 <= 0) {
      e.special2 = 7;
      nova(20);
      if (G.enemies.length < 10) for (let i = 0; i < 3; i++) spawnEnemy('swarm', e.pos.clone().add(V(rand(-3, 3), 0, rand(-3, 3))));
    }
  }
  return { moving, face };
}

function animate(e, dt, moving, face) {
  const d = e.def, p = e.parts;
  e.mesh.position.copy(e.pos);
  const want = Math.atan2(face.x, face.z);
  let diff = want - e.mesh.rotation.y;
  diff = Math.atan2(Math.sin(diff), Math.cos(diff));
  e.mesh.rotation.y += diff * Math.min(1, dt * 10);

  const sw = Math.sin(e.t * (d.speed * 1.6 + 3)) * 0.6 * moving;
  if (p.legL) p.legL.rotation.x = e.type === 'crab' ? sw * 0.3 : sw;
  if (p.legR) p.legR.rotation.x = e.type === 'crab' ? -sw * 0.3 : -sw;
  if (e.type === 'crab') {
    const snap = e.modeT > 0 ? -0.6 : Math.sin(e.t * 6) * 0.15;
    if (p.armL) { p.armL.rotation.x = snap; p.armR.rotation.x = snap; }
  } else if (e.type === 'swarm') {
    if (p.armL) { p.armL.rotation.z = Math.sin(e.t * 30) * 0.5; p.armR.rotation.z = -p.armL.rotation.z; }
  } else if (e.type === 'bomber') {
    if (p.head) { p.head.rotation.y += dt * 6; p.head.scale.setScalar(1 + Math.sin(e.t * 14) * 0.06); }
  } else if (e.type === 'droideka') {
    if (e.mode === 'roll') { e.body.rotation.y += dt * 14; e.body.scale.setScalar(d.scale * 0.8); e.body.position.y = 0.1; }
    else { e.body.rotation.y = 0; e.body.scale.setScalar(d.scale); e.body.position.y = 0; }
  } else if (e.type === 'grievous') {
    for (let i = 0; i < 4; i++) {
      const s = p['saber' + i];
      if (!s) continue;
      if (e.mode === 'dash') s.rotation.x += dt * (i % 2 ? 16 : -16);
      else s.rotation.x = e.enraged ? Math.sin(e.t * 9 + i * 1.5) * 1.1 : Math.sin(e.t * 3 + i * 1.5) * 0.5;
    }
  } else if (p.armL) {
    const rec = e.burst > 0 || e.cd > (d.fire || 9) * 0.9 ? -0.15 : 0;
    p.armL.rotation.x = sw * 0.15 + rec; p.armR.rotation.x = -sw * 0.15 + rec;
  }
  if (e.type !== 'droideka') {
    e.body.position.y = Math.abs(sw) * 0.1 - Math.max(0, e.spawnT) * 2;
    const s = (d.scale || 1) * (e.flashT > 0 ? 1.06 : 1);
    e.body.scale.setScalar(s);
  }
  if (e.bubble?.visible) {
    const u = e.bubble.material.uniforms;
    u.t.value = e.t; u.hit.value = Math.max(0, u.hit.value - dt * 5);
  }
  if (e.aura) e.aura.material.opacity = 0.4 + Math.sin(e.t * 10) * 0.15;
}

// ------------------------------------------------------------------ pickups
function dropPickup(pos, kind) {
  const mesh = model('pickup_' + kind);
  mesh.position.set(pos.x, 0.8, pos.z);
  collide(mesh.position, 1);
  scene.add(mesh);
  G.pickups.push({ mesh, kind, life: 30 });
}

function updatePickups(dt) {
  G.pickups = G.pickups.filter((p) => {
    p.life -= dt;
    p.mesh.rotation.y += dt * 2;
    p.mesh.position.y = 0.8 + Math.sin(G.time * 3) * 0.15;
    const near = Math.hypot(p.mesh.position.x - P.pos.x, p.mesh.position.z - P.pos.z) < 2;
    if (near) {
      if (p.kind === 'health') { P.hp = Math.min(P.maxHp, P.hp + 30); feed('+30 Health'); }
      else { WEAPONS.forEach((w, i) => { if (w.pickup) P.ammo[i].reserve = Math.min(w.max, P.ammo[i].reserve + w.pickup); }); feed('+Ammo'); }
      sfx('pickup');
    }
    if (near || p.life <= 0) { scene.remove(p.mesh); return false; }
    return true;
  });
}

// ------------------------------------------------------------------ player
function rayEnemy(o, dir, e) {
  if (e.shield > 0 && e.bubble.visible) {
    const c = e.pos.clone().setY(e.pos.y + e.bubble.position.y);
    const oc = c.sub(o), t = oc.dot(dir);
    const d2 = oc.lengthSq() - t * t, r2 = e.shieldR * e.shieldR;
    return d2 < r2 && t > -e.shieldR ? Math.max(0, t - Math.sqrt(r2 - d2)) : -1;
  }
  // Vertical cylinder hitbox
  const r = e.def.r + 0.1, y0 = e.pos.y - (e.def.fly ? 0.5 : 0), y1 = y0 + e.def.h + 0.1;
  const fx_ = o.x - e.pos.x, fz = o.z - e.pos.z, a = dir.x * dir.x + dir.z * dir.z;
  if (a < 1e-8) return -1;
  const b = fx_ * dir.x + fz * dir.z, disc = b * b - a * (fx_ * fx_ + fz * fz - r * r);
  if (disc < 0) return -1;
  const s = Math.sqrt(disc);
  let t0 = Math.max(0, (-b - s) / a), t1 = (-b + s) / a;
  if (t1 < 0) return -1;
  if (Math.abs(dir.y) > 1e-6) {
    let ta = (y0 - o.y) / dir.y, tb = (y1 - o.y) / dir.y;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
  } else if (o.y < y0 || o.y > y1) return -1;
  return t0 <= t1 ? t0 : -1;
}

function switchWeapon(i) {
  i = (i + WEAPONS.length) % WEAPONS.length;
  if (i === P.weapon) return;
  P.weapon = i; P.reloadT = 0; P.swapT = 0.25; P.cd = 0; P.zoom = false;
}

function reload() {
  const w = WEAPONS[P.weapon], a = P.ammo[P.weapon];
  if (P.reloadT > 0 || a.clip >= w.clip || a.reserve <= 0) return;
  P.reloadT = w.reload; P.zoom = false;
  sfx('reload');
}

function shoot() {
  const w = WEAPONS[P.weapon], a = P.ammo[P.weapon];
  if (P.cd > 0 || P.reloadT > 0 || P.swapT > 0) return;
  if (a.clip <= 0) {
    if (a.reserve > 0) reload(); else switchWeapon(0);
    return;
  }
  a.clip--; P.cd = w.rate; P.kick = w.kick;
  sfx(w.id);
  camera.updateMatrixWorld();
  const o = eye();
  const fwd = camera.getWorldDirection(V());
  const from = P.zoom && w.zoom ? o.clone().add(V(0, -0.2, 0)) : view.localToWorld(V(0, 0.02, -w.muzzle));
  flash.material.color.set(w.color);
  flash.position.set(0, 0.02, -w.muzzle - 0.05);
  flash.scale.setScalar(w.pellets > 1 || w.rocket ? 0.6 : 0.35);
  G.flashT = 0.05;

  if (w.rocket) {
    const hits = castAll(o, fwd, rayWorld(o, fwd));
    const aimAt = o.clone().addScaledVector(fwd, Math.max(5, hits.t));
    const mesh = model('rocket', noShadow);
    mesh.position.copy(from);
    const dir = aimAt.sub(from).normalize();
    mesh.lookAt(from.clone().add(dir));
    scene.add(mesh);
    G.shots.push({ mesh, vel: dir.multiplyScalar(55), life: 4, rocket: w });
    G.shake = Math.max(G.shake, 0.2);
  } else {
    for (let i = 0; i < w.pellets; i++) {
      const dir = fwd.clone().add(V(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(w.spread)).normalize();
      const wall = rayWorld(o, dir, 150);
      const { list, t } = castAll(o, dir, wall);
      const targets = w.pierce ? list : list.slice(0, 1);
      for (const h of targets) {
        const falloff = w.pellets > 1 ? clamp(1.3 - h.t / 30, 0.3, 1) : 1;
        const at = o.clone().addScaledVector(dir, h.t);
        const head = !h.e.def.fly && !h.e.def.boss && h.e.shield <= 0 && at.y > h.e.pos.y + h.e.def.h * 0.8 ? 1.5 : 1;
        damageEnemy(h.e, w.dmg * falloff * head, w.shield * falloff, at);
      }
      const end = o.clone().addScaledVector(dir, w.pierce ? wall : t);
      fx.beam(from, end, w.color, w.pierce ? 0.06 : 0.025, w.pierce ? 0.35 : 0.07);
      if (!targets.length && t < 150) fx.glow(end, w.color, 0.8, 0.15);
    }
    if (w.kick > 0.1) G.shake = Math.max(G.shake, 0.15);
  }
  if (a.clip === 0) reload();
}

function castAll(o, dir, max) {
  const list = [];
  for (const e of G.enemies) { const t = rayEnemy(o, dir, e); if (t >= 0 && t < max) list.push({ e, t }); }
  list.sort((a, b) => a.t - b.t);
  return { list, t: list.length ? list[0].t : max };
}

function moveInput() {
  const f = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
  const s = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
  return V(-Math.sin(P.yaw) * f + Math.cos(P.yaw) * s, 0, -Math.cos(P.yaw) * f - Math.sin(P.yaw) * s).normalize();
}

function dodge() {
  if (P.dodgeCd > 0) return;
  const m = moveInput();
  if (m.lengthSq() === 0) m.set(Math.sin(P.yaw), 0, Math.cos(P.yaw)); // backstep
  P.dodgeDir.copy(m);
  P.dodgeSide = m.x * Math.cos(P.yaw) - m.z * Math.sin(P.yaw);
  P.dodgeT = 0.28; P.dodgeCd = 1.0;
  sfx('dodge');
}

function updatePlayer(dt) {
  const w = WEAPONS[P.weapon], a = P.ammo[P.weapon];
  if (keys.has('ArrowLeft')) P.yaw += 2.2 * dt;
  if (keys.has('ArrowRight')) P.yaw -= 2.2 * dt;
  P.dodgeCd -= dt; P.cd -= dt; P.swapT -= dt;
  P.calm = (P.calm || 0) + dt;
  if (P.calm > 4) P.hp = Math.min(P.maxHp, P.hp + 3 * dt);
  const m = moveInput();
  if (P.dodgeT > 0) {
    P.dodgeT -= dt;
    P.pos.addScaledVector(P.dodgeDir, 26 * dt);
  } else {
    const sp = P.zoom ? 5 : 9;
    P.pos.addScaledVector(m, sp * dt);
    P.bob += m.lengthSq() * dt * 10;
  }
  P.pos.x += P.vel.x * dt; P.pos.z += P.vel.z * dt;
  P.vel.x *= Math.pow(0.01, dt); P.vel.z *= Math.pow(0.01, dt);
  if (keys.has('Space') && P.pos.y <= 0) P.vel.y = 7.5;
  P.vel.y -= 22 * dt;
  P.pos.y = Math.max(0, P.pos.y + P.vel.y * dt);
  if (P.pos.y === 0) P.vel.y = 0;
  collide(P.pos, 0.6);

  if (P.reloadT > 0 && (P.reloadT -= dt) <= 0) {
    const n = Math.min(w.clip - a.clip, a.reserve);
    a.clip += n; a.reserve -= n; P.reloadT = 0;
  }
  if (mouseDown || keys.has('KeyF')) shoot();
}

function updateCamera(dt) {
  const w = WEAPONS[P.weapon];
  G.shake = Math.max(0, G.shake - dt * 1.8);
  const sh = G.shake * 0.15;
  camera.position.set(P.pos.x + rand(-sh, sh), P.pos.y + 1.7 + Math.sin(P.bob) * 0.04 + rand(-sh, sh), P.pos.z);
  const roll = P.dodgeT > 0 ? -P.dodgeSide * 0.12 : 0;
  camera.rotation.set(P.pitch, P.yaw, THREE.MathUtils.lerp(camera.rotation.z, roll, Math.min(1, dt * 15)));
  const fov = P.zoom ? w.zoom || 55 : P.dodgeT > 0 ? 88 : 75;
  if (Math.abs(camera.fov - fov) > 0.05) { camera.fov += (fov - camera.fov) * Math.min(1, dt * 14); camera.updateProjectionMatrix(); }
  const scoped = P.zoom && !!w.zoom;
  $('scope').classList.toggle('hidden', !scoped);

  P.kick *= Math.pow(0.0005, dt);
  const rl = P.reloadT > 0 ? Math.sin((1 - P.reloadT / w.reload) * Math.PI) : 0;
  const sw = Math.max(0, P.swapT) * 1.2;
  view.visible = !scoped;
  view.position.set((P.zoom ? 0.08 : 0.17) + Math.cos(P.bob * 0.5) * 0.008, -0.19 + Math.sin(P.bob) * 0.006 - rl * 0.1 - sw, -0.5 + P.kick);
  view.rotation.set(P.kick * 1.5 - rl * 0.6, 0.04, rl * 0.5);
  guns.forEach((g, i) => (g.visible = i === P.weapon));
  G.flashT -= dt;
  flash.visible = G.flashT > 0;
}

// ------------------------------------------------------------------ HUD
$('slots').innerHTML = WEAPONS.map((w, i) => `<span>${i + 1} ${w.short}</span>`).join('');
const radar = $('radar').getContext('2d');
const setText = (id, v) => { const el = $(id); v = String(v); if (el.textContent !== v) el.textContent = v; };

function updateHud(dt) {
  const w = WEAPONS[P.weapon], a = P.ammo[P.weapon];
  setText('wave', G.wave);
  setText('score', G.score.toLocaleString());
  setText('kills', `${G.kills} kills`);
  setText('remaining', G.intermission > 0 ? `Next wave in ${Math.ceil(G.intermission)}` : `${G.enemies.length} hostiles`);
  setText('hptext', Math.ceil(P.hp));
  $('hpfill').style.width = `${(P.hp / P.maxHp) * 100}%`;
  $('hpfill').parentElement.classList.toggle('low', P.hp < 35);
  $('dodgefill').style.width = `${clamp(1 - P.dodgeCd, 0, 1) * 100}%`;
  setText('wname', w.name);
  setText('ammo', a.clip);
  setText('reserve', `/ ${a.reserve === Infinity ? '∞' : a.reserve}`);
  $('reloadfill').style.width = P.reloadT > 0 ? `${(1 - P.reloadT / w.reload) * 100}%` : '0';
  setText('reloadhint', P.reloadT > 0 ? 'RELOADING…' : a.clip === 0 && a.reserve === 0 ? 'NO AMMO' : a.clip <= w.clip / 3 ? 'Press R to reload' : '');
  [...$('slots').children].forEach((s, i) => s.classList.toggle('on', i === P.weapon));
  $('lockhint').classList.toggle('hidden', locked || lockFailed);

  const b = G.boss;
  $('bossbar').classList.toggle('hidden', !b);
  if (b) {
    setText('bossname', b.def.name.toUpperCase());
    setText('bossphase', b.enraged ? 'ENRAGED' : 'SHIELDED');
    $('bossbar').classList.toggle('enraged', b.enraged);
    $('bossshield').style.width = `${(b.shield / b.maxShield) * 100}%`;
    $('bosshp').style.width = `${(b.hp / b.maxHp) * 100}%`;
  }
  G.hurt = Math.max(0, G.hurt - dt * 1.5);
  G.hitT -= dt;
  $('hitmarker').style.opacity = G.hitT > 0 ? 1 : 0;
  $('vignette').style.opacity = Math.max(G.hurt, P.hp < 30 ? 0.35 + Math.sin(G.time * 5) * 0.1 : 0);

  radar.clearRect(0, 0, 170, 170);
  radar.strokeStyle = 'rgba(120,180,255,.25)';
  radar.beginPath(); radar.arc(85, 85, 42, 0, 7); radar.moveTo(85, 0); radar.lineTo(85, 170); radar.moveTo(0, 85); radar.lineTo(170, 85); radar.stroke();
  const c = Math.cos(P.yaw), s = Math.sin(P.yaw);
  const plot = (p, col, r) => {
    const dx = p.x - P.pos.x, dz = p.z - P.pos.z;
    let x = (dx * c - dz * s) * 1.6, y = (dx * s + dz * c) * 1.6;
    const l = Math.hypot(x, y); if (l > 78) { x *= 78 / l; y *= 78 / l; }
    radar.fillStyle = col; radar.beginPath(); radar.arc(85 + x, 85 + y, r, 0, 7); radar.fill();
  };
  for (const p of G.pickups) plot(p.mesh.position, p.kind === 'health' ? '#5f8' : '#fb4', 2.5);
  for (const e of G.enemies) plot(e.pos, e.def.boss ? '#ff0' : e.shield > 0 ? '#6bf' : '#f43', e.def.boss ? 6 : 3);
  radar.fillStyle = '#fff'; radar.beginPath(); radar.moveTo(85, 79); radar.lineTo(90, 90); radar.lineTo(80, 90); radar.fill();
}

// ------------------------------------------------------------------ input
function lock() {
  initAudio();
  try {
    const r = renderer.domElement.requestPointerLock?.();
    if (!renderer.domElement.requestPointerLock) lockFailed = true;
    r?.catch?.(() => { lockFailed = true; });
  } catch { lockFailed = true; }
}
document.addEventListener('pointerlockchange', () => { locked = document.pointerLockElement === renderer.domElement; if (locked) lockFailed = false; else mouseDown = false; });
document.addEventListener('pointerlockerror', () => { lockFailed = true; });

const active = () => !G.menu && G.state === 'playing';
$('start').onclick = () => { begin(); banner(`WAVE ${G.wave}`, `${G.enemies.length} hostiles inbound`); lock(); };
$('restart').onclick = () => { api.debug.restart(); lock(); };

addEventListener('keydown', (e) => {
  if (e.code === 'Enter' || e.code === 'NumpadEnter') {
    if (G.menu) return $('start').onclick();
    if (G.state === 'gameover') return $('restart').onclick();
  }
  if (!active()) return;
  if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
  keys.add(e.code);
  if (e.repeat) return;
  if (e.code.startsWith('Shift')) dodge();
  if (e.code === 'KeyR') reload();
  if (e.code === 'KeyQ') switchWeapon(P.weapon + 1);
  if (e.code === 'KeyZ') P.zoom = !P.zoom;
  const n = /^Digit([1-4])$/.exec(e.code);
  if (n) switchWeapon(n[1] - 1);
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => { keys.clear(); mouseDown = false; });
addEventListener('mousemove', (e) => {
  if (!active() || !(locked || lockFailed)) return;
  const k = 0.0022 * (camera.fov / 75);
  P.yaw -= clamp(e.movementX, -300, 300) * k;
  P.pitch = clamp(P.pitch - clamp(e.movementY, -300, 300) * k, -1.5, 1.5);
});
renderer.domElement.addEventListener('mousedown', (e) => {
  if (!active()) return;
  if (!locked && !lockFailed) lock();
  if (e.button === 0) { mouseDown = true; shoot(); }
  if (e.button === 2) P.zoom = true;
});
addEventListener('mouseup', (e) => { if (e.button === 0) mouseDown = false; if (e.button === 2) P.zoom = false; });
addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('wheel', (e) => { if (active()) switchWeapon(P.weapon + Math.sign(e.deltaY)); });

// ------------------------------------------------------------------ loop
function step(dt) {
  G.time += dt;
  updatePlayer(dt);
  updateCamera(dt);
  for (const e of [...G.enemies]) { if (!e.dead && G.state === 'playing') updateEnemy(e, dt); }
  if (G.state === 'playing') { updateShots(dt); updatePickups(dt); }
  if (G.intermission > 0 && G.state === 'playing' && (G.intermission -= dt) <= 0) startWave(G.wave + 1);
  sync();
}

let lastT = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.25, Math.max(0, (now - lastT) / 1000));
  lastT = now;
  if (G.menu) {
    G.time += dt;
    const a = Math.sin(G.time * 0.15);
    camera.position.set(a * 5, 3, 2);
    camera.lookAt(a * 2, 3.5, -24);
    for (const e of G.enemies) { e.t += dt; e.spawnT = 0; animate(e, dt, 0, V(-e.pos.x, 0, -e.pos.z).normalize()); }
  } else if (G.state === 'playing') {
    // Fixed-size substeps keep game speed stable on slow machines.
    const n = Math.ceil(dt / 0.034);
    for (let i = 0; i < n && G.state === 'playing'; i++) step(dt / n);
    updateHud(dt);
  }
  else $('vignette').style.opacity = 0;
  fx.update(dt);
  renderer.render(scene, camera);
}

newRun(urlWave ?? 1);
view.visible = false;
if (urlWave) begin();
loadModels((n, t) => ($('loading').textContent = n < t ? `Loading assets ${n}/${t}` : 'Press Enter or click Start'));
requestAnimationFrame(frame);
