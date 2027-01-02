import * as THREE from 'three';
import { WEAPONS, ENEMIES, BOSSES, killScore, waveComposition } from './config.js';
import { ARENA, loadModels, buildWorld, collide, rayWorld, pointBlocked } from './world.js';
import { FX, makeShield } from './fx.js';
import { sfx, unlockAudio, toggleMute } from './audio.js';

const $ = (id) => document.getElementById(id);
const V3 = THREE.Vector3;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = THREE.MathUtils.clamp;

// ------------------------------------------------------------------ setup
const canvas = $('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const gl = renderer.getContext(), dbg = gl.getExtension('WEBGL_debug_renderer_info');
const lowSpec = /swiftshader|llvmpipe|software/i.test(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : '');
renderer.setPixelRatio(lowSpec ? 0.75 : Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
renderer.shadowMap.enabled = !lowSpec;
renderer.autoClear = false;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.1, 1000);
camera.rotation.order = 'YXZ';
const vmScene = new THREE.Scene();
const vmCam = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.01, 10);
vmScene.add(new THREE.HemisphereLight(0xfff0e0, 0x403028, 1.6));
const vmSun = new THREE.DirectionalLight(0xffe0c0, 2.5);
vmSun.position.set(1, 2, 1);
vmScene.add(vmSun);
const vm = new THREE.Group();
vm.scale.setScalar(0.8);
vmScene.add(vm);
const muzzle = new THREE.Mesh(new THREE.IcosahedronGeometry(0.05, 1), new THREE.MeshBasicMaterial({ color: 0x88ccff, toneMapped: false }));
muzzle.visible = false;
vm.add(muzzle);

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  for (const c of [camera, vmCam]) { c.aspect = innerWidth / innerHeight; c.updateProjectionMatrix(); }
});

const fx = new FX(scene);
let models = null, obstacles = [], showcase = null;
const vmModels = {};

// ------------------------------------------------------------------ state
const param = new URLSearchParams(location.search).get('wave');
const parsed = param !== null && /^\s*\d+\s*$/.test(param) ? parseInt(param, 10) : NaN;
const startWave = parsed >= 1 && Number.isSafeInteger(parsed) ? parsed : 1;
const autoStart = startWave === parsed;

const G = { state: 'playing', mode: autoStart ? 'play' : 'title', wave: startWave, score: 0, kills: 0, time: 0,
  enemies: [], shots: [], pickups: [], intermission: 0, shake: 0, hurt: 0, hit: 0 };
const P = { pos: new V3(), vel: new V3(), yaw: 0, pitch: 0, hp: 100, dodgeT: 0, dodgeCd: 0, dodgeDir: new V3(),
  weapon: 0, arms: [], cd: 0, reloadT: 0, kick: 0, swapT: 0, zoom: false, bob: 0, onGround: true };
const keys = new Set();
let firing = false, triggerQueued = false;

// ------------------------------------------------------------------ debug API
const api = (window.__ghostbench = {
  wave: startWave, score: 0, playerHealth: 100, state: 'playing', enemies: [], boss: null,
  debug: {
    killEnemy() {
      if (G.state !== 'playing') return;
      enterPlay();
      if (!G.enemies.length) nextWave();
      const e = G.enemies.find((x) => !x.def.boss) || G.enemies[0];
      if (e) killEnemy(e, true, false);
      sync();
    },
    killPlayer() { if (G.state === 'playing') gameOver(); sync(); },
    restart() { G.fromMenu = false; newRun(1); enterPlay(); sync(); },
  },
});

function sync() {
  api.wave = G.wave;
  api.score = G.score;
  api.playerHealth = Math.max(0, Math.ceil(P.hp));
  api.state = G.state;
  api.enemies = G.enemies.map((e) => ({ type: e.type, shielded: e.shield > 0 }));
  const b = G.enemies.find((e) => e.def.boss);
  api.boss = b ? { type: b.type, shielded: b.shield > 0 } : null;
}

// ------------------------------------------------------------------ HUD helpers
const cache = {};
function text(id, v) { v = String(v); if (cache[id] !== v) { cache[id] = v; $(id).textContent = v; } }
function width(id, f) { $(id).style.width = `${clamp(f, 0, 1) * 100}%`; }
function show(id, on) { $(id).classList.toggle('hidden', !on); }

let bannerTimer;
function banner(title, sub = '', ms = 2600) {
  text('banner-title', title); text('banner-sub', sub);
  $('banner').classList.add('show');
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => $('banner').classList.remove('show'), ms);
}
function feed(msg, color = '#f3ece4') {
  const d = document.createElement('div');
  d.textContent = msg; d.style.color = color;
  $('feed').prepend(d);
  while ($('feed').children.length > 5) $('feed').lastChild.remove();
  setTimeout(() => d.remove(), 3000);
}
$('slots').innerHTML = WEAPONS.map((w, i) => `<div>${i + 1} ${w.short}</div>`).join('');

function updateHud() {
  text('wave', G.wave);
  text('score', G.score.toLocaleString());
  text('remaining', G.intermission > 0 ? 'Area clear' : `${G.enemies.length} hostiles remaining`);
  text('hptext', Math.ceil(P.hp));
  width('hpfill', P.hp / 100);
  $('hpfill').classList.toggle('low', P.hp < 35);
  width('dodgefill', 1 - P.dodgeCd / DODGE_CD);
  const w = WEAPONS[P.weapon], a = P.arms[P.weapon];
  text('weaponname', w.name);
  text('clip', a.clip);
  text('reserve', `/ ${a.reserve === Infinity ? '∞' : a.reserve}`);
  text('reloadmsg', P.reloadT > 0 ? 'RELOADING…' : a.clip === 0 && a.reserve === 0 ? 'NO AMMO' : a.clip <= w.clip * 0.25 ? 'PRESS R TO RELOAD' : '');
  [...$('slots').children].forEach((s, i) => s.classList.toggle('on', i === P.weapon));
  const b = G.enemies.find((e) => e.def.boss);
  show('bossbar', !!b);
  if (b) {
    text('bossname', b.def.name);
    width('bosshp', b.hp / b.maxHp);
    width('bossshield', b.shield / b.maxShield);
    text('bossphase', b.shield > 0 ? 'SHIELDED · use heavy weapons' : 'ENRAGED');
    $('bossbar').classList.toggle('enraged', b.enraged);
  }
  $('vignette').style.opacity = Math.max(G.hurt, P.hp < 30 ? 0.35 + Math.sin(G.time * 5) * 0.15 : 0);
  $('hitmarker').style.opacity = G.hit > 0 ? 1 : 0;
  $('crosshair').style.setProperty('--gap', `${5 + w.spread * 250 + P.kick * 200}px`);
  const scoped = P.zoom && w.id === 'sniper' && P.reloadT <= 0;
  show('scope', scoped); show('crosshair', !scoped);
  show('hint', G.mode === 'play' && !document.pointerLockElement);
}

const mm = $('minimap').getContext('2d');
function drawMinimap() {
  const S = 170, k = 1.6;
  mm.clearRect(0, 0, S, S);
  mm.save(); mm.translate(S / 2, S / 2); mm.rotate(P.yaw); mm.scale(k, k); mm.translate(-P.pos.x, -P.pos.z);
  mm.strokeStyle = '#ffffff50'; mm.lineWidth = 1;
  mm.beginPath(); mm.arc(0, 0, ARENA, 0, 7); mm.stroke();
  mm.fillStyle = '#ffffff30';
  for (const o of obstacles) { mm.beginPath(); mm.arc(o.x, o.z, o.r, 0, 7); mm.fill(); }
  for (const p of G.pickups) { mm.fillStyle = p.kind === 'health' ? '#5f5' : '#fd5'; mm.fillRect(p.pos.x - 1, p.pos.z - 1, 2, 2); }
  for (const e of G.enemies) {
    mm.fillStyle = e.def.boss ? '#ff40ff' : e.shield > 0 ? '#6af' : '#ff4030';
    mm.beginPath(); mm.arc(e.pos.x, e.pos.z, e.def.boss ? 3.5 : 1.6, 0, 7); mm.fill();
  }
  mm.restore();
  mm.fillStyle = '#fff';
  mm.beginPath(); mm.moveTo(85, 79); mm.lineTo(90, 90); mm.lineTo(80, 90); mm.fill();
}

