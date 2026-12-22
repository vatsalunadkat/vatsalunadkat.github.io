// Japanese cherry trees in blossom, for the sakura scene (src/scenes/sakura.js): short dark trunks that lean and fork
// low into crooked limbs, a low, wide crown of many small clumps with sky between them, and on the big ones a long limb
// that reaches out over the road. Each clump is a few ragged pads at a distance and, close to the car, single five-cornered
// blossoms, swapped by distance as the pines' needles are (src/foliage.js). Under them grass, and the petals fallen in it.
import * as THREE from 'three';
import { rng, DENSE as SMOOTH, MIDDLE, FLAT } from './util.js'; // SMOOTH here: the forest of the smooth look
import { colourFaces, pad, assemble, fineParts, corner, twig } from './foliage.js';
import { plant } from './undergrowth.js';

const col = (hex) => new THREE.Color(hex);
// The blossom: three pinks and a near white, and the deeper rose of the shade inside a crown.
const TONES = [col('#fbd3e0'), col('#f3a9c4'), col('#e27fa6'), col('#fff1f3')];
const SHARE = [0.36, 0.33, 0.13, 0.18];
const SHADE = col('#b2567f');
const HEART = col('#c24a78');
const BARK = col('#43302e');
const BARK_BAND = col('#6e5250'); // the cherry's pale bands round its bark
const GOLDEN = 2.399963;

function tone(rand) {
  let r = rand();
  for (let i = 0; i < TONES.length; i++) if ((r -= SHARE[i]) <= 0) return TONES[i];
  return TONES[0];
}

// A tapered length of limb from one point to another, banded as cherry bark is.
const UP = new THREE.Vector3(0, 1, 0);
function limb(from, to, r0, r1, sides, rand) {
  const d = new THREE.Vector3().subVectors(to, from);
  const len = d.length();
  const g = new THREE.CylinderGeometry(r1, r0, len * 1.04, sides, Math.max(1, Math.round(len * (SMOOTH ? 2.2 : 1))), true).translate(0, len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()));
  g.translate(from.x, from.y, from.z);
  return colourFaces(g, (v, c, r) => {
    const band = Math.sin(v.y * 23 + v.x * 3) > 0.82 ? 1 : 0;
    c.copy(BARK).lerp(BARK_BAND, band * 0.8).multiplyScalar(0.8 + r() * 0.4);
  }, rand);
}

// A petal's points, as turns of its fifth and distances: two shoulders and the cleft to the next.
const SHAPE = [[-0.29, 0.95], [0.29, 0.95], [0.5, 0.5]];

// One blossom: five petals round a deeper heart, seen from both sides, shrinking to its own middle as the pads take over.
function blossom(f, rand, at, r, colour, normal, facing) {
  const u = new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).cross(facing).normalize();
  const v = facing.clone().cross(u).normalize();
  const heart = colour.clone().lerp(HEART, 0.6);
  const add = (p, c) => corner(f, p, c, normal, at, p.clone().sub(at));
  const middle = add(at.clone(), heart);
  const turn = rand() * 6.2832;
  // Round each petal: its two shoulders, broad, and the cleft between it and the next.
  const rim = [];
  for (let i = 0; i < 5; i++) {
    for (const [off, d] of SHAPE) {
      const a = turn + (i + off) * 1.2566;
      rim.push(add(at.clone().addScaledVector(u, Math.cos(a) * r * d).addScaledVector(v, Math.sin(a) * r * d), colour));
    }
  }
  for (let i = 0; i < rim.length; i++) {
    const [a, b] = [rim[i], rim[(i + 1) % rim.length]];
    f.index.push(middle, a, b, middle, b, a);
  }
}

