import * as THREE from 'three';

const MAX = 1500;

export class FX {
  constructor(scene) {
    this.scene = scene;
    this.parts = [];
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ toneMapped: false }), MAX);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, new THREE.Color());
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    scene.add(this.mesh);
    this.m = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.e = new THREE.Euler();
    this.s = new THREE.Vector3();
    this.flashes = [];
    this.sphere = new THREE.SphereGeometry(1, 16, 12);
    this.ringGeo = new THREE.RingGeometry(0.93, 1, 48).rotateX(-Math.PI / 2);
    this.boltGeo = new THREE.CylinderGeometry(1, 1, 1, 6).rotateX(Math.PI / 2);
    this.mats = new Map();
    this.light = new THREE.PointLight(0xff8030, 0, 30);
    scene.add(this.light);
  }

  glow(color) {
    if (!this.mats.has(color)) this.mats.set(color, new THREE.MeshBasicMaterial({ color, toneMapped: false }));
    return this.mats.get(color);
  }

  bolt(color, radius, len) {
    const b = new THREE.Mesh(this.boltGeo, this.glow(color));
    b.scale.set(radius, radius, len);
    this.scene.add(b);
    return b;
  }

  burst(pos, color, n = 12, speed = 6, size = 0.12, life = 0.6, grav = 12) {
    const c = new THREE.Color(color);
    for (let i = 0; i < n && this.parts.length < MAX; i++) {
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5).normalize().multiplyScalar(speed * (0.3 + Math.random()));
      this.parts.push({ p: pos.clone(), v, c, size: size * (0.5 + Math.random()), life: life * (0.5 + Math.random() * 0.7), max: life, grav, rot: Math.random() * 6 });
    }
  }

  puff(pos, color, size = 0.2, life = 0.6) {
    if (this.parts.length >= MAX) return;
    this.parts.push({ p: pos.clone(), v: new THREE.Vector3((Math.random() - 0.5), Math.random(), (Math.random() - 0.5)), c: new THREE.Color(color), size, life, max: life, grav: -1, rot: Math.random() * 6 });
  }

  flash(pos, color, radius, life = 0.4, geo = this.sphere) {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    m.position.copy(pos);
    this.scene.add(m);
    this.flashes.push({ m, radius, life, max: life });
  }

  tracer(from, to, color, width = 0.025, life = 0.07) {
    const b = this.bolt(color, width, from.distanceTo(to));
    b.position.lerpVectors(from, to, 0.5);
    b.lookAt(to);
    this.flashes.push({ m: b, life, max: life, tracer: true, width });
  }

  explode(pos, radius = 5, color = 0xff7a20) {
    this.flash(pos, 0xc04a10, radius * 0.55, 0.4);
    this.flash(pos, 0xc08030, radius * 0.3, 0.22);
    this.flash(new THREE.Vector3(pos.x, 0.15, pos.z), color, radius * 1.1, 0.45, this.ringGeo);
    this.burst(pos, 0xffa040, 36, 11, 0.16, 0.8);
    this.burst(pos, 0xff5010, 20, 6, 0.28, 0.6, 2);
    this.burst(pos, 0x2a2420, 14, 7, 0.22, 1.2);
    this.light.position.copy(pos).y += 1;
    this.light.intensity = 150;
  }

  update(dt) {
    let i = 0;
    this.parts = this.parts.filter((p) => (p.life -= dt) > 0);
    for (const p of this.parts) {
      p.v.y -= p.grav * dt;
      p.p.addScaledVector(p.v, dt);
      if (p.p.y < 0.05) { p.p.y = 0.05; p.v.multiplyScalar(0.5); p.v.y = Math.abs(p.v.y); }
      p.rot += dt * 8;
      this.q.setFromEuler(this.e.set(p.rot, p.rot * 0.7, 0));
      this.s.setScalar(p.size * Math.min(1, (p.life / p.max) * 1.5));
      this.mesh.setMatrixAt(i, this.m.compose(p.p, this.q, this.s));
      this.mesh.setColorAt(i++, p.c);
    }
    this.mesh.count = i;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
    this.flashes = this.flashes.filter((f) => {
      f.life -= dt;
      const k = Math.max(0, f.life / f.max);
      if (f.tracer) { f.m.scale.x = f.m.scale.y = f.width * k; }
      else { f.m.scale.setScalar(f.radius * (1 - k * k * 0.8)); f.m.material.opacity = k * 0.55; }
      if (f.life > 0) return true;
      this.remove(f);
      return false;
    });
    this.light.intensity *= Math.exp(-dt * 10);
  }

  remove(f) {
    this.scene.remove(f.m);
    if (!f.tracer) f.m.material.dispose();
  }

  clear() {
    this.parts = [];
    this.flashes.forEach((f) => this.remove(f));
    this.flashes = [];
    this.mesh.count = 0;
    this.light.intensity = 0;
  }
}

export function makeShield(radius) {
  return new THREE.Mesh(new THREE.SphereGeometry(radius, 24, 16), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { t: { value: 0 }, hit: { value: 0 }, color: { value: new THREE.Color(0x3a8cff) } },
    vertexShader: `varying vec3 vN; varying vec3 vV; varying vec3 vP;
      void main(){ vP = position; vec4 mv = modelViewMatrix*vec4(position,1.); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform float t; uniform float hit; uniform vec3 color; varying vec3 vN; varying vec3 vV; varying vec3 vP;
      void main(){ float f = pow(1.-abs(dot(normalize(vN),normalize(vV))), 2.5);
        float band = smoothstep(.85,1.,sin(vP.y*8.-t*3.))*.25;
        gl_FragColor = vec4(color*(f*1.4+band+.06+hit*.6), 1.); }`,
  }));
}
