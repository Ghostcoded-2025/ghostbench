import * as THREE from 'three';
import { ENEMIES } from './config.js';
import { instantiate } from './assets.js';
import { collide, rayWorld } from './world.js';
import { makeBolt } from './fx.js';
import { sfx } from './audio.js';

const shieldGeo = new THREE.SphereGeometry(1, 24, 16);
const barGeo = new THREE.PlaneGeometry(1, 1).translate(0.5, 0, 0);
const barBg = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.6, depthTest: false });
const barFg = new THREE.MeshBasicMaterial({ color: 0xff4030, depthTest: false, transparent: true });
const barSh = new THREE.MeshBasicMaterial({ color: 0x40b0ff, depthTest: false, transparent: true });
const UP = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
const rand = (a, b) => a + Math.random() * (b - a);

export class Enemy {
  constructor(game, type, pos) {
    this.game = game;
    this.type = type;
    const d = (this.def = ENEMIES[type]);
    const w = game.wave;
    const scale = d.boss ? 1 + (w / 5 - 1) * 0.6 : 1 + (w - 1) * 0.1;
    this.maxHp = this.hp = d.hp * scale;
    this.maxShield = this.shield = (d.shield || 0) * scale;
    this.dmgScale = 1 + (w - 1) * 0.06;
    this.speedScale = Math.min(1.5, 1 + (w - 1) * 0.03);
    this.fireScale = Math.max(0.6, 1 - (w - 1) * 0.04);
    this.phase = d.boss ? 'shield' : 'normal';

    const { obj, parts, mat } = instantiate(game.models, d.model);
    this.model = obj; this.parts = parts; this.mat = mat;
    obj.scale.setScalar(d.scale);
    this.root = new THREE.Group();
    this.root.add(obj);
    this.pos = this.root.position;
    this.pos.set(pos.x, d.hover ? d.hover + rand(-0.5, 1.5) : 0, pos.z);
    this.baseY = this.pos.y;
    game.scene.add(this.root);

    if (this.shield) {
      this.shieldR = d.height * 0.68;
      this.bubble = new THREE.Mesh(shieldGeo, new THREE.MeshBasicMaterial({
        color: d.boss ? 0x8060ff : 0x40a0ff, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      this.bubble.add(new THREE.LineSegments(new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(1.01, 2)),
        new THREE.LineBasicMaterial({ color: 0x80c0ff, transparent: true, opacity: 0.25 })));
      this.bubble.scale.setScalar(this.shieldR);
      this.bubble.position.y = d.height * 0.5;
      this.root.add(this.bubble);
    }
    if (!d.boss) {
      this.bar = new THREE.Group();
      const bg = new THREE.Mesh(barGeo, barBg); bg.position.x = -0.5; bg.scale.y = 0.12;
      this.barFill = new THREE.Mesh(barGeo, barFg); this.barFill.position.x = -0.5; this.barFill.scale.y = 0.1;
      bg.renderOrder = 10; this.barFill.renderOrder = 11;
      this.bar.add(bg, this.barFill);
      this.bar.position.y = d.hover ? 0.8 : d.height + 0.4;
      this.bar.visible = false;
      this.root.add(this.bar);
    }
    if (type === 'sniper') {
      this.laser = makeBolt(0xff2010, 0.015, 1);
      this.laser.visible = false;
      game.scene.add(this.laser);
    }

    this.t = rand(0, 10);
    this.cooldown = rand(1, 2.5);
    this.special = d.boss ? 4 : rand(0.5, 2);
    this.meleeCd = 0;
    this.strafe = Math.random() < 0.5 ? 1 : -1;
    this.strafeT = rand(1, 3);
    this.flash = 0;
    this.spawn = 0.6;
    this.state = 'move';
    this.stateT = 0;
    this.burstLeft = 0;
    this.burstT = 0;
    this.lunge = 0;
    this.walk = 0;
    this.dir = new THREE.Vector3();
  }

  get enraged() { return this.phase === 'enraged'; }
  center(out = new THREE.Vector3()) {
    out.copy(this.pos);
    if (!this.def.hover) out.y += this.def.height * 0.55;
    return out;
  }

  /** Ray intersection distance, or Infinity. */
  raycast(o, d) {
    const c = this.center();
    if (this.shield > 0) {
      c.y = this.pos.y + this.def.height * 0.5;
      return raySphere(o, d, c, this.shieldR);
    }
    if (this.def.hover) return raySphere(o, d, c, this.def.radius + 0.15);
    const r = this.def.radius + 0.15;
    const ox = o.x - c.x, oz = o.z - c.z, a = d.x * d.x + d.z * d.z;
    if (a < 1e-9) return Infinity;
    const b = ox * d.x + oz * d.z, disc = b * b - a * (ox * ox + oz * oz - r * r);
    if (disc < 0) return Infinity;
    const t = Math.max(0, (-b - Math.sqrt(disc)) / a);
    const y = o.y + d.y * t;
    return y >= 0 && y <= this.def.height + 0.1 ? t : Infinity;
  }

  damage(amount, shieldMult = 1) {
    if (this.dead) return;
    this.flash = 1;
    if (this.shield > 0) {
      this.shield -= amount * shieldMult;
      if (this.shield <= 0) this.breakShield();
    } else {
      this.hp -= amount;
      if (this.hp <= 0) { this.hp = 0; this.game.killEnemy(this, true); }
    }
  }

  breakShield() {
    this.shield = 0;
    this.bubble.visible = false;
    const c = this.center();
    this.game.fx.flash(c, 0x60a0ff, this.shieldR, 0.3);
    this.game.fx.burst(c, 0x80c0ff, 20, 10, 0.12, 0.7);
    sfx('shield');
    if (this.def.boss) {
      this.phase = 'enraged';
      this.cooldown = 1;
      this.special = 1.5;
      this.game.fx.ring(this.pos, 14, 0xff2010, 0.8);
      this.game.shake(0.6);
      for (const k of ['health', 'ammo', 'health']) this.game.dropPickup(this.game.randomSpot(5, 12), k);
      this.game.banner(`${this.def.name} is ENRAGED!`, 'Shields down. Finish it!', 'danger');
      sfx('boss');
    }
  }

  hasLOS() {
    const from = this.center(), to = this.game.player.eye();
    const d = to.sub(from), len = d.length();
    return rayWorld(from, d.normalize(), this.game.obstacles, len) >= len;
  }

  aimDir(from, spread = 0.03, lead = 0) {
    const p = this.game.player;
    const target = p.eye(); target.y -= 0.35;
    if (lead) target.addScaledVector(p.vel, (from.distanceTo(target) / this.def.boltSpeed) * lead);
    const d = target.sub(from).normalize();
    d.x += rand(-spread, spread); d.y += rand(-spread, spread) * 0.5; d.z += rand(-spread, spread);
    return d.normalize();
  }

  muzzle(side = 0, fwd = 0.8) {
    const c = this.center();
    const f = new THREE.Vector3(Math.sin(this.model.rotation.y), 0, Math.cos(this.model.rotation.y));
    c.addScaledVector(f, fwd * this.def.scale);
    c.x += f.z * side * this.def.scale; c.z -= f.x * side * this.def.scale;
    if (!this.def.hover) c.y = this.def.height * 0.62;
    return c;
  }

  fire(from, dir, opts = {}) {
    const d = this.def;
    this.game.enemyFire(from, dir, opts.speed || d.boltSpeed, (opts.damage || d.damage) * this.dmgScale,
      opts.color || 0xff3020, opts.size || 0.06);
  }

  fan(count, arc, opts = {}) {
    const from = this.muzzle(0, 1);
    from.y = Math.min(from.y, 2.2);
    const base = this.aimDir(from, 0);
    for (let i = 0; i < count; i++) {
      const a = count === 1 ? 0 : (i / (count - 1) - 0.5) * arc;
      this.fire(from, base.clone().applyAxisAngle(UP, a), opts);
    }
  }

  move(dx, dz, speed, dt) {
    const len = Math.hypot(dx, dz);
    if (len < 1e-4 || speed <= 0) return;
    dx /= len; dz /= len;
    const step = speed * this.speedScale * dt;
    if (!this.def.hover) {
      // Steer around obstacles ahead.
      const probe = new THREE.Vector3(this.pos.x + dx * 1.5, 0, this.pos.z + dz * 1.5);
      if (collide(probe, this.def.radius, this.game.obstacles)) {
        const a = this.strafe * 1.2, c = Math.cos(a), s = Math.sin(a);
        [dx, dz] = [dx * c - dz * s, dx * s + dz * c];
      }
    }
    this.pos.x += dx * step; this.pos.z += dz * step;
    this.walk += step * 2.2;
    this.moving = true;
  }

  approach(tx, tz, dist, dt, speed = this.def.speed, range = this.def.range) {
    const fwd = dist > range ? 1 : dist < range * 0.6 ? -0.7 : 0;
    const side = fwd === 1 && dist > range * 1.6 ? 0.2 : 0.8;
    this.move(tx * fwd - tz * this.strafe * side, tz * fwd + tx * this.strafe * side, speed * (fwd ? 1 : 0.6), dt);
  }

  tryMelee(dist, reach, dmg, cd = 1) {
    if (dist < reach && this.meleeCd <= 0) {
      this.meleeCd = cd;
      this.lunge = 1;
      this.game.damagePlayer(dmg * this.dmgScale, this.pos);
      return true;
    }
    return false;
  }

  update(dt) {
    const d = this.def, p = this.game.player.pos;
    this.t += dt;
    this.moving = false;
    if (this.spawn > 0) {
      this.spawn -= dt;
      this.model.scale.setScalar(d.scale * Math.max(0.05, 1 - this.spawn / 0.6));
    }
    let tx = p.x - this.pos.x, tz = p.z - this.pos.z;
    const dist = Math.hypot(tx, tz) || 0.01;
    tx /= dist; tz /= dist;
    this.cooldown -= dt; this.meleeCd -= dt; this.special -= dt; this.stateT -= dt;
    if ((this.strafeT -= dt) <= 0) { this.strafeT = rand(1.5, 3.5); if (Math.random() < 0.6) this.strafe *= -1; }

    this[BEHAVIORS[this.type]](dt, tx, tz, dist);

    if (this.burstLeft > 0 && (this.burstT -= dt) <= 0) {
      this.burstLeft--;
      this.burstT = this.burstGap || 0.15;
      this.burstShot();
    }
    if (this.dead) return;

    if (this.state !== 'dash') {
      const target = Math.atan2(tx, tz);
      let diff = target - this.model.rotation.y;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      this.model.rotation.y += diff * Math.min(1, dt * 8);
    }
    collide(this.pos, d.radius, d.hover ? [] : this.game.obstacles);
    this.animate(dt);
  }

  startBurst(n, gap = 0.15) { this.burstLeft = n; this.burstT = 0; this.burstGap = gap; this.cooldown = this.def.fire * this.fireScale * rand(0.8, 1.2); }
  canFire(dist, max = 40) { return this.cooldown <= 0 && dist < max && this.spawn <= 0 && this.hasLOS(); }

  burstShot() {
    if (this.type === 'droideka') {
      for (const s of [-1, 1]) { const m = this.muzzle(s * 0.58, 0.9); m.y = 1.15; this.fire(m, this.aimDir(m, 0.025)); }
    } else if (this.type === 'commander') {
      const m = this.muzzle(this.burstLeft % 2 ? 0.8 : -0.8, 1);
      this.fire(m, this.aimDir(m, 0.04, 0.5), { size: 0.12, color: this.enraged ? 0xff8020 : 0xff3020 });
    } else {
      const m = this.muzzle(this.burstLeft % 2 ? 0.6 : -0.6);
      this.fire(m, this.aimDir(m, 0.04));
    }
  }

  // ---- behaviours
  bBattle(dt, tx, tz, dist) {
    this.approach(tx, tz, dist, dt);
    if (this.canFire(dist)) {
      const m = this.muzzle(-0.24);
      this.fire(m, this.aimDir(m, 0.06));
      this.cooldown = this.def.fire * this.fireScale * rand(0.7, 1.3);
    }
  }

  bSuper(dt, tx, tz, dist) {
    if (dist > this.def.range * 0.7) this.move(tx, tz, this.def.speed, dt);
    if (this.canFire(dist)) this.startBurst(this.def.burst, 0.18);
  }

  bSwarm(dt, tx, tz, dist) {
    const wob = Math.sin(this.t * 2.3);
    const fwd = dist > this.def.range ? 1 : -0.2;
    this.move(tx * fwd - tz * (this.strafe + wob), tz * fwd + tx * (this.strafe + wob), this.def.speed, dt);
    this.pos.y = this.baseY + Math.sin(this.t * 3) * 0.6;
    if (this.canFire(dist, 30)) {
      const m = this.center();
      this.fire(m, this.aimDir(m, 0.06), { size: 0.045 });
      this.cooldown = this.def.fire * this.fireScale * rand(0.7, 1.4);
    }
  }

  bDroideka(dt, tx, tz, dist) {
    // Rush in fast, then deploy and hold position.
    if (!this.deployed) {
      this.move(tx, tz, 10, dt);
      if (dist < this.def.range + 4 && this.hasLOS()) { this.deployed = true; this.cooldown = 0.6; }
      return;
    }
    if (dist > 28 || (this.cooldown < -2 && !this.hasLOS())) { this.deployed = false; return; }
    if (this.canFire(dist)) this.startBurst(this.def.burst, 0.2);
  }

  /** Shared windup -> dash -> recover pattern. Returns true while busy. */
  dashCycle(dt, tx, tz, dist, { trigger, windup, speed, time, dmg, reach }) {
    if (this.state === 'windup') {
      this.dir.set(tx, 0, tz);
      if (this.stateT <= 0) { this.state = 'dash'; this.stateT = time; this.dashHit = false; }
      return true;
    }
    if (this.state === 'dash') {
      this.pos.addScaledVector(this.dir, speed * dt);
      this.walk += speed * dt * 2; this.moving = true;
      if (!this.dashHit && dist < reach) { this.dashHit = true; this.lunge = 1; this.game.damagePlayer(dmg * this.dmgScale, this.pos); }
      if (this.stateT <= 0 || collide(this.pos, this.def.radius, this.game.obstacles)) { this.state = 'recover'; this.stateT = 0.7; }
      return true;
    }
    if (this.state === 'recover') { if (this.stateT <= 0) this.state = 'move'; return true; }
    if (dist < trigger && this.special <= 0 && this.spawn <= 0 && this.hasLOS()) {
      this.state = 'windup'; this.stateT = windup; this.special = this.enraged ? 3 : 4.5;
      return true;
    }
    return false;
  }

  bCharger(dt, tx, tz, dist) {
    if (this.dashCycle(dt, tx, tz, dist, { trigger: 14, windup: 0.7, speed: 20, time: 0.8, dmg: this.def.melee, reach: 1.6 })) return;
    if (dist > this.def.range) this.move(tx - tz * this.strafe * 0.4, tz + tx * this.strafe * 0.4, this.def.speed, dt);
    this.tryMelee(dist, 2.2, 8);
    if (dist > 10 && this.canFire(dist, 30)) {
      const m = this.muzzle(-0.3);
      this.fire(m, this.aimDir(m, 0.05), { color: 0xff8020 });
      this.cooldown = this.def.fire * this.fireScale;
    }
  }

  bBomber(dt, tx, tz, dist) {
    if ((this.zigT = (this.zigT || 0) - dt) <= 0) { this.zigT = 0.4; this.zig = rand(-0.9, 0.9); }
    const z = dist > 6 ? this.zig : 0;
    this.move(tx - tz * z, tz + tx * z, this.def.speed, dt);
    if (dist < 2.2) this.game.killEnemy(this, false);
  }

  bCrab(dt, tx, tz, dist) {
    if (dist > this.def.range) this.move(tx, tz, this.def.speed, dt);
    this.tryMelee(dist, 2.8, this.def.melee, 1.0);
  }

  bSniper(dt, tx, tz, dist) {
    const m = this.muzzle(-0.24, 1.3);
    if (this.state === 'aim') {
      // Track the player, then lock the aim just before firing.
      if (this.stateT > 0.4) this.dir.copy(this.aimDir(m, 0));
      const len = rayWorld(m, this.dir, this.game.obstacles, 100);
      this.laser.visible = true;
      this.laser.position.copy(m).addScaledVector(this.dir, len / 2);
      this.laser.quaternion.setFromUnitVectors(Z, this.dir);
      const w = this.stateT > 0.4 ? 0.012 : 0.035;
      this.laser.scale.set(w, w, len);
      if (this.stateT <= 0) {
        this.fire(m, this.dir.clone(), { size: 0.08, color: 0xff2060 });
        this.laser.visible = false;
        this.state = 'move';
        this.cooldown = this.def.fire * this.fireScale;
      }
      return;
    }
    const los = this.hasLOS();
    if (!los) this.move(tx, tz, this.def.speed * 1.5, dt);
    else this.approach(tx, tz, dist, dt);
    if (this.canFire(dist, 80)) { this.state = 'aim'; this.stateT = 1.4; this.dir.copy(this.aimDir(m, 0)); }
  }

  bGrievous(dt, tx, tz, dist) {
    const rage = this.enraged;
    if (this.dashCycle(dt, tx, tz, dist, { trigger: 30, windup: rage ? 0.5 : 0.9, speed: rage ? 32 : 24, time: 0.9, dmg: this.def.melee, reach: 3.2 })) return;
    const speed = this.def.speed * (rage ? 1.3 : 1);
    if (rage) { if (dist > 4.5) this.move(tx, tz, speed, dt); }
    else this.approach(tx, tz, dist, dt, speed, 12);
    this.tryMelee(dist, 5.2, this.def.melee, rage ? 1.6 : 2);
    if (this.canFire(dist, 60)) {
      // Deflected saber bolts: a single aimed shot while shielded, a wide fan when enraged.
      if (rage) this.fan(7, 1.0, { color: 0x40ff60, size: 0.12, speed: 30 });
      else this.fan(3, 0.25, { color: 0x40a0ff, size: 0.12 });
      this.cooldown = this.def.fire * (rage ? 0.8 : 1);
    }
    if (rage && (this.novaT = (this.novaT ?? 4) - dt) <= 0) {
      this.novaT = 6;
      this.fan(20, Math.PI * 1.9, { color: 0xff3020, size: 0.12, speed: 18 });
      this.game.fx.ring(this.pos, 10, 0x40ff60, 0.6);
    }
  }

  bCommander(dt, tx, tz, dist) {
    const rage = this.enraged;
    this.approach(tx, tz, dist, dt, this.def.speed * (rage ? 1.6 : 1));
    if (this.canFire(dist, 70)) {
      if (rage) { this.fan(7, 0.9, { color: 0xff8020, size: 0.13 }); this.startBurst(3, 0.12); this.cooldown *= 0.85; }
      else this.startBurst(this.def.burst, 0.14);
    } else if (this.cooldown < -3) this.move(tx, tz, this.def.speed * 1.5, dt);
    if (this.special <= 0) {
      this.special = rage ? 3.5 : 6;
      const n = rage ? 5 : 3, p = this.game.player.pos;
      for (let i = 0; i < n; i++) {
        const a = (i / (n - 1 || 1)) * Math.PI * 2;
        const r = i === 0 ? 0 : 5;
        this.game.strike(new THREE.Vector3(p.x + Math.cos(a) * r, 0, p.z + Math.sin(a) * r), 3.5, 14 * this.dmgScale, 1.5 + i * 0.12);
      }
    }
    if ((this.summonT = (this.summonT ?? 8) - dt) <= 0) {
      this.summonT = rage ? 12 : 16;
      if (this.game.enemies.length < 6) {
        for (const t of rage ? ['super', 'swarm'] : ['battle', 'battle']) this.game.spawnEnemy(t, this.pos);
        this.game.feed('Commander called reinforcements');
      }
    }
  }

  animate(dt) {
    const P = this.parts, sw = this.moving ? Math.sin(this.walk) * 0.6 : 0;
    this.lunge = Math.max(0, this.lunge - dt * 4);
    const L = this.lunge;
    if (this.type === 'crab') {
      P.leg_l.rotation.z = sw * 0.15; P.leg_r.rotation.z = sw * 0.15;
      P.leg_l.position.y = 0.7 + Math.max(0, sw) * 0.2; P.leg_r.position.y = 0.7 + Math.max(0, -sw) * 0.2;
      P.arm_l.rotation.x = P.arm_r.rotation.x = -0.3 * Math.sin(this.t * 6) * 0.5 - L * 0.6;
      P.arm_l.rotation.y = -L * 0.5; P.arm_r.rotation.y = L * 0.5;
    } else if (this.type === 'swarm') {
      P.arm_l.rotation.z = Math.sin(this.t * 30) * 0.5; P.arm_r.rotation.z = -P.arm_l.rotation.z;
      this.model.rotation.z = -this.strafe * 0.3;
    } else {
      if (P.leg_l) { P.leg_l.rotation.x = sw; P.leg_r.rotation.x = -sw; }
      if (this.type === 'grievous') {
        const sp = this.enraged ? 14 : 5, amp = this.enraged || this.state === 'dash' ? 1.2 : 0.4;
        ['arm_l0', 'arm_l1', 'arm_r0', 'arm_r1'].forEach((k, i) => {
          P[k].rotation.x = this.state === 'dash' ? this.t * 25 + i * 1.6 : Math.sin(this.t * sp + i * 1.6) * amp + L;
          P[k].rotation.y = Math.cos(this.t * sp * 0.7 + i) * 0.4;
        });
        P.cape.rotation.x = 0.1 + (this.moving ? 0.3 : 0) + Math.sin(this.t * 4) * 0.05;
      } else if (this.type === 'droideka') {
        P.arm_l.rotation.x = P.arm_r.rotation.x = this.burstLeft ? rand(-0.1, 0.1) : 0;
      } else {
        if (P.arm_l) P.arm_l.rotation.x = (this.type === 'battle' || this.type === 'charger' ? -sw * 0.6 : 0) - L * 0.8;
        if (P.arm_r) P.arm_r.rotation.x = this.burstLeft ? rand(-0.08, 0.08) : Math.sin(this.t * 2) * 0.04;
      }
    }
    P.body.position.y = (this.bodyY ??= P.body.position.y) + Math.abs(sw) * 0.06;
    this.model.rotation.x = this.state === 'dash' ? 0.35 : this.state === 'windup' ? -0.2 : L * 0.2;

    this.flash = Math.max(0, this.flash - dt * 8);
    let r = this.flash * 0.5, g = r, b = r;
    if (this.state === 'windup') { r += 0.8 * (0.5 + 0.5 * Math.sin(this.t * 40)); g += 0.15; }
    if (this.type === 'bomber') r += (0.5 + 0.5 * Math.sin(this.t * 14)) * 0.6;
    if (this.enraged) r += 0.12 + 0.1 * Math.sin(this.t * 8);
    this.mat.emissive.setRGB(r, g, b);

    if (this.bubble?.visible) {
      this.bubble.material.opacity = 0.16 + this.flash * 0.3 + Math.sin(this.t * 4) * 0.03;
      this.bubble.rotation.y += dt * 0.5;
    }
    if (this.bar) {
      this.bar.visible = this.hp < this.maxHp || this.shield < this.maxShield;
      if (this.bar.visible) {
        this.bar.quaternion.copy(this.game.camera.quaternion);
        this.barFill.material = this.shield > 0 ? barSh : barFg;
        this.barFill.scale.x = Math.max(0.001, this.shield > 0 ? this.shield / this.maxShield : this.hp / this.maxHp);
      }
    }
  }

  dispose() {
    this.game.scene.remove(this.root);
    if (this.laser) this.game.scene.remove(this.laser);
    this.mat.dispose();
    this.bubble?.traverse((o) => o.material?.dispose());
  }
}

const BEHAVIORS = {
  battle: 'bBattle', super: 'bSuper', swarm: 'bSwarm', droideka: 'bDroideka', charger: 'bCharger',
  bomber: 'bBomber', crab: 'bCrab', sniper: 'bSniper', grievous: 'bGrievous', commander: 'bCommander',
};

function raySphere(o, d, c, r) {
  const ox = o.x - c.x, oy = o.y - c.y, oz = o.z - c.z;
  const b = ox * d.x + oy * d.y + oz * d.z, disc = b * b - (ox * ox + oy * oy + oz * oz - r * r);
  if (disc < 0) return Infinity;
  const t = -b - Math.sqrt(disc);
  return t + 2 * Math.sqrt(disc) < 0 ? Infinity : Math.max(0, t);
}