// A clump of blossom about `at`, `size` across to either side. `dim`: 0 at the lit outside of the crown, 1 deep inside.
function clump(pads, rand, { at, size, dim }, near, far) {
  const main = tone(rand);
  const mid = { x: at.x, y: at.y, z: at.z, r: size };
  const count = far ? 2 : SMOOTH ? 4 : 3;
  const points = far ? 8 : SMOOTH || MIDDLE ? 10 : 6;
  const turn = rand() * 6.2832;
  for (let i = 0; i < count; i++) {
    const a = turn + (i * 6.2832) / count;
    const d = size * (i === 0 ? 0 : 0.45 + rand() * 0.4);
    const r = size * (far ? 0.72 : i === 0 ? 0.56 : 0.4 + rand() * 0.14);
    const spec = {
      x: at.x + Math.cos(a) * d, y: at.y + (rand() - 0.5) * size * 0.6, z: at.z + Math.sin(a) * d, r,
      thick: r * 0.7, tilt: (rand() - 0.5) * 1.1, turn: rand() * 6.2832, points, mid, notch: 0.62, swap: !!near,
    };
    const own = main.clone().multiplyScalar(0.94 + rand() * 0.12);
    pads.push(pad(spec, rand, (c, where) => {
      c.copy(own);
      if (where === 'under') c.lerp(SHADE, 0.55 + dim * 0.3);
      else if (where === 'notch') c.lerp(SHADE, 0.2 + dim * 0.45);
      else c.lerp(SHADE, dim * 0.35);
    }));
  }
  if (!near) return;
  const n = Math.round((SMOOTH ? 32 : MIDDLE ? 7 : 9) * THREE.MathUtils.clamp(size * size, 0.45, 1.5));
  const grow = SMOOTH ? 1 : MIDDLE ? 1.75 : 1.7;
  const p = new THREE.Vector3(), out = new THREE.Vector3(), normal = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    // Spread through a squat ball, most of them toward its outside, so that sky shows between them.
    const y = near.rand() * 2 - 1, a = near.rand() * 6.2832, round = Math.sqrt(1 - y * y);
    out.set(Math.cos(a) * round, y, Math.sin(a) * round);
    const deep = near.rand() ** 0.55;
    p.set(at.x + out.x * size * 1.05 * deep, at.y + out.y * size * 0.68 * deep, at.z + out.z * size * 1.05 * deep);
    const colour = (near.rand() < 0.72 ? main : tone(near.rand)).clone().lerp(SHADE, Math.max(0, (1 - deep) * 0.7 + dim * 0.35 - out.y * 0.2)).multiplyScalar(0.94 + near.rand() * 0.14);
    normal.set(p.x - at.x, (p.y - at.y) * 1.4 + size * 0.45, p.z - at.z).normalize();
    out.x += (near.rand() - 0.5);
    out.z += (near.rand() - 0.5);
    blossom(near.fine, near.rand, p.clone(), (0.078 + near.rand() * 0.038) * grow, colour, normal.clone(), out.normalize());
  }
}

// The kinds: how high the trunk forks, how many limbs, how far out and how high they end, how big the clumps.
const KINDS = {
  tall: { fork: 2.0, limbs: 4, reach: [2.4, 4.6], top: [3.9, 6.3], size: 1.22, trunk: 0.27, extra: 15, over: true },
  mid: { fork: 1.5, limbs: 4, reach: [1.6, 3.4], top: [3.3, 5.0], size: 1.1, trunk: 0.19, extra: 11 },
  young: { fork: 1.3, limbs: 3, reach: [0.7, 1.6], top: [2.7, 3.7], size: 0.72, trunk: 0.09, extra: 4 },
};

