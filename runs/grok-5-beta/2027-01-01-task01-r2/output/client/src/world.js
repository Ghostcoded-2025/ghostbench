import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ARENA_R } from './config.js';

export const MODEL_NAMES = ['battle_droid', 'super_battle_droid', 'droideka', 'charging_droid', 'bomber', 'crab',
  'sniper', 'swarm', 'grievous', 'commander', 'fp_arms', 'blaster', 'shotgun', 'rifle', 'launcher', 'rocket',
  'pillar', 'rock', 'crate', 'barricade', 'spire', 'wreck', 'pickup_health', 'pickup_ammo'];

const models = {};
const pending = [];
let lowGfx = false;
const litMat = () => (lowGfx ? new THREE.MeshLambertMaterial({ vertexColors: true }) : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.15 }));
let LIT, GLOW;

function bake(mesh, matrix) {
  const src = mesh.geometry, m = mesh.material;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', src.attributes.position.clone());
  g.setAttribute('normal', src.attributes.normal.clone());
  g.setIndex(src.index ? src.index.clone() : [...Array(src.attributes.position.count).keys()]);
  if (matrix) g.applyMatrix4(matrix);
  const glow = m.name.startsWith('glow');
  const c = (glow ? m.emissive : m.color).clone();
  if (glow) c.lerp(new THREE.Color(1, 1, 1), 0.25);
  const n = g.attributes.position.count, arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(arr, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return { g, glow };
}

function merged(list, parent) {
  for (const glow of [false, true]) {
    const gs = list.filter((x) => x.glow === glow).map((x) => x.g);
    if (!gs.length) continue;
    const mesh = new THREE.Mesh(mergeGeometries(gs), glow ? GLOW : LIT);
    mesh.castShadow = !glow; mesh.receiveShadow = !glow;
    parent.add(mesh);
  }
}

// Collapse each named part of a GLB into at most two vertex-coloured meshes.
function optimize(root) {
  const out = new THREE.Group();
  root.updateMatrixWorld(true);
  for (const part of root.children) {
    const node = new THREE.Group();
    node.name = part.name;
    node.position.copy(part.position);
    const inv = part.matrixWorld.clone().invert(), list = [];
    part.traverse((o) => { if (o.isMesh) list.push(bake(o, inv.clone().multiply(o.matrixWorld))); });
    merged(list, node);
    out.add(node);
  }
  return out;
}

export function loadModels(onProgress) {
  const loader = new GLTFLoader();
  let done = 0;
  return Promise.all(MODEL_NAMES.map((n) =>
    loader.loadAsync(`${import.meta.env.BASE_URL}models/${n}.glb`).then((g) => {
      models[n] = optimize(g.scene);
      onProgress?.(++done, MODEL_NAMES.length);
    }).catch((e) => console.error('Failed to load model', n, e))
  )).then(() => { pending.splice(0).forEach((f) => f()); });
}

/** Returns a group that is filled with the named GLB now or once loaded. */
export function model(name, onReady) {
  const g = new THREE.Group();
  const fill = () => {
    if (!models[name]) return;
    const m = models[name].clone(true);
    g.add(m);
    onReady?.(m);
  };
  models[name] ? fill() : pending.push(fill);
  return g;
}

// Obstacles: circles (or chains of circles) used for collision and line of sight.
const LAYOUT = [
  ['pillar', -14, -14, 1.6, 9], ['pillar', 14, -14, 1.6, 9], ['pillar', -14, 16, 1.6, 9], ['pillar', 14, 16, 1.6, 9],
  ['rock', -28, -4, 2.6, 3.2], ['rock', 27, 6, 2.6, 3.2], ['rock', 4, -32, 2.6, 3.2], ['rock', -8, 32, 2.6, 3.2],
  ['rock', -26, -26, 2.6, 3.2], ['rock', 28, 26, 2.6, 3.2],
  ['crate', -7, -22, 1.6, 2.6], ['crate', 22, -8, 1.6, 2.6], ['crate', -22, 10, 1.6, 2.6], ['crate', 6, 24, 1.6, 2.6],
  ['barricade', 8, -24, 0.7, 1.6, 0.3], ['barricade', -24, -14, 0.7, 1.6, 1.2], ['barricade', 24, 16, 0.7, 1.6, 1.9],
  ['barricade', -4, 22, 0.7, 1.6, -0.2],
  ['wreck', -32, 22, 2.4, 3.2, 0.8], ['wreck', 30, -22, 2.4, 3.2, 2.2],
];

export const obstacles = [];
for (const [type, x, z, r, h, rot = 0] of LAYOUT) {
  const chain = type === 'barricade' ? [-1.8, -0.6, 0.6, 1.8] : type === 'wreck' ? [-2.5, 0, 2.5] : [0];
  for (const o of chain) {
    const lx = type === 'barricade' ? o : 0, lz = type === 'wreck' ? o : 0;
    obstacles.push({ x: x + lx * Math.cos(rot) + lz * Math.sin(rot), z: z - lx * Math.sin(rot) + lz * Math.cos(rot), r, h });
  }
}

export function collide(p, r) {
  for (const o of obstacles) {
    const dx = p.x - o.x, dz = p.z - o.z, min = o.r + r, d = Math.hypot(dx, dz);
    if (d < min && d > 1e-4) { p.x = o.x + (dx / d) * min; p.z = o.z + (dz / d) * min; }
  }
  const d = Math.hypot(p.x, p.z), max = ARENA_R - r;
  if (d > max) { p.x *= max / d; p.z *= max / d; }
}

export function insideObstacle(p) {
  return obstacles.some((o) => p.y < o.h && Math.hypot(p.x - o.x, p.z - o.z) < o.r);
}

/** Distance along a ray to the nearest obstacle, ground or arena wall. */
export function rayWorld(o, d, max = 200) {
  let t = max;
  if (d.y < -1e-5) t = Math.min(t, -o.y / d.y);
  const a = d.x * d.x + d.z * d.z;
  if (a < 1e-8) return t;
  for (const c of obstacles) {
    const fx = o.x - c.x, fz = o.z - c.z;
    const b = fx * d.x + fz * d.z, disc = b * b - a * (fx * fx + fz * fz - c.r * c.r);
    if (disc < 0) continue;
    const hit = (-b - Math.sqrt(disc)) / a;
    if (hit > 0 && hit < t && o.y + d.y * hit < c.h) t = hit;
  }
  const b = o.x * d.x + o.z * d.z, R = ARENA_R + 4;
  const wall = (-b + Math.sqrt(Math.max(0, b * b - a * (o.x * o.x + o.z * o.z - R * R)))) / a;
  return Math.min(t, wall);
}

export function hasLOS(a, b) {
  const d = new THREE.Vector3().subVectors(b, a);
  const len = d.length();
  return rayWorld(a, d.normalize(), len) >= len - 0.01;
}

function groundTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#9a6444';
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 9000; i++) {
    const v = Math.random();
    g.fillStyle = v < 0.5 ? `rgba(70,35,20,${Math.random() * 0.18})` : `rgba(230,170,120,${Math.random() * 0.15})`;
    const s = Math.random() * 5 + 1;
    g.fillRect(Math.random() * 512, Math.random() * 512, s * 2, s);
  }
  for (let i = 0; i < 40; i++) {
    const x = Math.random() * 512, y = Math.random() * 512, r = 20 + Math.random() * 60;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(60,30,20,.18)'); gr.addColorStop(1, 'rgba(60,30,20,0)');
    g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(30, 30);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = lowGfx ? 1 : 4;
  return t;
}

