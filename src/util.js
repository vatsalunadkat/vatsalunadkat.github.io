import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { QUALITY } from './quality.js';

// ---- The look, from the page's ?style= setting (a preview switch while the owner chooses).
// smooth: rounder shapes with several times the polygons, smooth shading, ambient occlusion
// (the default, the owner's choice; src/quality.js names it for each kind of machine). low: flat-shaded low poly. toon: cel shading with
// outlines. paint: an oil-paint filter over the low-poly scene.
const asked = new URLSearchParams(globalThis.location?.search ?? '').get('style'); // no page in the node tests
export const FORCED = ['low', 'smooth', 'toon', 'paint'].includes(asked);
export const STYLE = FORCED ? asked : QUALITY.style;
export const SMOOTH = STYLE === 'smooth';
export const TOON = STYLE === 'toon';
// The smooth look's forest has six times the triangles of the plain one. `full` is that forest. `middle` is the plain one's
// shapes with needles and twigs on the trees near the car, for a machine that cannot draw the full one (src/quality.js).
// Both change when a slow machine gives up the full forest (src/fallback.js), and the forest is then built again.
export let DENSE = SMOOTH && QUALITY.forest === 'full';
export let MIDDLE = SMOOTH && QUALITY.forest === 'middle';
export function setForest(kind) {
  DENSE = SMOOTH && kind === 'full';
  MIDDLE = SMOOTH && kind === 'middle';
}
// Flat facets in low poly and under the paint filter; smooth normals otherwise.
export const FLAT = STYLE === 'low' || STYLE === 'paint';
// A segment count, raised for the smooth look.
export const seg = (n, k = 3) => (SMOOTH ? Math.max(n + 1, Math.round(n * k)) : n);

// Cel shading: four flat bands of light.
let gradient = null;
function toonGradient() {
  if (!gradient) {
    gradient = new THREE.DataTexture(new Uint8Array([90, 150, 210, 255]), 4, 1, THREE.RedFormat);
    gradient.minFilter = gradient.magFilter = THREE.NearestFilter;
    gradient.generateMipmaps = false;
    gradient.needsUpdate = true;
  }
  return gradient;
}
// A toon material with the settings a standard or Lambert one would have had;
// the physical ones (roughness, metalness, reflections, flat shading) have no toon meaning.
function toon(color, extra) {
  const { envMap, envMapIntensity, flatShading, ...rest } = extra;
  return new THREE.MeshToonMaterial({ color, gradientMap: toonGradient(), ...rest });
}

// Seeded random numbers (mulberry32): the same seed always gives the same forest.
// state() notes the place in the sequence and seek() goes back to it (see wrapped in tile.js).
export function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.state = () => a;
  next.seek = (place) => { a = place >>> 0; };
  return next;
}

// For the tests: a build can be made to fail half way (`__pp.fail`), to see that the page recovers. `faults[where]`: how
// many more builds of that part throw.
export const faults = {};
export function fault(where) {
  if (!(faults[where] > 0)) return;
  faults[where]--;
  throw new Error(`made to fail: ${where}`);
}

// Runs `build`, which adds to `parent`. If it throws half way, what it added is taken out again and given back, so that
// nothing half built is left.
export function allOrNothing(parent, build) {
  const had = new Set(parent.children);
  try {
    return build();
  } catch (error) {
    for (const added of parent.children.filter((c) => !had.has(c))) {
      added.traverse((o) => {
        o.geometry?.dispose();
        for (const m of [o.material ?? [], o.customDepthMaterial ?? []].flat()) {
          for (const v of Object.values(m)) if (v?.isTexture) v.dispose();
          m.dispose();
        }
        o.shadow?.dispose();
        if (o.isInstancedMesh) o.dispose();
      });
      added.removeFromParent();
    }
    throw error;
  }
}

export const deg = (d) => (d * Math.PI) / 180;
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

// Frame-rate independent approach of a value toward a target.
export const damp = (cur, target, lambda, dt) => target + (cur - target) * Math.exp(-lambda * dt);

// Smooth, never-repeating wobble in about [-1, 1] from a few incommensurate sines.
export function wobble(t, seed = 0) {
  return (
    Math.sin(t * 1.0 + seed * 1.7) * 0.5 +
    Math.sin(t * 2.31 + seed * 3.1) * 0.3 +
    Math.sin(t * 4.79 + seed * 5.3) * 0.2
  );
}

// Materials for the current look, cached by their settings.
const cache = new Map();
// The cache key names a texture by its uuid (stringifying a texture calls its toJSON, which warns).
const keyOf = (extra) => Object.keys(extra).sort()
  .map((k) => { const v = extra[k]; return k + ':' + (v && v.isTexture ? v.uuid : v && v.isColor ? v.getHexString() : String(v)); })
  .join(',');
