import * as THREE from 'three';
import { ARENA } from './config.js';
import { mergeStatic } from './assets.js';

// Collision shapes: circles {x,z,r,h} or axis-aligned boxes {x,z,hw,hd,h}.
export const obstacles = [];
const placements = [];

function place(name, x, z, rot = 0, s = 1, y = 0) {
  const matrix = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot), new THREE.Vector3(s, s, s));
  placements.push({ name, matrix });
}
const circle = (name, x, z, r, h, rot = 0, s = 1) => { place(name, x, z, rot, s); obstacles.push({ x, z, r: r * s, h: h * s }); };
const box = (name, x, z, hw, hd, h, turned = false) => {
  place(name, x, z, turned ? Math.PI / 2 : 0);
  obstacles.push({ x, z, hw: turned ? hd : hw, hd: turned ? hw : hd, h });
};

// Layout keeps the central lane (x≈0) open.
for (const sx of [-1, 1]) {
  for (const sz of [-1, 1]) {
    circle('pillar', sx * 11, sz * 11, 1.2, 7);
    circle('pillar', sx * 28, sz * 28, 1.2, 7, 0.4);
    box('barricade', sx * 8, sz * 24, 2, 0.5, 1.3);
    box('barricade', sx * 24, sz * 8, 2, 0.5, 1.3, true);
    box('crate', sx * 17, sz * 17, 0.8, 0.8, 1.4);
    box('crate', sx * 18.7, sz * 17, 0.8, 0.8, 1.4);
    place('crate', sx * 17.8, sz * 17, 0.3, 0.8, 1.4);
    circle('rock', sx * 36, sz * 14, 1.9, 2.4, sx * sz);
    circle('rock', sx * 16, sz * 37, 1.9, 2.4, sx * 2 + sz, 1.2);
  }
  circle('generator', sx * 20, 0, 1.5, 4);
  box('crate', sx * 6, 0, 0.8, 0.8, 1.4);
}
for (let i = -45; i <= 45; i += 10) {
  const e = ARENA + 1;
  place('wall', i, -e); place('wall', i, e);
  place('wall', -e, i, Math.PI / 2); place('wall', e, i, Math.PI / 2);
}
for (let i = 0; i < 18; i++) {
  const a = (i / 18) * Math.PI * 2 + (i % 3) * 0.1;
  const d = 95 + ((i * 37) % 50);
  place('spire', Math.cos(a) * d, Math.sin(a) * d, i, 0.8 + ((i * 13) % 7) / 6, -2);
}

/** Push a circle out of obstacles and keep it inside the arena. Returns true on contact. */
export function collide(p, r) {
  let hit = false;
  for (const o of obstacles) {
    const dx = p.x - o.x, dz = p.z - o.z;
    if (o.r) {
      const min = o.r + r, d2 = dx * dx + dz * dz;
      if (d2 < min * min) {
        const d = Math.sqrt(d2) || 0.001;
        p.x = o.x + (dx / d) * min; p.z = o.z + (dz / d) * min; hit = true;
      }
    } else {
      const cx = Math.max(-o.hw, Math.min(o.hw, dx)), cz = Math.max(-o.hd, Math.min(o.hd, dz));
      const ex = dx - cx, ez = dz - cz, d2 = ex * ex + ez * ez;
      if (d2 < r * r) {
        hit = true;
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          p.x = o.x + cx + (ex / d) * r; p.z = o.z + cz + (ez / d) * r;
        } else if (o.hw - Math.abs(dx) < o.hd - Math.abs(dz)) p.x = o.x + Math.sign(dx || 1) * (o.hw + r);
        else p.z = o.z + Math.sign(dz || 1) * (o.hd + r);
      }
    }
  }
  const lim = ARENA - r;
  p.x = Math.max(-lim, Math.min(lim, p.x));
  p.z = Math.max(-lim, Math.min(lim, p.z));
  return hit;
}

export function insideObstacle(p) {
  if (p.y < 0 || Math.abs(p.x) > ARENA || Math.abs(p.z) > ARENA) return true;
  for (const o of obstacles) {
    if (p.y > o.h) continue;
    const dx = p.x - o.x, dz = p.z - o.z;
    if (o.r ? dx * dx + dz * dz < o.r * o.r : Math.abs(dx) < o.hw && Math.abs(dz) < o.hd) return true;
  }
  return false;
}

