import * as THREE from 'three';
import { WEAPONS, ENEMIES, ARENA_RADIUS, killScore, isBossWave, pickBoss, waveComposition } from './config.js';
import { instantiate } from './assets.js';
import { buildWorld, collide, rayWorld } from './world.js';
import { Effects, makeBolt, glowMaterial } from './fx.js';
import { Enemy } from './enemies.js';
import { sfx } from './audio.js';

const $ = (id) => document.getElementById(id);
const rand = (a, b) => a + Math.random() * (b - a);
const Z = new THREE.Vector3(0, 0, 1);
const EYE = 1.7, DODGE_CD = 1.0, BASE_FOV = 75;
const params = new URLSearchParams(location.search);

const rocketGeo = new THREE.CylinderGeometry(0.08, 0.1, 0.6, 8).rotateX(Math.PI / 2);
const pickupGeo = new THREE.BoxGeometry(0.6, 0.6, 0.6);
const crossGeo = new THREE.BoxGeometry(0.7, 0.2, 0.7);

export class Game {
  constructor(models) {
    this.models = models;
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true }));
    r.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    r.setSize(innerWidth, innerHeight);
    r.shadowMap.enabled = !params.has('noshadow');
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.1;
    r.autoClear = false;
    $('app').appendChild(r.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(BASE_FOV, innerWidth / innerHeight, 0.1, 700);
    this.camera.rotation.order = 'YXZ';
    this.world = buildWorld(this.scene, models);
    this.obstacles = this.world.obstacles;
    this.fx = new Effects(this.scene);
    this.buildViewmodel();
    this.buildTitleScene();

    this.keys = new Set();
    this.enemies = []; this.bolts = []; this.rockets = []; this.pickups = []; this.timers = [];
    this.state = 'menu';
    this.time = 0;
    this.radar = $('radar').getContext('2d');
    $('slots').innerHTML = WEAPONS.map((w, i) => `<span>${i + 1} ${w.id}</span>`).join('');
    this.reset();
    this.bindInput();
    addEventListener('resize', () => {
      r.setSize(innerWidth, innerHeight);
      for (const c of [this.camera, this.vmCamera]) { c.aspect = innerWidth / innerHeight; c.updateProjectionMatrix(); }
    });
  }

  buildViewmodel() {
    this.vmScene = new THREE.Scene();
    this.vmCamera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.01, 10);
    this.vmScene.add(new THREE.HemisphereLight(0xfff0e0, 0x504050, 2.2));
    const l = new THREE.DirectionalLight(0xffffff, 2);
    l.position.set(-1, 2, 1);
    this.vmScene.add(l);
    this.vm = new THREE.Group();
    this.vmScene.add(this.vm);
    this.vm.add(instantiate(this.models, 'arms', false).obj);
    this.guns = WEAPONS.map((w) => {
      const g = instantiate(this.models, w.id, false);
      g.parts.muzzle.visible = false;
      this.vm.add(g.obj);
      return g;
    });
    this.muzzleFlash = new THREE.Mesh(new THREE.IcosahedronGeometry(0.06, 1),
      new THREE.MeshBasicMaterial({ color: 0x80c0ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.vm.add(this.muzzleFlash);
  }

  buildTitleScene() {
    this.titleGroup = new THREE.Group();
    const add = (name, x, z, ry, s = 1) => {
      const o = instantiate(this.models, name, false).obj;
      o.position.set(x, 0, z); o.rotation.y = ry; o.scale.setScalar(s);
      this.titleGroup.add(o);
      return o;
    };
    add('clone_trooper', 1.5, 3, Math.PI + 0.5);
    add('clone_trooper', -1.2, 1.5, Math.PI + 0.2);
    add('grievous', 1, -7, 0.1, 1.6);
    [['battle_droid', -3, -5], ['battle_droid', 4.5, -5], ['super_droid', -5, -8], ['droideka', 6, -8], ['battle_droid', -1.5, -9], ['crab', 3.5, -2.5]]
      .forEach(([n, x, z]) => add(n, x, z, 0));
    this.scene.add(this.titleGroup);
  }

  // ------------------------------------------------------------ input
  bindInput() {
    const canvas = this.renderer.domElement;
    addEventListener('keydown', (e) => {
      if (this.state !== 'playing') return;
      this.keys.add(e.code);
      if (e.repeat) return;
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this.dodge();
      else if (e.code === 'KeyR') this.reload();
      else if (e.code === 'Space') { if (this.player.pos.y <= 0) this.player.vy = 7; e.preventDefault(); }
      else if (/^Digit[1-4]$/.test(e.code)) this.switchWeapon(+e.code[5] - 1);
      else if (e.code === 'KeyQ') this.switchWeapon((this.wi + 1) % WEAPONS.length);
      else if (e.code === 'KeyN') this.skipTo(this.wave + 1);
      else if (e.code === 'KeyB') this.skipTo(Math.floor(this.wave / 5) * 5 + 5);
      else if (e.code === 'KeyG') { this.god = !this.god; this.feed(`God mode ${this.god ? 'on' : 'off'}`); }
      else if (e.code === 'KeyP' || e.code === 'Escape') this.pause();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => { this.keys.clear(); this.firing = false; });
    addEventListener('mousemove', (e) => {
      if (this.state !== 'playing' || !(this.locked || this.fallbackLook)) return;
      const s = 0.0022 * (this.camera.fov / BASE_FOV);
      this.player.yaw -= e.movementX * s;
      this.player.pitch = THREE.MathUtils.clamp(this.player.pitch - e.movementY * s, -1.5, 1.5);
    });
    canvas.addEventListener('mousedown', (e) => {
      if (this.state !== 'playing') return;
      if (e.button === 0) { this.firing = true; this.queued = 0.25; }
      if (e.button === 2) this.zoomed = true;
    });
    addEventListener('mouseup', (e) => {
      if (e.button === 0) this.firing = false;
      if (e.button === 2) this.zoomed = false;
    });
    addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('wheel', (e) => {
      if (this.state === 'playing') this.switchWeapon((this.wi + (e.deltaY > 0 ? 1 : WEAPONS.length - 1)) % WEAPONS.length);
    });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      if (this.locked) this.fallbackLook = false;
      else if (this.state === 'playing') this.pause();
    });
    document.addEventListener('pointerlockerror', () => (this.fallbackLook = true));
  }

  lock() {
    // Without pointer lock (e.g. embedded or automated browsers) fall back to free mouse look.
    this.fallbackLook = true;
    try { this.renderer.domElement.requestPointerLock()?.catch?.(() => (this.fallbackLook = true)); } catch { /* keep fallback */ }
  }

  // ------------------------------------------------------------ flow
  reset() {
    this.clearField();
    this.pickups.forEach((p) => this.scene.remove(p.obj));
    this.pickups = [];
    this.fx.clear();
    const pos = new THREE.Vector3(0, 0, 4);
    this.player = { pos, vel: new THREE.Vector3(), vy: 0, yaw: 0, pitch: 0, hp: 100, maxHp: 100,
      dodgeT: 0, dodgeCd: 0, invuln: 0, dodgeDir: new THREE.Vector3(),
      eye: () => new THREE.Vector3(pos.x, pos.y + EYE, pos.z) };
    this.arsenal = WEAPONS.map((w) => ({ ...w, ammo: w.clip }));
    this.wi = 0; this.fireCd = 0; this.reloadT = 0; this.kick = 0; this.swap = 0;
    this.firing = this.zoomed = false; this.queued = 0;
    this.score = 0; this.kills = 0; this.wave = 0; this.queue = [];
    this.intermission = 0; this.shakeAmt = 0; this.hurt = 0; this.hitT = 0; this.god = false;
    this.keys.clear();
    $('feed').innerHTML = '';
  }

  clearField() {
    this.enemies.forEach((e) => e.dispose());
    [...this.bolts, ...this.rockets].forEach((b) => this.scene.remove(b.mesh));
    this.enemies = []; this.bolts = []; this.rockets = []; this.timers = []; this.queue = [];
    this.boss = null;
  }

  start() {
    this.reset();
    this.titleGroup.visible = false;
    this.state = 'playing';
    $('menu').classList.add('hidden'); $('gameover').classList.add('hidden'); $('hud').classList.remove('hidden');
    this.lock();
    this.startWave(Math.max(1, parseInt(params.get('wave')) || 1));
  }

  pause() {
    this.state = 'paused';
    this.keys.clear(); this.firing = this.zoomed = false; this.queued = 0;
    $('pause').classList.remove('hidden');
    if (document.pointerLockElement) document.exitPointerLock();
  }

  resume() {
    this.state = 'playing';
    $('pause').classList.add('hidden');
    this.lock();
  }

  gameOver() {
    this.state = 'over';
    this.firing = false;
    sfx('over');
    $('final-wave').textContent = this.wave;
    $('final-score').textContent = this.score.toLocaleString();
    $('final-kills').textContent = this.kills;
    $('hud').classList.add('hidden');
    $('gameover').classList.remove('hidden');
    if (document.pointerLockElement) document.exitPointerLock();
  }

  skipTo(n) {
    this.clearField();
    this.fx.clear();
    this.startWave(n);
  }

  startWave(n) {
    this.wave = n;
    this.intermission = 0;
    this.queue = waveComposition(n);
    this.spawnT = 1.0;
    if (isBossWave(n)) {
      const forced = params.get('boss');
      const type = ENEMIES[forced]?.boss ? forced : pickBoss();
      this.boss = this.spawnEnemy(type)[0];
      this.banner(`Wave ${n}: ${this.boss.def.name}`, 'Boss incoming! Break the shield!', 'danger');
      sfx('boss');
      this.spawnT = 4;
      for (let i = 0; i < 6; i++) this.dropPickup(this.randomSpot(6, 18), i % 2 ? 'health' : 'ammo');
    } else {
      const fresh = Object.values(ENEMIES).filter((e) => e.unlock === n && n > 1).map((e) => e.name);
      this.banner(`Wave ${n}`, fresh.length ? `New threat: ${fresh.join(' & ')}` : 'Droid forces inbound');
      sfx('wave');
    }
  }

  randomSpot(minD, maxD, inFront = false) {
    const p = this.player.pos;
    for (let i = 0; i < 40; i++) {
      const a = inFront && i < 20 ? Math.atan2(-Math.cos(this.player.yaw), -Math.sin(this.player.yaw)) + rand(-0.5, 0.5) : rand(0, Math.PI * 2);
      const d = rand(minD, maxD);
      const v = new THREE.Vector3(p.x + Math.cos(a) * d, 0, p.z + Math.sin(a) * d);
      if (Math.hypot(v.x, v.z) < ARENA_RADIUS - 3 && !collide(v, 1.8, this.obstacles)) return v;
    }
    const v = new THREE.Vector3(-p.x * 0.5, 0, -p.z * 0.5 - 20);
    collide(v, 2, this.obstacles);
    return v;
  }

  spawnEnemy(type, near) {
    const d = ENEMIES[type];
    const base = near ? near.clone() : this.randomSpot(d.boss ? 20 : 22, d.boss ? 26 : 38, d.boss || Math.random() < 0.5);
    const out = [];
    for (let i = 0; i < (d.pack || 1); i++) {
      const spread = near ? 5 : d.pack ? 2.5 : 0;
      const pos = new THREE.Vector3(base.x + rand(-spread, spread), 0, base.z + rand(-spread, spread));
      collide(pos, d.radius, this.obstacles);
      const e = new Enemy(this, type, pos);
      e.model.rotation.y = Math.atan2(this.player.pos.x - pos.x, this.player.pos.z - pos.z);
      this.enemies.push(e);
      this.fx.ring(pos, d.radius * 3, d.boss ? 0xff3020 : 0xc060ff, 0.7);
      out.push(e);
    }
    return out;
  }

  updateWaves(dt) {
    if (this.intermission > 0) {
      if ((this.intermission -= dt) <= 0) this.startWave(this.wave + 1);
      return;
    }
    const cap = Math.min(6 + this.wave * 2, 22);
    if (this.queue.length && (this.spawnT -= dt) <= 0 && this.enemies.length < cap) {
      this.spawnEnemy(this.queue.pop());
      this.spawnT = this.boss ? 5 : Math.max(0.35, 1.1 - this.wave * 0.08);
    }
    if (!this.queue.length && !this.enemies.length) {
      this.intermission = 4;
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + 25);
      this.giveAmmo(0.35);
      this.banner(`Wave ${this.wave} cleared`, `+25 health, ammo resupplied${isBossWave(this.wave + 1) ? '. Boss approaching…' : ''}`);
      sfx('pickup');
    }
  }

  // ------------------------------------------------------------ player
  dodge() {
    const p = this.player;
    if (p.dodgeCd > 0) return;
    const dir = this.moveInput();
    if (dir.lengthSq() === 0) dir.set(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
    p.dodgeDir.copy(dir);
    p.dodgeT = 0.25; p.invuln = 0.4; p.dodgeCd = DODGE_CD;
    sfx('dodge');
  }

  moveInput() {
    const k = this.keys, y = this.player.yaw;
    const f = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0);
    const s = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
    return new THREE.Vector3(-Math.sin(y) * f + Math.cos(y) * s, 0, -Math.cos(y) * f - Math.sin(y) * s).normalize();
  }

  updatePlayer(dt) {
    const p = this.player, k = this.keys;
    const turn = (k.has('ArrowLeft') ? 1 : 0) - (k.has('ArrowRight') ? 1 : 0);
    p.yaw += turn * 2.4 * dt;
    p.pitch = THREE.MathUtils.clamp(p.pitch + ((k.has('ArrowUp') ? 1 : 0) - (k.has('ArrowDown') ? 1 : 0)) * 1.5 * dt, -1.5, 1.5);

    p.dodgeCd = Math.max(0, p.dodgeCd - dt);
    p.invuln -= dt;
    if (p.dodgeT > 0) {
      p.dodgeT -= dt;
      p.vel.copy(p.dodgeDir).multiplyScalar(26);
    } else {
      const target = this.moveInput().multiplyScalar(this.isScoped() ? 4 : 8.5);
      p.vel.lerp(target, 1 - Math.exp(-dt * 14));
    }
    p.pos.addScaledVector(p.vel, dt);
    p.vy -= 20 * dt;
    p.pos.y = Math.max(0, p.pos.y + p.vy * dt);
    if (p.pos.y === 0) p.vy = 0;
    collide(p.pos, 0.5, this.obstacles);
    for (const e of this.enemies) {
      if (e.def.hover) continue;
      const dx = p.pos.x - e.pos.x, dz = p.pos.z - e.pos.z, d = Math.hypot(dx, dz), min = e.def.radius + 0.4;
      if (d < min && d > 1e-4) { p.pos.x = e.pos.x + (dx / d) * min; p.pos.z = e.pos.z + (dz / d) * min; }
    }
  }

  damagePlayer(amount, from) {
    const p = this.player;
    if (this.state !== 'playing' || p.invuln > 0 || this.god) return;
    p.hp -= amount;
    this.hurt = Math.min(1, this.hurt + 0.35 + amount / 30);
    this.shake(0.15 + amount / 60);
    sfx('hurt');
    if (from) {
      const a = Math.atan2(from.x - p.pos.x, from.z - p.pos.z) - (p.yaw + Math.PI);
      $('hurt-dir').style.transform = `rotate(${-a}rad)`;
      this.hurtDirT = 1;
    }
    if (p.hp <= 0) { p.hp = 0; this.gameOver(); }
  }

  // ------------------------------------------------------------ weapons
  get weapon() { return this.arsenal[this.wi]; }
  isScoped() { return this.zoomed && !!this.weapon.zoom && this.reloadT <= 0; }

  switchWeapon(i) {
    if (i === this.wi) return;
    this.wi = i; this.reloadT = 0; this.swap = 1; this.fireCd = Math.max(this.fireCd, 0.25);
  }

  reload() {
    const w = this.weapon;
    if (this.reloadT > 0 || w.ammo === w.clip || w.reserve <= 0) return;
    this.reloadT = w.reload;
    sfx('reload');
  }

  giveAmmo(frac) {
    for (const w of this.arsenal) if (isFinite(w.maxReserve)) w.reserve = Math.min(w.maxReserve, w.reserve + Math.ceil(w.maxReserve * frac));
  }

  muzzleWorld() {
    return new THREE.Vector3(this.isScoped() ? 0 : 0.3, this.isScoped() ? -0.1 : -0.3, -1.6).applyMatrix4(this.camera.matrixWorld);
  }

  trigger() {
    const w = this.weapon;
    if (this.fireCd > 0 || this.reloadT > 0) return;
    if (w.ammo <= 0) {
      if (w.reserve > 0) this.reload(); else this.switchWeapon(0);
      return;
    }
    w.ammo--;
    this.fireCd = w.rate;
    this.kick = 1;
    this.flashT = 0.06;
    this.muzzleFlash.material.color.set(w.color);
    sfx(w.id);
    this.camera.updateMatrixWorld();
    const o = this.camera.position.clone();
    const fwd = this.camera.getWorldDirection(new THREE.Vector3());
    const from = this.muzzleWorld();

    if (w.splash) {
      const hit = this.castRay(o, fwd, 150)[0];
      const target = o.clone().addScaledVector(fwd, Math.max(3, hit ? hit.t : rayWorld(o, fwd, this.obstacles, 150)));
      const mesh = new THREE.Mesh(rocketGeo, glowMaterial(0xffc080));
      mesh.position.copy(from);
      const dir = target.sub(from).normalize();
      mesh.quaternion.setFromUnitVectors(Z, dir);
      this.scene.add(mesh);
      this.rockets.push({ mesh, dir, w, life: 4 });
      this.shake(0.2);
    } else {
      for (let i = 0; i < w.pellets; i++) {
        const dir = fwd.clone();
        if (w.spread) {
          const a = rand(0, Math.PI * 2), r = Math.sqrt(Math.random()) * w.spread;
          const right = new THREE.Vector3().crossVectors(fwd, this.camera.up).normalize();
          const up = new THREE.Vector3().crossVectors(right, fwd);
          dir.addScaledVector(right, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r).normalize();
        }
        const range = w.range || 200;
        let end = rayWorld(o, dir, this.obstacles, range);
        const hits = this.castRay(o, dir, end);
        for (const h of w.pierce ? hits : hits.slice(0, 1)) {
          const falloff = w.pellets > 1 ? THREE.MathUtils.clamp(1.3 - h.t / 25, 0.3, 1) : 1;
          const pt = o.clone().addScaledVector(dir, h.t);
          this.fx.burst(pt, h.e.shield > 0 ? 0x80c0ff : 0xffc060, w.pellets > 1 ? 2 : 5, 5, 0.06, 0.3);
          this.hitEnemy(h.e, w.damage * falloff, w.shieldMult);
          if (!w.pierce) end = h.t;
        }
        const to = o.clone().addScaledVector(dir, end);
        if ((!hits.length || w.pierce) && end < range) this.fx.burst(to, 0xffb070, w.pellets > 1 ? 1 : 4, 4, 0.06, 0.3);
        this.fx.tracer(from, to, w.color, w.pierce ? 0.035 : 0.012, w.pierce ? 0.35 : 0.07);
      }
      if (w.kick > 0.1) this.shake(0.12);
    }
    if (w.ammo === 0) this.reload();
  }

  castRay(o, d, max) {
    const lim = rayWorld(o, d, this.obstacles, max);
    const hits = [];
    for (const e of this.enemies) {
      if (e.dead) continue;
      const t = e.raycast(o, d);
      if (t < lim) hits.push({ e, t });
    }
    hits.sort((a, b) => a.t - b.t);
    return hits;
  }

  hitEnemy(e, dmg, mult) {
    e.damage(dmg, mult);
    this.hitT = 0.15;
    $('hitmarker').style.setProperty('--c', e.dead ? '#ff4030' : e.shield > 0 ? '#60b0ff' : '#fff');
    if (!this.hitSfx || this.time - this.hitSfx > 0.05) { sfx('hit'); this.hitSfx = this.time; }
  }

  updateWeapon(dt) {
    const w = this.weapon;
    this.fireCd -= dt;
    if (this.reloadT > 0 && (this.reloadT -= dt) <= 0) {
      const n = Math.min(w.clip - w.ammo, w.reserve);
      w.ammo += n; w.reserve -= n;
    }
    this.queued -= dt;
    if ((this.firing && w.auto) || this.queued > 0) {
      if (this.fireCd <= 0) { this.queued = 0; this.trigger(); }
    }
    if (w.ammo === 0 && w.reserve === 0 && this.fireCd <= 0) this.switchWeapon(0);
  }

  // ------------------------------------------------------------ combat
  killEnemy(e, byPlayer) {
    if (e.dead) return;
    e.dead = true;
    const c = e.center(), d = e.def;
    if (byPlayer) {
      const pts = killScore(this.wave, d.boss);
      this.score += pts; this.kills++;
      this.feed(`+${pts} ${d.name}`);
      sfx('kill');
      if (d.boss) for (let i = 0; i < 4; i++) this.dropPickup(e.pos.clone().add(new THREE.Vector3(rand(-3, 3), 0, rand(-3, 3))), i % 2 ? 'ammo' : 'health');
      else if (Math.random() < (e.type === 'swarm' ? 0.06 : 0.22)) this.dropPickup(e.pos, Math.random() < (this.player.hp < 50 ? 0.65 : 0.4) ? 'health' : 'ammo');
    }
    this.fx.burst(c, 0x8a7a66, d.boss ? 50 : 10, d.boss ? 16 : 7, d.boss ? 0.35 : 0.1, 1.2, false);
    this.fx.burst(c, 0xffa040, 8, 8, 0.08, 0.5);
    if (e.type === 'bomber') {
      this.explode(c, d.blast, 90, 1, d.damage * e.dmgScale);
    } else if (d.boss) {
      this.boss = null;
      this.explode(c, 10, 0, 1, 0);
      for (let i = 1; i < 6; i++) this.timers.push({ t: i * 0.2, fn: () => { this.fx.explosion(c.clone().add(new THREE.Vector3(rand(-3, 3), rand(-1, 2), rand(-3, 3))), 5); sfx('explode'); } });
      this.banner(`${d.name} defeated`, `+${killScore(this.wave, true)} points`);
      this.queue = [];
      for (const o of this.enemies) if (!o.dead) this.killEnemy(o, false);
    } else {
      this.fx.flash(c, 0xff8030, 0.6, 0.2);
    }
  }

  explode(pos, radius, enemyDmg, shieldMult, playerDmg) {
    this.fx.explosion(pos, radius);
    sfx('explode');
    const pd = this.player.eye().distanceTo(pos);
    this.shake(Math.max(0, 0.6 - pd / 40));
    if (enemyDmg > 0) {
      for (const e of this.enemies) {
        if (e.dead) continue;
        const d = Math.max(0, e.center().distanceTo(pos) - e.def.radius);
        if (d < radius) this.hitEnemy(e, enemyDmg * (1 - (d / radius) * 0.6), shieldMult);
      }
    }
    if (playerDmg > 0 && pd < radius + 0.5) this.damagePlayer(playerDmg * (1 - (Math.min(pd, radius) / radius) * 0.5), pos);
  }

  strike(pos, radius, dmg, delay) {
    this.fx.marker(pos, radius, delay);
    this.timers.push({ t: delay, fn: () => this.explode(pos.clone().setY(0.5), radius, 0, 1, dmg) });
  }

  enemyFire(from, dir, speed, dmg, color, size) {
    const mesh = makeBolt(color, size, size * 14);
    mesh.position.copy(from);
    mesh.quaternion.setFromUnitVectors(Z, dir);
    this.scene.add(mesh);
    this.bolts.push({ mesh, vel: dir.clone().multiplyScalar(speed), dmg, life: 4, color });
    if (!this.enemySfx || this.time - this.enemySfx > 0.08) { sfx('enemy'); this.enemySfx = this.time; }
  }

  updateProjectiles(dt) {
    const p = this.player.pos;
    const seg = new THREE.Line3(), cp = new THREE.Vector3(), body = new THREE.Vector3();
    this.bolts = this.bolts.filter((b) => {
      seg.start.copy(b.mesh.position);
      b.mesh.position.addScaledVector(b.vel, dt);
      seg.end.copy(b.mesh.position);
      b.life -= dt;
      const len = seg.distance();
      const dir = b.vel.clone().normalize();
      const wall = rayWorld(seg.start, dir, this.obstacles, len);
      let dead = b.life <= 0;
      if (wall < len) { seg.end.copy(seg.start).addScaledVector(dir, wall); dead = true; this.fx.burst(seg.end, b.color, 3, 3, 0.05, 0.25); }
      body.set(p.x, p.y + 1.1, p.z);
      seg.closestPointToPoint(body, true, cp);
      if (Math.hypot(cp.x - p.x, cp.z - p.z) < 0.55 && cp.y > p.y - 0.1 && cp.y < p.y + 1.95) {
        if (this.player.invuln <= 0) { this.damagePlayer(b.dmg, seg.start.clone().sub(b.vel)); dead = true; }
      }
      if (dead) this.scene.remove(b.mesh);
      return !dead;
    });

    this.rockets = this.rockets.filter((r) => {
      const step = 55 * dt;
      const o = r.mesh.position;
      let t = rayWorld(o, r.dir, this.obstacles, step);
      for (const e of this.enemies) if (!e.dead) t = Math.min(t, e.raycast(o, r.dir));
      r.life -= dt;
      o.addScaledVector(r.dir, t);
      this.fx.flash(o, 0xff8030, 0.25, 0.25);
      if (t < step || r.life <= 0) {
        this.scene.remove(r.mesh);
        this.explode(o.clone().addScaledVector(r.dir, -0.2), r.w.splash, r.w.damage, r.w.shieldMult, 0);
        return false;
      }
      return true;
    });
  }

  dropPickup(pos, kind) {
    const obj = new THREE.Group();
    if (kind === 'health') {
      const a = new THREE.Mesh(crossGeo, glowMaterial(0x40ff80)); a.scale.set(1, 1, 0.3);
      const b = new THREE.Mesh(crossGeo, glowMaterial(0x40ff80)); b.scale.set(0.3, 3.5, 0.3);
      obj.add(a, b);
    } else {
      const a = new THREE.Mesh(pickupGeo, glowMaterial(0xffc030)); a.scale.set(1, 0.7, 0.7);
      const b = new THREE.Mesh(pickupGeo, glowMaterial(0x403010)); b.scale.set(1.05, 0.2, 0.75);
      obj.add(a, b);
    }
    obj.position.set(pos.x, 0.8, pos.z);
    collide(obj.position, 0.5, this.obstacles);
    this.scene.add(obj);
    this.pickups.push({ obj, kind, life: 25 });
  }

  updatePickups(dt) {
    const p = this.player;
    this.pickups = this.pickups.filter((k) => {
      k.life -= dt;
      k.obj.rotation.y += dt * 2.5;
      k.obj.position.y = 0.8 + Math.sin(this.time * 3) * 0.15;
      k.obj.visible = k.life > 4 || Math.floor(k.life * 6) % 2 === 0;
      let gone = k.life <= 0;
      if (!gone && Math.hypot(k.obj.position.x - p.pos.x, k.obj.position.z - p.pos.z) < 1.8) {
        if (k.kind === 'health' && p.hp < p.maxHp) { p.hp = Math.min(p.maxHp, p.hp + 30); this.feed('+30 Health'); gone = true; sfx('pickup'); }
        if (k.kind === 'ammo') { this.giveAmmo(0.3); this.feed('+Ammo'); gone = true; sfx('pickup'); }
      }
      if (gone) this.scene.remove(k.obj);
      return !gone;
    });
  }

  // ------------------------------------------------------------ loop
  update(dt) {
    this.time += dt;
    if (this.state === 'menu') {
      const a = Math.sin(this.time * 0.2) * 0.25;
      this.camera.position.set(-2.5 + Math.sin(a) * 4, 2.2, 8.5);
      this.camera.lookAt(-1.5, 1.8, -4);
      this.fx.update(dt);
      return;
    }
    if (this.state !== 'playing') return;

    this.updatePlayer(dt);
    this.updateCamera(dt);
    this.updateWeapon(dt);
    for (const e of this.enemies) if (!e.dead) e.update(dt);
    this.separate();
    this.updateProjectiles(dt);
    const due = this.timers.filter((t) => (t.t -= dt) <= 0);
    this.timers = this.timers.filter((t) => t.t > 0);
    due.forEach((t) => t.fn());
    this.enemies = this.enemies.filter((e) => { if (e.dead) e.dispose(); return !e.dead; });
    this.updatePickups(dt);
    if (this.state === 'playing') this.updateWaves(dt);
    this.fx.update(dt);
    this.updateViewmodel(dt);
    this.updateHud(dt);
  }

  separate() {
    const es = this.enemies;
    for (let i = 0; i < es.length; i++) for (let j = i + 1; j < es.length; j++) {
      const a = es[i], b = es[j];
      const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, min = a.def.radius + b.def.radius;
      const d = Math.hypot(dx, dz);
      if (d >= min || d < 1e-4) continue;
      const push = (min - d) / d / 2;
      const wa = a.def.boss ? 0 : 1, wb = b.def.boss ? 0 : 1;
      a.pos.x -= dx * push * wa; a.pos.z -= dz * push * wa;
      b.pos.x += dx * push * wb; b.pos.z += dz * push * wb;
    }
  }

  shake(a) { this.shakeAmt = Math.min(1, Math.max(this.shakeAmt, a)); }

  updateCamera(dt) {
    const p = this.player, c = this.camera;
    this.bob = (this.bob || 0) + p.vel.length() * dt * 1.3;
    const moving = Math.min(1, p.vel.length() / 8);
    c.position.set(p.pos.x, p.pos.y + EYE + Math.sin(this.bob * 2) * 0.03 * moving, p.pos.z);
    this.shakeAmt = Math.max(0, this.shakeAmt - dt * 1.8);
    const s = this.shakeAmt * 0.04;
    const side = p.dodgeT > 0 ? (p.dodgeDir.x * Math.cos(p.yaw) - p.dodgeDir.z * Math.sin(p.yaw)) : 0;
    this.roll = THREE.MathUtils.lerp(this.roll || 0, -side * 0.12, 1 - Math.exp(-dt * 12));
    c.rotation.set(p.pitch + rand(-s, s), p.yaw + rand(-s, s), this.roll);
    const fov = this.isScoped() ? this.weapon.zoom : BASE_FOV + (p.dodgeT > 0 ? 12 : 0);
    c.fov = THREE.MathUtils.lerp(c.fov, fov, 1 - Math.exp(-dt * 16));
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
  }

  updateViewmodel(dt) {
    const w = this.weapon, p = this.player;
    this.kick = Math.max(0, this.kick - dt * 7);
    this.swap = Math.max(0, this.swap - dt * 4);
    this.flashT = (this.flashT || 0) - dt;
    const moving = Math.min(1, p.vel.length() / 8);
    const rl = this.reloadT > 0 ? Math.sin((1 - this.reloadT / w.reload) * Math.PI) : 0;
    this.guns.forEach((g, i) => (g.obj.visible = i === this.wi));
    this.vm.visible = !this.isScoped();
    this.vm.position.set(0.2 + Math.sin(this.bob) * 0.01 * moving, -0.22 - Math.abs(Math.cos(this.bob)) * 0.012 * moving - this.swap * 0.3 - rl * 0.08, -0.6 + this.kick * w.kick);
    this.vm.rotation.set(this.kick * w.kick * 1.5 - rl * 0.5 + (p.dodgeT > 0 ? -0.2 : 0), 0.06, rl * 0.6);
    this.muzzleFlash.visible = this.flashT > 0;
    this.muzzleFlash.position.copy(this.guns[this.wi].parts.muzzle.position);
    this.muzzleFlash.scale.set(1, 1, 1.8).multiplyScalar(rand(0.7, 1.3) * (w.kick > 0.1 ? 1.6 : 1));
  }

  render() {
    const r = this.renderer;
    r.clear();
    r.render(this.scene, this.camera);
    if (this.state === 'playing' || this.state === 'paused') { r.clearDepth(); r.render(this.vmScene, this.vmCamera); }
  }

  // ------------------------------------------------------------ HUD
  banner(title, sub = '', cls = '') {
    $('banner-title').textContent = title;
    $('banner-sub').textContent = sub;
    $('banner').className = `show ${cls}`;
    this.bannerT = 3;
  }

  feed(text) {
    const f = $('feed'), d = document.createElement('div');
    d.textContent = text;
    f.prepend(d);
    while (f.children.length > 4) f.lastChild.remove();
    setTimeout(() => d.remove(), 1600);
  }

  updateHud(dt) {
    const p = this.player, w = this.weapon;
    const set = (id, v) => { const el = $(id); if (el.textContent !== String(v)) el.textContent = v; };
    set('wave', this.wave);
    set('score', this.score.toLocaleString());
    const left = this.enemies.length + this.queue.reduce((s, t) => s + (ENEMIES[t].pack || 1), 0);
    set('remaining', this.intermission > 0 ? `Next wave in ${Math.ceil(this.intermission)}…` : `${left} hostiles remaining`);
    set('hp-text', Math.ceil(p.hp));
    $('hp').style.width = `${p.hp}%`;
    $('hp').parentElement.classList.toggle('low', p.hp < 35);
    $('dodge').style.width = `${(1 - p.dodgeCd / DODGE_CD) * 100}%`;
    set('weapon-name', w.name);
    set('clip', w.ammo);
    $('clip').classList.toggle('empty', w.ammo <= w.clip * 0.25);
    set('reserve', `/ ${isFinite(w.reserve) ? w.reserve : '∞'}`);
    set('reload-text', this.reloadT > 0 ? 'RELOADING…' : w.ammo <= w.clip * 0.25 && w.reserve > 0 ? 'PRESS R TO RELOAD' : '');
    [...$('slots').children].forEach((s, i) => s.classList.toggle('active', i === this.wi));
    $('scope').classList.toggle('hidden', !this.isScoped());
    $('crosshair').classList.toggle('hidden', this.isScoped());
    $('crosshair').style.setProperty('--g', `${5 + w.spread * 300 + this.kick * 6}px`);

    this.hitT -= dt; this.hurt = Math.max(0, this.hurt - dt * 1.5); this.hurtDirT = (this.hurtDirT || 0) - dt * 1.5;
    $('hitmarker').style.opacity = this.hitT > 0 ? 1 : 0;
    $('vignette').style.opacity = Math.max(this.hurt, p.hp < 30 ? 0.35 + Math.sin(this.time * 5) * 0.1 : 0);
    $('hurt-dir').style.opacity = Math.max(0, this.hurtDirT);
    if (this.bannerT > 0 && (this.bannerT -= dt) <= 0) $('banner').classList.remove('show');

    const b = this.boss;
    $('boss').classList.toggle('hidden', !b);
    if (b) {
      set('boss-name', b.def.name);
      set('boss-phase', b.enraged ? 'Enraged' : 'Shielded');
      $('boss').classList.toggle('enraged', b.enraged);
      $('boss-shield').style.width = `${(b.shield / b.maxShield) * 100}%`;
      $('boss-hp').style.width = `${(b.hp / b.maxHp) * 100}%`;
    }
    this.drawRadar();
  }

  drawRadar() {
    const g = this.radar, p = this.player, S = 80, k = 1.6;
    g.clearRect(0, 0, 160, 160);
    const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
    const dot = (pos, r, col) => {
      const dx = pos.x - p.pos.x, dz = pos.z - p.pos.z;
      let x = (dx * c - dz * s) * k, y = (dx * s + dz * c) * k;
      const d = Math.hypot(x, y);
      if (d > S - 6) { x *= (S - 6) / d; y *= (S - 6) / d; }
      g.fillStyle = col; g.beginPath(); g.arc(S + x, S + y, r, 0, 7); g.fill();
    };
    g.strokeStyle = 'rgba(120,180,255,0.25)';
    g.beginPath(); g.arc(S, S, 40, 0, 7); g.moveTo(S, S); g.lineTo(S - 45, S - 60); g.moveTo(S, S); g.lineTo(S + 45, S - 60); g.stroke();
    for (const pk of this.pickups) dot(pk.obj.position, 3, pk.kind === 'health' ? '#40ff80' : '#ffc030');
    for (const e of this.enemies) dot(e.pos, e.def.boss ? 7 : 3.5, e.def.boss ? '#ff40ff' : '#ff4030');
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(S, S - 7); g.lineTo(S + 5, S + 5); g.lineTo(S - 5, S + 5); g.fill();
  }
}