export function lam(color, extra = {}) {
  const key = 'l' + color + keyOf(extra);
  if (!cache.has(key))
    cache.set(key, TOON ? toon(color, extra) : new THREE.MeshLambertMaterial({ color, flatShading: FLAT, ...extra }));
  return cache.get(key);
}
export function std(color, roughness = 0.6, metalness = 0, extra = {}) {
  const key = 's' + color + '|' + roughness + '|' + metalness + '|' + keyOf(extra);
  if (!cache.has(key))
    cache.set(key, TOON ? toon(color, extra) : new THREE.MeshStandardMaterial({ color, roughness, metalness, flatShading: FLAT, ...extra }));
  return cache.get(key);
}

// A mesh helper: geometry + material at a position, casting and receiving shadows.
export function mesh(geo, mat, x = 0, y = 0, z = 0, parent = null) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  if (parent) parent.add(m);
  return m;
}

// A box; in the smooth look its edges are rounded.
export function box(w, h, d, mat, x, y, z, parent) {
  const r = Math.min(0.025, Math.min(w, h, d) * 0.3);
  const geo = SMOOTH && r > 2e-4 ? new RoundedBoxGeometry(w, h, d, 3, r) : new THREE.BoxGeometry(w, h, d);
  return mesh(geo, mat, x, y, z, parent);
}

// A limb: a cylinder stretched between two points in its parent's space.
// rA is the radius at point a, rB at point b.
const UP = new THREE.Vector3(0, 1, 0);
const tmp = new THREE.Vector3();
export function limb(mat, rA, rB = rA, parent = null, sides = 7) {
  const m = mesh(new THREE.CylinderGeometry(rB, rA, 1, seg(sides), 1), mat, 0, 0, 0, parent);
  return m;
}
export function placeLimb(m, a, b) {
  tmp.subVectors(b, a);
  const len = Math.max(tmp.length(), 1e-4);
  m.position.addVectors(a, b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(UP, tmp.multiplyScalar(1 / len));
  m.scale.set(1, len, 1);
}

// Two-bone IK: from the shoulder toward the target with bone lengths l1 and l2,
// bending toward the pole direction. Writes the elbow and the reached hand point.
const d = new THREE.Vector3();
const perp = new THREE.Vector3();
export function solveIK(shoulder, target, l1, l2, pole, outElbow, outHand) {
  d.subVectors(target, shoulder);
  const raw = d.length();
  const dist = clamp(raw, Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-3);
  d.multiplyScalar(1 / Math.max(raw, 1e-6));
  const along = (l1 * l1 + dist * dist - l2 * l2) / (2 * dist);
  const h = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  perp.copy(pole).addScaledVector(d, -pole.dot(d)).normalize();
  outElbow.copy(shoulder).addScaledVector(d, along).addScaledVector(perp, h);
  outHand.copy(shoulder).addScaledVector(d, dist);
}

// A canvas-backed texture, drawn once by `draw(ctx, w, h)`.
export function canvasTexture(w, h, draw, { repeat = [1, 1], aniso = 8 } = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = aniso;
  return t;
}

// Paint vertex colours onto a non-indexed geometry, one colour per face,
// with a little random variation so flat faces read as low-poly.
export function paint(geo, color, jitter = 0.06, rand = Math.random) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const n = g.attributes.position.count;
  const cols = new Float32Array(n * 3);
  const c = new THREE.Color(color);
  const tmpc = new THREE.Color();
  for (let i = 0; i < n; i += 3) {
    const k = 1 + (rand() * 2 - 1) * jitter;
    tmpc.setRGB(c.r * k, c.g * k, c.b * k);
    for (let j = 0; j < 3; j++) cols.set([tmpc.r, tmpc.g, tmpc.b], (i + j) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return g;
}

// Merge the static meshes under `root` into one mesh per material, to save draw calls.
// A node marked `userData.live` (it moves, or is placed every frame) is left as it is, with
// everything under it; so is any mesh off layer 0, transparent, textured or vertex-coloured.
export function bakeStatic(root) {
  root.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const m = new THREE.Matrix4();
  const groups = new Map();
  const baked = [];
  (function walk(node) {
    for (const c of node.children) {
      if (c.userData.live) continue;
      const mat = c.material;
      if (c.isMesh && !c.isInstancedMesh && c.children.length === 0 && c.layers.mask === 1 && c.renderOrder === 0
        && !Array.isArray(mat) && !mat.map && !mat.transparent && !mat.vertexColors) {
        const key = `${mat.uuid}|${c.castShadow}|${c.receiveShadow}`;
        if (!groups.has(key)) groups.set(key, { mat, cast: c.castShadow, receive: c.receiveShadow, geos: [] });
        const g = c.geometry.index ? c.geometry.toNonIndexed() : c.geometry.clone();
        for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
        g.applyMatrix4(m.multiplyMatrices(inv, c.matrixWorld));
        groups.get(key).geos.push(g);
        baked.push(c);
      } else walk(c);
    }
  })(root);
  for (const c of baked) c.removeFromParent();
  for (const { mat, cast, receive, geos } of groups.values()) {
    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    root.add(mesh);
  }
  return { meshes: baked.length, into: groups.size };
}