/** Distance along a ray to the first obstacle, ground or wall. */
export function rayWorld(o, d, max = 200) {
  let t = max;
  if (d.y < 0) t = Math.min(t, -o.y / d.y);
  for (const ax of ['x', 'z']) {
    if (Math.abs(d[ax]) > 1e-6) {
      const tw = ((d[ax] > 0 ? ARENA : -ARENA) - o[ax]) / d[ax];
      if (tw < t && o.y + d.y * tw < 6.5) t = tw;
    }
  }
  for (const b of obstacles) {
    let t0, t1;
    if (b.r) {
      const fx = o.x - b.x, fz = o.z - b.z;
      const a = d.x * d.x + d.z * d.z, bb = fx * d.x + fz * d.z, c = fx * fx + fz * fz - b.r * b.r;
      const disc = bb * bb - a * c;
      if (disc < 0 || a < 1e-9) continue;
      const s = Math.sqrt(disc);
      t0 = (-bb - s) / a; t1 = (-bb + s) / a;
    } else {
      t0 = -Infinity; t1 = Infinity;
      for (const [ax, h] of [['x', b.hw], ['z', b.hd]]) {
        const inv = 1 / (d[ax] || 1e-9);
        let u = (b[ax] - h - o[ax]) * inv, v = (b[ax] + h - o[ax]) * inv;
        if (u > v) [u, v] = [v, u];
        t0 = Math.max(t0, u); t1 = Math.min(t1, v);
      }
    }
    if (Math.abs(d.y) > 1e-9) {
      const ty = (b.h - o.y) / d.y;
      if (d.y < 0) t0 = Math.max(t0, ty); else t1 = Math.min(t1, ty);
    } else if (o.y > b.h) continue;
    if (t0 <= t1 && t1 > 0 && t0 < t) t = Math.max(0, t0);
  }
  return t;
}

function groundTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#8a6a52'; g.fillRect(0, 0, 512, 512);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 9000; i++) {
    const v = rnd();
    g.fillStyle = v < 0.5 ? `rgba(60,35,20,${rnd() * 0.16})` : `rgba(230,190,150,${rnd() * 0.12})`;
    g.beginPath(); g.arc(rnd() * 512, rnd() * 512, 0.5 + rnd() * 2.5, 0, 7); g.fill();
  }
  g.strokeStyle = 'rgba(40,25,18,.45)'; g.lineWidth = 3;
  for (let i = 0; i <= 512; i += 256) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 512); g.moveTo(0, i); g.lineTo(512, i); g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(60, 60);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function buildWorld(scene) {
  const horizon = new THREE.Color(0xd9a27a);
  scene.fog = new THREE.Fog(horizon, 60, 230);
  scene.background = horizon;

  const sky = new THREE.Mesh(new THREE.SphereGeometry(400, 24, 12), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(0x1c2c55) }, mid: { value: new THREE.Color(0x8a6a8a) }, bot: { value: horizon } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 bot; varying vec3 vP;
      void main(){ float h = max(vP.y, 0.);
        vec3 c = mix(bot, mid, smoothstep(0., .25, h)); c = mix(c, top, smoothstep(.15, .7, h));
        float s = max(dot(normalize(vP), normalize(vec3(-.5,.22,-.8))), 0.);
        c += vec3(1.,.7,.4) * (pow(s, 400.)*3. + pow(s, 8.)*.25);
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  }));
  sky.renderOrder = -1;
  scene.add(sky);

  const planet = new THREE.Mesh(new THREE.SphereGeometry(40, 24, 16), new THREE.MeshLambertMaterial({ color: 0x9fb4d8, emissive: 0x1a2038, fog: false }));
  planet.position.set(150, 130, -280);
  const ring = new THREE.Mesh(new THREE.RingGeometry(52, 72, 48), new THREE.MeshBasicMaterial({ color: 0xc8b8a0, side: THREE.DoubleSide, transparent: true, opacity: 0.45, fog: false }));
  ring.position.copy(planet.position); ring.rotation.set(1.25, 0.3, 0);
  scene.add(planet, ring);

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.MeshLambertMaterial({ map: groundTexture() }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const pad = new THREE.Mesh(new THREE.RingGeometry(3.6, 4, 40), new THREE.MeshBasicMaterial({ color: 0x4aa3ff, transparent: true, opacity: 0.6 }));
  pad.rotation.x = -Math.PI / 2; pad.position.y = 0.02;
  scene.add(pad);

  scene.add(new THREE.HemisphereLight(0xcfdcff, 0x6a4a38, 2.2));
  const sun = new THREE.DirectionalLight(0xffe2c0, 2.6);
  sun.position.set(-30, 50, 25);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -55, right: 55, top: 55, bottom: -55, near: 10, far: 150 });
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.04;
  scene.add(sun);
}

export function buildProps(scene) {
  const props = mergeStatic(placements);
  props.traverse((o) => { if (o.isMesh) o.receiveShadow = true; });
  scene.add(props);
}
