import * as THREE from 'three';
import { ARENA_RADIUS } from './config.js';
import { instantiate } from './assets.js';

// Collision shapes: circle {r} or axis-aligned box {hx, hz}, each with height h.
const SHAPES = {
  pillar: { r: 1.2, h: 6.6 },
  crate: { hx: 1.05, hz: 1.05, h: 1.6 },
  rock: { r: 2.1, h: 2.6 },
  barricade: { hx: 2.55, hz: 0.6, h: 1.55 },
  debris: { hx: 2.0, hz: 2.8, h: 2.4 },
};

const LAYOUT = [
  ['pillar', 10, 10], ['pillar', -10, 10], ['pillar', 10, -10], ['pillar', -10, -10],
  ['pillar', 0, 30], ['pillar', 0, -30], ['pillar', 30, 0], ['pillar', -30, 0],
  ['barricade', 0, 17], ['barricade', 0, -17], ['barricade', 18, 0, 1], ['barricade', -18, 0, 1],
  ['barricade', 22, 22, 1], ['barricade', -22, -22, 1],
  ['crate', 5, 8], ['crate', 6.5, 10.5], ['crate', -6, -8], ['crate', -14, 4], ['crate', 14, -5],
  ['crate', 15, -7.3], ['crate', -5, 24], ['crate', 8, -25], ['crate', 26, 12], ['crate', -27, -11],
  ['rock', -20, 18], ['rock', 20, -19], ['rock', 33, -14], ['rock', -33, 13], ['rock', 12, 34], ['rock', -13, -34],
  ['debris', -24, 28], ['debris', 25, -27, 1], ['debris', 34, 20], ['debris', -35, -20, 1],
];

function groundTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#8a6448';
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 5000; i++) {
    const v = Math.random();
    g.fillStyle = v < 0.5 ? `rgba(60,35,20,${Math.random() * 0.25})` : `rgba(220,170,120,${Math.random() * 0.2})`;
    const s = 1 + Math.random() * (i < 200 ? 40 : 5);
    g.beginPath();
    g.arc(Math.random() * 512, Math.random() * 512, s / 2, 0, 7);
    g.fill();
  }
  g.strokeStyle = 'rgba(50,30,20,0.35)';
  g.lineWidth = 3;
  g.strokeRect(0, 0, 512, 512);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(40, 40);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function buildWorld(scene, models) {
  const fogColor = new THREE.Color(0xc98a62);
  scene.fog = new THREE.Fog(fogColor, 45, 190);

  const sky = new THREE.Mesh(new THREE.SphereGeometry(300, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { sunDir: { value: new THREE.Vector3(-0.5, 0.25, -0.8).normalize() } },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
    fragmentShader: `varying vec3 vDir; uniform vec3 sunDir;
      void main(){ vec3 d = normalize(vDir); float h = clamp(d.y,0.0,1.0);
        vec3 col = mix(vec3(0.80,0.54,0.38), vec3(0.55,0.30,0.38), smoothstep(0.0,0.3,h));
        col = mix(col, vec3(0.10,0.12,0.28), smoothstep(0.2,0.8,h));
        float s = max(dot(d,sunDir),0.0);
        col += vec3(1.0,0.7,0.4)*(pow(s,8.0)*0.35 + smoothstep(0.9975,0.998,s));
        gl_FragColor = vec4(col,1.0); }`,
  }));
  sky.renderOrder = -1;
  scene.add(sky);

  scene.add(new THREE.HemisphereLight(0xffe2c8, 0x6a4a50, 1.8));
  const sun = new THREE.DirectionalLight(0xffd7b0, 2.6);
  sun.position.set(-30, 45, -35);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -50, right: 50, top: 50, bottom: -50, near: 10, far: 140 });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.04;
  scene.add(sun);

  const ground = new THREE.Mesh(new THREE.CircleGeometry(280, 48),
    new THREE.MeshStandardMaterial({ map: groundTexture(), roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const pad = new THREE.Mesh(new THREE.RingGeometry(5.5, 6.2, 48),
    new THREE.MeshBasicMaterial({ color: 0x40a0ff, transparent: true, opacity: 0.5 }));
  pad.rotation.x = -Math.PI / 2;
  pad.position.y = 0.03;
  scene.add(pad);

  const place = (name, x, z, rot = 0, scale = 1) => {
    const { obj } = instantiate(models, name, false);
    obj.position.set(x, 0, z);
    obj.rotation.y = rot;
    obj.scale.setScalar(scale);
    scene.add(obj);
    return obj;
  };

  const obstacles = LAYOUT.map(([name, x, z, turned]) => {
    place(name, x, z, turned ? Math.PI / 2 : 0);
    const s = SHAPES[name];
    return s.r ? { x, z, r: s.r, h: s.h } : { x, z, hx: turned ? s.hz : s.hx, hz: turned ? s.hx : s.hz, h: s.h };
  });

  // Perimeter wall of rocks and distant spires.
  for (let i = 0; i < 44; i++) {
    const a = (i / 44) * Math.PI * 2;
    const r = ARENA_RADIUS + 4 + (i % 3);
    place('rock', Math.cos(a) * r, Math.sin(a) * r, i * 1.7, 1.8 + ((i * 7) % 5) * 0.35);
  }
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + 0.2;
    const r = 85 + ((i * 13) % 40);
    const t = place('tower', Math.cos(a) * r, Math.sin(a) * r, i, 1 + ((i * 5) % 4) * 0.4);
    t.traverse((o) => (o.castShadow = false));
  }
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(ARENA_RADIUS + 0.5, ARENA_RADIUS + 0.5, 3, 64, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x40a0ff, transparent: true, opacity: 0.08, side: THREE.BackSide, depthWrite: false }));
  wall.position.y = 1.5;
  scene.add(wall);

  // Fallen clone troopers as set dressing.
  for (const [x, z, r] of [[-3, 12, 0.4], [12, -15, 2], [-16, -8, 4], [24, 6, 1]]) {
    const c = place('clone_trooper', x, z, r);
    c.rotation.order = 'YXZ';
    c.rotation.x = -Math.PI / 2;
    c.position.y = 0.15;
  }

  return { obstacles, sun };
}