// ------------------------------------------------------------------ run / waves
function clearWorld() {
  for (const e of G.enemies) detach(e);
  for (const s of G.shots) scene.remove(s.mesh);
  for (const p of G.pickups) scene.remove(p.mesh);
  G.enemies = []; G.shots = []; G.pickups = [];
  fx.clear();
  $('feed').innerHTML = '';
}

function newRun(wave) {
  clearWorld();
  Object.assign(G, { state: 'playing', wave, score: 0, kills: 0, intermission: 0, shake: 0, hurt: 0, hit: 0 });
  Object.assign(P, { yaw: 0, pitch: 0, hp: 100, dodgeT: 0, dodgeCd: 0, weapon: 0, cd: 0, reloadT: 0, kick: 0, swapT: 0.3, zoom: false });
  P.pos.set(0, 0, 4); P.vel.set(0, 0, 0);
  P.arms = WEAPONS.map((w) => ({ clip: w.clip, reserve: w.reserve }));
  firing = triggerQueued = false;
  show('gameover', false);
  beginWave();
  sync();
}

function spawnPoint(minDist = 28, maxDist = 48, spread = Math.PI, base = Math.random() * Math.PI * 2) {
  const p = new V3();
  for (let i = 0; i < 30; i++) {
    const a = base + rand(-spread, spread), d = rand(minDist, maxDist);
    p.set(P.pos.x + Math.sin(a) * d, 0, P.pos.z + Math.cos(a) * d);
    collide(p, 2, obstacles);
    if (p.distanceTo(P.pos) > minDist * 0.85) break;
  }
  return p;
}

function beginWave() {
  G.intermission = 0;
  const w = G.wave;
  const facing = Math.atan2(-Math.sin(P.yaw), -Math.cos(P.yaw));
  const list = waveComposition(w);
  let squad = null;
  list.forEach((type, i) => {
    // First few enemies arrive in front of the player.
    let p = i < Math.max(6, list.length * 0.6) ? spawnPoint(24, 32, 0.55, facing) : spawnPoint(30, 45);
    if (type === 'swarm') {
      if (!squad || squad.n-- <= 0) squad = { p, n: 3 };
      p = squad.p.clone().add(new V3(rand(-3, 3), 0, rand(-3, 3)));
    }
    spawnEnemy(type, p);
  });
  if (w % 5 === 0) {
    const type = BOSSES[Math.random() < 0.5 ? 0 : 1];
    const p = spawnPoint(22, 24, 0.05, facing);
    spawnEnemy(type, p);
    banner(`Wave ${w}`, `${ENEMIES[type].name} approaches`, 3200);
    if (G.mode === 'play') sfx('alarm');
  } else {
    const fresh = Object.values(ENEMIES).filter((d) => d.from === w && w > 1).map((d) => d.name);
    banner(`Wave ${w}`, fresh.length ? `New threat: ${fresh.join(', ')}` : `${list.length} hostiles inbound`);
    if (G.mode === 'play') sfx('wave');
  }
  for (let i = 0; i < 3; i++) {
    const a = rand(0, 6.28), d = rand(10, 30);
    const p = new V3(Math.sin(a) * d, 0, Math.cos(a) * d);
    collide(p, 1, obstacles);
    dropPickup(p, i === 0 ? 'health' : 'ammo');
  }
  sync();
}

function nextWave() {
  G.wave++;
  P.hp = Math.min(100, P.hp + 25);
  beginWave();
}

function gameOver() {
  G.state = 'gameover';
  G.mode = 'over';
  P.hp = 0;
  firing = false; P.zoom = false;
  keys.clear();
  camera.rotation.set(clamp(P.pitch, -0.3, 0.3), P.yaw, 0.2);
  camera.position.y = Math.max(0.6, camera.position.y - 0.8);
  text('go-wave', G.wave);
  text('go-score', G.score.toLocaleString());
  text('go-kills', G.kills);
  show('title', false); show('pause', false); show('hud', false); show('gameover', true);
  if (document.pointerLockElement) document.exitPointerLock();
  sfx('boom');
  sync();
}

function enterPlay() {
  G.mode = 'play';
  if (showcase) showcase.visible = false;
  show('title', false); show('pause', false); show('gameover', false); show('hud', true);
}

// ------------------------------------------------------------------ enemies
function spawnEnemy(type, pos) {
  const def = ENEMIES[type];
  const scale = def.boss ? 1 + (G.wave / 5 - 1) * 0.5 : 1 + Math.min(G.wave - 1, 30) * 0.06;
  const e = { type, def, pos: pos.clone(), hp: def.hp * scale, maxHp: def.hp * scale, shield: (def.shield || 0) * scale,
    maxShield: (def.shield || 0) * scale, enraged: false, fireT: rand(1.5, 3.5) + (def.fire || 0) * 0.5, meleeT: 0,
    strafe: Math.random() < 0.5 ? 1 : -1, strafeT: rand(1, 3), t: rand(0, 10), burst: 0, burstT: 0, mode: 'move', modeT: rand(2, 4),
    dir: new V3(), flash: 0, yaw: 0, special: rand(4, 6), mesh: null, dmgMul: 1 + Math.min(G.wave - 1, 20) * 0.04 };
  if (def.fly) e.pos.y = def.fly + rand(-0.5, 1);
  G.enemies.push(e);
  if (models) attach(e);
  return e;
}

function attach(e) {
  const g = new THREE.Group();
  const m = models[e.type].clone();
  m.scale.setScalar(e.def.scale || 1);
  if (e.def.fly) m.position.y = e.def.h / 2;
  g.add(m);
  e.body = m;
  e.limbs = {};
  for (const n of ['leg_L', 'leg_R', 'arm_L', 'arm_R', 'rotor']) e.limbs[n] = m.getObjectByName(n);
  if (e.maxShield) {
    e.bubble = makeShield(Math.max(e.def.r, e.def.h / 2) * 1.2);
    e.bubble.position.y = e.def.h / 2;
    e.bubble.visible = e.shield > 0;
    g.add(e.bubble);
  }
  if (e.type === 'sniper') {
    e.laser = fx.bolt(0xff2010, 0.015, 1);
    e.laser.visible = false;
  }
  if (e.enraged) enrageLook(e, g);
  g.position.copy(e.pos);
  e.mesh = g;
  scene.add(g);
}

function detach(e) {
  if (e.mesh) scene.remove(e.mesh);
  if (e.laser) scene.remove(e.laser);
  if (e.bubble) { e.bubble.geometry.dispose(); e.bubble.material.dispose(); }
}

function enrageLook(e, g = e.mesh) {
  if (!g) return;
  const aura = makeShield(e.def.h * 0.55);
  aura.material.uniforms.color.value.set(0xff2a10);
  aura.scale.set(1, 0.15, 1);
  aura.position.y = 0.2;
  g.add(aura);
  e.aura = aura;
  e.body.traverse((o) => {
    if (!o.isMesh || o.material.name.startsWith('glow')) return;
    o.material = o.material.clone();
    o.material.emissive.set(0xff2000);
    o.material.emissiveIntensity = 0.25;
  });
}