export function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export function buildWorld(scene, low) {
  lowGfx = low;
  LIT = litMat();
  GLOW = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  const statics = [];
  const place = (name, x, y, z, rot, sx = 1, sy = sx, sz = sx) => statics.push({ name, m: new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot), new THREE.Vector3(sx, sy, sz)) });

  const fog = new THREE.Color(0xc98a62);
  scene.fog = new THREE.Fog(fog, 50, 230);
  scene.background = fog;

  const sky = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { sun: { value: new THREE.Vector3(-0.5, 0.28, -0.8).normalize() } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec3 vP; uniform vec3 sun;
      void main(){ float h = clamp(vP.y,0.,1.);
        vec3 c = mix(vec3(.80,.54,.38), vec3(.55,.30,.32), smoothstep(0.,.25,h));
        c = mix(c, vec3(.10,.12,.28), smoothstep(.15,.8,h));
        float s = max(dot(normalize(vP), sun), 0.);
        c += vec3(1.,.6,.3)*pow(s,8.)*.5 + vec3(1.,.9,.7)*smoothstep(.9975,.998,s);
        float s2 = max(dot(normalize(vP), normalize(sun+vec3(.25,-.1,.1))),0.);
        c += vec3(1.,.7,.5)*smoothstep(.999,.9993,s2);
        gl_FragColor = vec4(c,1.); }`,
  }));
  sky.renderOrder = -1;
  scene.add(sky);

  scene.add(new THREE.HemisphereLight(0xffe2c8, 0x5a3a30, 1.6));
  const sun = new THREE.DirectionalLight(0xffd2a0, 2.6);
  sun.position.set(-30, 45, -40);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.castShadow = !low;
  Object.assign(sun.shadow.camera, { left: -55, right: 55, top: 55, bottom: -55, near: 10, far: 150 });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.04;
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0x8fa8ff, 0.8);
  fill.position.set(30, 20, 40);
  scene.add(fill);

  const ground = new THREE.Mesh(new THREE.CircleGeometry(300, 48), new (low ? THREE.MeshLambertMaterial : THREE.MeshStandardMaterial)({ map: groundTexture() }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // Landing pad markings at the arena centre.
  const padMat = new THREE.MeshStandardMaterial({ color: 0x4a4440, roughness: 0.9 });
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(7, 7.4, 0.06, 8), padMat);
  pad.receiveShadow = true;
  scene.add(pad);
  const ring = new THREE.Mesh(new THREE.RingGeometry(5.6, 6, 48), new THREE.MeshBasicMaterial({ color: 0x4aa8ff }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.04;
  scene.add(ring);
  const edge = new THREE.Mesh(new THREE.RingGeometry(ARENA_R - 0.3, ARENA_R, 96), new THREE.MeshBasicMaterial({ color: 0xff7a3a, transparent: true, opacity: 0.5 }));
  edge.rotation.x = -Math.PI / 2; edge.position.y = 0.03;
  scene.add(edge);

  LAYOUT.forEach(([type, x, z, , , rot], i) => place(type, x, 0, z, rot ?? i * 1.7));

  // Canyon rim and distant spires.
  let seed = 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2, r = ARENA_R + 7 + rnd() * 4;
    place('rock', Math.cos(a) * r, -1, Math.sin(a) * r, rnd() * 6, 3 + rnd() * 2, 3 + rnd() * 4, 3 + rnd() * 2);
  }
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + rnd() * 0.3, r = 85 + rnd() * 70;
    place('spire', Math.cos(a) * r, -2, Math.sin(a) * r, rnd() * 6, 0.8 + rnd() * 1.2);
  }
  pending.push(() => {
    const list = [];
    for (const s of statics) models[s.name]?.traverse((o) => {
      if (!o.isMesh) return;
      list.push({ g: o.geometry.clone().applyMatrix4(s.m), glow: o.material === GLOW });
    });
    merged(list, scene);
  });
  return sun;
}