/** Push a circle at pos out of obstacles and keep it inside the arena. Returns true on contact. */
export function collide(pos, radius, obstacles) {
  let hit = false;
  for (const o of obstacles) {
    const dx = pos.x - o.x, dz = pos.z - o.z;
    if (o.r) {
      const min = o.r + radius, d = Math.hypot(dx, dz);
      if (d < min && d > 1e-5) { pos.x = o.x + (dx / d) * min; pos.z = o.z + (dz / d) * min; hit = true; }
    } else {
      const cx = Math.max(-o.hx, Math.min(o.hx, dx)), cz = Math.max(-o.hz, Math.min(o.hz, dz));
      const ex = dx - cx, ez = dz - cz, d = Math.hypot(ex, ez);
      if (d >= radius) continue;
      hit = true;
      if (d > 1e-5) { pos.x += (ex / d) * (radius - d); pos.z += (ez / d) * (radius - d); }
      else if (o.hx - Math.abs(dx) < o.hz - Math.abs(dz)) pos.x = o.x + Math.sign(dx || 1) * (o.hx + radius);
      else pos.z = o.z + Math.sign(dz || 1) * (o.hz + radius);
    }
  }
  const d = Math.hypot(pos.x, pos.z), max = ARENA_RADIUS - radius;
  if (d > max) { pos.x *= max / d; pos.z *= max / d; hit = true; }
  return hit;
}

/** Distance along a ray to the nearest obstacle or the ground. */
export function rayWorld(o, d, obstacles, maxDist = 200) {
  let best = maxDist;
  if (d.y < -1e-6) best = Math.min(best, -o.y / d.y);
  for (const b of obstacles) {
    let t0, t1;
    if (b.r) {
      const ox = o.x - b.x, oz = o.z - b.z;
      const a = d.x * d.x + d.z * d.z;
      if (a < 1e-9) continue;
      const bb = ox * d.x + oz * d.z, c = ox * ox + oz * oz - b.r * b.r;
      const disc = bb * bb - a * c;
      if (disc < 0) continue;
      const sq = Math.sqrt(disc);
      t0 = (-bb - sq) / a; t1 = (-bb + sq) / a;
    } else {
      const ix = 1 / (d.x || 1e-9), iz = 1 / (d.z || 1e-9);
      let ax = (b.x - b.hx - o.x) * ix, bx = (b.x + b.hx - o.x) * ix;
      let az = (b.z - b.hz - o.z) * iz, bz = (b.z + b.hz - o.z) * iz;
      t0 = Math.max(Math.min(ax, bx), Math.min(az, bz));
      t1 = Math.min(Math.max(ax, bx), Math.max(az, bz));
    }
    if (Math.abs(d.y) > 1e-9) {
      const ty = (b.h - o.y) / d.y;
      if (d.y < 0) t0 = Math.max(t0, ty); else t1 = Math.min(t1, ty);
    } else if (o.y > b.h) continue;
    if (t0 <= t1 && t1 > 0 && t0 < best) best = Math.max(0, t0);
  }
  return best;
}