const center = (e, out = new V3()) => out.set(e.pos.x, e.pos.y + e.def.h * 0.55, e.pos.z);
const eye = (out = new V3()) => out.set(P.pos.x, P.pos.y + 1.65, P.pos.z);
const volAt = (p) => clamp(1 - p.distanceTo(P.pos) / 70, 0, 1);

function damageEnemy(e, dmg, w, point) {
  if (e.hp <= 0) return;
  G.hit = 0.12;
  if (e.shield > 0) {
    e.shield -= dmg * w.shieldMul;
    if (e.bubble) e.bubble.material.uniforms.hit.value = 1;
    $('hitmarker').style.color = '#6cf';
    if (point) fx.burst(point, 0x66bbff, 4, 5, 0.08, 0.3, 0);
    if (e.shield <= 0) {
      e.shield = 0;
      if (e.bubble) e.bubble.visible = false;
      fx.burst(center(e), 0x66bbff, 50, 10, 0.15, 0.8, 2);
      sfx('shield');
      if (e.def.boss) {
        e.enraged = true;
        for (const s of [-4, 4]) dropPickup(new V3(e.pos.x + s, 0, e.pos.z), 'health');
        e.mode = 'move'; e.modeT = 1; e.fireT = 1; e.special = 2;
        enrageLook(e);
        banner('Enraged!', `${e.def.name}'s shield is down`);
        G.shake = 0.6;
        sfx('alarm');
      } else feed('Droideka shield down', '#7cc4ff');
    }
  } else {
    e.hp -= dmg;
    e.flash = 1;
    $('hitmarker').style.color = '#fff';
    if (point) fx.burst(point, 0xffc060, 5, 5, point.distanceTo(camera.position) < 6 ? 0.03 : 0.07, 0.3);
    if (e.hp <= 0) { $('hitmarker').style.color = '#f43'; killEnemy(e, true); }
  }
}

function killEnemy(e, credit, chain = true) {
  const i = G.enemies.indexOf(e);
  if (i < 0) return;
  G.enemies.splice(i, 1);
  e.hp = 0;
  const c = center(e);
  detach(e);
  if (credit) {
    const pts = killScore(G.wave, e.def.boss);
    G.score += pts; G.kills++;
    feed(`${e.def.name}  +${pts}`, e.def.boss ? '#ffd166' : '#f3ece4');
  }
  fx.burst(c, 0x8a7458, e.def.boss ? 120 : 16, e.def.boss ? 16 : 7, e.def.boss ? 0.35 : 0.16, 1.2);
  fx.burst(c, 0xffa040, 10, 8, 0.08, 0.5);
  if (e.def.boss) {
    fx.explode(c, 12);
    for (let k = 0; k < 5; k++) setTimeout(() => G.state === 'playing' && fx.explode(c.clone().add(new V3(rand(-3, 3), rand(-1, 2), rand(-3, 3))), 6), k * 220);
    sfx('boom'); G.shake = 1;
    banner(`${e.def.name} defeated`, `+${killScore(G.wave, true)} points`);
    dropPickup(new V3(e.pos.x + 2, 0, e.pos.z), 'health');
    dropPickup(new V3(e.pos.x - 2, 0, e.pos.z), 'ammo');
  } else if (e.def.blast) {
    fx.explode(c, e.def.blastR);
    sfx('boom', volAt(c));
    if (credit && chain) splash(c, e.def.blastR, 90, WEAPONS[3]); // chain reaction
  } else {
    fx.flash(c, 0xff9040, 1.2, 0.2);
    sfx('kill');
  }
  if (credit && !e.def.boss && Math.random() < (e.def.group ? 0.06 : 0.22)) {
    dropPickup(new V3(e.pos.x, 0, e.pos.z), P.hp < 60 && Math.random() < 0.6 ? 'health' : 'ammo');
  }
  if (!G.enemies.length && G.state === 'playing') {
    G.intermission = 4;
    for (const s of G.shots) if (!s.own) s.life = 0;
    if (!e.def.boss) banner('Wave cleared', '+25 health · resupplying');
    for (const [k, w] of WEAPONS.entries()) if (w.pickup) P.arms[k].reserve = Math.min(w.maxReserve, P.arms[k].reserve + w.pickup);
  }
  sync();
}

function splash(pos, radius, dmg, w, direct) {
  for (const e of [...G.enemies]) {
    const d = Math.max(0, center(e).distanceTo(pos) - e.def.r);
    if (e === direct) damageEnemy(e, dmg, w);
    else if (d < radius) damageEnemy(e, dmg * (1 - (d / radius) * 0.7), w);
  }
}

function hurtPlayer(dmg) {
  if (G.state !== 'playing' || P.dodgeT > 0) return;
  P.hp -= dmg;
  G.hurt = Math.min(1, G.hurt + 0.3 + dmg / 30);
  G.shake = Math.max(G.shake, Math.min(0.5, dmg / 40));
  sfx('hurt');
  if (P.hp <= 0) gameOver();
}

// ------------------------------------------------------------------ projectiles
function enemyShot(e, from, { speed = e.def.bolt, dmg = e.def.dmg, off = 0, color = 0xff3020, size = 0.07, spread = 0.02, target } = {}) {
  const to = target || eye().add(new V3(0, -0.3, 0));
  const dir = to.clone().sub(from).normalize();
  dir.x += rand(-spread, spread); dir.y += rand(-spread, spread) * 0.5; dir.z += rand(-spread, spread);
  dir.applyAxisAngle(THREE.Object3D.DEFAULT_UP, off).normalize();
  const mesh = fx.bolt(color, size * 0.7, clamp(speed * 0.035, 0.7, 2.5));
  mesh.position.copy(from); mesh.lookAt(from.clone().add(dir));
  G.shots.push({ mesh, size: mesh.scale.x, vel: dir.multiplyScalar(speed), dmg: dmg * e.dmgMul, life: 4, r: size + 0.35 });
}

const markMat = new THREE.MeshBasicMaterial({ color: 0xff2010, transparent: true, opacity: 0.6, depthWrite: false });
function lobBomb(e, target) {
  const from = center(e).add(new V3(0, 2, 0));
  const T = 1.6, g = 20;
  const vel = new V3((target.x - from.x) / T, (0 - from.y) / T + 0.5 * g * T, (target.z - from.z) / T);
  const mesh = new THREE.Mesh(fx.sphere, fx.glow(0xff5020));
  mesh.scale.setScalar(0.35); mesh.position.copy(from);
  scene.add(mesh);
  const mark = new THREE.Mesh(fx.ringGeo, markMat);
  mark.position.set(target.x, 0.08, target.z); mark.scale.setScalar(4);
  scene.add(mark);
  G.shots.push({ mesh, mark, vel, grav: g, bomb: 4, dmg: 12 * e.dmgMul, life: 3 });
}

