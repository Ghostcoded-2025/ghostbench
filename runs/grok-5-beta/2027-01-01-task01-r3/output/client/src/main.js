import * as THREE from 'three';
import { ARENA, PLAYER, WEAPONS, ENEMIES, scoreFor, waveComposition } from './config.js';
import { loadModels, model } from './assets.js';
import { buildWorld, buildProps, collide, insideObstacle, rayWorld } from './world.js';
import { Fx, makeBolt, glow, sfx, initAudio } from './fx.js';
import { Enemy, tickShields, setBlobShadows } from './enemies.js';

const $ = (id) => document.getElementById(id);
const show = (id, on) => $(id).classList.toggle('hidden', !on);
const text = (id, v) => { const el = $(id); v = String(v); if (el.textContent !== v) el.textContent = v; };

const param = new URLSearchParams(location.search).get('wave');
const validWave = /^\d+$/.test(param || '') && +param >= 1;
const startWave = validWave ? +param : 1;

// ------------------------------------------------------------------ scene
// Drop shadows and resolution on software rasterizers.
const lowSpec = (() => {
  const gl = document.createElement('canvas').getContext('webgl2');
  const ext = gl?.getExtension('WEBGL_debug_renderer_info');
  return !!ext && /swiftshader|llvmpipe|software/i.test(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL));
})();
const renderer = new THREE.WebGLRenderer({ antialias: !lowSpec, powerPreference: 'high-performance' });
renderer.setPixelRatio(lowSpec ? 0.75 : Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = !lowSpec;
setBlobShadows(lowSpec);
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
renderer.autoClear = false;
$('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.1, 900);
camera.rotation.order = 'YXZ';
buildWorld(scene);

// View model lives in its own scene so it never clips into walls.
const vmScene = new THREE.Scene();
const vmCam = new THREE.PerspectiveCamera(60, camera.aspect, 0.01, 10);
vmScene.add(new THREE.HemisphereLight(0xdde6ff, 0x554433, 2.4));
const vmLight = new THREE.DirectionalLight(0xfff0dd, 2.5);
vmLight.position.set(1, 2, 1);
vmScene.add(vmLight);
const vm = new THREE.Group();
vmScene.add(vm);
const vmModels = {};
const muzzleFlash = new THREE.Mesh(new THREE.OctahedronGeometry(0.06), glow(0x99ccff));
muzzleFlash.visible = false;
vm.add(muzzleFlash);
const MUZZLE = { blaster: -0.8, shotgun: -0.7, sniper: -1.12, rocket: -0.85 };

const titleCast = new THREE.Group();
scene.add(titleCast);

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = vmCam.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix(); vmCam.updateProjectionMatrix();
});

// ------------------------------------------------------------------ game
const keys = new Set();
let firing = false, triggerQueued = false, zooming = false;
const rocketGeo = new THREE.CylinderGeometry(0.08, 0.12, 0.7, 8).rotateX(Math.PI / 2);

