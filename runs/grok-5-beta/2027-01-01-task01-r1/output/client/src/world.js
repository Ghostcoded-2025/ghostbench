import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export const ARENA = 62;

const MODELS = ['clone_trooper', 'fp_arms', 'blaster', 'shotgun', 'sniper_rifle', 'rocket_launcher',
  'battle_droid', 'super_battle_droid', 'droideka', 'charging_droid', 'bomber', 'crab', 'sniper', 'swarm',
  'grievous', 'commander', 'pillar', 'rock', 'barricade', 'crate', 'spire', 'wreck'];

export async function loadModels(onProgress) {
  const loader = new GLTFLoader();
  const out = {};
  let n = 0;
  await Promise.all(MODELS.map(async (name) => {
    const gltf = await loader.loadAsync(`${import.meta.env.BASE_URL}models/${name}.glb`);
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = o.receiveShadow = true;
      const m = o.material;
      if (m.name.startsWith('glow')) { // keep emissive parts saturated
        o.castShadow = false;
        m.color.set(0x000000); m.emissiveIntensity = 1.3; m.toneMapped = false;
      }
    });
    out[name] = gltf.scene;
    onProgress(++n / MODELS.length);
  }));
  return out;
}

function rng(seed) {
  return () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
}

function groundTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  const r = rng(42);
  g.fillStyle = '#a8704a';
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 9000; i++) {
    const l = r();
    g.fillStyle = l < 0.5 ? `rgba(70,35,20,${r() * 0.25})` : `rgba(230,170,120,${r() * 0.2})`;
    const s = 1 + r() * 4;
    g.fillRect(r() * 512, r() * 512, s, s);
  }
  g.strokeStyle = 'rgba(60,30,15,0.25)';
  for (let i = 0; i < 18; i++) {
    let x = r() * 512, y = r() * 512;
    g.beginPath(); g.moveTo(x, y);
    for (let j = 0; j < 6; j++) { x += (r() - 0.5) * 60; y += (r() - 0.5) * 60; g.lineTo(x, y); }
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(70, 70);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function buildWorld(scene, renderer, models) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.45;
  scene.fog = new THREE.Fog(0xc98a62, 60, 260);

  const sky = new THREE.Mesh(new THREE.SphereGeometry(450, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec3 vP; void main(){
      float h = clamp(vP.y, 0., 1.);
      vec3 c = mix(vec3(.80,.50,.32), vec3(.10,.14,.32), pow(h, .5));
      vec3 s = normalize(vec3(-.8,.25,-.45));
      float d = max(dot(normalize(vP), s), 0.);
      c += vec3(1.,.7,.4)*(pow(d, 12.)*.3 + smoothstep(.9985,.999,d)*1.5);
      gl_FragColor = vec4(c,1.); }`,
  }));
  sky.renderOrder = -1;
  scene.add(sky);

  // Ringed planet on the horizon
  const planet = new THREE.Group();
  planet.add(new THREE.Mesh(new THREE.SphereGeometry(40, 32, 16), new THREE.MeshBasicMaterial({ color: 0xc8a898, fog: false, transparent: true, opacity: 0.8 })));
  const ring = new THREE.Mesh(new THREE.RingGeometry(55, 80, 64), new THREE.MeshBasicMaterial({ color: 0xe8c8a8, side: THREE.DoubleSide, transparent: true, opacity: 0.45, fog: false }));
  ring.rotation.x = 1.25; ring.rotation.y = 0.3;
  planet.add(ring);
  planet.position.set(180, 150, -300);
  scene.add(planet);

  scene.add(new THREE.HemisphereLight(0xffe2c8, 0x6a4a3a, 1.4));
  const sun = new THREE.DirectionalLight(0xffd2a0, 2.6);
  sun.position.set(-55, 55, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 10, far: 220 });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.05;
  scene.add(sun);

  const gg = new THREE.PlaneGeometry(700, 700, 100, 100).rotateX(-Math.PI / 2);
  const gp = gg.attributes.position, col = [];
  for (let i = 0; i < gp.count; i++) {
    const x = gp.getX(i), z = gp.getZ(i);
    const n = 0.82 + 0.12 * Math.sin(x * 0.11 + Math.sin(z * 0.07) * 2) + 0.08 * Math.sin(z * 0.23 + x * 0.17);
    col.push(n, n * 0.95, n * 0.92);
  }
  gg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const ground = new THREE.Mesh(gg, new THREE.MeshStandardMaterial({ map: groundTexture(), roughness: 1, vertexColors: true }));
  ground.receiveShadow = true;
  scene.add(ground);

  // Landing pad at the center
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(7, 7.4, 0.06, 8), new THREE.MeshStandardMaterial({ color: 0x6d6560, roughness: 0.8 }));
  pad.receiveShadow = true;
  scene.add(pad);
  const padRing = new THREE.Mesh(new THREE.RingGeometry(6.3, 6.42, 64), new THREE.MeshBasicMaterial({ color: 0x4aa3ff, transparent: true, opacity: 0.7 }));
  padRing.rotation.x = -Math.PI / 2; padRing.position.y = 0.04;
  scene.add(padRing);

  // Obstacles are vertical cylinders for collision.
  const obstacles = [];
  const batches = new Map(); // static props merged per material to cut draw calls
  const place = (name, x, z, rot = 0, s = 1, cols = []) => {
    const m = models[name].clone();
    m.position.set(x, 0, z); m.rotation.y = rot; m.scale.setScalar(s);
    m.updateMatrixWorld(true);
    const far = !cols.length;
    m.traverse((o) => {
      if (!o.isMesh) return;
      const key = o.material.uuid + far;
      if (!batches.has(key)) batches.set(key, { mat: o.material, far, geos: [] });
      batches.get(key).geos.push(o.geometry.clone().applyMatrix4(o.matrixWorld));
    });
    for (const [ox, oz, r, h] of cols) {
      const c = Math.cos(rot), sn = Math.sin(rot);
      obstacles.push({ x: x + (ox * c + oz * sn) * s, z: z + (-ox * sn + oz * c) * s, r: r * s, h: h * s });
    }
  };
  const r = rng(7);
  const COLS = {
    pillar: [[0, 0, 1.7, 9]],
    rock: [[0, 0, 2.7, 3.2]],
    barricade: [[-1.8, 0, 0.8, 1.4], [-0.6, 0, 0.8, 1.4], [0.6, 0, 0.8, 1.4], [1.8, 0, 0.8, 1.4]],
    crate: [[0, 0, 1.0, 1.5]],
    wreck: [[0, -1.5, 2.4, 2.6], [0, 1.5, 2.4, 2.6]],
  };
  const ringOf = (name, n, dist, off, s = 1) => {
    for (let i = 0; i < n; i++) {
      const a = off + (i / n) * Math.PI * 2;
      const x = Math.sin(a) * dist, z = Math.cos(a) * dist;
      place(name, x, z, name === 'barricade' ? a : r() * 6.28, s * (name === 'rock' ? 0.8 + r() * 0.5 : 1), COLS[name]);
    }
  };
  ringOf('barricade', 4, 16, Math.PI / 4 + 0.25);
  ringOf('pillar', 6, 30, Math.PI / 6);
  ringOf('crate', 4, 23, Math.PI / 2 + 0.35);
  ringOf('rock', 7, 44, 0.5);
  ringOf('wreck', 3, 52, 1.9);
  ringOf('crate', 5, 37, 1.1, 1.3);

  // Canyon wall
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2, d = ARENA + 8 + r() * 6;
    place('rock', Math.sin(a) * d, Math.cos(a) * d, r() * 6, 3 + r() * 2.5);
  }
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2 + r() * 0.2, d = 100 + r() * 80;
    place('spire', Math.sin(a) * d, Math.cos(a) * d, r() * 6, 1.0 + r() * 1.3);
  }
  for (const { mat, far, geos } of batches.values()) {
    const mesh = new THREE.Mesh(mergeGeometries(geos), mat);
    mesh.castShadow = !far; mesh.receiveShadow = !far;
    scene.add(mesh);
  }
  return { obstacles, sun };
}

/** Push a circle out of obstacles and keep it inside the arena. Returns true on contact. */
export function collide(p, radius, obstacles) {
  let hit = false;
  for (const o of obstacles) {
    const dx = p.x - o.x, dz = p.z - o.z, min = o.r + radius;
    const d2 = dx * dx + dz * dz;
    if (d2 < min * min) {
      const d = Math.sqrt(d2) || 0.001;
      p.x = o.x + (dx / d) * min; p.z = o.z + (dz / d) * min;
      hit = true;
    }
  }
  const d = Math.hypot(p.x, p.z), max = ARENA - radius;
  if (d > max) { p.x *= max / d; p.z *= max / d; hit = true; }
  return hit;
}

/** Distance along a ray to the first obstacle or the ground. */
export function rayWorld(o, dir, obstacles, maxDist = 300) {
  let best = maxDist;
  if (dir.y < -1e-4) best = Math.min(best, -o.y / dir.y);
  const a = dir.x * dir.x + dir.z * dir.z;
  if (a < 1e-8) return best;
  for (const c of obstacles) {
    const fx = o.x - c.x, fz = o.z - c.z;
    const b = fx * dir.x + fz * dir.z;
    const disc = b * b - a * (fx * fx + fz * fz - c.r * c.r);
    if (disc < 0) continue;
    const t = (-b - Math.sqrt(disc)) / a;
    if (t > 0 && t < best && o.y + dir.y * t < c.h) best = t;
  }
  return best;
}

export function pointBlocked(p, obstacles) {
  if (p.y < 0) return true;
  for (const c of obstacles) {
    if (p.y < c.h && (p.x - c.x) ** 2 + (p.z - c.z) ** 2 < c.r * c.r) return true;
  }
  return false;
}
