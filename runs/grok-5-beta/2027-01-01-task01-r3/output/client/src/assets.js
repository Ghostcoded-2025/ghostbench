import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const MODEL_NAMES = ['arms', 'clone_trooper', 'blaster', 'shotgun', 'sniper_rifle', 'rocket_launcher',
  'battle_droid', 'super_battle_droid', 'droideka', 'charging_droid', 'bomber', 'crab', 'sniper', 'swarm',
  'grievous', 'commander', 'pillar', 'crate', 'barricade', 'rock', 'wall', 'spire', 'generator', 'pickup'];

const models = {};
export const solidMat = new THREE.MeshLambertMaterial({ vertexColors: true });
export const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });

function bake(mesh, matrix) {
  const src = mesh.geometry;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', src.attributes.position.clone());
  g.setAttribute('normal', src.attributes.normal.clone());
  g.setIndex(src.index.clone());
  if (matrix) g.applyMatrix4(matrix);
  const m = mesh.material;
  const glow = m.emissive && m.emissive.getHex() !== 0;
  const c = glow ? m.emissive : m.color;
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return { g, glow };
}

function merged(list) {
  const out = new THREE.Group();
  for (const glow of [false, true]) {
    const gs = list.filter((x) => x.glow === glow).map((x) => x.g);
    if (!gs.length) continue;
    const mesh = new THREE.Mesh(mergeGeometries(gs), glow ? glowMat : solidMat);
    mesh.userData.glow = glow;
    mesh.castShadow = !glow;
    out.add(mesh);
  }
  return out;
}

/** Collapse each named glTF part into one lit + one emissive draw call. */
function prepare(scene) {
  const root = scene.children[0];
  const out = new THREE.Group();
  for (const part of root.children) {
    const list = [];
    part.traverse((o) => { if (o.isMesh) list.push(bake(o)); });
    const g = merged(list);
    g.name = part.name;
    g.position.copy(part.position);
    out.add(g);
  }
  return out;
}

export function loadModels() {
  const loader = new GLTFLoader();
  return Promise.all(MODEL_NAMES.map((n) =>
    loader.loadAsync(`${import.meta.env.BASE_URL}models/${n}.glb`).then((gltf) => { models[n] = prepare(gltf.scene); })));
}

export const model = (name) => (models[name] ? models[name].clone() : null);

/** Merge many placed static props into a single pair of meshes. */
export function mergeStatic(placements) {
  const list = [];
  for (const { name, matrix } of placements) {
    const m = models[name];
    m.updateMatrixWorld(true);
    m.traverse((o) => {
      if (!o.isMesh) return;
      const g = o.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(matrix, o.matrixWorld));
      list.push({ g, glow: o.userData.glow });
    });
  }
  return merged(list);
}
