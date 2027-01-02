import * as THREE from 'three';
import { ENEMIES } from './config.js';
import { model, solidMat } from './assets.js';
import { collide, rayWorld } from './world.js';
import { makeBolt, sfx } from './fx.js';

const shieldGeo = new THREE.IcosahedronGeometry(1, 3);
const shieldMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  uniforms: { time: { value: 0 } },
  vertexShader: `varying vec3 vN; varying vec3 vV; varying vec3 vP;
    void main(){ vP = position; vec4 mv = modelViewMatrix*vec4(position,1.); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix*mv; }`,
  fragmentShader: `uniform float time; varying vec3 vN; varying vec3 vV; varying vec3 vP;
    void main(){ float f = pow(1.-abs(dot(normalize(vN), normalize(vV))), 2.2);
    float band = smoothstep(.85, 1., sin(vP.y*18.-time*4.))*.25;
    gl_FragColor = vec4(vec3(.25,.6,1.)*(f*1.3+band+.06), 1.); }`,
});
const flashMat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x775533 });
const rageMat = new THREE.MeshLambertMaterial({ vertexColors: true, color: 0xff8070, emissive: 0xaa1400 });
const barGeo = new THREE.PlaneGeometry(1, 0.1).translate(0.5, 0, 0);
const barBg = new THREE.MeshBasicMaterial({ color: 0x111111 });
const barFg = new THREE.MeshBasicMaterial({ color: 0xff4030 });
const tmp = new THREE.Vector3();

const blobGeo = new THREE.CircleGeometry(1, 16).rotateX(-Math.PI / 2);
const blobMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false });
let blobs = false;
export const setBlobShadows = (on) => { blobs = on; };
export const tickShields = (t) => { shieldMat.uniforms.time.value = t; };

export class Enemy {
  constructor(game, type, x, z) {
    const d = (this.def = ENEMIES[type]);
    this.game = game;
    this.type = type;
    this.boss = !!d.boss;
    const scale = this.boss ? 1 + (game.wave / 5 - 1) * 0.6 : 1 + Math.min(game.wave - 1, 20) * 0.06;
    this.dmgScale = 1 + Math.min(game.wave - 1, 15) * 0.04;
    this.hp = this.maxHp = d.hp * scale;
    this.shield = this.maxShield = (d.shield || 0) * scale;
    this.enraged = false;
    this.pos = new THREE.Vector3(x, d.fly || 0, z);
    this.r = d.r;
    this.cool = 3 + Math.random() * 4;
    this.meleeCool = 0;
    this.t = Math.random() * 10;
    this.strafe = Math.random() < 0.5 ? -1 : 1;
    this.strafeT = 2 + Math.random() * 3;
    this.mode = 'move';
    this.modeT = 0;
    this.dir = new THREE.Vector3();
    this.burst = 0;
    this.burstT = 0;
    this.flashT = 0;
    this.special = this.boss ? 6 : 1.5;
    this.alive = true;

    this.obj = new THREE.Group();
    this.obj.position.copy(this.pos);
    game.scene.add(this.obj);
    if (blobs && !d.fly) {
      const b = new THREE.Mesh(blobGeo, blobMat);
      b.scale.setScalar(d.r * 1.1); b.position.y = 0.03;
      this.obj.add(b);
    }
    if (this.maxShield) {
      this.bubble = new THREE.Mesh(shieldGeo, shieldMat);
      const s = this.boss ? 3.1 : 1.45;
      this.bubble.scale.set(s, s * 0.95, s);
      this.bubble.position.y = d.h * 0.5;
      this.obj.add(this.bubble);
    }
    if (!this.boss) {
      this.bar = new THREE.Group();
      this.bar.position.y = (d.fly ? 0.6 : d.h + 0.35);
      const bg = new THREE.Mesh(barGeo, barBg);
      this.barFill = new THREE.Mesh(barGeo, barFg);
      bg.position.x = this.barFill.position.x = -0.5;
      this.barFill.position.z = 0.01;
      this.bar.add(bg, this.barFill);
      this.bar.visible = false;
      game.scene.add(this.bar);
    }
    this.attachModel();
  }

  get shielded() { return this.shield > 0; }