function updateShots(dt) {
  const chest = new V3(P.pos.x, P.pos.y + 1.1, P.pos.z);
  for (const s of G.shots) {
    s.life -= dt;
    if (s.grav) s.vel.y -= s.grav * dt;
    const p = s.mesh.position;
    const steps = Math.ceil((s.vel.length() * dt) / 0.5);
    for (let i = 0; i < steps && s.life > 0; i++) {
      p.addScaledVector(s.vel, dt / steps);
      if (s.own) {
        const hitE = G.enemies.find((e) => insideEnemy(e, p, 0.3));
        if (hitE || pointBlocked(p, obstacles) || s.life - dt <= 0) {
          s.life = 0;
          fx.explode(p, s.w.splash);
          sfx('boom', Math.max(0.3, volAt(p)));
          G.shake = Math.max(G.shake, volAt(p) * 0.6);
          splash(p, s.w.splash, s.w.dmg, s.w, hitE);
        }
      } else if (s.bomb) {
        if (p.y <= 0.2) {
          s.life = 0;
          fx.explode(p, s.bomb); sfx('boom', volAt(p));
          if (Math.hypot(p.x - P.pos.x, p.z - P.pos.z) < s.bomb) hurtPlayer(s.dmg);
        }
      } else if (pointBlocked(p, obstacles)) {
        s.life = 0; fx.burst(p, 0xff5030, 4, 4, 0.07, 0.3);
      } else if (Math.hypot(p.x - chest.x, p.z - chest.z) < s.r && Math.abs(p.y - chest.y) < 1.0 + s.r * 0.5) {
        s.life = 0; hurtPlayer(s.dmg);
      }
    }
    if (s.size) s.mesh.scale.x = s.mesh.scale.y = s.size * clamp(p.distanceTo(camera.position) / 8, 0.25, 1);
    if ((s.own || s.bomb) && p.distanceTo(chest) > 3) { fx.puff(p, 0xffa040, 0.14, 0.2); fx.puff(p, 0x555050, 0.16, 0.6); }
  }
  G.shots = G.shots.filter((s) => {
    if (s.life > 0) return true;
    scene.remove(s.mesh); if (s.mark) scene.remove(s.mark);
    return false;
  });
}

function insideEnemy(e, p, pad) {
  const r = (e.shield > 0 ? Math.max(e.def.r, e.def.h / 2) * 1.1 : e.def.r) + pad;
  return Math.hypot(p.x - e.pos.x, p.z - e.pos.z) < r && p.y > e.pos.y - pad && p.y < e.pos.y + e.def.h + pad;
}

// Ray vs vertical cylinder; returns distance or -1.
function rayEnemy(e, o, d) {
  const shielded = e.shield > 0;
  const r = shielded ? Math.max(e.def.r, e.def.h / 2) * 1.15 : e.def.r;
  const y0 = e.pos.y - (shielded ? 0.3 : 0), y1 = e.pos.y + e.def.h + (shielded ? 0.3 : 0);
  const fx_ = o.x - e.pos.x, fz = o.z - e.pos.z;
  const a = d.x * d.x + d.z * d.z;
  let t0 = 0, t1 = Infinity;
  if (a > 1e-8) {
    const b = fx_ * d.x + fz * d.z, disc = b * b - a * (fx_ * fx_ + fz * fz - r * r);
    if (disc < 0) return -1;
    const sq = Math.sqrt(disc);
    t0 = Math.max(0, (-b - sq) / a); t1 = (-b + sq) / a;
  } else if (fx_ * fx_ + fz * fz > r * r) return -1;
  if (Math.abs(d.y) > 1e-8) {
    let ta = (y0 - o.y) / d.y, tb = (y1 - o.y) / d.y;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
  } else if (o.y < y0 || o.y > y1) return -1;
  return t0 <= t1 ? t0 : -1;
}

// ------------------------------------------------------------------ AI
const tmp = new V3(), toP = new V3();

function hasLOS(e) {
  const from = center(e), d = eye(tmp).sub(from);
  const len = d.length();
  return rayWorld(from, d.normalize(), obstacles, len) >= len;
}

function move(e, fwd, side, speed, dt) {
  const sx = -toP.z, sz = toP.x;
  let mx = toP.x * fwd + sx * side, mz = toP.z * fwd + sz * side;
  const l = Math.hypot(mx, mz);
  if (l < 1e-3) return 0;
  mx /= l; mz /= l;
  const ox = e.pos.x, oz = e.pos.z;
  e.pos.x += mx * speed * dt; e.pos.z += mz * speed * dt;
  if (!e.def.fly && collide(e.pos, Math.min(e.def.r, 1.5), obstacles)) {
    // slide around cover
    e.pos.x += sx * e.strafe * speed * dt; e.pos.z += sz * e.strafe * speed * dt;
    collide(e.pos, Math.min(e.def.r, 1.5), obstacles);
  } else if (e.def.fly) collide(e.pos, 0.5, obstacles);
  return Math.hypot(e.pos.x - ox, e.pos.z - oz) / Math.max(dt, 1e-4);
}

function muzzleOf(e, side = 0, h = 0.68) {
  const f = new V3(Math.sin(e.yaw), 0, Math.cos(e.yaw));
  return new V3(e.pos.x + f.x * e.def.r + f.z * side, e.pos.y + e.def.h * h, e.pos.z + f.z * e.def.r - f.x * side);
}

function melee(e, dist, reach, cd) {
  if (dist < reach + e.def.r && e.meleeT <= 0 && P.pos.y < 2) {
    e.meleeT = cd; e.swing = 1;
    hurtPlayer(e.def.melee * e.dmgMul);
    return true;
  }
  return false;
}

