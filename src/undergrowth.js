import * as THREE from 'three';
import { rng, SMOOTH } from './util.js';
import { colourFaces, blob, finish } from './foliage.js';

// What grows on the forest floor: bilberry heath with tufts of grass, ferns, and mossy boulders. Each kind is
// one clump, built once from a seed; the forest plants it many times, turned and sized at random.

const BILBERRY = [new THREE.Color('#3b6a2b'), new THREE.Color('#457a30'), new THREE.Color('#33602a'), new THREE.Color('#6b7f2e')];
const BILBERRY_TOP = new THREE.Color('#92bd4e');
const BERRY = new THREE.Color('#2a3563');
const GRASS = [new THREE.Color('#8fa64a'), new THREE.Color('#a3b45a'), new THREE.Color('#6f9040')];
const FERN_BASE = new THREE.Color('#2f5e2c');
const FERN_TIP = new THREE.Color('#72ab46');
const STONE = [new THREE.Color('#86837b'), new THREE.Color('#6f6d68'), new THREE.Color('#7b786f')];
const MOSS = new THREE.Color('#5d8240');

// Blobs for plants are small, so they are cut coarsely; the smooth look gets a little more.
const COARSE = SMOOTH ? -2 : 0;
const GOLDEN = 2.399963;

// A mound of bilberry: a few squat clumps of leaves, lighter on top, and here and there a dark berry.
function leaves(c, up, r) {
  if (r() < 0.05) return c.copy(BERRY);
  c.copy(BILBERRY[Math.floor(r() * BILBERRY.length)]);
  c.lerp(BILBERRY_TOP, Math.max(0, up) * (0.3 + r() * 0.5));
  return c.multiplyScalar((0.82 + 0.18 * (up + 1) / 2) * (0.92 + r() * 0.16));
}

function shrub(parts, x, z, scale, rand) {
  const n = 4;
  for (let i = 0; i < n; i++) {
    const a = i * GOLDEN + rand();
    const reach = i === 0 ? 0 : (0.15 + rand() * 0.2) * scale;
    const rx = (0.2 + rand() * 0.1) * scale;
    const ry = rx * (0.6 + rand() * 0.3);
    parts.push(blob(x + Math.cos(a) * reach, ry * 0.85 + rand() * 0.1 * scale, z + Math.sin(a) * reach, rx, ry, rx * (0.9 + rand() * 0.2), rand, COARSE, leaves));
  }
}

// A tuft of grass: thin blades from one spot, each leaning its own way.
function tuft(parts, x, z, rand) {
  const pos = [];
  for (let i = 0, n = 8 + Math.floor(rand() * 5); i < n; i++) {
    const a = rand() * Math.PI * 2;
    const bx = x + (rand() - 0.5) * 0.18;
    const bz = z + (rand() - 0.5) * 0.18;
    const h = 0.22 + rand() * 0.2;
    const w = 0.022 + rand() * 0.015;
    const lean = 0.05 + rand() * 0.14;
    const dx = Math.cos(a), dz = Math.sin(a);
    pos.push(bx - dz * w, 0, bz + dx * w, bx + dz * w, 0, bz - dx * w, bx + dx * lean, h, bz + dz * lean);
  }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  parts.push(colourFaces(g, (v, c, r) => {
    c.copy(GRASS[Math.floor(r() * GRASS.length)]);
    c.multiplyScalar(0.8 + Math.min(1, v.y / 0.3) * 0.25);
  }, rand));
}

// One arching frond: a strip of quads from its base outward and up, bending over towards the tip. Every other
// row is narrower, so that the edge looks cut into leaflets.
function frond(x, z, heading, len, width, rand) {
  const segs = 4;
  const pitch = 0.75 + rand() * 0.35; // above the horizontal at the base
  const bend = 1.5 + rand() * 0.5; // how far it bends over by the tip
  const dx = Math.cos(heading), dz = Math.sin(heading);
  const rows = [];
  let reach = 0, height = 0.04;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const w = width * (t < 0.35 ? 0.35 + (t / 0.35) * 0.65 : 1 - ((t - 0.35) / 0.65) * 0.95) * (i % 2 ? 0.72 : 1);
    const cx = x + dx * reach, cz = z + dz * reach;
    // The edges lie a little above the midrib: the frond is a shallow trough.
    rows.push([[cx - dz * w / 2, height + w * 0.14, cz + dx * w / 2], [cx + dz * w / 2, height + w * 0.14, cz - dx * w / 2]]);
    const p = pitch - bend * (i + 0.5) / segs;
    reach += Math.cos(p) * len / segs;
    height += Math.sin(p) * len / segs;
  }
  const pos = [];
  for (let i = 0; i < segs; i++) {
    const [l0, r0] = rows[i], [l1, r1] = rows[i + 1];
    pos.push(...l0, ...r0, ...l1, ...r0, ...r1, ...l1);
  }
  const top = Math.max(...rows.map((row) => row[0][1]));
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

// A boulder, gray, with moss on its top and where the sun lies on it.
function rock(c, up, r) {
  c.copy(STONE[Math.floor(r() * STONE.length)]).multiplyScalar(0.85 + r() * 0.3);
  if (up > 0.05 + r() * 0.5) c.lerp(MOSS, 0.5 + r() * 0.45);
}

function boulder(parts, x, z, size, rand, detail) {
  const ry = size * (0.45 + rand() * 0.15);
  // Sunk a third into the ground.
  parts.push(blob(x, ry * 0.4, z, size, ry, size * (0.75 + rand() * 0.3), rand, SMOOTH ? detail - 2 : detail, rock));
}

export const PLANTS = ['heath', 'fern', 'stone'];

// The clump of one kind, from a seed.
export function plant(kind, seed) {
  const rand = rng(seed);
  const parts = [];
  if (kind === 'heath') {
    shrub(parts, 0, 0, 1.2, rand);
    shrub(parts, 0.55, 0.25, 0.9, rand);
    tuft(parts, 0.15, -0.4, rand);
    tuft(parts, -0.5, -0.1, rand);
  } else if (kind === 'fern') {
    rosette(parts, 0, 0, 1.2, rand);
    rosette(parts, 0.5, 0.25, 0.9, rand);
    tuft(parts, -0.45, -0.3, rand);
  } else {
    boulder(parts, 0, 0, 0.55, rand, 1);
    boulder(parts, 0.7, 0.2, 0.28, rand, 0);
    tuft(parts, 0.3, 0.55, rand);
  }
  return finish(parts);
}