  attachModel() {
    if (this.mesh) return;
    this.mesh = model(this.type);
    if (!this.mesh) return;
    this.obj.add(this.mesh);
    this.legL = this.mesh.getObjectByName('leg_l');
    this.legR = this.mesh.getObjectByName('leg_r');
    this.arms = this.mesh.getObjectByName('arms');
    this.solids = [];
    this.mesh.traverse((o) => { if (o.isMesh && !o.userData.glow) this.solids.push(o); });
  }

  center(out = new THREE.Vector3()) {
    return out.set(this.pos.x, this.pos.y + (this.def.fly ? 0 : this.def.h * 0.55), this.pos.z);
  }

  /** Ray vs vertical cylinder (or sphere for flyers / shields). */
  rayHit(o, d) {
    const c = this.center(tmp);
    const fx = o.x - c.x, fz = o.z - c.z;
    if (this.def.fly || this.shielded) {
      const r = this.shielded ? this.bubble.scale.x * 0.9 : this.r;
      const fy = o.y - c.y;
      const b = fx * d.x + fy * d.y + fz * d.z;
      const disc = b * b - (fx * fx + fy * fy + fz * fz - r * r);
      if (disc < 0) return -1;
      const t = -b - Math.sqrt(disc);
      return t > 0 ? t : (-b > 0 ? 0 : -1);
    }
    const a = d.x * d.x + d.z * d.z;
    if (a < 1e-9) return -1;
    const b = fx * d.x + fz * d.z;
    const disc = b * b - a * (fx * fx + fz * fz - this.r * this.r);
    if (disc < 0) return -1;
    const s = Math.sqrt(disc);
    let t0 = (-b - s) / a, t1 = (-b + s) / a;
    if (Math.abs(d.y) > 1e-9) {
      let u = (this.pos.y - o.y) / d.y, v = (this.pos.y + this.def.h - o.y) / d.y;
      if (u > v) [u, v] = [v, u];
      t0 = Math.max(t0, u); t1 = Math.min(t1, v);
    } else if (o.y > this.pos.y + this.def.h) return -1;
    return t0 <= t1 && t1 > 0 ? Math.max(0, t0) : -1;
  }

  damage(amount, shieldMult = 1) {
    if (!this.alive) return;
    if (!this.boss || this.flashT < -0.3) this.flashT = 0.06;
    if (this.shield > 0) {
      this.shield -= amount * shieldMult;
      if (this.shield <= 0) {
        this.shield = 0;
        this.bubble.visible = false;
        this.game.fx.sparks(this.center(), 0x66bbff, 30, 10, 1.5);
        sfx('shield');
        if (this.boss) this.enrage();
      }
      return;
    }
    this.hp -= amount;
    if (this.bar) this.bar.visible = true;
    if (this.hp <= 0) this.game.killEnemy(this);
  }

  enrage() {
    this.enraged = true;
    this.cool = 1.5;
    this.special = 1.5;
    this.mode = 'move';
    this.game.fx.ring(this.pos, 0xff3010, 14, 0.8);
    this.game.fx.explosion(this.center(), 4, 0xff3010);
    this.game.banner('ENRAGED!', `${this.def.name} lost its shield`, true);
    this.game.shake = 0.6;
    for (const s of [-1, 1]) this.game.drop(this.pos.x + s * 4, this.pos.z, s < 0 ? 'health' : 'ammo');
    this.game.sync();
  }

  dispose() {
    this.alive = false;
    this.game.scene.remove(this.obj);
    if (this.bar) this.game.scene.remove(this.bar);
    if (this.laser) this.game.scene.remove(this.laser);
  }

  // ------------------------------------------------------------ AI

  move(dx, dz, speed, dt) {
    const len = Math.hypot(dx, dz) || 1;
    this.pos.x += (dx / len) * speed * dt;
    this.pos.z += (dz / len) * speed * dt;
    this.moving = speed > 0;
    if (collide(this.pos, Math.min(this.r, 1.5))) {
      // slide around cover
      this.pos.x += (-dz / len) * this.strafe * speed * dt * 0.9;
      this.pos.z += (dx / len) * this.strafe * speed * dt * 0.9;
      collide(this.pos, Math.min(this.r, 1.5));
      return true;
    }
    return false;
  }

  canSee() {
    const from = this.center();
    const to = this.game.eye().sub(from);
    const dist = to.length();
    return rayWorld(from, to.normalize(), dist) >= dist - 0.01;
  }