function updateEnemy(e, dt) {
  const d = e.def;
  e.t += dt; e.fireT -= dt; e.meleeT -= dt; e.strafeT -= dt; e.modeT -= dt; e.special -= dt;
  e.flash = Math.max(0, e.flash - dt * 6);
  e.swing = Math.max(0, (e.swing || 0) - dt * 3);
  if (e.strafeT <= 0) { e.strafe *= -1; e.strafeT = rand(1.5, 4); }
  toP.set(P.pos.x - e.pos.x, 0, P.pos.z - e.pos.z);
  const dist = toP.length();
  toP.normalize();
  if (e.mode !== 'dash') e.yaw = Math.atan2(toP.x, toP.z);
  let moved = 0;

  switch (e.type) {
    case 'charging_droid':
      if (e.mode === 'move') {
        // close in, circle while recovering, then telegraph a straight-line dash
        moved = dist > 12 ? move(e, 1, Math.sin(e.t * 2) * 0.5, d.speed, dt) : move(e, dist < 7 ? -1 : 0, e.strafe, d.speed * 0.7, dt);
        if (dist < 15 && e.modeT <= 0 && G.time > (G.nextCharge || 0)) { e.mode = 'wind'; e.modeT = 0.7; G.nextCharge = G.time + 1.2; }
      } else if (e.mode === 'wind') {
        if (Math.random() < 0.5) fx.burst(center(e), 0xff8020, 1, 3, 0.1, 0.3, 0);
        if (e.modeT <= 0) { e.mode = 'dash'; e.modeT = clamp((dist + 3) / 22, 0.3, 0.9); e.dir.copy(toP); }
      } else if (e.mode === 'dash') {
        toP.copy(e.dir);
        moved = move(e, 1, 0, 22, dt);
        fx.puff(center(e), 0xff7020, 0.15, 0.3);
        if (melee(e, dist, 1.0, 1.5) || e.modeT <= 0) { e.mode = 'rest'; e.modeT = 0.8; }
      } else if (e.modeT <= 0) { e.mode = 'move'; e.modeT = rand(1.5, 3); }
      break;

    case 'bomber':
      moved = move(e, 1, Math.sin(e.t * 3) * 0.9, d.speed, dt);
      if (dist < 8 && Math.random() < 0.3) fx.burst(center(e), 0xff2010, 1, 3, 0.12, 0.2, 0);
      if (dist < 2.6) {
        hurtPlayer(d.blast * e.dmgMul);
        G.shake = 0.8;
        killEnemy(e, false);
        return;
      }
      break;

    case 'crab':
      // scuttle sideways in bursts, then lunge in to pinch
      if (dist > 2.6) moved = move(e, 1, dist > 6 ? e.strafe * 0.8 : 0, d.speed * (Math.sin(e.t * 4) > -0.3 ? 1.2 : 0.3), dt);
      melee(e, dist, 2.0, 1.4);
      break;

    case 'sniper': {
      if (e.mode === 'move') {
        const fwd = dist > d.keep + 8 ? 1 : dist < d.keep - 12 ? -1 : 0;
        moved = move(e, fwd || (hasLOS(e) ? 0 : 1), 0.6 * e.strafe, d.speed, dt);
        if (e.fireT <= 0 && dist < 90 && hasLOS(e)) { e.mode = 'aim'; e.modeT = 1.4; e.lock = eye(); sfx('charge', volAt(e.pos) + 0.1); }
      } else {
        if (e.modeT > 0.35) e.lock.lerp(eye(tmp).add(new V3(0, -0.2, 0)), 1 - Math.exp(-dt * 8));
        if (e.laser) {
          const from = muzzleOf(e, 0, 0.68);
          e.laser.visible = true;
          e.laser.position.lerpVectors(from, e.lock, 0.5); e.laser.lookAt(e.lock);
          const wdt = e.modeT > 0.35 ? 0.012 : 0.035;
          e.laser.scale.set(wdt, wdt, from.distanceTo(e.lock));
        }
        if (e.modeT <= 0) {
          enemyShot(e, muzzleOf(e), { target: e.lock, spread: 0, size: 0.09, color: 0xff1040 });
          sfx('sniper');
          if (e.laser) e.laser.visible = false;
          e.mode = 'move'; e.fireT = d.fire * rand(0.8, 1.2);
        }
      }
      break;
    }

    case 'grievous': moved = updateGrievous(e, dist, dt); break;
    case 'commander': moved = updateCommander(e, dist, dt); break;

    default: { // blaster infantry: battle droid, super battle droid, droideka, swarm
      let speed = d.speed;
      if (e.type === 'droideka' && dist > d.keep + 10) speed = 10; // roll in fast
      if ((e.losT = (e.losT || 0) - dt) <= 0) { e.losT = 0.4; e.blocked = !hasLOS(e); }
      const fwd = dist > d.keep || (e.blocked && dist > 5) ? 1 : dist < d.keep * 0.5 ? -0.6 : 0;
      const side = e.type === 'swarm' ? Math.sin(e.t * 1.7) * 1.2 : e.type === 'droideka' && !fwd ? 0 : fwd > 0 && dist > d.keep + 4 ? e.strafe * 0.25 : e.strafe * 0.45;
      moved = move(e, fwd, side, speed, dt);
      if (d.fly) e.pos.y = d.fly + Math.sin(e.t * 2.3) * 0.9 + 0.6;
      if (e.fireT <= 0) {
        if (dist < 60 && hasLOS(e)) { e.burst = d.burst || (d.dual ? 2 : 1); e.burstT = 0; e.fireT = d.fire * rand(0.8, 1.3); }
        else e.fireT = 0.5;
      }
      if (e.burst > 0 && (e.burstT -= dt) <= 0) {
        e.burst--; e.burstT = d.dual ? 0.18 : 0.14;
        if (d.dual) { enemyShot(e, muzzleOf(e, 0.55, 0.52), { off: 0.03 }); enemyShot(e, muzzleOf(e, -0.55, 0.52), { off: -0.03 }); }
        else enemyShot(e, muzzleOf(e, d.burst ? (e.burst % 2 ? 0.45 : -0.45) : 0, d.fly ? 0.5 : 0.66), { color: d.fly ? 0x40ff60 : 0xff3020, spread: 0.045 });
        sfx('enemy', volAt(e.pos));
      }
    }
  }
  animate(e, moved, dt);
}

function fan(e, n, arc, opts) {
  const from = muzzleOf(e, 0, 0.6);
  for (let i = 0; i < n; i++) enemyShot(e, from, { off: n > 1 ? (i / (n - 1) - 0.5) * arc : 0, spread: 0, size: 0.14, ...opts });
  sfx('enemy');
}

function updateGrievous(e, dist, dt) {
  const rage = e.enraged, sp = e.def.speed * (rage ? 1.15 : 0.8);
  let moved = 0;
  if (e.mode === 'move') {
    // stalk and circle while shielded; relentlessly chase when enraged
    const fwd = rage ? (dist > 12 ? 1 : dist < 7 ? -0.8 : 0) : dist > 16 ? 1 : dist < 10 ? -0.8 : 0;
    moved = move(e, fwd, rage ? 0.2 * e.strafe : e.strafe, sp, dt);
    if (e.fireT <= 0) {
      e.fireT = rage ? 2.4 : e.def.fire;
      fan(e, rage ? 5 : 3, rage ? 1.0 : 0.3, { color: rage ? 0x40ff70 : 0x40a0ff });
    }
    if (e.modeT <= 0 && dist < 40) { e.mode = 'wind'; e.modeT = rage ? 0.7 : 1.0; e.chain = rage && Math.random() < 0.5 ? 1 : 0; }
  } else if (e.mode === 'wind') {
    fx.burst(center(e), rage ? 0xff3010 : 0x40a0ff, 2, 6, 0.1, 0.3, 0);
    if (e.modeT <= 0) { e.mode = 'dash'; e.modeT = clamp((dist + 2) / (rage ? 30 : 24), 0.3, 1.2); e.dir.copy(toP); sfx('dodge'); }
  } else if (e.mode === 'dash') {
    toP.copy(e.dir);
    moved = move(e, 1, 0, rage ? 30 : 24, dt);
    if (dist > 6) fx.puff(center(e).add(new V3(rand(-1, 1), rand(-1.5, 1), rand(-1, 1))), rage ? 0x40ff70 : 0x40a0ff, 0.15, 0.35);
    if (melee(e, dist, 1.5, 0.8) || dist < e.def.r + 1.2 || e.modeT <= 0) {
      if (e.chain-- > 0) { e.mode = 'wind'; e.modeT = 0.4; }
      else { e.mode = 'rest'; e.modeT = rage ? 1.1 : 1.6; }
      if (rage && e.mode === 'rest') ring(e, 12);
    }
  } else {
    if (dist < 6) moved = move(e, -1, e.strafe * 0.5, sp, dt); // back off after a strike
    if (e.modeT <= 0) { e.mode = 'move'; e.modeT = rage ? 3 : 5; }
  }
  if (e.mode !== 'dash') melee(e, dist, 1.5, 1.2);
  return moved;
}

function ring(e, n) {
  const from = new V3(e.pos.x, 1.1, e.pos.z);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + e.t;
    enemyShot(e, from, { target: new V3(from.x + Math.sin(a), 1.1, from.z + Math.cos(a)), speed: 16, spread: 0, size: 0.16, color: 0xff5020, dmg: 6 });
  }
}