const game = {
  scene, camera, fx: new Fx(scene),
  state: 'playing', menu: true, wave: startWave, score: 0, kills: 0,
  enemies: [], bolts: [], rockets: [], pickups: [],
  player: { pos: new THREE.Vector3(), hp: PLAYER.hp, yaw: 0, pitch: 0, vy: 0 },
  time: 0, shake: 0, hurtT: 0, hitT: 0, kick: 0, bannerT: 0, nextWaveT: 0,

  eye() { const p = this.player.pos; return new THREE.Vector3(p.x, p.y + PLAYER.eye, p.z); },

  reset(wave) {
    this.enemies.forEach((e) => e.dispose());
    [...this.bolts, ...this.rockets, ...this.pickups].forEach((b) => scene.remove(b.mesh));
    this.enemies = []; this.bolts = []; this.rockets = []; this.pickups = [];
    this.fx.clear();
    Object.assign(this.player, { hp: PLAYER.hp, yaw: 0, pitch: 0, vy: 0, dodgeT: 0, dodgeCd: 0, dodgeDir: new THREE.Vector3() });
    this.player.pos.set(0, 0, 14);
    this.arsenal = WEAPONS.map((w) => ({ clip: w.clip, reserve: w.reserve }));
    Object.assign(this, { state: 'playing', score: 0, kills: 0, wi: 0, cool: 0, reloadT: 0, shake: 0, hurtT: 0, nextWaveT: 0, swapT: 0, fireBudget: 0 });
    this.player.calm = 0;
    $('feed').innerHTML = '';
    firing = triggerQueued = zooming = false;
    show('gameover', false);
    this.beginWave(wave);
    this.selectWeapon(0);
  },

  beginWave(wave) {
    this.wave = wave;
    this.nextWaveT = 0;
    const boss = wave % 5 === 0;
    if (boss) {
      const type = Math.random() < 0.5 ? 'grievous' : 'commander';
      const p = this.player.pos;
      this.spawn(type, 0, p.z > 0 ? p.z - 22 : p.z + 22);
      this.banner(`WAVE ${wave}`, `WARNING: ${ENEMIES[type].name} APPROACHING`, true);
    } else this.banner(`WAVE ${wave}`, 'Destroy the droid army');
    waveComposition(wave).forEach((type, i) => {
      const [x, z] = this.spawnPoint(i);
      this.spawn(type, x, z);
    });
    sfx('wave');
    this.sync();
  },

  spawnPoint(i) {
    const p = this.player.pos;
    for (let tries = 0; tries < 30; tries++) {
      // Bias the first spawns toward the player's view.
      const a = this.player.yaw + (Math.random() - 0.5) * (i < 9 && tries < 10 ? 1.5 : Math.PI * 2);
      const d = 17 + Math.random() * 10;
      const x = Math.max(-ARENA + 3, Math.min(ARENA - 3, p.x - Math.sin(a) * d));
      const z = Math.max(-ARENA + 3, Math.min(ARENA - 3, p.z - Math.cos(a) * d));
      if (Math.hypot(x - p.x, z - p.z) > 14 && !insideObstacle({ x, y: 0.5, z })) return [x, z];
    }
    return [p.x > 0 ? -35 : 35, p.z > 0 ? -35 : 35];
  },

  spawn(type, x, z) {
    const e = new Enemy(this, type, x, z);
    collide(e.pos, Math.min(e.r, 1.5));
    e.obj.position.copy(e.pos);
    e.obj.rotation.y = Math.atan2(this.player.pos.x - x, this.player.pos.z - z);
    e.obj.visible = !this.menu;
    this.enemies.push(e);
    this.sync();
    return e;
  },

  remove(e) {
    e.dispose();
    this.enemies = this.enemies.filter((o) => o !== e);
    if (!this.enemies.length && this.state === 'playing') {
      this.nextWaveT = 3;
      this.player.hp = Math.min(PLAYER.hp, this.player.hp + 35);
      WEAPONS.forEach((w, i) => { this.arsenal[i].reserve = Math.max(this.arsenal[i].reserve, w.reserve); });
      this.banner(`WAVE ${this.wave} CLEARED`, '+35 health · ammo resupplied');
    }
    this.sync();
  },

  killEnemy(e) {
    if (!e.alive) return;
    const pts = scoreFor(e.type, this.wave);
    this.score += pts;
    this.kills++;
    this.feed(`${e.def.name} +${pts}`);
    const c = e.center();
    if (e.boss) {
      this.fx.explosion(c, 10);
      this.fx.explosion(c.clone().setY(4), 7, 0xffc040);
      this.shake = 1.2;
      sfx('boom');
      for (let i = 0; i < 3; i++) this.drop(e.pos.x + i * 2 - 2, e.pos.z, i ? 'ammo' : 'health');
    } else if (e.type === 'bomber') {
      this.remove(e);
      this.blast(c, 6, 80, 1, 10);
      return;
    } else {
      this.fx.sparks(c, 0xffb040, 14, 7, 1.3);
      this.fx.sparks(c, 0x8a7a66, 8, 6, 1.8);
      this.fx.flash(c, 0xffa040, e.r);
      sfx('kill');
      const roll = Math.random();
      if (roll < 0.2) this.drop(e.pos.x, e.pos.z, 'health');
      else if (roll < 0.38) this.drop(e.pos.x, e.pos.z, 'ammo');
    }
    this.remove(e);
  },

  detonate(e) {
    const c = e.center();
    this.remove(e);
    this.blast(c, 5.5, 60, 1, e.def.blast * e.dmgScale);
  },

  blast(c, radius, dmg, shieldMult, selfDmg = 0) {
    this.fx.explosion(c, radius * 0.7);
    sfx('boom');
    const pd = this.eye().distanceTo(c);
    this.shake = Math.max(this.shake, Math.max(0, 1 - pd / 25) * 0.8);
    for (const e of [...this.enemies]) {
      const d = Math.max(0, e.center().distanceTo(c) - e.r);
      if (d < radius) e.damage(dmg * (1 - 0.6 * (d / radius)), shieldMult);
    }
    if (selfDmg && pd < radius) this.hurt(selfDmg * (1 - 0.5 * (pd / radius)));
  },

  hurt(amount) {
    const p = this.player;
    if (this.state !== 'playing' || p.dodgeT > 0) return;
    p.hp = Math.max(0, p.hp - amount);
    p.calm = 0;
    this.hurtT = Math.min(0.8, this.hurtT + 0.25 + amount / 40);
    this.shake = Math.max(this.shake, 0.2);
    sfx('hurt');
    if (p.hp <= 0) this.gameOver();
    this.sync();
  },

  gameOver() {
    if (this.state === 'gameover') return;
    this.leaveMenu();
    this.state = 'gameover';
    this.player.hp = 0;
    firing = zooming = false;
    keys.clear();
    text('final-wave', this.wave);
    text('final-score', this.score.toLocaleString());
    text('final-kills', this.kills);
    show('gameover', true);
    show('hud', false);
    if (document.pointerLockElement) document.exitPointerLock();
    this.sync();
  },

  leaveMenu() {
    if (!this.menu) return;
    this.menu = false;
    show('title', false);
    show('hud', true);
    titleCast.visible = false;
    this.enemies.forEach((e) => { e.obj.visible = true; });
    this.bannerT = 2.5;
  },

  restart() {
    this.leaveMenu();
    this.standby = false;
    this.reset(1);
  },

  // ---------------------------------------------------------------- weapons
  get weapon() { return WEAPONS[this.wi]; },
  get ammo() { return this.arsenal[this.wi]; },

  selectWeapon(i) {
    i = (i + WEAPONS.length) % WEAPONS.length;
    if (i !== this.wi) { this.swapT = 0.25; this.cool = Math.max(this.cool, 0.2); }
    this.wi = i;
    this.reloadT = 0;
    for (const [id, m] of Object.entries(vmModels)) m.visible = id === this.weapon.id;
    muzzleFlash.material = glow(this.weapon.color);
    muzzleFlash.position.set(0, 0.1, MUZZLE[this.weapon.id]);
    $('slots').innerHTML = WEAPONS.map((w, j) => `<span class="${j === i ? 'on' : ''}">${j + 1} ${w.name}</span>`).join('');
  },

  reload() {
    const w = this.weapon, a = this.ammo;
    if (this.reloadT > 0 || a.clip >= w.clip || a.reserve <= 0) return;
    this.reloadT = w.reload;
    sfx('reload');
  },

  fire() {
    const w = this.weapon, a = this.ammo;
    if (this.cool > 0 || this.reloadT > 0) return;
    if (a.clip <= 0) {
      if (a.reserve > 0) this.reload(); else this.selectWeapon(0);
      return;
    }
    a.clip--;
    this.cool = w.rate;
    this.kick = w.kick;
    this.flashT = 0.05;
    sfx(w.id);
    const o = this.eye();
    const fwd = camera.getWorldDirection(new THREE.Vector3());
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    const from = o.clone().addScaledVector(fwd, 1.6).addScaledVector(right, zooming && w.pierce ? 0 : 0.3).addScaledVector(up, -0.25);

    if (w.rocket) {
      const hit = this.trace(o, fwd);
      const target = o.clone().addScaledVector(fwd, Math.max(hit.t, 4));
      const mesh = new THREE.Mesh(rocketGeo, glow(0xffa040));
      mesh.position.copy(from);
      mesh.lookAt(target);
      scene.add(mesh);
      this.rockets.push({ mesh, vel: target.sub(from).normalize().multiplyScalar(45), life: 4 });
    } else {
      let hitAny = false;
      for (let i = 0; i < w.pellets; i++) {
        const s = w.spread * (zooming ? 0.6 : 1);
        const d = fwd.clone().addScaledVector(right, (Math.random() - 0.5) * 2 * s).addScaledVector(up, (Math.random() - 0.5) * 2 * s).normalize();
        const { t, hits } = this.trace(o, d, w.pierce);
        for (const h of hits) {
          hitAny = true;
          const falloff = w.pellets > 1 ? Math.max(0.3, 1 - h.t / 40) : 1;
          const head = !h.e.def.fly && !h.e.shielded && o.y + d.y * h.t > h.e.pos.y + h.e.def.h * 0.8;
          this.fx.sparks(o.clone().addScaledVector(d, h.t), h.e.shielded ? 0x66bbff : 0xffc060, w.pellets > 1 ? 2 : 5, 5);
          h.e.damage(w.dmg * falloff * (head ? 1.5 : 1), w.shield);
        }
        const end = o.clone().addScaledVector(d, t);
        if (t < 150 && (!hits.length || w.pierce)) this.fx.sparks(end, w.color, 2, 3);
        if (t > 2.5) this.fx.tracer(from, end, w.color, w.pierce ? 0.03 : w.pellets > 1 ? 0.012 : 0.025, w.pierce ? 0.3 : 0.06, w.pierce);
      }
      if (hitAny) this.hitT = 0.15;
    }
    this.player.pitch = Math.min(1.5, this.player.pitch + w.kick * 0.08);
    if (a.clip === 0) this.reload();
  },

  trace(o, d, pierce = false) {
    const t = rayWorld(o, d, 160);
    let hits = [];
    for (const e of this.enemies) {
      const h = e.rayHit(o, d);
      if (h >= 0 && h < t) hits.push({ e, t: h });
    }
    hits.sort((a, b) => a.t - b.t);
    if (!pierce && hits.length) return { t: hits[0].t, hits: [hits[0]] };
    return { t, hits };
  },

  enemyBolt(from, dir, speed, dmg, color, size, volley) {
    const mesh = makeBolt(color, 0.045 * size, 1.1 * size);
    mesh.position.copy(from);
    mesh.lookAt(from.clone().add(dir));
    scene.add(mesh);
    this.bolts.push({ mesh, vel: dir.clone().multiplyScalar(speed), dmg, life: 4, color, volley, base: mesh.scale.clone() });
  },

  drop(x, z, kind) {
    const mesh = model('pickup') || new THREE.Group();
    if (kind === 'ammo') mesh.traverse((o) => { if (o.userData.glow) o.material = glow(0xffb030); });
    mesh.position.set(x, 0.8, z);
    collide(mesh.position, 0.5);
    scene.add(mesh);
    this.pickups.push({ mesh, kind, life: 25 });
  },

  dodge() {
    const p = this.player;
    if (p.dodgeCd > 0) return;
    const dir = moveInput();
    if (dir.lengthSq() === 0) dir.set(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
    p.dodgeDir.copy(dir);
    p.dodgeT = PLAYER.dodgeTime;
    p.dodgeCd = PLAYER.dodgeCooldown;
    sfx('dodge');
  },

  // ---------------------------------------------------------------- HUD
  banner(title, sub, danger = false) {
    text('banner-title', title); text('banner-sub', sub);
    $('banner').classList.toggle('danger', danger);
    this.bannerT = 2.6;
  },
  feed(msg) {
    const el = document.createElement('div');
    el.textContent = msg;
    const f = $('feed');
    f.prepend(el);
    while (f.children.length > 5) f.lastChild.remove();
    setTimeout(() => el.remove(), 3000);
  },

  sync() {
    const api = window.__ghostbench;
    api.wave = this.wave;
    api.score = this.score;
    api.playerHealth = Math.ceil(this.player.hp);
    api.state = this.state;
    api.enemies = this.enemies.map((e) => ({ type: e.type, shielded: e.shielded }));
    const b = this.enemies.find((e) => e.boss);
    api.boss = b ? { type: b.type, shielded: b.shielded } : null;
  },

  hud(dt) {
    const p = this.player, w = this.weapon, a = this.ammo;
    text('wave', this.wave);
    text('remaining', `${this.enemies.length} hostiles remaining`);
    text('score', this.score.toLocaleString());
    text('kills', `${this.kills} kills`);
    text('hptext', Math.ceil(p.hp));
    $('hp').style.width = `${p.hp}%`;
    $('hp').classList.toggle('low', p.hp < 35);
    $('dodge').style.width = `${100 * (1 - Math.max(0, p.dodgeCd) / PLAYER.dodgeCooldown)}%`;
    text('weapon', w.name);
    text('clip', a.clip);
    $('clip').classList.toggle('low', a.clip <= w.clip * 0.25);
    text('reserve', `/ ${a.reserve === Infinity ? '∞' : a.reserve}`);
    text('status', this.standby ? 'MOVE OR FIRE TO ENGAGE' : this.reloadT > 0 ? 'RELOADING…' : a.clip === 0 && a.reserve === 0 ? 'NO AMMO' : '');
    const b = this.enemies.find((e) => e.boss);
    show('bossbar', !!b);
    if (b) {
      text('bossname', b.def.name);
      text('bossphase', b.enraged ? 'ENRAGED' : 'SHIELDED');
      $('bossphase').classList.toggle('enraged', b.enraged);
      $('bossshield').style.width = `${(100 * b.shield) / b.maxShield}%`;
      $('bosshp').style.width = `${(100 * b.hp) / b.maxHp}%`;
    }
    this.bannerT -= dt; this.hurtT = Math.max(0, this.hurtT - dt * 1.5); this.hitT -= dt;
    $('banner').classList.toggle('show', this.bannerT > 0);
    $('hurt').style.opacity = Math.max(this.hurtT, p.hp < 30 ? 0.35 : 0);
    $('hitmarker').style.opacity = this.hitT > 0 ? 1 : 0;
    const scoped = zooming && w.pierce;
    show('scope', scoped);
    show('crosshair', !scoped);

    const g = radar;
    g.clearRect(0, 0, 160, 160);
    g.strokeStyle = 'rgba(120,180,255,.25)';
    g.beginPath(); g.arc(80, 80, 40, 0, 7); g.moveTo(80, 0); g.lineTo(80, 160); g.moveTo(0, 80); g.lineTo(160, 80); g.stroke();
    const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
    for (const e of this.enemies) {
      const dx = e.pos.x - p.x, dz = e.pos.z - p.z;
      let x = (dx * c - dz * s) * 1.5, y = (dx * s + dz * c) * 1.5;
      const l = Math.hypot(x, y);
      if (l > 74) { x *= 74 / l; y *= 74 / l; }
      g.fillStyle = e.boss ? '#ffd040' : e.shielded ? '#60c0ff' : '#ff4030';
      g.beginPath(); g.arc(80 + x, 80 + y, e.boss ? 6 : 3, 0, 7); g.fill();
    }
    g.fillStyle = '#fff';
    g.beginPath(); g.moveTo(80, 74); g.lineTo(84, 85); g.lineTo(76, 85); g.fill();
  },

  // ---------------------------------------------------------------- update
  update(dt) {
    const p = this.player;
    // movement
    p.dodgeCd -= dt;
    const mv = moveInput();
    if (p.dodgeT > 0) { p.dodgeT -= dt; p.pos.addScaledVector(p.dodgeDir, PLAYER.dodgeSpeed * dt); }
    else p.pos.addScaledVector(mv, PLAYER.speed * (zooming ? 0.6 : 1) * dt);
    this.walk = (this.walk || 0) + (mv.lengthSq() ? dt * 10 : 0);
    if (keys.has('Space') && p.pos.y <= 0) p.vy = 7;
    p.vy -= 20 * dt;
    p.pos.y = Math.max(0, p.pos.y + p.vy * dt);
    collide(p.pos, PLAYER.radius);
    const turn = 2.4 * dt;
    if (keys.has('ArrowLeft')) p.yaw += turn;
    if (keys.has('ArrowRight')) p.yaw -= turn;
    if (keys.has('ArrowUp')) p.pitch = Math.min(1.5, p.pitch + turn * 0.6);
    if (keys.has('ArrowDown')) p.pitch = Math.max(-1.5, p.pitch - turn * 0.6);
    this.placeCamera(dt);

    // weapons
    this.cool -= dt;
    if (this.reloadT > 0 && (this.reloadT -= dt) <= 0) {
      const a = this.ammo, n = Math.min(this.weapon.clip - a.clip, a.reserve);
      a.clip += n; a.reserve -= n;
      this.reloadT = 0;
    }
    if (this.cool <= 0 || this.reloadT > 0) {
      if (triggerQueued || (firing && this.weapon.auto)) this.fire();
      triggerQueued = false;
    }

    // enemies
    this.fireBudget = Math.min(3, this.fireBudget + dt * Math.min(3, 1.0 + this.wave * 0.2));
    if ((p.calm += dt) > 4 && p.hp < 60) p.hp = Math.min(60, p.hp + 5 * dt);
    for (const e of [...this.enemies]) {
      if (this.state !== 'playing') return;
      if (!e.alive) continue;
      if (this.standby) { e.t += dt; e.animate(dt); } else e.update(dt);
    }
    separate(this.enemies);
    for (const e of this.enemies) { // keep bodies out of the camera
      if (e.def.fly) continue;
      const dx = e.pos.x - p.pos.x, dz = e.pos.z - p.pos.z, d = Math.hypot(dx, dz) || 0.01, min = e.r + (e.boss ? 1.6 : e.type === 'crab' ? 1.3 : 0.9);
      if (d < min) { e.pos.x = p.pos.x + (dx / d) * min; e.pos.z = p.pos.z + (dz / d) * min; collide(e.pos, Math.min(e.r, 1.5)); }
    }

    // projectiles
    const body = this.eye(); body.y -= 0.5;
    this.bolts = this.bolts.filter((b) => {
      const steps = Math.ceil((b.vel.length() * dt) / 0.5);
      let dead = (b.life -= dt) <= 0;
      for (let i = 0; i < steps && !dead; i++) {
        const m = b.mesh.position.addScaledVector(b.vel, dt / steps);
        if (Math.hypot(m.x - body.x, m.z - body.z) < 0.55 && Math.abs(m.y - body.y) < 1.1) {
          if (!b.volley?.hit) this.hurt(b.dmg);
          if (b.volley) b.volley.hit = true;
          dead = true;
        }
        else if (insideObstacle(m)) { this.fx.sparks(m, b.color, 3, 3); dead = true; }
      }
      if (dead) scene.remove(b.mesh);
      else b.mesh.scale.copy(b.base).multiplyScalar(Math.min(1, 0.25 + b.mesh.position.distanceTo(body) / 10));
      return !dead;
    });
    const w = WEAPONS[3];
    this.rockets = this.rockets.filter((r) => {
      const m = r.mesh.position;
      let boom = (r.life -= dt) <= 0;
      const steps = Math.ceil((45 * dt) / 0.4);
      for (let i = 0; i < steps && !boom; i++) {
        m.addScaledVector(r.vel, dt / steps);
        boom = insideObstacle(m) || this.enemies.some((e) => {
          const rad = e.shielded ? e.bubble.scale.x * 0.9 : e.r + 0.15;
          if (e.def.fly || e.shielded) return e.center().distanceTo(m) < rad;
          return Math.hypot(m.x - e.pos.x, m.z - e.pos.z) < rad && m.y < e.def.h;
        });
      }
      if (Math.random() < 0.7) this.fx.flash(m, 0x664422, 0.15);
      if (boom) {
        scene.remove(r.mesh);
        const before = this.enemies.length;
        this.blast(m.clone(), w.splash, w.dmg, w.shield, 0);
        this.hitT = this.enemies.length < before || this.enemies.some((e) => e.flashT > 0) ? 0.2 : this.hitT;
      }
      return !boom;
    });

    this.pickups = this.pickups.filter((k) => {
      k.mesh.rotation.y += dt * 2;
      k.mesh.position.y = 0.8 + Math.sin(this.time * 3) * 0.15;
      let gone = (k.life -= dt) <= 0;
      if (!gone && Math.hypot(k.mesh.position.x - p.pos.x, k.mesh.position.z - p.pos.z) < 1.8) {
        gone = true;
        sfx('pickup');
        if (k.kind === 'health') { p.hp = Math.min(PLAYER.hp, p.hp + 25); this.feed('+25 health'); }
        else { WEAPONS.forEach((wp, i) => { if (i) this.arsenal[i].reserve += Math.ceil(wp.reserve / 3); }); this.feed('Ammo picked up'); }
      }
      if (gone) scene.remove(k.mesh);
      return !gone;
    });

    if (this.nextWaveT > 0 && (this.nextWaveT -= dt) <= 0) this.beginWave(this.wave + 1);
    this.sync();
  },

  placeCamera(dt) {
    const p = this.player;
    this.shake = Math.max(0, this.shake - dt * 1.8);
    const sh = this.shake * 0.08;
    camera.position.copy(this.eye());
    camera.position.x += (Math.random() - 0.5) * sh;
    camera.position.y += (Math.random() - 0.5) * sh;
    camera.rotation.set(p.pitch, p.yaw, 0);
    camera.updateMatrixWorld();
    const fov = (zooming && this.reloadT <= 0 ? this.weapon.zoom : 75) + (p.dodgeT > 0 ? 12 : 0);
    if (Math.abs(camera.fov - fov) > 0.05) {
      camera.fov += (fov - camera.fov) * Math.min(1, dt * 14);
      camera.updateProjectionMatrix();
    }
    // view model
    this.kick *= Math.pow(0.0005, dt);
    this.swapT = Math.max(0, this.swapT - dt);
    this.flashT = (this.flashT || 0) - dt;
    muzzleFlash.visible = this.flashT > 0;
    muzzleFlash.rotation.z += 1;
    const rl = this.reloadT > 0 ? Math.sin((1 - this.reloadT / this.weapon.reload) * Math.PI) : 0;
    const aim = zooming ? 0.5 : 0;
    vm.scale.setScalar(0.7);
    vm.position.set(0.26 - aim * 0.3 + Math.cos(this.walk || 0) * 0.008, -0.25 + Math.abs(Math.sin(this.walk || 0)) * 0.012 - rl * 0.12 - this.swapT, -0.58 + this.kick);
    vm.rotation.set(this.kick * 1.2 - rl * 0.5, 0.04, rl * 0.5);
    vm.visible = !(zooming && this.weapon.pierce);
  },
};
const radar = $('radar').getContext('2d');

function moveInput() {
  const f = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
  const r = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
  const y = game.player.yaw;
  return new THREE.Vector3(-Math.sin(y) * f + Math.cos(y) * r, 0, -Math.cos(y) * f - Math.sin(y) * r).normalize();
}

function separate(list) {
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, min = a.r + b.r;
      const d2 = dx * dx + dz * dz;
      if (d2 >= min * min || d2 < 1e-6) continue;
      const d = Math.sqrt(d2), push = (min - d) / 2;
      const wa = a.boss ? 0 : 1, wb = b.boss ? 0 : 1;
      a.pos.x -= (dx / d) * push * wa; a.pos.z -= (dz / d) * push * wa;
      b.pos.x += (dx / d) * push * wb; b.pos.z += (dz / d) * push * wb;
    }
  }
}