  muzzle(side = 0) {
    const yaw = this.obj.rotation.y;
    const f = this.r + 0.3;
    const y = this.pos.y + (this.def.fly ? -0.2 : this.def.h * (this.type === 'sniper' ? 0.75 : 0.65));
    return new THREE.Vector3(this.pos.x + Math.sin(yaw) * f + Math.cos(yaw) * side, y, this.pos.z + Math.cos(yaw) * f - Math.sin(yaw) * side);
  }

  shoot(side = 0, angle = 0, spread = 0.03, opts = {}) {
    const from = this.muzzle(side);
    const target = this.game.eye();
    target.y -= 0.35;
    const dir = target.sub(from).normalize();
    dir.x += (Math.random() - 0.5) * spread * 2;
    dir.y += (Math.random() - 0.5) * spread;
    dir.applyAxisAngle(THREE.Object3D.DEFAULT_UP, angle).normalize();
    this.game.enemyBolt(from, dir, opts.speed || this.def.bolt, (opts.dmg || this.def.dmg) * this.dmgScale, opts.color || 0xff3020, opts.size || 1, opts.volley);
  }

  fan(n, arc, opts) {
    const volley = { hit: false }; // at most one bolt per volley can connect
    for (let i = 0; i < n; i++) this.shoot(0, (i / (n - 1) - 0.5) * arc, 0, { ...opts, volley });
  }

  melee(dist, reach) {
    if (dist < reach && this.meleeCool <= 0) {
      this.meleeCool = 2;
      this.lunge = 0.3;
      this.game.hurt(this.def.melee * this.dmgScale);
      return true;
    }
    return false;
  }

  update(dt) {
    const p = this.game.player.pos;
    const dx = p.x - this.pos.x, dz = p.z - this.pos.z;
    const dist = Math.hypot(dx, dz) || 0.001;
    const nx = dx / dist, nz = dz / dist;
    this.t += dt;
    this.cool -= dt;
    this.meleeCool -= dt;
    this.moving = false;
    if ((this.strafeT -= dt) < 0) { this.strafe *= -1; this.strafeT = 1.5 + Math.random() * 3; }
    if (this.mode !== 'dash') this.obj.rotation.y = Math.atan2(nx, nz);

    const ai = AI[this.type] || AI.ranged;
    ai(this, dt, dist, nx, nz);
    if (!this.alive) return;

    if (this.burst > 0 && (this.burstT -= dt) <= 0) {
      this.burst--;
      this.burstT = 0.14;
      this.shoot(this.burst % 2 ? 0.5 : -0.5, 0, 0.075);
    }
    this.animate(dt);
  }

  animate(dt) {
    this.obj.position.copy(this.pos);
    if (this.bar?.visible) {
      this.bar.position.x = this.pos.x; this.bar.position.z = this.pos.z;
      this.bar.position.y = this.pos.y + (this.def.fly ? 0.6 : this.def.h + 0.35);
      this.bar.quaternion.copy(this.game.camera.quaternion);
      this.barFill.scale.x = Math.max(0.001, this.hp / this.maxHp);
    }
    if (!this.mesh) return;
    const sw = this.moving ? Math.sin(this.t * (this.mode === 'dash' ? 20 : 9)) * 0.6 : 0;
    if (this.legL) {
      if (this.type === 'crab') { this.legL.rotation.y = sw * 0.4; this.legR.rotation.y = sw * 0.4; }
      else { this.legL.rotation.x = sw; this.legR.rotation.x = -sw; }
      this.mesh.position.y = Math.abs(sw) * 0.08;
    }
    this.lunge = Math.max(0, (this.lunge || 0) - dt);
    this.mesh.position.z = this.lunge;
    if (this.type === 'droideka') this.mesh.rotation.z = this.moving ? Math.sin(this.t * 8) * 0.06 : 0;
    if (this.type === 'swarm') this.mesh.rotation.z = Math.sin(this.t * 3) * 0.3;
    if (this.type === 'bomber') this.mesh.scale.setScalar(1 + Math.sin(this.t * 14) * 0.05);
    if (this.arms) {
      if (this.type === 'grievous') {
        if (this.enraged) this.arms.rotation.z = Math.sin(this.t * 11) * 0.7;
        else this.arms.rotation.z = Math.sin(this.t * 3) * 0.35;
      } else this.arms.rotation.x = Math.sin(this.t * (this.enraged ? 12 : 3)) * 0.08;
    }
    this.flashT -= dt;
    const mat = this.flashT > 0 ? flashMat : this.enraged || this.mode === 'windup' ? rageMat : solidMat;
    if (mat !== this.mat) { this.mat = mat; for (const s of this.solids) s.material = mat; }
  }
}

