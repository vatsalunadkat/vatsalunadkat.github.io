import * as THREE from 'three';
import { rng, DENSE as SMOOTH } from './util.js'; // SMOOTH here: the forest of the smooth look
import { colourFaces, pad, assemble, fineParts, leaf, twig } from './foliage.js';

// What grows on the forest floor: bilberry heath with tufts of grass, ferns, and tussocks of grass. Each kind is
// one clump, built once from a seed; the forest plants it many times, turned and sized at random.

const BILBERRY = [new THREE.Color('#4d7d2e'), new THREE.Color('#5d8c32'), new THREE.Color('#42702e'), new THREE.Color('#7d8c34')];
const BILBERRY_TOP = new THREE.Color('#a3c452');
const BILBERRY_UNDER = new THREE.Color('#2c4a1f');
const GRASS = [new THREE.Color('#8fa64a'), new THREE.Color('#b0b862'), new THREE.Color('#6f9040')];
const FERN_BASE = new THREE.Color('#3a6a30');
const FERN_TIP = new THREE.Color('#86b84a');

const GOLDEN = 2.399963;
// Asked at every build: it follows the forest being built (src/util.js).
const sprigPoints = () => (SMOOTH ? 8 : 6);

// One sprig of bilberry: a small ragged pad of leaves, lighter on top.
function leaves(rand) {
  const green = BILBERRY[Math.floor(rand() * BILBERRY.length)];
  const lift = 0.3 + rand() * 0.5;
  return (c, where) => {
    c.copy(green);
    if (where === 'top') c.lerp(BILBERRY_TOP, lift);
    else if (where === 'under') c.lerp(BILBERRY_UNDER, 0.6);
    else c.lerp(BILBERRY_UNDER, where === 'notch' ? 0.3 : 0);
  };
}

// Close to the car a sprig is drawn as its own small leaves instead, a low open mound of them.
const LEAVES = { count: 18, long: 0.11, wide: 0.056, stems: 2 };
const STEM = new THREE.Color('#4c5c2a');

function sprig(fine, rand, { x, y, z, r, thick }, paint) {
  const at = new THREE.Vector3(), colour = new THREE.Color();
  const up = new THREE.Vector3();
  for (let i = 0; i < LEAVES.stems; i++) {
    const a = i * GOLDEN * 2 + rand() * 2;
    at.set(x + Math.cos(a) * r * 0.6, y + thick * 0.3, z + Math.sin(a) * r * 0.6);
    twig(fine, new THREE.Vector3(x + (rand() - 0.5) * r * 0.3, 0, z + (rand() - 0.5) * r * 0.3), at, 0.012, STEM);
  }
  for (let i = 0; i < LEAVES.count; i++) {
    const a = i * GOLDEN + rand();
    const out = Math.sqrt((i + rand()) / LEAVES.count);
    const deep = rand(); // most on the dome, some down inside it
    const height = (y + thick * 0.6 * (1 - out * out)) * (deep < 0.3 ? 0.35 + deep : 0.85 + rand() * 0.3);
    at.set(x + Math.cos(a) * r * out, Math.max(0.015, height), z + Math.sin(a) * r * out);
    paint(colour, deep < 0.3 ? 'notch' : rand() < 0.3 ? 'top' : 'tip', rand);
    up.set(Math.cos(a) * out * 0.7, 1, Math.sin(a) * out * 0.7).normalize();
    leaf(fine, rand, at, LEAVES.long * (0.8 + rand() * 0.4), LEAVES.wide * (0.8 + rand() * 0.4), colour, up);
  }
}

// The plain looks cannot afford the two forms, so their sprig is one form at every distance: a few leaves, each one
// triangle, as many triangles as a pad would be.
function roughSprig(solid, rand, { x, y, z, r }, paint) {
  const pos = [];
  for (let i = 0, points = sprigPoints(); i < points; i++) {
    const a = i * GOLDEN + rand();
    const out = Math.sqrt((i + 0.5) / points) * r * 0.9;
    const cx = x + Math.cos(a) * out, cz = z + Math.sin(a) * out, cy = Math.max(0.05, y + (rand() - 0.5) * r * 0.5);
    const turn = rand() * Math.PI * 2, long = 0.16 + rand() * 0.07, wide = long * 0.65;
    const ux = Math.cos(turn) * long / 2, uz = Math.sin(turn) * long / 2, vx = -Math.sin(turn) * wide / 2, vz = Math.cos(turn) * wide / 2;
    pos.push(cx + ux, cy + (rand() - 0.5) * 0.06, cz + uz, cx - ux - vx, cy, cz - uz - vz, cx - ux + vx, cy + (rand() - 0.5) * 0.06, cz - uz + vz);
  }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  solid.push(colourFaces(g, (v, c) => paint(c, rand() < 0.6 ? 'top' : 'notch', rand), rand));
}

// A patch of bilberry, `radius` across to either side: sprigs close together, taller in the middle, loose at its edge.
function shrub({ solid, pads, near }, x, z, radius, rand, n) {
  const mid = { x, y: 0, z, r: radius * 0.6 };
  for (let i = 0; i < n; i++) {
    const a = i * GOLDEN + rand();
    const out = Math.sqrt((i + 0.3) / n);
    const r = radius * (0.28 + rand() * 0.16);
    const y = 0.07 + (1 - out * 0.8) * radius * (0.2 + rand() * 0.25);
    const spec = { x: x + Math.cos(a) * radius * out, y, z: z + Math.sin(a) * radius * out, r, thick: r * 0.7, tilt: (rand() - 0.3) * 0.6, turn: Math.PI / 2 - a, points: sprigPoints(), mid, notch: 0.8, bristle: 0.7, swap: true };
    const paint = leaves(rand);
    if (!SMOOTH) roughSprig(solid, rand, spec, paint);
    else {
      pads.push(pad(spec, rand, paint));
      sprig(near.fine, near.rand, spec, paint);
    }
  }
}