export function cherry(kind, seed, far = false) {
  const rand = rng(seed);
  const k = KINDS[kind];
  const solid = [];
  const pads = [];
  const near = far ? null : { fine: fineParts(), rand: rng(seed + 7000) };
  const sides = far ? 3 : SMOOTH ? 8 : 5;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  // It leans, well over to one side, and its trunk is crooked on the way.
  const way = rand() * 6.2832, over = 0.4 + rand() * 1.1;
  const lean = V(Math.cos(way) * over, 0, Math.sin(way) * over);
  const fork = V(lean.x, k.fork * (0.8 + rand() * 0.45), lean.z);
  const knee = V(lean.x * 0.25 + (rand() - 0.5) * 0.45, fork.y * 0.55, lean.z * 0.25 + (rand() - 0.5) * 0.45);
  solid.push(limb(V(0, -0.05, 0), knee, k.trunk * 1.25, k.trunk * 0.9, far ? 5 : sides + 2, rand));
  solid.push(limb(knee, fork, k.trunk * 0.9, k.trunk * 0.78, far ? 5 : sides + 2, rand));
  const bunch = (at, size, dim) => clump(pads, rand, { at, size, dim }, near, far);

  const first = rand() * 6.2832;
  const ends = [];
  for (let i = 0; i < k.limbs; i++) {
    const a = first + (i * 6.2832) / k.limbs + (rand() - 0.5) * 0.7;
    const out = k.reach[0] + rand() * (k.reach[1] - k.reach[0]);
    const end = V(fork.x + lean.x * 0.4 + Math.cos(a) * out, k.top[0] + rand() * (k.top[1] - k.top[0]), fork.z + lean.z * 0.4 + Math.sin(a) * out);
    const elbow = fork.clone().lerp(end, 0.4 + rand() * 0.2).add(V((rand() - 0.5) * 1.3, (end.y - fork.y) * 0.2 + (rand() - 0.5) * 0.7, (rand() - 0.5) * 1.3));
    const thick = 0.75 + rand() * 0.5; // no two limbs of a size
    solid.push(limb(fork, elbow, k.trunk * 0.62 * thick, k.trunk * 0.34 * thick, sides, rand));
    solid.push(limb(elbow, end, k.trunk * 0.34 * thick, 0.025, far ? 3 : SMOOTH ? 6 : 4, rand));
    ends.push({ elbow, end });
    bunch(end, k.size * (0.8 + rand() * 0.3), 0);
    bunch(elbow.clone().lerp(end, 0.45 + rand() * 0.2).add(V(0, 0.35, 0)), k.size * (0.8 + rand() * 0.35), 0.15);
    // A side branch off the elbow, and its clump.
    const side = a + (rand() < 0.5 ? -1 : 1) * (0.8 + rand() * 0.5);
    const tip = elbow.clone().add(V(Math.cos(side) * out * 0.45, 0.3 + rand() * 1.0, Math.sin(side) * out * 0.45));
    if (!far) solid.push(limb(elbow, tip, k.trunk * 0.26, 0.02, 4, rand));
    if (!far || i % 2) bunch(tip, k.size * (0.65 + rand() * 0.3), 0.1);
    if (near) {
      // A few short twigs out of the clump, dark among the blossom.
      for (let t = 0; t < 2; t++) {
        const to = end.clone().add(V((rand() - 0.5) * k.size * 1.3, rand() * k.size * 0.5, (rand() - 0.5) * k.size * 1.3));
        twig(near.fine, end, to, 0.012, BARK);
      }
    }
  }
  // The crown's middle and what fills between the limbs: deeper in, so darker.
  for (let i = 0; i < (far ? Math.ceil(k.extra / 3) : k.extra); i++) {
    const { elbow, end } = ends[i % ends.length];
    const at = elbow.clone().lerp(end, rand()).add(V((rand() - 0.5) * k.size * 2, 0.2 + rand() * k.size, (rand() - 0.5) * k.size * 2));
    bunch(at, k.size * (0.6 + rand() * 0.4), 0.2 + rand() * 0.4);
  }
  // The long limb, along +x: the planting turns it toward the road (src/pines.js). All of it stays well over the car.
  if (k.over) {
    const a = V(fork.x + 2.2, 4.9 + rand() * 0.6, fork.z + (rand() - 0.5));
    const b = V(fork.x + 4.6, 5.5 + rand() * 0.5, fork.z + (rand() - 0.5) * 1.6);
    const c = V(fork.x + 6.6, 4.9 + rand() * 0.4, fork.z + (rand() - 0.5) * 2.2);
    solid.push(limb(fork, a, k.trunk * 0.6, k.trunk * 0.4, sides, rand));
    solid.push(limb(a, b, k.trunk * 0.4, k.trunk * 0.22, far ? 3 : 6, rand));
    solid.push(limb(b, c, k.trunk * 0.22, 0.02, far ? 3 : 4, rand));
    for (const [from, to, n] of [[a, b, 3], [b, c, 4]]) {
      for (let i = 0; i < (far ? 1 : n); i++) {
        const at = from.clone().lerp(to, (i + 0.3 + rand() * 0.5) / n).add(V((rand() - 0.5) * 0.5, 0.15 + (rand() - 0.4) * 0.7, (rand() - 0.5) * 1.7));
        bunch(at, k.size * (far ? 1 : 0.55 + rand() * 0.3), rand() * 0.2);
      }
    }
    bunch(c, k.size * 0.6, 0); // no limb ends bare
  }
  return assemble(solid, pads, near?.fine);
}