function keepRange(e, dt, dist, nx, nz, speed = e.def.speed) {
  const want = e.def.range;
  if ((e.losT = (e.losT || 0) - dt) <= 0) { e.losT = 0.5; e.los = e.canSee(); }
  // Close in whenever cover blocks the line of fire.
  const fwd = dist > want || (!e.los && dist > 3) ? 1 : dist < want * 0.6 ? -0.7 : 0;
  const side = fwd === 1 ? 0.35 : 1;
  e.move(nx * fwd - nz * e.strafe * side, nz * fwd + nx * e.strafe * side, speed * (fwd ? 1 : 0.6), dt);
}

function ready(e, dist, maxDist = 45) {
  if (e.cool > 0) return false;
  if (dist > maxDist || !e.canSee()) { e.cool = 0.4; return false; }
  // Global fire budget keeps large waves fair.
  if (!e.boss) {
    if (e.game.fireBudget < 1) { e.cool = 0.3 + Math.random() * 0.5; return false; }
    e.game.fireBudget -= e.type === 'droideka' || e.def.burst ? 2 : 1;
  }
  e.cool = e.def.rate * (0.8 + Math.random() * 0.5) * (e.enraged ? 0.65 : 1);
  sfx('enemy');
  return true;
}

function charge(e, dt, dist, nx, nz, { trigger, windup, speed, time, rest }) {
  e.modeT -= dt;
  if (e.mode === 'windup') {
    if (e.modeT <= 0) { e.mode = 'dash'; e.modeT = time; e.dir.set(nx, 0, nz); e.hitDash = false; }
    return true;
  }
  if (e.mode === 'dash') {
    const blocked = e.move(e.dir.x, e.dir.z, speed, dt);
    if (!e.hitDash && dist < e.r + (e.boss ? 2.2 : 1.4)) {
      e.hitDash = true; e.meleeCool = 0; e.melee(dist, 99);
    }
    if (e.modeT <= 0 || e.hitDash || (blocked && e.modeT < time - 0.2)) { e.mode = 'move'; e.special = rest; e.meleeCool = 1; }
    return true;
  }
  e.special -= dt;
  if (e.special <= 0 && dist < trigger && dist > 4 && e.canSee()) {
    e.mode = 'windup'; e.modeT = windup;
    e.game.fx.ring(e.pos, 0xff6020, e.r * 4, windup);
    return true;
  }
  return false;
}

