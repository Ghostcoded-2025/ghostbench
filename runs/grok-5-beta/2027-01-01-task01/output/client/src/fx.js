import * as THREE from 'three';

const Z = new THREE.Vector3(0, 0, 1);
const boltGeo = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true).rotateX(Math.PI / 2);
const sphereGeo = new THREE.SphereGeometry(1, 16, 12);
const discGeo = new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2);
const ringGeo = new THREE.RingGeometry(0.85, 1, 40).rotateX(-Math.PI / 2);
const chunkGeo = new THREE.BoxGeometry(1, 1, 1);
const matCache = new Map();

export function glowMaterial(color) {
  if (!matCache.has(color)) matCache.set(color, new THREE.MeshBasicMaterial({ color, toneMapped: false, side: THREE.DoubleSide }));
  return matCache.get(color);
}

export function makeBolt(color, radius, length) {
  const m = new THREE.Mesh(boltGeo, glowMaterial(color));
  m.scale.set(radius, radius, length);
  return m;
}

const additive = (color, opacity = 1) => new THREE.MeshBasicMaterial({
  color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
});

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.items = [];
    this.lights = [0, 1].map(() => {
      const l = new THREE.PointLight(0xff8030, 0, 25);
      scene.add(l);
      return l;
    });
    this.li = 0;
  }

  add(obj, life, tick, dispose = true) {
    tick(1, 0);
    this.scene.add(obj);
    this.items.push({ obj, life, max: life, tick, dispose });
  }

  tracer(from, to, color, width = 0.025, life = 0.08) {
    const len = from.distanceTo(to);
    const m = new THREE.Mesh(boltGeo, additive(color));
    m.position.lerpVectors(from, to, 0.5);
    m.quaternion.setFromUnitVectors(Z, to.clone().sub(from).normalize());
    m.scale.set(width, width, len);
    this.add(m, life, (k) => { m.material.opacity = k; m.scale.x = m.scale.y = width * (0.3 + k); });
  }

  burst(pos, color, count = 8, speed = 6, size = 0.08, life = 0.5, glow = true) {
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(chunkGeo, glowMaterial(color));
      m.position.copy(pos);
      const s = size * (0.5 + Math.random());
      m.scale.setScalar(s);
      const v = new THREE.Vector3().randomDirection().multiplyScalar(speed * (0.4 + Math.random() * 0.8));
      v.y = Math.abs(v.y) + (glow ? 0 : 3);
      this.add(m, life * (0.6 + Math.random() * 0.6), (k, dt) => {
        v.y -= 14 * dt;
        m.position.addScaledVector(v, dt);
        if (m.position.y < 0.05) { m.position.y = 0.05; v.multiplyScalar(0.5); v.y = Math.abs(v.y); }
        m.rotation.x += dt * 8; m.rotation.y += dt * 6;
        m.scale.setScalar(s * Math.min(1, k * 2));
      }, false);
    }
  }

  flash(pos, color, size = 0.4, life = 0.12) {
    const m = new THREE.Mesh(sphereGeo, additive(color, 0.9));
    m.position.copy(pos);
    this.add(m, life, (k) => { m.scale.setScalar(size * (1.2 - k * 0.6)); m.material.opacity = k * 0.6; });
  }

  explosion(pos, radius, color = 0xff7020) {
    const core = new THREE.Mesh(sphereGeo, additive(0xffc060));
    core.position.copy(pos);
    const vis = Math.min(radius, 6) * 0.7;
    this.add(core, 0.3, (k) => { core.scale.setScalar(vis * 0.6 * (1.1 - k)); core.material.opacity = k * 0.8; });
    const outer = new THREE.Mesh(sphereGeo, additive(color));
    outer.position.copy(pos);
    this.add(outer, 0.5, (k) => { outer.scale.setScalar(vis * (1 - k * k * 0.8)); outer.material.opacity = k * 0.5; });
    this.ring(pos, radius * 1.3, color, 0.5);
    this.burst(pos, 0xffa040, 14, 12, 0.1, 0.8);
    const l = this.lights[this.li++ % 2];
    l.position.copy(pos).y += 1;
    l.color.set(color);
    l.intensity = 120;
  }

  ring(pos, radius, color, life = 0.5) {
    const m = new THREE.Mesh(ringGeo, additive(color));
    m.position.set(pos.x, 0.1, pos.z);
    this.add(m, life, (k) => { m.scale.setScalar(Math.max(0.01, radius * (1 - k * k))); m.material.opacity = k; });
  }

  /** Ground warning marker for incoming strikes. */
  marker(pos, radius, life) {
    const g = new THREE.Group();
    const edge = new THREE.Mesh(ringGeo, additive(0xff2010, 0.9));
    edge.scale.setScalar(radius);
    const fill = new THREE.Mesh(discGeo, additive(0xff2010, 0.35));
    g.add(edge, fill);
    g.position.set(pos.x, 0.08, pos.z);
    this.add(g, life, (k) => fill.scale.setScalar(Math.max(0.01, radius * (1 - k))));
    return g;
  }

  update(dt) {
    for (const l of this.lights) l.intensity *= Math.exp(-dt * 10);
    this.items = this.items.filter((it) => {
      it.life -= dt;
      if (it.life <= 0) { this.remove(it); return false; }
      it.tick(it.life / it.max, dt);
      return true;
    });
  }

  remove(it) {
    this.scene.remove(it.obj);
    if (it.dispose) it.obj.traverse((o) => o.material?.dispose());
  }

  clear() {
    this.items.forEach((it) => this.remove(it));
    this.items = [];
  }
}
