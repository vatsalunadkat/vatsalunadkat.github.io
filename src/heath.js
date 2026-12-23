// What grows on the moor, planted by src/pines.js in place of a forest: mounds of heather and gorse, boulders, and here and there a
// thorn tree bent by the wind; on the floor heather, straw grass and bracken gone brown.
import * as THREE from 'three';
import { rng, DENSE, MIDDLE } from './util.js';
import { colourFaces, pad, assemble, fineParts, leaf, needle } from './foliage.js';
import { plant } from './undergrowth.js';

const HEATHER = ['#75506c', '#86607a', '#5f4459', '#5f553c'].map((c) => new THREE.Color(c));
const HEATHER_LOW = new THREE.Color('#3b3a24');
const STRAW = new THREE.Color('#85774c');
const BRACKEN = new THREE.Color('#8a5428');
const STONE = new THREE.Color('#77787a');
const LICHEN = new THREE.Color('#98977c');
const BARK = new THREE.Color('#4d453d');
const THORN = ['#4d5a34', '#5c6638', '#424e30'].map((c) => new THREE.Color(c));
const GOLDEN = 2.399963;
const UP = new THREE.Vector3(0, 1, 0);

// Close to the car a pad is drawn as its own small leaves instead (foliage.js), and the plain looks keep their pads: how many leaves to a pad.
const leavesOf = (many) => (DENSE ? many : MIDDLE ? Math.round(many / 2) : 0);

// The ground hides nothing that lies under it (its material writes no depth, src/world.js), so what is sunk in it is cut off flat there.
function cutOff(g) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, Math.max(-0.01, p.getY(i)));
  return g;
}

// `n` leaves about a pad, over a round of `r` about (x, z): `height(x, z)` is where the plant's own surface is there, some lie `deep` under it.
// `below`: seen from under it too, as the crown of a tree is from the car.
function strew(fine, rand, n, { x, z, r }, height, deep, long, own, dark, below = false) {
  const at = new THREE.Vector3(), up = new THREE.Vector3(), colour = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const a = i * GOLDEN + rand();
    const out = Math.sqrt((i + rand()) / n) * r;
    const under = rand() ** 2;
    at.set(x + Math.cos(a) * out, 0, z + Math.sin(a) * out);
    at.y = Math.max(0.03, height(at.x, at.z) - under * deep + (rand() - 0.5) * 0.06);
    colour.copy(own).lerp(dark, under * 0.8).multiplyScalar(0.85 + rand() * 0.35);
    up.set((Math.cos(a) * out) / r * 0.5, 1, (Math.sin(a) * out) / r * 0.5).normalize();
    leaf(fine, rand, at, long * (0.75 + rand() * 0.5), long * 0.5 * (0.75 + rand() * 0.5), colour, up);
    if (below) fine.index.push(...fine.index.slice(-6).reverse());
  }
}

// `n` spikes of heather all over a dome `R` across, standing out from it: dark at the foot, in flower at the tip.
function spikes(fine, rand, n, R, dome) {
  const root = new THREE.Vector3(), out = new THREE.Vector3(), foot = new THREE.Color(), tip = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const a = i * GOLDEN + rand(), far = ((i + rand()) / n) ** 0.42; // closest together at the rim, where they are seen from the side
    root.set(Math.cos(a) * R * far, 0, Math.sin(a) * R * far);
    root.y = Math.max(0.05, dome(root.x, root.z) - 0.08); // the foot is drawn wider with distance: that much over the ground, it never dips under it
    out.set(Math.cos(a) * far * 1.1 + (rand() - 0.5) * 0.5, 1, Math.sin(a) * far * 1.1 + (rand() - 0.5) * 0.5).normalize();
    const own = HEATHER[Math.floor(rand() * HEATHER.length)];
    foot.copy(HEATHER_LOW).multiplyScalar(0.7);
    tip.copy(own).multiplyScalar(0.95 + rand() * 0.4);
    needle(fine, rand, root, root.clone().addScaledVector(out, 0.2 + rand() * 0.14), 0.05, foot.lerp(own, 0.45), tip, out);
  }
}