const AI = {
  ranged(e, dt, dist, nx, nz) {
    keepRange(e, dt, dist, nx, nz);
    if (ready(e, dist)) {
      if (e.def.burst) { e.burst = e.def.burst; e.burstT = 0; } else e.shoot(0.15, 0, 0.075);
    }
  },
  droideka(e, dt, dist, nx, nz) {
    if (dist > e.def.range) e.move(nx, nz, e.def.speed * (dist > 25 ? 2.5 : 1), dt);
    else if (!e.canSee() && dist > 4) e.move(nx, nz, e.def.speed, dt);
    if (ready(e, dist)) {
      e.shoot(-0.52, -0.06, 0.03); e.shoot(0.52, 0.06, 0.03);
      e.burst = 2; e.burstT = 0.25;
    }
  },
  swarm(e, dt, dist, nx, nz) {
    keepRange(e, dt, dist, nx, nz);
    e.pos.y = e.def.fly + Math.sin(e.t * 2.2) * 0.8;
    if (ready(e, dist, 30)) e.shoot(0, 0, 0.06, { size: 0.7, color: 0xff8030 });
  },
  crab(e, dt, dist, nx, nz) {
    if (e.meleeCool > 1) e.move(-nx, -nz, e.def.speed * 0.6, dt); // back off after a pinch
    else if (dist > e.r + 1.4) e.move(nx - nz * Math.sin(e.t * 1.5) * 0.4, nz + nx * Math.sin(e.t * 1.5) * 0.4, e.def.speed, dt);
    e.melee(dist, e.r + 1.8);
  },
  charging_droid(e, dt, dist, nx, nz) {
    if (charge(e, dt, dist, nx, nz, { trigger: 18, windup: 0.9, speed: 19, time: 1.1, rest: 3.5 })) return;
    if (e.special > 2) return; // recover after a charge
    if (dist > 1.8) e.move(nx, nz, e.def.speed, dt);
    e.melee(dist, 2.2);
  },
  bomber(e, dt, dist, nx, nz) {
    if ((e.jinkT = (e.jinkT || 0) - dt) <= 0) { e.jinkT = 0.35; e.jink = (Math.random() - 0.5) * 1.6; }
    const j = dist > 6 ? e.jink : 0;
    e.move(nx - nz * j, nz + nx * j, e.def.speed, dt);
    if (dist < 2.4) e.game.detonate(e);
  },
  sniper(e, dt, dist, nx, nz) {
    if (e.mode === 'aim') {
      e.modeT -= dt;
      const from = e.muzzle(0.22);
      if (e.modeT > 0.35) { e.aimAt = e.game.eye(); e.aimAt.y -= 0.5; }
      const full = from.distanceTo(e.aimAt), len = Math.max(0.1, full - 4);
      e.laser.position.lerpVectors(from, e.aimAt, len / 2 / full);
      e.laser.lookAt(e.aimAt);
      const w = e.modeT > 0.35 ? 0.015 : 0.03;
      e.laser.scale.set(w, w, len);
      if (e.modeT <= 0) {
        e.laser.visible = false;
        e.mode = 'move';
        e.cool = e.def.rate;
        e.game.enemyBolt(from, e.aimAt.clone().sub(from).normalize(), e.def.bolt, e.def.dmg * e.dmgScale, 0xff40a0, 1.4);
        sfx('enemy');
      }
      return;
    }
    keepRange(e, dt, dist, nx, nz);
    if (ready(e, dist, 70)) {
      e.mode = 'aim'; e.modeT = 1.4;
      e.aimAt = e.game.eye();
      if (!e.laser) { e.laser = makeBolt(0xff2040); e.game.scene.add(e.laser); }
      e.laser.visible = true;
    }
  },
  grievous(e, dt, dist, nx, nz) {
    const rage = e.enraged;
    if (charge(e, dt, dist, nx, nz, { trigger: 40, windup: rage ? 0.6 : 1.0, speed: rage ? 26 : 18, time: 1.2, rest: rage ? 3.5 : 7 })) {
      if (rage && e.mode === 'move') e.fan(7, 1.6, { color: 0x40ff70, dmg: 4 });
      return;
    }
    const speed = e.def.speed * (rage ? 1.2 : 0.8);
    if (dist > (rage ? 3.2 : 9)) e.move(nx, nz, speed, dt);
    else if (!rage) e.move(-nz * e.strafe, nx * e.strafe, speed * 0.7, dt);
    if (e.melee(dist, 3.8)) e.meleeCool = 2.4;
    if (ready(e, dist, 70)) {
      if (rage && dist > 6) e.fan(5, 1.0, { color: 0x40ff70, size: 1.5 });
      else { e.shoot(-1.5, 0, 0.04, { color: 0x40a0ff, size: 1.5 }); e.shoot(1.5, 0, 0.04, { color: 0x40ff70, size: 1.5 }); }
    }
  },
  commander(e, dt, dist, nx, nz) {
    const rage = e.enraged;
    const opts = { color: rage ? 0xff3020 : 0xc060ff, size: 1.6 };
    keepRange(e, dt, dist, nx, nz, e.def.speed * (rage ? 1.7 : 1));
    if (ready(e, dist, 80)) {
      if (rage) e.fan(7, 1.4, opts);
      else e.fan(3, 0.3, opts);
    }
    if (rage && (e.burstT -= dt) <= 0 && dist < 60) {
      e.burstT = 0.4;
      e.spiral = (e.spiral || 0) + 0.5;
      e.shoot(0, Math.sin(e.spiral) * 0.9, 0, { ...opts, dmg: 3 });
    }
    if ((e.special -= dt) <= 0) {
      e.special = rage ? 6 : 12;
      if (e.game.enemies.length < 14) {
        for (let i = 0; i < 2; i++) e.game.spawn(rage ? 'swarm' : 'battle_droid', e.pos.x + (i - 1) * 3, e.pos.z + 2);
        e.game.feed('Commander called reinforcements');
      }
      if (rage) e.fan(17, Math.PI * 2, opts);
    }
  },
};