function updateCommander(e, dist, dt) {
  const rage = e.enraged;
  const fwd = dist > e.def.keep + 6 ? 1 : dist < e.def.keep - 6 ? -0.7 : 0;
  const moved = move(e, fwd, e.strafe * 0.7, e.def.speed * (rage ? 1.6 : 1), dt);
  if (e.fireT <= 0) {
    e.fireT = rage ? 2.2 : e.def.fire;
    e.burst = rage ? 2 : 1; e.burstT = 0;
  }
  if (e.burst > 0 && (e.burstT -= dt) <= 0) {
    e.burst--; e.burstT = 0.25;
    fan(e, rage ? 5 : 5, rage ? 1.0 : 0.7, { color: rage ? 0xff3020 : 0xc050ff });
  }
  if (rage) { // rotating spiral stream
    e.spinT = (e.spinT || 0) - dt;
    if (e.spinT <= 0 && Math.sin(e.t * 0.8) > 0) {
      e.spinT = 0.15;
      const from = new V3(e.pos.x, 1.1, e.pos.z);
      for (let i = 0; i < 3; i++) {
        const a = e.t * 2.2 + (i * Math.PI * 2) / 3;
        enemyShot(e, from, { target: new V3(from.x + Math.sin(a), 1.1, from.z + Math.cos(a)), speed: 14, spread: 0, size: 0.15, color: 0xff8030, dmg: 5 });
      }
    }
  }
  if (e.special <= 0) {
    e.special = rage ? 5 : 7;
    const n = rage ? 5 : 3;
    const a0 = rand(0, 6.28);
    for (let i = 0; i < n; i++) { // ring of non-overlapping blasts around the player's position
      const a = a0 + (i / (n - 1)) * Math.PI * 2, r = i ? 8 : 0;
      lobBomb(e, new V3(P.pos.x + Math.sin(a) * r, 0, P.pos.z + Math.cos(a) * r));
    }
    e.wavesCalled = (e.wavesCalled || 0) + 1;
    if (e.wavesCalled % 2 === 0 && G.enemies.length < 6) {
      feed('Commander calls reinforcements!', '#ff8a70');
      for (let i = 0; i < 2; i++) spawnEnemy(rage && i === 0 ? 'charging_droid' : 'battle_droid', e.pos.clone().add(new V3(rand(-4, 4), 0, rand(-4, 4))));
    }
  }
  melee(e, dist, 1.5, 1.2);
  return moved;
}

function animate(e, moved, dt) {
  if (!e.mesh) return;
  const L = e.limbs, k = Math.min(1, moved / 3);
  e.walk = (e.walk || 0) + dt * Math.min(moved, 14) * 2.2;
  const s = Math.sin(e.walk) * 0.6 * k;
  e.mesh.position.copy(e.pos);
  e.mesh.rotation.y = e.yaw;
  if (e.type === 'crab') {
    L.leg_L.rotation.z = s * 0.3; L.leg_R.rotation.z = s * 0.3;
    L.arm_L.rotation.x = L.arm_R.rotation.x = -e.swing * 0.8 + Math.sin(e.t * 6) * 0.1;
  } else {
    if (L.leg_L) { L.leg_L.rotation.x = s; L.leg_R.rotation.x = -s; }
    if (e.type === 'grievous') {
      const spin = e.mode === 'dash' || (e.enraged && e.mode === 'wind');
      for (const [a, sg] of [[L.arm_L, 1], [L.arm_R, -1]]) {
        a.rotation.x = spin ? e.t * 25 * sg : Math.sin(e.t * 3) * 0.3 * sg - e.swing;
        a.rotation.z = e.mode === 'wind' ? 0.5 * sg : 0;
      }
    } else if (L.arm_L && (e.type === 'charging_droid' || e.type === 'commander')) {
      L.arm_L.rotation.x = -s * 0.6 - e.swing; L.arm_R.rotation.x = s * 0.6 - e.swing;
    }
  }
  if (L.rotor) L.rotor.rotation.y += dt * 30;
  const base = e.def.fly ? e.def.h / 2 : 0;
  e.body.position.y = base + Math.abs(Math.cos(e.walk)) * 0.06 * k + (e.type === 'bomber' ? Math.sin(e.t * 4) * 0.15 : 0);
  e.body.rotation.x = e.mode === 'dash' ? 0.35 : e.mode === 'wind' ? -0.2 : -e.flash * 0.08;
  if (e.type === 'swarm') e.body.rotation.z = Math.sin(e.t * 1.7) * 0.5;
  const sc = (e.def.scale || 1) * (1 + e.flash * 0.06) * (e.type === 'bomber' ? 1 + Math.max(0, Math.sin(e.t * 18)) * 0.06 : 1);
  e.body.scale.setScalar(sc);
  for (const b of [e.bubble, e.aura]) if (b) { b.material.uniforms.t.value = e.t; b.material.uniforms.hit.value *= Math.exp(-dt * 8); }
  if (e.enraged && Math.random() < 0.5 && e.pos.distanceTo(P.pos) > 6) fx.puff(new V3(e.pos.x + rand(-1.8, 1.8), rand(0.2, 1.5), e.pos.z + rand(-1.8, 1.8)), 0xff4010, 0.12, 0.9);
}

function separate() {
  const es = G.enemies;
  for (let i = 0; i < es.length; i++) for (let j = i + 1; j < es.length; j++) {
    const a = es[i], b = es[j];
    const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, min = a.def.r + b.def.r;
    const d2 = dx * dx + dz * dz;
    if (d2 >= min * min || d2 < 1e-6) continue;
    const d = Math.sqrt(d2), push = (min - d) / d;
    const wa = a.def.boss ? 0 : b.def.boss ? 1 : 0.5;
    a.pos.x -= dx * push * wa; a.pos.z -= dz * push * wa;
    b.pos.x += dx * push * (1 - wa); b.pos.z += dz * push * (1 - wa);
  }
}

// ------------------------------------------------------------------ pickups
const pickGeo = new THREE.BoxGeometry(0.7, 0.22, 0.22);
const ammoGeo = new THREE.BoxGeometry(0.5, 0.5, 0.5);
function dropPickup(pos, kind) {
  const g = new THREE.Group();
  if (kind === 'health') {
    const a = new THREE.Mesh(pickGeo, fx.glow(0x40ff80)), b = new THREE.Mesh(pickGeo, fx.glow(0x40ff80));
    b.rotation.z = Math.PI / 2; g.add(a, b);
  } else {
    const a = new THREE.Mesh(ammoGeo, fx.glow(0xffc030)); a.rotation.set(0.6, 0, 0.6); g.add(a);
  }
  const beam = new THREE.Mesh(fx.boltGeo, fx.glow(kind === 'health' ? 0x40ff80 : 0xffc030));
  beam.scale.set(0.02, 0.02, 1.6); beam.rotation.x = Math.PI / 2; beam.position.y = 1.2;
  g.add(beam);
  g.scale.setScalar(0.75);
  g.position.set(pos.x, 1, pos.z);
  scene.add(g);
  G.pickups.push({ pos: pos.clone(), kind, mesh: g, life: 40 });
}

function updatePickups(dt) {
  G.pickups = G.pickups.filter((p) => {
    p.life -= dt;
    p.mesh.rotation.y += dt * 2;
    p.mesh.position.y = 1 + Math.sin(G.time * 3) * 0.15;
    let take = Math.hypot(p.pos.x - P.pos.x, p.pos.z - P.pos.z) < 1.8;
    if (take && p.kind === 'health') {
      if (P.hp >= 100) take = false;
      else { P.hp = Math.min(100, P.hp + 30); feed('+30 health', '#6f9'); }
    } else if (take) {
      WEAPONS.forEach((w, i) => { if (w.pickup) P.arms[i].reserve = Math.min(w.maxReserve, P.arms[i].reserve + w.pickup); });
      feed('Ammo resupplied', '#ffd166');
    }
    if (take) sfx('pickup');
    if (take || p.life <= 0) { scene.remove(p.mesh); return false; }
    return true;
  });
}

// ------------------------------------------------------------------ player
const DODGE_CD = 1.1, DODGE_TIME = 0.28;

function inputDir() {
  const f = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
  const r = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
  const s = Math.sin(P.yaw), c = Math.cos(P.yaw);
  return new V3(-s * f + c * r, 0, -c * f - s * r).normalize();
}