// A low dome of tufts.
function mound(seed, far) {
  const rand = rng(seed);
  const pads = [], solid = [];
  const n = far ? 10 : 20;
  const R = 1.05;
  const leaves = far ? 0 : leavesOf(80);
  const near = { fine: fineParts(), rand: rng(seed + 7000) };
  const dome = (x, z) => 0.64 * Math.max(0, 1 - ((x * x + z * z) / (R * R)) ** 1.4);
  if (leaves) { // the dark inside of the bush, under its leaves
    const g = cutOff(new THREE.IcosahedronGeometry(1, 2).scale(R * 0.84, 0.42, R * 0.84));
    solid.push(colourFaces(g, (v, c, rnd) => c.copy(HEATHER_LOW).multiplyScalar(0.45 + rnd() * 0.3), near.rand));
    spikes(near.fine, near.rand, leaves * 26, R, dome);
  }
  for (let i = 0; i < n; i++) {
    const a = i * GOLDEN + rand() * 0.6;
    const out = Math.sqrt((i + 0.3) / n);
    const own = HEATHER[Math.floor(rand() * HEATHER.length)];
    const spec = {
      x: Math.cos(a) * R * out, y: 0.12 + (1 - out * out) * 0.5, z: Math.sin(a) * R * out,
      r: (far ? 0.46 : 0.36) * (0.8 + rand() * 0.4), thick: 0.3, tilt: out * 0.55, turn: Math.PI / 2 - a, points: far ? 8 : 12,
      mid: { x: 0, y: -0.2, z: 0, r: 0.9 }, notch: 0.74, bristle: 1.1, swap: leaves > 0,
    };
    strew(near.fine, near.rand, leaves / 4, spec, (x, z) => dome(x, z) + 0.05, 0.16, 0.1, own, HEATHER_LOW);
    pads.push(cutOff(pad(spec, rand, (c, where) => c.copy(own).lerp(HEATHER_LOW, where === 'under' ? 0.85 : where === 'notch' ? 0.5 : where === 'top' ? 0.25 : 0))));
  }
  return assemble(solid, pads, near.fine);
}

// One big stone and a few round it, sunk in the ground.
function boulders(seed, far) {
  const rand = rng(seed);
  const solid = [];
  for (const [x, z, r] of far ? [[0, 0, 0.46]] : [[0, 0, 0.46], [0.6, 0.24, 0.24], [-0.42, 0.42, 0.17]]) {
    const g = new THREE.IcosahedronGeometry(r, far ? 0 : 1);
    const p = g.attributes.position;
    const [a, b, k] = [rand() * 6, rand() * 6, rand() * 6];
    for (let i = 0; i < p.count; i++) {
      const [px, py, pz] = [p.getX(i) / r, p.getY(i) / r, p.getZ(i) / r];
      const s = 1 + 0.16 * Math.sin(px * 3.1 + a) + 0.14 * Math.sin(py * 3.7 + b) + 0.12 * Math.sin(pz * 3.3 + k);
      p.setXYZ(i, px * r * s * 1.25 + x, py * r * s * 0.8 + r * 0.32, pz * r * s + z);
    }
    solid.push(colourFaces(cutOff(g), (v, c, rnd) => c.copy(STONE).lerp(LICHEN, rnd() * 0.6 * Math.max(0, v.y / r)).multiplyScalar(0.72 + rnd() * 0.36), rand));
  }
  return assemble(solid, []);
}