// ------------------------------------------------------------------ debug API
window.__ghostbench = {
  wave: startWave, score: 0, playerHealth: PLAYER.hp, state: 'playing', enemies: [], boss: null,
  debug: {
    killEnemy() {
      game.leaveMenu();
      if (game.state !== 'playing') return;
      if (!game.enemies.length) game.beginWave(game.wave + 1);
      const e = game.enemies.find((o) => !o.boss) || game.enemies[0];
      game.killEnemy(e);
      game.sync();
    },
    killPlayer() { game.gameOver(); game.sync(); },
    restart() { game.restart(); game.sync(); },
  },
};

// ------------------------------------------------------------------ input
function lock() {
  try { renderer.domElement.requestPointerLock?.()?.catch?.(() => {}); } catch { /* drag-look fallback */ }
}
const active = () => !game.menu && game.state === 'playing';

$('start').onclick = () => { initAudio(); game.leaveMenu(); lock(); };
$('restart').onclick = () => { initAudio(); game.restart(); lock(); };

addEventListener('keydown', (e) => {
  if (game.menu && (e.code === 'Enter' || e.code === 'Space')) { $('start').click(); e.preventDefault(); return; }
  if (game.state === 'gameover' && e.code === 'Enter') { $('restart').click(); return; }
  if (!active()) return;
  game.standby = false;
  if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
  keys.add(e.code);
  if (e.repeat) return;
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') game.dodge();
  if (e.code === 'KeyR') game.reload();
  if (/^Digit[1-4]$/.test(e.code)) game.selectWeapon(+e.code[5] - 1);
  if (e.code === 'KeyQ') game.selectWeapon(game.wi + 1);
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => { keys.clear(); firing = zooming = false; });
renderer.domElement.addEventListener('mousedown', (e) => {
  if (!active()) return;
  game.standby = false;
  initAudio();
  if (!document.pointerLockElement) lock();
  if (e.button === 0) { firing = true; triggerQueued = true; }
  if (e.button === 2) zooming = true;
});
addEventListener('mouseup', (e) => { if (e.button === 0) firing = false; if (e.button === 2) zooming = false; });
addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('mousemove', (e) => {
  if (!active()) return;
  if (!document.pointerLockElement && !e.buttons) return;
  const s = 0.0022 * (camera.fov / 75);
  const p = game.player;
  p.yaw -= (e.movementX || 0) * s;
  p.pitch = Math.max(-1.5, Math.min(1.5, p.pitch - (e.movementY || 0) * s));
});
addEventListener('wheel', (e) => { if (active()) game.selectWeapon(game.wi + Math.sign(e.deltaY)); });
document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement) { firing = zooming = false; keys.clear(); } });