// ---- The ground under them: two tufts of grass and a drift of fallen petals.
function drift(seed) {
  const rand = rng(seed);
  const pos = [];
  for (let i = 0, n = SMOOTH ? 90 : 45; i < n; i++) {
    const a = rand() * 6.2832, d = 0.9 * rand() ** 0.7;
    const x = Math.cos(a) * d, z = Math.sin(a) * d, y = 0.035 + rand() * 0.025;
    const t = rand() * 6.2832, l = 0.035 + rand() * 0.025;
    const [c, s] = [Math.cos(t) * l, Math.sin(t) * l];
    pos.push(x + c, y, z + s, x - s * 0.7, y + 0.008, z + c * 0.7, x + s * 0.7, y - 0.006, z - c * 0.7);
  }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return assemble([colourFaces(g, (v, c, r) => c.copy(TONES[r() < 0.5 ? 0 : r() < 0.6 ? 1 : 3]).multiplyScalar(0.8 + r() * 0.2), rand)], []);
}

// The low sun comes through blossom: what is pale glows a little of itself, and much more when she looks toward the sun
// through it. The dark bark does not.
function bloom(material) {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>
  #if NUM_DIR_LIGHTS > 0
  {
    float through = pow(max(dot(-geometryViewDir, directionalLights[0].direction), 0.0), 3.0);
    totalEmissiveRadiance += smoothstep(0.12, 0.35, diffuseColor.r) * diffuseColor.rgb * (vec3(0.3, 0.22, 0.24) + through * vec3(0.55, 0.36, 0.26));
  }
  #endif`);
  };
  material.customProgramCacheKey = () => `${key}|blossom`;
}

// What src/pines.js plants in the pines' place.
export const CHERRIES = {
  id: 'cherry',
  tree: cherry,
  plants: ['grass', 'long grass', 'petals'],
  // The grass is short here, under the trees.
  plant: (i, seed) => (i === 2 ? drift(seed) : plant('tussock', seed + i * 17).scale(0.75, i ? 0.6 : 0.42, 0.75)),
  dress: bloom,
  // Cherries stand further apart than pines, and each is wide.
  spacing: (d) => (d < 30 ? 7.2 : d < 100 ? 9.5 : 13),
  openings: 0.08,
  twins: 0.06,
  thickets: 1,
  // Along both sides of the road a loose row of the big ones, their long limbs out over it.
  avenue: { every: 14, from: 1.4, to: 3.2 },
  // Which way a tree by the road is turned: its long limb (+x) toward the road, a little either way.
  face: (side, d, rand) => (d < 9 ? (side > 0 ? Math.PI : 0) + (rand - 0.5) * 0.9 : null),
};