// A thorn tree: a short leaning trunk, its boughs and flat crown all streaming one way (+x).
function thorn(seed, far) {
  const rand = rng(seed);
  const solid = [];
  const pads = [];
  const leaves = far ? 0 : leavesOf(90);
  const near = { fine: fineParts(), rand: rng(seed + 7000) };
  const limb = (from, to, r0, r1) => {
    const along = to.clone().sub(from);
    const g = new THREE.CylinderGeometry(r1, r0, along.length(), far ? 4 : 7, 1, true).translate(0, along.length() / 2, 0)
      .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, along.normalize())).translate(from.x, from.y, from.z);
    solid.push(colourFaces(cutOff(g), (v, c, rnd) => c.copy(BARK).multiplyScalar(0.8 + rnd() * 0.4), rand));
  };
  const at = (x, y, z) => new THREE.Vector3(x, y, z);
  const knee = at(0.25, 0.95, 0.05), fork = at(0.75, 1.75, -0.05);
  limb(at(0, -0.1, 0), knee, 0.16, 0.125);
  limb(knee, fork, 0.125, 0.09);
  const mid = { x: 1.5, y: 2.3, z: 0, r: 1.5 };
  for (let i = 0; i < (far ? 4 : 9); i++) {
    const tip = at(0.9 + rand() * 1.9, 2.1 + rand() * 0.85, (rand() - 0.5) * 2.1);
    limb(fork.clone().lerp(knee, rand() * 0.35), tip, 0.055, 0.018);
    for (let k = 0; k < (far ? 1 : 3); k++) {
      const own = THORN[Math.floor(rand() * THORN.length)];
      const spec = {
        x: tip.x + (rand() - 0.3) * 0.8, y: tip.y + (rand() - 0.4) * 0.35, z: tip.z + (rand() - 0.5) * 0.8, r: (far ? 0.75 : 0.44) * (0.8 + rand() * 0.5), thick: 0.24,
        tilt: (rand() - 0.5) * 0.5, turn: rand() * 6.28, points: far ? 8 : 12, mid, notch: 0.58, stretch: 1.25, swap: leaves > 0,
      };
      strew(near.fine, near.rand, leaves, spec, () => spec.y + 0.1, 0.3, 0.13, own, BARK, true);
      pads.push(pad(spec, rand, (c, where) => c.copy(own).multiplyScalar(where === 'under' ? 0.5 : where === 'notch' ? 0.75 : 1)));
    }
  }
  return assemble(solid, pads, near.fine);
}

// A plant of the pine forest's floor in the moor's colours: `tone(y, light, colour)` paints each corner anew, `light` being how light it was.
// What bends under the ground is laid on it, with room for a stem to be drawn up to three times as wide (foliage.js).
function repainted(g, tone) {
  const p = g.attributes.position, col = g.attributes.color, side = g.attributes.side, c = new THREE.Color();
  for (let i = 0; i < p.count; i++) p.setY(i, Math.max(2 * Math.max(0, -side.getY(i)), p.getY(i)));
  for (let i = 0; i < col.count; i++) {
    const light = 0.3 * col.getX(i) + 0.6 * col.getY(i) + 0.1 * col.getZ(i);
    tone(p.getY(i), light, c);
    col.setXYZ(i, c.r, c.g, c.b);
  }
  return g;
}

const KINDS = { tall: mound, mid: boulders, young: thorn }; // by how many the planting draws: more than half, a quarter, the rest

export const HEATH = {
  id: 'heath',
  tree: (kind, seed, far) => KINDS[kind](seed, far),
  plants: ['heather', 'bracken', 'straw'],
  plant: (i, seed) => [
    () => repainted(plant('heath', seed), (y, light, c) => c.copy(HEATHER_LOW).lerp(HEATHER[(seed + Math.round(y * 40)) % 3], THREE.MathUtils.smoothstep(y, 0.05, 0.22)).multiplyScalar(0.6 + light * 3)),
    () => repainted(plant('fern', seed), (y, light, c) => c.copy(BRACKEN).multiplyScalar(0.45 + light * 3)),
    () => repainted(plant('tussock', seed), (y, light, c) => c.copy(STRAW).multiplyScalar(0.35 + light * 1.5)),
  ][i](),
  // Open country, and nothing beyond the first forty metres: there the hills rise (src/scenes/moor.js).
  low: true, // mounds and stones lie on the ground: each keeps clear of things by its whole width, and none is tilted into it
  face: (side, d, rand, kind) => (kind === 2 ? (rand - 0.5) * 0.6 : null), // one wind has bent all the thorns
  spacing: (d) => (d < 12 ? 7 : d < 21 ? 10 : 400),
  openings: 0.45,
  twins: 0.1,
  thickets: 0,
};