// ------------------------------------------------------------------ boot
game.reset(startWave);
// A ?wave=N deep link drops straight into the arena; droids hold until the first input.
if (validWave) { game.leaveMenu(); game.standby = true; }

loadModels().then(() => {
  buildProps(scene);
  vm.add(model('arms'));
  for (const w of WEAPONS) { vmModels[w.id] = model(w.model); vm.add(vmModels[w.id]); }
  vmModels.rocket.scale.setScalar(0.75); vmModels.rocket.position.set(0.03, -0.04, -0.1);
  for (const [id, m] of Object.entries(vmModels)) m.visible = id === game.weapon.id;
  const cast = [['clone_trooper', 1.5, 4.6, -0.6], ['grievous', 2.2, -3, -0.4],
    ['battle_droid', 0.2, -1.0, -0.3], ['super_battle_droid', 6.2, -1.5, -0.8], ['droideka', -0.5, -5, -0.2], ['battle_droid', 4.6, 0.8, -0.8]];
  for (const [n, x, z, r] of cast) {
    const m = model(n);
    m.position.set(x, 0, z + 30); m.rotation.y = r;
    titleCast.add(m);
  }
  game.enemies.forEach((e) => e.attachModel());
}).catch((err) => console.error('Failed to load models', err));

let last = performance.now();
renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  game.time += dt;
  tickShields(game.time);
  if (game.menu) {
    const t = game.time * 0.15;
    camera.position.set(-3 + Math.sin(t) * 0.8, 1.6, 38.5);
    camera.lookAt(-0.6, 2.0, 28);
    titleCast.children.forEach((m, i) => { m.position.y = Math.abs(Math.sin(game.time * 2 + i)) * 0.03; });
  } else {
    if (game.state === 'playing') {
      const n = Math.ceil(dt / 0.034);
      for (let i = 0; i < n && game.state === 'playing'; i++) game.update(dt / n);
    } else { camera.position.y = Math.max(0.4, camera.position.y - dt * 2); camera.rotation.z = Math.min(0.4, camera.rotation.z + dt); }
    game.fx.update(dt);
    if (game.state === 'playing') game.hud(dt);
  }
  renderer.clear();
  renderer.render(scene, camera);
  if (active()) { renderer.clearDepth(); renderer.render(vmScene, vmCam); }
});
