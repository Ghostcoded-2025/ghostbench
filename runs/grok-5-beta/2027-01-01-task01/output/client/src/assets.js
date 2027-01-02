import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const MODEL_NAMES = ['battle_droid', 'super_droid', 'droideka', 'charger', 'bomber', 'crab', 'sniper_droid',
  'swarm', 'grievous', 'commander', 'clone_trooper', 'arms', 'blaster', 'shotgun', 'sniper', 'rocket',
  'pillar', 'crate', 'rock', 'barricade', 'debris', 'tower'];

const litMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.25 });
const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });

// Bake each part's glTF materials into vertex colours so a part costs at most two draw calls.
function bakePart(node) {
  const meshes = [];
  node.traverse((o) => o.isMesh && meshes.push(o));
  const buckets = { lit: [], glow: [] };
  for (const m of meshes) {
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    const mat = m.material;
    const glow = mat.emissive && mat.emissive.getHex() !== 0;
    const c = glow ? mat.emissive.clone().multiplyScalar(1.6) : mat.color;
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    buckets[glow ? 'glow' : 'lit'].push(g);
  }
  const part = new THREE.Group();
  part.name = node.name;
  part.position.copy(node.position);
  for (const [k, mat] of [['lit', litMat], ['glow', glowMat]]) {
    if (!buckets[k].length) continue;
    const mesh = new THREE.Mesh(mergeGeometries(buckets[k]), mat);
    mesh.castShadow = k === 'lit';
    mesh.receiveShadow = k === 'lit';
    mesh.userData.lit = k === 'lit';
    part.add(mesh);
  }
  return part;
}

export async function loadModels(onProgress) {
  const loader = new GLTFLoader();
  const models = {};
  let done = 0;
  await Promise.all(MODEL_NAMES.map(async (name) => {
    const gltf = await loader.loadAsync(`${import.meta.env.BASE_URL}models/${name}.glb`);
    const root = new THREE.Group();
    root.name = name;
    for (const child of gltf.scene.children) root.add(bakePart(child));
    models[name] = root;
    onProgress?.(++done / MODEL_NAMES.length);
  }));
  return models;
}

/** Clone a model with its own lit material so it can flash independently. */
export function instantiate(models, name, ownMaterial = true) {
  const obj = models[name].clone();
  const parts = {};
  const mat = ownMaterial ? litMat.clone() : litMat;
  for (const p of obj.children) {
    parts[p.name] = p;
    for (const m of p.children) if (m.userData.lit) m.material = mat;
  }
  return { obj, parts, mat };
}