function dodge() {
  if (P.dodgeCd > 0) return;
  const d = inputDir();
  if (d.lengthSq() === 0) d.set(-Math.sin(P.yaw), 0, -Math.cos(P.yaw));
  P.dodgeDir.copy(d); P.dodgeT = DODGE_TIME; P.dodgeCd = DODGE_CD;
  P.roll = (d.x * Math.cos(P.yaw) - d.z * Math.sin(P.yaw));
  sfx('dodge');
}

function switchWeapon(i) {
  i = (i + WEAPONS.length) % WEAPONS.length;
  if (i === P.weapon) return;
  P.weapon = i; P.reloadT = 0; P.swapT = 0.25; P.cd = 0; P.zoom = false; triggerQueued = false;
}

function reload() {
  const w = WEAPONS[P.weapon], a = P.arms[P.weapon];
  if (P.reloadT > 0 || a.clip === w.clip || a.reserve <= 0) return;
  P.reloadT = w.reload; P.zoom = false;
  sfx('reload');
}

function fire() {
  const w = WEAPONS[P.weapon], a = P.arms[P.weapon];
  if (P.cd > 0 || P.reloadT > 0 || P.swapT > 0) return;
  if (a.clip <= 0) {
    if (a.reserve > 0) reload(); else switchWeapon(0);
    return;
  }
  a.clip--; P.cd = w.rate; P.kick = Math.min(0.15, P.kick + w.kick);
  P.recoil = 1; P.flashT = 0.05;
  muzzle.material.color.set(w.color);
  sfx(w.id);
  camera.updateMatrixWorld();
  const o = camera.getWorldPosition(new V3());
  const fwd = camera.getWorldDirection(new V3());
  const from = camera.localToWorld(new V3(P.zoom ? 0 : 0.17, -0.24, -1.3));
  if (w.splash) {
    let t = rayWorld(o, fwd, obstacles);
    for (const e of G.enemies) { const h = rayEnemy(e, o, fwd); if (h >= 0 && h < t) t = h; }
    const target = o.clone().addScaledVector(fwd, Math.max(t, 3));
    const mesh = fx.bolt(0xffb060, 0.1, 0.6);
    mesh.position.copy(from); mesh.lookAt(target);
    G.shots.push({ own: true, w, mesh, vel: target.sub(from).normalize().multiplyScalar(w.speed), life: 4 });
  } else {
    let anyHit = false;
    for (let i = 0; i < w.pellets; i++) {
      const sp = w.spread * (P.zoom ? 0.6 : 1);
      const d = fwd.clone().add(new V3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(sp)).normalize();
      let tEnd = rayWorld(o, d, obstacles, 250);
      const hits = G.enemies.map((e) => [rayEnemy(e, o, d), e]).filter(([t]) => t >= 0 && t < tEnd).sort((x, y) => x[0] - y[0]).slice(0, w.pierce || 1);
      for (const [t, e] of hits) {
        const p = o.clone().addScaledVector(d, t);
        const head = !e.def.fly && e.type !== 'crab' && p.y - e.pos.y > e.def.h * 0.8 ? 1.5 : 1;
        const fall = w.falloff && t > w.falloff * 0.4 ? Math.max(0.25, 1 - (t - w.falloff * 0.4) / w.falloff) : 1;
        damageEnemy(e, w.dmg * head * fall, w, p);
        anyHit = true;
      }
      if (hits.length && (!w.pierce || hits.length === w.pierce)) tEnd = hits[hits.length - 1][0];
      else if (tEnd < 250) fx.burst(o.clone().addScaledVector(d, tEnd), 0xd0a070, 3, 3, 0.08, 0.3);
      const end = o.clone().addScaledVector(d, tEnd);
      if (w.pierce) fx.tracer(from, end, w.color, 0.035, 0.35);
      else fx.tracer(from.clone().lerp(end, 0.05 + Math.random() * 0.25), end, w.color, w.pellets > 1 ? 0.012 : 0.025, 0.08);
    }
    if (anyHit) sfx('hit');
  }
  if (a.clip === 0) reload();
}

function updatePlayer(dt) {
  const turn = 2.4 * dt;
  if (keys.has('ArrowLeft')) P.yaw += turn;
  if (keys.has('ArrowRight')) P.yaw -= turn;
  if (keys.has('ArrowUp')) P.pitch = clamp(P.pitch + turn * 0.6, -1.5, 1.5);
  if (keys.has('ArrowDown')) P.pitch = clamp(P.pitch - turn * 0.6, -1.5, 1.5);

  const dir = inputDir();
  P.dodgeCd = Math.max(0, P.dodgeCd - dt);
  if (P.dodgeT > 0) {
    P.dodgeT -= dt;
    P.vel.x = P.dodgeDir.x * 26; P.vel.z = P.dodgeDir.z * 26;
  } else {
    const sp = P.zoom ? 5 : 9, k = 1 - Math.exp(-dt * 12);
    P.vel.x += (dir.x * sp - P.vel.x) * k; P.vel.z += (dir.z * sp - P.vel.z) * k;
  }
  if (keys.has('Space') && P.onGround) { P.vel.y = 7.5; P.onGround = false; }
  P.vel.y -= 22 * dt;
  P.pos.addScaledVector(P.vel, dt);
  if (P.pos.y <= 0) { P.pos.y = 0; P.vel.y = 0; P.onGround = true; }
  collide(P.pos, 0.5, obstacles);
  for (const e of G.enemies) {
    if (e.def.fly) continue;
    const dx = P.pos.x - e.pos.x, dz = P.pos.z - e.pos.z, d = Math.hypot(dx, dz), min = e.def.r + 0.4;
    if (d < min && d > 1e-3 && P.dodgeT <= 0) { P.pos.x = e.pos.x + (dx / d) * min; P.pos.z = e.pos.z + (dz / d) * min; }
  }

  const w = WEAPONS[P.weapon], a = P.arms[P.weapon];
  P.cd -= dt; P.swapT -= dt;
  if (P.reloadT > 0 && (P.reloadT -= dt) <= 0) {
    const n = Math.min(w.clip - a.clip, a.reserve);
    a.clip += n; a.reserve -= n; P.reloadT = 0;
  }
  if (P.reloadT > 0) triggerQueued = false;
  else if (((firing && w.auto) || triggerQueued) && P.cd <= 0 && P.swapT <= 0) { triggerQueued = false; fire(); }

  // camera
  const hs = Math.hypot(P.vel.x, P.vel.z);
  P.bob += dt * hs * 1.1;
  P.kick *= Math.exp(-dt * 10);
  P.recoil = (P.recoil || 0) * Math.exp(-dt * 14);
  const dk = P.dodgeT > 0 ? Math.sin((1 - P.dodgeT / DODGE_TIME) * Math.PI) : 0;
  eye(camera.position);
  camera.position.y += Math.sin(P.bob * 2) * 0.04 * Math.min(1, hs / 9) - dk * 0.35;
  const sh = G.shake * 0.05;
  camera.rotation.set(P.pitch + P.kick * 0.25 + rand(-sh, sh), P.yaw + rand(-sh, sh), -(P.roll || 0) * dk * 0.25);
  const fov = (P.zoom ? w.zoom : 75) + dk * 12;
  if (Math.abs(camera.fov - fov) > 0.05) { camera.fov += (fov - camera.fov) * (1 - Math.exp(-dt * 15)); camera.updateProjectionMatrix(); }

  // viewmodel
  for (const k in vmModels) vmModels[k].visible = k === w.model;
  const rl = P.reloadT > 0 ? Math.sin((1 - P.reloadT / w.reload) * Math.PI) : 0;
  const sw = Math.max(0, P.swapT) * 1.2;
  const aim = P.zoom ? 1 : 0;
  P.aimK = (P.aimK || 0) + (aim - (P.aimK || 0)) * (1 - Math.exp(-dt * 14));
  const bobA = Math.min(1, hs / 9) * (1 - P.aimK * 0.8);
  vm.position.set(0.16 * (1 - P.aimK) + Math.cos(P.bob) * 0.008 * bobA, -0.19 + P.aimK * 0.05 + Math.abs(Math.sin(P.bob)) * 0.012 * bobA - rl * 0.12 - sw - dk * 0.05, -0.46 + P.recoil * 0.05);
  vm.rotation.set(P.recoil * 0.08 + rl * 0.5, 0.08 * (1 - P.aimK), rl * 0.6 + dk * 0.3);
  vm.visible = !(P.zoom && w.id === 'sniper');
  P.flashT = (P.flashT || 0) - dt;
  muzzle.visible = P.flashT > 0;
  muzzle.position.set(0, 0.02, w.id === 'sniper' ? -1.0 : -0.68);
  muzzle.scale.set(rand(0.5, 0.9), rand(0.5, 0.9), 1.6);
}