// A tuft of grass: thin blades from one spot, each leaning its own way.
function tuft(parts, x, z, rand, size = 1) {
  const pos = [];
  for (let i = 0, n = 8 + Math.floor(rand() * 5); i < n; i++) {
    const a = rand() * Math.PI * 2;
    const bx = x + (rand() - 0.5) * 0.18 * size;
    const bz = z + (rand() - 0.5) * 0.18 * size;
    const h = (0.22 + rand() * 0.2) * size;
    const w = (0.022 + rand() * 0.015) * size;
    const lean = (0.05 + rand() * 0.14) * size;
    const dx = Math.cos(a), dz = Math.sin(a);
    pos.push(bx - dz * w, 0, bz + dx * w, bx + dz * w, 0, bz - dx * w, bx + dx * lean, h, bz + dz * lean);
  }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  parts.push(colourFaces(g, (v, c, r) => {
    c.copy(GRASS[Math.floor(r() * GRASS.length)]);
    c.multiplyScalar(0.8 + Math.min(1, v.y / 0.3) * 0.25);
  }, rand));
}

// One arching frond: a thin rib from its base outward and up, bending over towards the tip, with narrow leaflets
// standing out along both its sides.
function frond(x, z, heading, len, width, rand) {
  const PAIRS = SMOOTH ? 8 : 4; // of leaflets; it follows the forest being built
  const pitch = 0.75 + rand() * 0.35; // above the horizontal at the base
  const bend = 1.5 + rand() * 0.5; // how far it bends over by the tip
  const dx = Math.cos(heading), dz = Math.sin(heading);
  const rib = [];
  let reach = 0, height = 0.04;
  for (let i = 0; i <= PAIRS; i++) {
    rib.push(new THREE.Vector3(x + dx * reach, height, z + dz * reach));
    const p = pitch - bend * (i + 0.5) / PAIRS;
    reach += Math.cos(p) * len / PAIRS;
    height += Math.sin(p) * len / PAIRS;
  }
  const side = new THREE.Vector3(-dz, 0, dx);
  const pos = [];
  const tri = (...points) => points.forEach((v) => pos.push(v.x, v.y, v.z));
  for (let i = 0; i < PAIRS; i++) {
    const a = rib[i], b = rib[i + 1], t = (i + 0.5) / PAIRS;
    const w = width * (t < 0.35 ? 0.55 + (t / 0.35) * 0.45 : 1 - ((t - 0.35) / 0.65) * 0.8) * 0.62;
    tri(a.clone().addScaledVector(side, 0.006), a.clone().addScaledVector(side, -0.006), b);
    for (const way of [-1, 1]) {
      const tip = a.clone().lerp(b, 1.1).addScaledVector(side, way * w);
      tip.y += w * 0.14; // the frond is a shallow trough
      tri(a, a.clone().lerp(b, 0.75), tip);
    }
  }
  const top = Math.max(...rib.map((v) => v.y));
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return colourFaces(g, (v, c, r) => {
    c.copy(FERN_BASE).lerp(FERN_TIP, THREE.MathUtils.clamp(v.y / top, 0, 1) ** 0.8);
    c.multiplyScalar(0.9 + r() * 0.2);
  }, rand);
}

// A rosette of fronds round one spot, spread by the golden angle.
function rosette(parts, x, z, scale, rand) {
  const n = 7 + Math.floor(rand() * 3);
  for (let i = 0; i < n; i++) {
    parts.push(frond(x, z, i * GOLDEN + rand() * 0.4, (0.5 + rand() * 0.25) * scale, (0.14 + rand() * 0.06) * scale, rand));
  }
}

export const PLANTS = ['heath', 'fern', 'tussock'];

// The clump of one kind, from a seed.
export function plant(kind, seed) {
  const rand = rng(seed);
  const solid = [];
  const pads = [];
  const near = { fine: fineParts(), rand: rng(seed + 7000) };
  if (kind === 'heath') {
    shrub({ solid, pads, near }, 0, 0, 0.62, rand, 12);
    shrub({ solid, pads, near }, 0.8, 0.3, 0.42, rand, 8);
    shrub({ solid, pads, near }, -0.4, 0.66, 0.34, rand, 6);
    tuft(solid, 0.3, -0.55, rand);
    tuft(solid, -0.7, -0.15, rand);
  } else if (kind === 'fern') {
    rosette(solid, 0, 0, 1, rand);
    rosette(solid, 0.55, 0.25, 0.7, rand);
    tuft(solid, -0.45, -0.3, rand);
  } else {
    tuft(solid, 0, 0, rand, 1.7);
    tuft(solid, 0.45, 0.3, rand, 1.4);
    tuft(solid, -0.35, 0.3, rand, 1.5);
    tuft(solid, 0.15, -0.4, rand, 1.2);
    tuft(solid, 0.8, -0.25, rand, 1);
  }
  return assemble(solid, pads, near.fine);
}
