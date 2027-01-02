import * as THREE from 'three';
import { glowTexture } from './world.js';

export class FX {
  constructor(scene) {
    this.scene = scene;
    this.items = [];
    this.tex = glowTexture();
    this.debrisGeo = new THREE.BoxGeometry(0.18, 0.12, 0.25);
    this.debrisMat = new THREE.MeshStandardMaterial({ color: 0x55504a, metalness: 0.5, roughness: 0.5 });
    this.beamGeo = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
    this.ringGeo = new THREE.RingGeometry(0.85, 1, 40).rotateX(-Math.PI / 2);
    this.light = new THREE.PointLight(0xff8030, 0, 30, 1.5);
    scene.add(this.light);
  }

  add(obj, life, update) {
    this.scene.add(obj);
    this.items.push({ obj, life, max: life, update });
    return obj;
  }

  glow(pos, color, size, life = 0.2, grow = 0) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    s.position.copy(pos);
    s.scale.setScalar(size);
    return this.add(s, life, (k) => { s.material.opacity = 1 - k; s.scale.setScalar(size * (1 + grow * k)); });
  }

  beam(a, b, color, width = 0.03, life = 0.08) {
    const m = new THREE.Mesh(this.beamGeo, new THREE.MeshBasicMaterial({ color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
    m.position.copy(a);
    m.lookAt(b);
    m.scale.set(width, width, a.distanceTo(b));
    return this.add(m, life, (k) => { m.material.opacity = 1 - k; });
  }

  sparks(pos, color, n = 6, speed = 6) {
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(speed * (0.4 + Math.random()));
      const s = this.glow(pos, color, 0.35, 0.25 + Math.random() * 0.25);
      const it = this.items[this.items.length - 1], up = it.update;
      it.update = (k, dt) => { up(k); v.y -= 12 * dt; s.position.addScaledVector(v, dt); };
    }
  }

  debris(pos, n = 8, power = 7) {
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(this.debrisGeo, this.debrisMat);
      m.position.copy(pos);
      m.scale.setScalar(0.6 + Math.random() * 1.4);
      const v = new THREE.Vector3((Math.random() - 0.5) * power, Math.random() * power + 2, (Math.random() - 0.5) * power);
      const it = { obj: m, life: 1.6, max: 1.6, shared: true, update: (k, dt) => {
        v.y -= 18 * dt; m.position.addScaledVector(v, dt);
        if (m.position.y < 0.08) { m.position.y = 0.08; v.multiplyScalar(0.5); v.y = Math.abs(v.y) * 0.5; }
        m.rotation.x += dt * 8; m.rotation.z += dt * 5;
      } };
      this.scene.add(m);
      this.items.push(it);
    }
  }

  ring(pos, color, radius, life = 0.5) {
    const m = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    m.position.set(pos.x, 0.15, pos.z);
    this.add(m, life, (k) => { m.scale.setScalar(0.5 + radius * k); m.material.opacity = 1 - k; });
  }

  explosion(pos, radius = 4, color = 0xff7a20) {
    this.glow(pos, color, radius, 0.45, 0.8);
    this.glow(pos, 0xffe0a0, radius * 0.7, 0.25, 0.8);
    for (let i = 0; i < 5; i++) {
      const p = pos.clone().add(new THREE.Vector3().randomDirection().multiplyScalar(radius * 0.35));
      this.glow(p, color, radius * 0.6, 0.4 + Math.random() * 0.4, 1);
    }
    this.sparks(pos, 0xffb050, 12, radius * 3);
    this.ring(pos, color, radius * 1.3);
    this.light.color.set(color);
    this.light.position.copy(pos).y += 1;
    this.light.intensity = Math.min(150, 30 * radius);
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

  remove(it) {
    this.scene.remove(it.obj);
    if (!it.shared) it.obj.material.dispose();
  }

  clear() { this.items.forEach((it) => this.remove(it)); this.items = []; }
}