// ------------------------------------------------------------------ input
function lockPointer() {
  try { const r = canvas.requestPointerLock?.(); r?.catch?.(() => {}); } catch { /* fallback look below */ }
}
function startFromUI() { G.fromMenu = true; unlockAudio(); enterPlay(); lockPointer(); banner(`Wave ${G.wave}`, $('banner-sub').textContent); }

$('play').onclick = startFromUI;
$('resume').onclick = () => { unlockAudio(); enterPlay(); lockPointer(); };
$('restart').onclick = () => { newRun(1); startFromUI(); };

let hadLock = false;
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement) { hadLock = true; return; }
  firing = false;
  // Only auto-pause sessions started from the menu, so ?wave= / debug-driven runs keep simulating.
  if (hadLock && G.fromMenu) pause();
  hadLock = false;
});
function pause() {
  if (G.mode !== 'play') return;
  G.mode = 'paused'; firing = false; keys.clear();
  show('pause', true);
}

addEventListener('keydown', (e) => {
  if (e.code === 'Enter' && models) {
    if (G.mode === 'title') startFromUI();
    else if (G.mode === 'over') $('restart').onclick();
    else if (G.mode === 'paused') $('resume').onclick();
    return;
  }
  if (G.mode !== 'play') return;
  unlockAudio();
  if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
  keys.add(e.code);
  if (e.repeat) return;
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') dodge();
  else if (e.code === 'KeyR') reload();
  else if (e.code === 'KeyQ') switchWeapon(P.weapon + 1);
  else if (e.code === 'KeyM') toggleMute();
  else if (e.code === 'Escape' || e.code === 'KeyP') pause();
  else if (e.code === 'KeyF') { firing = true; triggerQueued = true; }
  else if (/^Digit[1-4]$/.test(e.code)) switchWeapon(+e.code[5] - 1);
});
addEventListener('keyup', (e) => { keys.delete(e.code); if (e.code === 'KeyF') firing = false; });
addEventListener('blur', () => { keys.clear(); firing = false; });
canvas.addEventListener('mousedown', (e) => {
  if (G.mode !== 'play') return;
  unlockAudio();
  if (!document.pointerLockElement) lockPointer();
  if (e.button === 0) { firing = true; triggerQueued = true; }
  if (e.button === 2) P.zoom = !P.zoom;
});
addEventListener('mouseup', (e) => { if (e.button === 0) firing = false; });
addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('mousemove', (e) => {
  if (G.mode !== 'play') return;
  if (!document.pointerLockElement && !(e.buttons & 1)) return; // drag-look fallback
  const s = 0.0022 * (camera.fov / 75);
  P.yaw -= clamp(e.movementX, -300, 300) * s;
  P.pitch = clamp(P.pitch - clamp(e.movementY, -300, 300) * s, -1.5, 1.5);
});
addEventListener('wheel', (e) => { if (G.mode === 'play') switchWeapon(P.weapon + Math.sign(e.deltaY)); }, { passive: true });

// ------------------------------------------------------------------ loop
function step(dt) {
  G.time += dt;
  updatePlayer(dt);
  for (const e of [...G.enemies]) {
    if (G.state !== 'playing') break;
    if (e.hp > 0) updateEnemy(e, dt);
  }
  separate();
  if (G.state === 'playing') updateShots(dt);
  updatePickups(dt);
  if (G.intermission > 0 && G.state === 'playing' && (G.intermission -= dt) <= 0) nextWave();
}

function buildShowcase() {
  showcase = new THREE.Group();
  const add = (n, x, z, ry, s = 1) => { const m = models[n].clone(); m.position.set(x, 0, z); m.rotation.y = ry; m.scale.setScalar(s); showcase.add(m); return m; };
  add('clone_trooper', 0.5, 2.6, 1.1);
  add('battle_droid', 3.2, -2.5, -0.5); add('battle_droid', 6.5, -5, -0.7); add('super_battle_droid', 1.8, -5.5, -0.2);
  add('droideka', 5.2, -1.5, -0.9); add('crab', 8, -1, -1.1); add('grievous', 4.5, -9, -0.4, 1.8);
  scene.add(showcase);
}

let last = performance.now(), titleT = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.25, Math.max(0, (now - last) / 1000));
  last = now;
  if (G.mode === 'play') {
    const n = Math.ceil(dt / 0.034);
    for (let i = 0; i < n; i++) step(dt / n);
  }
  if (G.mode !== 'paused') {
    fx.update(dt);
    G.shake = Math.max(0, G.shake - dt * 1.5);
    G.hurt = Math.max(0, G.hurt - dt * 1.5);
    G.hit -= dt;
  }
  sync();
  if (showcase) showcase.visible = G.mode === 'title';
  for (const e of G.enemies) if (e.mesh) e.mesh.visible = G.mode !== 'title';
  for (const p of G.pickups) p.mesh.visible = G.mode !== 'title';
  if (G.mode === 'title') {
    titleT += dt;
    camera.fov = 60; camera.updateProjectionMatrix();
    camera.position.set(-2.5 + Math.sin(titleT * 0.2) * 1.2, 1.8, 6.5);
    camera.lookAt(1.0, 1.8, -4);
  } else if (G.mode !== 'over') { updateHud(); drawMinimap(); }
  renderer.clear();
  renderer.render(scene, camera);
  if (G.mode === 'play' || G.mode === 'paused') { renderer.clearDepth(); renderer.render(vmScene, vmCam); }
}

newRun(startWave);
if (autoStart) enterPlay();

loadModels((f) => { $('play').textContent = `Loading ${Math.round(f * 100)}%`; }).then((m) => {
  models = m;
  ({ obstacles } = buildWorld(scene, renderer, models));
  vmScene.environment = scene.environment;
  vmScene.environmentIntensity = 0.5;
  for (const w of WEAPONS) { vmModels[w.model] = models[w.model].clone(); vm.add(vmModels[w.model]); }
  vmModels.rocket_launcher.scale.setScalar(0.85);
  vm.add(models.fp_arms.clone());
  for (const e of G.enemies) { collide(e.pos, 1, obstacles); attach(e); }
  for (const p of G.pickups) { collide(p.pos, 1, obstacles); p.mesh.position.set(p.pos.x, 1, p.pos.z); }
  buildShowcase();
  $('play').disabled = false;
  $('play').textContent = 'Deploy';
  requestAnimationFrame(frame);
}).catch((err) => {
  console.error(err);
  $('play').textContent = 'Failed to load assets';
});
