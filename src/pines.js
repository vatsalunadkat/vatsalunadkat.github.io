import * as THREE from 'three';
import { rng, lam, DENSE as SMOOTH, MIDDLE, FLAT, TOON, allOrNothing, fault } from './util.js'; // SMOOTH here: the forest of the smooth look
import { colourFaces, pad, hashOf, assemble, fineParts, needle, twig, SWAP, swapShader, drawnTriangles, tune } from './foliage.js';
import { PLANTS, plant } from './undergrowth.js';
import { ROAD_X, ROAD_W, GRAVEL } from './world.js';

// Swedish (Scots) pines: tall straight trunks, gray-brown low and orange-brown high, bare in their lower half, with
// open, uneven crowns: boughs that each carry a clump of ragged needle pads, with sky and bark showing between them.

const BARK_LOW = new THREE.Color('#7b6a5c');
const BARK_HIGH = new THREE.Color('#c8743c');
const NEEDLES = [new THREE.Color('#4a7b42'), new THREE.Color('#5d8d44'), new THREE.Color('#437252'), new THREE.Color('#6e9c48')];
const NEW_GROWTH = new THREE.Color('#b4c857');
const UNDERSIDE = new THREE.Color('#35583a');

// The colours of one pad: one green, lighter and yellower on top where the new growth is, dark underneath.
function needles(rand, height) {
  const green = NEEDLES[Math.floor(rand() * NEEDLES.length)].clone().multiplyScalar(0.92 + rand() * 0.16 + height * 0.1);
  const young = 0.12 + rand() * 0.3 + Math.max(0, height) * 0.3;
  return (c, where, r) => {
    c.copy(green);
    if (where === 'top') c.lerp(NEW_GROWTH, young);
    else if (where === 'tip') c.lerp(NEW_GROWTH, young * r() * 0.9);
    else if (where === 'under') c.lerp(UNDERSIDE, 0.75);
    else c.lerp(UNDERSIDE, 0.12);
  };
}

// A trunk of bands round columns. The bark is in plates: each plate has its own tone, and every other column is a
// furrow. The lean and kink come after the colouring, so the plates are found where the trunk was built.
function trunk(h, r0, r1, rand, rings, kx, kz, orange) {
  const sides = SMOOTH ? 10 : h < 5 ? 5 : 8;
  const bands = SMOOTH ? Math.round(rings * 1.25) : rings;
  const g = colourFaces(new THREE.CylinderGeometry(r1, r0, h, sides, bands, true).translate(0, h / 2, 0), (v, c, r) => {
    const t = THREE.MathUtils.clamp((v.y / h - 0.18) / 0.45, 0, 1) * orange;
    const column = Math.floor((Math.atan2(v.z, v.x) / (2 * Math.PI) + 0.5) * sides);
    const band = Math.floor((v.y / h) * bands);
    const plate = rng(hashOf(`${column},${band}`))();
    c.copy(BARK_LOW).lerp(BARK_HIGH, t).multiplyScalar((column % 2 ? 0.74 : 1) * (0.72 + plate * 0.55) * (0.97 + r() * 0.06));
  }, rand);
  // A slight lean and kink, so trunks are not perfectly straight poles.
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) / h;
    p.setX(i, p.getX(i) + kx * y * y * 2);
    p.setZ(i, p.getZ(i) + kz * y * y * 2);
  }
  return g;
}

export function stub(x, y, z, len, rand) {
  const g = new THREE.CylinderGeometry(0, 0.05, len, 4, 1, true); // a point at the tip, so the open end shows no hole
  g.translate(0, len / 2, 0);
  g.rotateZ(-1.1 - rand() * 0.4);
  g.rotateY(rand() * Math.PI * 2);
  g.translate(x, y, z);
  return colourFaces(g, (v, c) => c.copy(BARK_HIGH).multiplyScalar(0.8), rand);
}

// A bough: a tapered stick from one point to another, open at its ends (the trunk hides one, needles the other).
const UP = new THREE.Vector3(0, 1, 0);
function bough(from, to, r, rand) {
  const d = new THREE.Vector3().subVectors(to, from);
  const g = new THREE.CylinderGeometry(r * 0.4, r, d.length(), 4, 1, true).translate(0, d.length() / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()));
  g.translate(from.x, from.y, from.z);
  return colourFaces(g, (v, c) => c.copy(BARK_HIGH).multiplyScalar(0.72), rand);
}

// Each bough goes round the trunk by the golden angle from the one below, so every side gets its share.
const GOLDEN = 2.399963;

// Close to the car a pad is drawn as tufts of needles instead, each on the end of a twig: long thin needles standing out
// all round a short shoot, as a Scots pine carries them. `TUFT` is the reach of one tuft, so a big pad takes several.
// The high crowns of the tall and mid pines are seen from below and further off, so their needles are longer and fill
// their clumps: thin tufts on long twigs read as the spokes of a wheel.
let HIGH;
const LOWEST = 0.5; // m: no tuft's middle is lower
// The middle forest hangs needles on every pine near the car, in fewer and broader tufts.
let SPRAY;
const TWIG = BARK_HIGH.clone().multiplyScalar(0.42);
const TWIG_HIGH = TWIG.clone().lerp(UNDERSIDE, 0.45);

// Every tuft hangs on the tree: a twig comes from its clump's heart, where the bough ends, to the foot of the shoot,
// and the needles stand along the shoot. A twig close to the eye is round, so it cannot be seen edge on and vanish.
function hang(fine, rand, heart, foot, tip, high) {
  const from = heart.clone().setY(heart.y - heart.r * 0.1);
  const out = tip.clone().sub(foot).normalize();
  // A high crown's twigs are thin blades of a duller brown: thick and bright ones read as the spokes of a wheel.
  const colour = high ? TWIG_HIGH : TWIG;
  if (high) needle(fine, rand, from, foot, 0.016, colour, colour, out);
  else twig(fine, from, foot, SMOOTH || MIDDLE ? 0.012 : 0.022, colour);
  needle(fine, rand, foot, tip, high ? 0.016 : 0.026, colour, colour, out);
}

function spray(fine, rand, { x, y, z, r, thick, mid }, paint, most, high) {
  const centre = new THREE.Vector3(x, y, z);
  const heart = new THREE.Vector3(mid.x, mid.y, mid.z);
  const tufts = THREE.MathUtils.clamp(Math.round((r / SPRAY.tuft) ** 2), 1, most);
  const base = new THREE.Color(), end = new THREE.Color(), n = new THREE.Vector3();
  for (let t = 0; t < tufts; t++) {
    const around = t * GOLDEN + rand() * 2;
    const off = tufts === 1 ? 0 : r * 0.72 * Math.sqrt((t + 0.4) / tufts);
    const at = centre.clone().add(new THREE.Vector3(Math.cos(around) * off, (rand() - 0.5) * thick, Math.sin(around) * off));
    at.y = Math.max(at.y, LOWEST); // a tuft down on the ground reads as one that has fallen off
    // The shoot points out of the clump and up.
    const axis = at.clone().sub(heart).normalize().multiplyScalar(0.7);
    axis.y += 0.8;
    axis.x += (rand() - 0.5) * 0.6;
    axis.z += (rand() - 0.5) * 0.6;
    axis.normalize();
    const u = new THREE.Vector3(1, 0.2, 0.1).cross(axis).normalize();
    const v = axis.clone().cross(u);
    const length = Math.min(high ? HIGH.length : SPRAY.length, 0.09 + r * 0.75);
    hang(fine, rand, Object.assign(heart.clone(), { r: mid.r }), at.clone().addScaledVector(axis, -length * 0.4), at.clone().addScaledVector(axis, length * 0.45), high);
    const needles = (!high && SPRAY.young) || SPRAY.needles; // the low ones are the young pine's
    for (let i = 0; i < needles; i++) {
      const along = (i + rand()) / needles;
      const spin = i * GOLDEN + rand() * 0.6;
      const open = 1.35 - along * 0.95 + (rand() - 0.5) * 0.35; // they close up toward the shoot's tip
      const dir = axis.clone().multiplyScalar(Math.cos(open))
        .addScaledVector(u, Math.cos(spin) * Math.sin(open))
        .addScaledVector(v, Math.sin(spin) * Math.sin(open));
      const root = at.clone().addScaledVector(axis, (along - 0.5) * length * 0.8);
      const tip = root.clone().addScaledVector(dir, length * (0.75 + rand() * 0.4));
      paint(base, 'notch', rand);
      paint(end, along > 0.6 && rand() < 0.7 ? 'top' : 'tip', rand);
      n.set(tip.x - mid.x, (tip.y - mid.y) * 1.4 + mid.r * 0.45, tip.z - mid.z).normalize();
      needle(fine, rand, root, tip, high ? HIGH.width : SPRAY.width, base, end, n);
    }
  }
}

// A clump of needle pads about (x, y, z), `size` across to either side and less tall than wide: one pad in the middle
// and the rest round it at their own heights, each tipped outward, so the clump's outline is ragged from every side.
// `near`, if the tree has near parts: where they are gathered and the random numbers for them, a stream of their own.
function clump(pads, rand, { x, y, z, size, count, points, notch = 0.72, flat = 0.72, height }, near) {
  const mid = { x, y, z, r: size };
  const turn = rand() * Math.PI * 2;
  // The fewer the pads, the bigger each, so that every look's clump is as big.
  const grow = count <= 2 ? 1.5 : count === 3 ? 1.62 : count === 4 ? 1.2 : count <= 6 ? 1.08 : 1;
  for (let i = 0; i < count; i++) {
    const a = turn + (i * Math.PI * 2) / Math.max(1, count - 1) + (rand() - 0.5) * 0.9;
    const d = i === 0 ? 0 : size * (0.3 + rand() * 0.48);
    const r = size * (i === 0 ? 0.66 : 0.4 + rand() * 0.2) * grow;
    const dy = i === 0 ? size * flat * 0.3 : (rand() - 0.5) * size * flat * 1.1;
    const spec = {
      x: x + Math.cos(a) * d, y: y + dy, z: z + Math.sin(a) * d, r,
      thick: r * flat, tilt: i === 0 ? (rand() - 0.5) * 0.5 : (rand() - 0.25) * 0.9, turn: Math.PI / 2 - a + (rand() - 0.5) * 1.6, points, mid, notch, stretch: 1.18,
      swap: !!near,
    };
    const paint = needles(rand, height);
    pads.push(pad(spec, rand, paint));
    if (near) spray(near.fine, near.rand, spec, paint, near.most, near.high);
  }
}

// The kinds, as built close to the road. `rings` is how many bands of bark the trunk has; `stubs` the dead branch stubs
// on its bare part. The crown: `clumps` boughs from `base` (a share of the height) up, reaching at most `spread`, each
// with a clump `size` across of `count` pads (the smooth look / the plain look); `belly` is where up the crown it is
// widest and `taper` how much narrower it is at its ends.
const NEAR = {
  tall: { h: 21, base: 0.5, clumps: [13, 11], spread: 2.55, size: [1.73, 1.93], count: [6, 3], trunk: [0.26, 0.07], rings: 8, stubs: 7, belly: 0.4, taper: 0.55 },
  mid: { h: 14, base: 0.4, clumps: [12, 9], spread: 1.75, size: [1.5, 1.73], count: [6, 3], trunk: [0.18, 0.05], rings: 6, stubs: 5, belly: 0.25, taper: 0.65 },
  young: { h: 4.2, base: 0.13, clumps: [16, 8], spread: 0.9, size: [0.44, 0.98], flat: 1.15, count: [7, 3], points: 10, notch: 0.5, trunk: [0.085, 0.025], rings: 4, stubs: 0, belly: 0.05, taper: 0.8 },
};
// The kinds far from the road, where a few big pads will do.
const FAR = {
  tall: { h: 21, base: 0.52, clumps: [6, 5], spread: 1.6, size: [2.2, 3.0], count: [4, 2], belly: 0.4, taper: 0.45 },
  mid: { h: 14, base: 0.42, clumps: [6, 5], spread: 1.4, size: [1.8, 2.5], count: [4, 2], belly: 0.25, taper: 0.55 },
  young: { h: 4.2, base: 0.2, clumps: 4, spread: 0.35, size: [1.0, 1.4], count: [3, 2], belly: 0.05, taper: 0.7 },
};

// A crown, built round a trunk that leans by (kx, kz): the boughs and their clumps, and the top.
function crown(solid, pads, rand, k, far, kx, kz, near) {
  // The middle forest builds its young pines, which stand at window height, as the full one does; the pads of its big ones
  // near the road are smaller and more of them than the plain one's, so that none reads as a broad leaf.
  const full = SMOOTH || (MIDDLE && !far && k.h < 5);
  const points = !full && !SMOOTH ? (far ? 5 : MIDDLE ? 10 : 6) : far ? 8 : k.points ?? 16;
  const count = k.count[full ? 0 : 1] + (MIDDLE && !far && !full ? 1 : 0);
  const notch = full ? k.notch : 0.72;
  const lean = (y) => [kx * (y / k.h) ** 2 * 2, kz * (y / k.h) ** 2 * 2];
  const first = rand() * Math.PI * 2;
  const clumps = Array.isArray(k.clumps) ? k.clumps[full || (MIDDLE && !far) ? 0 : 1] : k.clumps; // the middle forest's crowns stand round the trunk as the full one's do
  for (let i = 0; i < clumps; i++) {
    const t = i / clumps;
    const y = k.h * (k.base + t * (0.97 - k.base)) + (rand() - 0.5) * k.h * 0.035;
    const a = first + i * GOLDEN + (rand() - 0.5) * 0.7;
    // How wide the crown is here, and how far this bough goes of that: some reach out alone, some stay in.
    const wide = 1 - k.taper * Math.abs(t - k.belly) / Math.max(k.belly, 1 - k.belly);
    const reach = k.spread * wide * (0.55 + rand() * 0.5);
    const [lx, lz] = lean(y);
    const x = lx + Math.cos(a) * reach, z = lz + Math.sin(a) * reach;
    const big = Array.isArray(k.size) ? k.size[full ? 0 : 1] : k.size;
    const size = big * (0.45 + 0.55 * wide) * (0.75 + rand() * 0.45);
    clump(pads, rand, { x, y, z, size, count, points, notch, flat: k.flat, height: t - 0.4 }, near);
    // A young pine's boughs show between its tufts.
    if (near && k.h < 5) twig(near.fine, new THREE.Vector3(lx, y - reach * 0.35, lz), new THREE.Vector3(x, y, z), 0.022, TWIG);
    if (!far && k.h > 5) solid.push(bough(new THREE.Vector3(lx, y - 0.25 - reach * 0.3, lz), new THREE.Vector3(x, y - size * 0.1, z), 0.075 * (1 - t * 0.5), rand));
  }
  const [lx, lz] = lean(k.h);
  const top = Array.isArray(k.size) ? k.size[full ? 0 : 1] : k.size;
  clump(pads, rand, { x: lx, y: k.h - top * 0.1, z: lz, size: top * 0.75, count, points, notch, flat: 0.6, height: 0.6 }, near);
}

// One pine geometry. `kind`: 'tall' (old pine), 'mid', 'young'.
// `far` builds a cheap version (fewer sides and pads) for trees deep in the forest.
export function pine(kind, seed, far = false) {
  const rand = rng(seed);
  const solid = [];
  const pads = [];
  const kx = (rand() - 0.5) * 0.3;
  const kz = (rand() - 0.5) * 0.3;
  // The plain looks have few triangles to spend: needles only on the young pines, which stand at window height. The middle
  // forest has them on all three.
  const near = far || (!SMOOTH && !MIDDLE && kind !== 'young') ? null : { fine: fineParts(), rand: rng(seed + 7000), most: SPRAY.most[kind], high: (SMOOTH || MIDDLE) && kind !== 'young' };
  if (far) {
    const k = FAR[kind];
    const g = new THREE.CylinderGeometry(k.h * 0.004, k.h * 0.012, k.h, 5, 2, true).translate(0, k.h / 2, 0);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i) / k.h;
      p.setXYZ(i, p.getX(i) + kx * y * y * 2, p.getY(i), p.getZ(i) + kz * y * y * 2);
    }
    solid.push(colourFaces(g, (v, c) => c.copy(BARK_LOW).lerp(BARK_HIGH, THREE.MathUtils.clamp(v.y / k.h * 1.5, 0, 1)), rand));
    crown(solid, pads, rand, k, true, kx, kz);
  } else {
    const k = NEAR[kind];
    solid.push(trunk(k.h, k.trunk[0], k.trunk[1], rand, k.rings, kx, kz, kind === 'young' ? 0.25 : 1));
    // Dead branch stubs on the bare trunk.
    for (let i = 0; i < k.stubs; i++) {
      const y = k.h * (0.25 + rand() * (k.base - 0.25));
      solid.push(stub(kx * (y / k.h) ** 2 * 2, y, kz * (y / k.h) ** 2 * 2, 0.5 + rand() * 0.7, rand));
    }
    crown(solid, pads, rand, k, false, kx, kz, near);
  }
  return assemble(solid, pads, near?.fine);
}

// ---- The endless forest: chunks that jump ahead once they fall behind --------

const CHUNK = 60;
const BEHIND = 660;
const AHEAD = 660;
const COUNT = (BEHIND + AHEAD) / CHUNK; // 22 chunks
const NEAR_BAND = 30; // metres from the gravel: these trees have the full shape and cast shadows (one falls about 15 m)
const FAR_EDGE = 300;
// How many shapes of each kind stand in each band.
const SHAPES = { near: 2, far: 2 };
// No trunk stands nearer the gravel than this; a young pine, whose boughs are low, stands clear by its whole width.
export const TRUNK_CLEAR = 1.2;
// The forest is not even: stands and openings, a slow wave along the road on each side. -1 (open) to 1 (dense).
const density = (s, side) => (Math.sin(s * 0.047 + side * 2.1) + Math.sin(s * 0.113 + side * 5.3) * 0.7) / 1.7;
// The undergrowth grows within REACH metres of the gravel, in patches: CLUMPS a side to a chunk, each of
// one kind with a stray of another. A plant shrinks to nothing between PLANT_FADE[0] and PLANT_FADE[1] metres
// from the eye (a few pixels across by then), so none appears or vanishes; a chunk whose nearest plant is
// past the end of the fade is not drawn at all, which PLANT_RANGE (the distance of its centre) lets happen.
const REACH = 22;
const CLUMPS = 34;
const PLANT_ROOM = 256; // instances of one kind a chunk starts with room for; a mesh asked for more is made bigger
export const PLANT_FADE = [110, 180];
export const PLANT_RANGE = 220;

// A material that swaps pads and near parts with their distance from the car (foliage.js); `then` follows the swap.
// `mark`, for the toon look, is the alpha its pixels are left with: 0 where the outline pass is to hold its line back
// (needles, and every floor plant), since a line round each blade would blacken it.
function swapping(base, swap, then = '', shade = false, mark = '1.0 - vFine') {
  const mat = base.clone();
  const code = swapShader(swap, shade) + then;
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 morph;\nattribute vec3 side;\nvarying float vFine;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n  vFine = step(0.5, morph.w) * step(morph.w, 1.5);${code}`);
    // A needle or a small leaf is lit by the normal it was given from whichever side it is seen: turned about like any
    // other back face it would show black. (The flat looks work their normals out from the face, which is right as it is.)
    if (!shade && !FLAT) shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vFine;')
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n#ifdef DOUBLE_SIDED\n  if (vFine > 0.5) normal *= faceDirection;\n#endif');
  };
  if (TOON && !shade) {
    const swapped = mat.onBeforeCompile;
    mat.onBeforeCompile = (shader) => {
      swapped(shader);
      shader.fragmentShader = shader.fragmentShader.replace('#include <dithering_fragment>', `#include <dithering_fragment>\n  gl_FragColor.a = ${mark};`);
    };
  }
  mat.customProgramCacheKey = () => code + mark;
  return mat;
}

// One run of a shape's indices as a geometry of its own, on the same buffers.
function run(geo, start, count) {
  const g = new THREE.BufferGeometry();
  for (const name in geo.attributes) g.setAttribute(name, geo.attributes[name]);
  g.setIndex(geo.index);
  g.setDrawRange(start, count);
  g.userData = geo.userData;
  return g;
}

// The near parts are drawn only for what stands close to the car. They are kept apart from the chunks, in meshes of
// their own that are filled again every REFILL metres, so a chunk's far end costs nothing. The smooth look splits them
// into the four quarters round the car, so that a view draws little of what is behind it.
const REFILL = 3;
let QUARTERS;
let FINE_ROOM; // instances of one shape a quarter starts with room for
// All of these follow the forest that is being built (src/util.js).
function shape() {
  tune();
  HIGH = MIDDLE ? { length: 0.56, width: 0.05 } : { length: 0.46, width: 0.048 };
  SPRAY = SMOOTH ? { tuft: 0.32, most: { tall: 4, mid: 5, young: 4 }, needles: 13, length: 0.25, width: 0.043 }
    : MIDDLE ? { tuft: 0.38, most: { tall: 3, mid: 4, young: 4 }, needles: 16, young: 13, length: 0.32, width: 0.05 }
      : { tuft: 0.6, most: { young: 1 }, needles: 18, length: 0.42, width: 0.12 };
  QUARTERS = SMOOTH || MIDDLE ? 4 : 1;
  FINE_ROOM = SMOOTH || MIDDLE ? 120 : 240;
}
shape();

// `list[i]` with room for one more instance. A mesh holds no more than it was made for, so one that is full is made
// again, half as big again, with what it held: nothing that is planted is ever left out.
function room(list, i) {
  const was = list[i];
  if (was.count + 1 < was.instanceMatrix.count) return was;
  const m = new THREE.InstancedMesh(was.geometry, was.material, Math.ceil(was.instanceMatrix.count * 1.5));
  m.instanceMatrix.array.set(was.instanceMatrix.array);
  if (was.instanceColor) {
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(m.instanceMatrix.count * 3), 3);
    m.instanceColor.array.set(was.instanceColor.array);
  }
  const { count, castShadow, receiveShadow, userData, customDepthMaterial, visible } = was;
  Object.assign(m, { count, castShadow, receiveShadow, userData, customDepthMaterial, visible });
  m.position.copy(was.position);
  was.parent.add(m);
  was.parent.remove(was);
  was.dispose();
  return (list[i] = m);
}

// What the forest is made of. Another scene may plant other trees and another floor in the same way (src/cherry.js);
// what it does not say is as the pines have it.
export const PINES = {
  id: 'pine',
  tree: pine,
  plants: PLANTS,
  plant: (i, seed) => plant(PLANTS[i], seed),
  spacing: (d) => (d < 30 ? 5.2 : d < 100 ? 7 : 10),
  openings: 0.14,
  twins: 0.14,
  thickets: 3,
};

// `start` is how many instances each kind of mesh starts with room for. `from`, from another forest's state(), stands the
// chunks where that one's stand, so that one forest can take the other's place.
export function buildForest(scene, start, from, species = PINES) {
  return allOrNothing(scene, () => plantForest(scene, start, from, species));
}

function plantForest(scene, start, from, species) {
  shape();
  start ??= { near: 140, far: 360, plant: PLANT_ROOM, fine: FINE_ROOM };
  // In the plain looks a pad is one layer (foliage.js), so it must cast its shade whichever way it faces.
  const mat = swapping(lam('#ffffff', { vertexColors: true, ...(SMOOTH ? {} : { shadowSide: THREE.DoubleSide }) }), SWAP.tree);
  species.dress?.(mat);
  const depthMat = swapping(new THREE.MeshDepthMaterial(), SWAP.tree, '', true);
  const kinds = ['tall', 'mid', 'young'];
  // Several shapes of each kind, so neighbours do not look cloned.
  const shapes = (band) => kinds.map((k, i) => Array.from({ length: SHAPES[band] }, (_, v) => species.tree(k, (band === 'near' ? 101 : 301) + v * 110 + i, band === 'far')));
  const geos = { near: shapes('near'), far: shapes('far') };
  // How far a shape reaches from its own foot along the ground.
  const girthOf = (g) => {
    const p = g.attributes.position;
    let r = 0;
    for (let i = 0; i < p.count; i++) r = Math.max(r, Math.hypot(p.getX(i), p.getZ(i)));
    return r;
  };
  const girth = { near: geos.near.map((list) => list.map(girthOf)), far: geos.far.map((list) => list.map(girthOf)) };
  const edge = ROAD_W / 2 + GRAVEL; // from the road's centre to the moss
  // The undergrowth takes a third material: its leaves are seen from both sides, and each plant shrinks to its own
  // base with its distance from the eye (the instance's origin, in view space, so in each mirror too).
  const fade = `
  transformed *= 1.0 - smoothstep(${PLANT_FADE[0].toFixed(1)}, ${PLANT_FADE[1].toFixed(1)}, length((modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz));`;
  const plantMat = swapping(lam('#ffffff', { vertexColors: true, side: THREE.DoubleSide }), SWAP.plant, fade, false, '0.0');
  const plantGeos = species.plants.map((_, i) => species.plant(i, 501 + i));
  const reach = plantGeos.map(girthOf);
  const shade = new THREE.Color(); // the tint of one plant

  // Of each shape that has near parts: the run before them, for the chunks, and the near parts alone.
  const fined = [...geos.near.flat(), ...plantGeos].filter((g) => g.index.count > g.userData.lean);
  const lean = new Map(fined.map((g) => [g, run(g, 0, g.userData.lean)]));
  const fine = new Map(fined.map((g) => {
    const plant = plantGeos.includes(g);
    const near = run(g, g.userData.lean, g.index.count - g.userData.lean);
    return [lean.get(g), Array.from({ length: QUARTERS }, (_, quarter) => {
      const m = new THREE.InstancedMesh(near, plant ? plantMat : mat, start.fine);
      m.receiveShadow = true;
      // How far from the car it has to be filled: a part shows out to near[1], it may stand as far off its plant's foot
      // as the shape is wide (at the most the planting stretches it), and the car moves before the next filling.
      m.userData = { band: 'fine', quarter, reach: (plant ? SWAP.plant : SWAP.tree).near[1] + girthOf(g) * 1.55 + REFILL + 1 };
      m.count = 0;
      scene.add(m);
      return m;
    })];
  }));
  const close = () => [...fine.values()].flat(); // asked for afresh: a full one is made again
  const reachMost = Math.max(...close().map((m) => m.userData.reach));

  const chunks = [];
  let kept = 1; // the share of the floor plants that are planted
  for (let i = 0; i < COUNT; i++) {
    const group = new THREE.Group();
    group.position.z = from ? from[i].z : BEHIND - i * CHUNK;
    const meshes = [];
    // Both sides of the road share one InstancedMesh per band, kind and shape.
    for (const band of ['near', 'far']) {
      geos[band].forEach((list, ki) =>
        list.forEach((geo, variant) => {
          const m = new THREE.InstancedMesh(lean.get(geo) ?? geo, mat, start[band]);
          m.castShadow = band === 'near';
          m.receiveShadow = band === 'near';
          m.userData = { band, kind: kinds[ki], variant };
          if (band === 'near') m.customDepthMaterial = depthMat;
          m.count = 0;
          group.add(m);
          meshes.push(m);
        })
      );
    }
    // One InstancedMesh a kind of plant. They take no part in the shadows they could cast: they are low.
    const plants = plantGeos.map((geo, ki) => {
      const m = new THREE.InstancedMesh(lean.get(geo) ?? geo, plantMat, start.plant);
      m.receiveShadow = true;
      m.userData = { band: 'floor', kind: species.plants[ki] };
      m.count = 0;
      group.add(m);
      return m;
    });
    const chunk = { group, meshes, plants, index: from ? from[i].index : i };
    place(chunk);
    scene.add(group);
    chunks.push(chunk);
  }

  // Plant one chunk's trees from its index: same index, same trees.
  function place(chunk) {
    const rand = rng(1000 + chunk.index * 7919);
    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();
    for (const m of chunk.meshes) m.count = 0;
    const put = (side, d, z, kind, facing) => {
      const band = d < NEAR_BAND ? 'near' : 'far';
      const variant = Math.floor(rand() * SHAPES[band]);
      const which = chunk.meshes.findIndex((mm) => mm.userData.band === band && mm.userData.kind === kinds[kind] && mm.userData.variant === variant);
      const s = 0.72 + rand() * 0.55;
      const sx = s * (0.85 + rand() * 0.3), sz = s * (0.85 + rand() * 0.3);
      const turn = rand() * Math.PI * 2;
      const tip = species.low ? 0 : 0.07; // hardly any tree stands quite upright
      const tx = (rand() - 0.5) * tip, tz = (rand() - 0.5) * tip;
      // Each tree its own green: lighter or darker, warmer or bluer.
      const light = 0.84 + rand() * 0.34, warm = rand() - 0.5;
      // A young pine's boughs start low: it stands clear of the gravel by its whole width.
      const wide = girth[band][kind][variant] * Math.max(sx, sz);
      const least = kind === 2 || species.low ? wide + 0.3 : TRUNK_CLEAR;
      let clear = Math.max(d, least);
      if (species.keep) clear = species.keep(side, clear, chunk.index * CHUNK + z - BEHIND, species.low ? wide : species.trunk, least);
      if (clear === null) return;
      const m = room(chunk.meshes, which);
      dummy.position.set(ROAD_X + side * (edge + clear), 0, -z);
      dummy.rotation.set(tx, facing ?? species.face?.(side, clear, turn / (Math.PI * 2), kind) ?? turn, tz);
      dummy.scale.set(sx, s, sz);
      dummy.updateMatrix();
      m.setMatrixAt(m.count, dummy.matrix);
      m.setColorAt(m.count, tint.setRGB(light * (1 + warm * 0.22), light, light * (1 - warm * 0.3)));
      m.count++;
    };
    const kindOf = (r) => (r < 0.55 ? 0 : r < 0.82 ? 1 : 2);
    for (const side of [-1, 1]) {
      // A grid, jittered so far that no row or column can be seen in it, that thins out with distance from the road.
      let d = 2.5;
      while (d < FAR_EDGE) {
        const spacing = species.spacing(d);
        for (let z = rand() * spacing; z < CHUNK; z += spacing * (0.6 + rand() * 0.8)) {
          const thick = density(chunk.index * CHUNK + z, side);
          const here = d + (rand() - 0.5) * spacing * 1.7;
          const gap = rand(), r = rand(), twin = rand();
          // Openings near the road, where they can be seen.
          if (gap < (here < 40 ? species.openings - thick * 0.3 : 0.1)) continue;
          if (here < 0) continue;
          put(side, here, z, kindOf(r));
          // Here and there a second tree close by the first: pines come up in knots.
          if (twin < species.twins + thick * 0.12 && here < 100) put(side, here + rand() * 2.4 - 0.6, (z + 1 + rand() * 1.8) % CHUNK, kindOf(rand()));
        }
        d += spacing * (0.8 + rand() * 0.4);
      }
      // Young pines in thickets along the forest's edge.
      for (let k = 0; k < species.thickets; k++) {
        const cz = rand() * CHUNK, cd = 3 + rand() * 10;
        for (let j = 0, n = Math.floor(rand() * 5); j < n; j++) put(side, cd + (rand() - 0.5) * 4, THREE.MathUtils.clamp(cz + (rand() - 0.5) * 6, 0, CHUNK), 2);
      }
      const row = species.avenue;
      if (row) {
        for (let z = rand() * row.every; z < CHUNK; z += row.every * (0.7 + rand() * 0.6)) {
          put(side, row.from + rand() * (row.to - row.from), z, 0);
        }
      }
    }
    for (const m of chunk.meshes) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.computeBoundingSphere();
    }
    undergrow(chunk);
  }

  function thin(share) {
    if (share === kept) return;
    kept = share;
    for (const chunk of chunks) undergrow(chunk);
    refill();
  }

  // Plant one chunk's undergrowth. It has a random stream of its own, so that the trees stand where they
  // stood before there was any undergrowth.
  function undergrow(chunk) {
    const rand = rng(9000 + chunk.index * 6151);
    const dummy = new THREE.Object3D();
    for (const m of chunk.plants) m.count = 0;
    const put = (ki, side, d, z) => {
      const m = room(chunk.plants, ki);
      const s = 0.75 + rand() * 0.6;
      const sx = s * (0.85 + rand() * 0.3), sz = s * (0.85 + rand() * 0.3);
      // It stands clear of the gravel: turned any way, no part of it comes within 10 cm of the moss's edge.
      const wide = reach[ki] * Math.max(sx, sz);
      let clear = Math.max(d, wide + 0.1);
      const turn = rand() * Math.PI * 2, tall = 0.85 + rand() * 0.3;
      const light = 0.84 + rand() * 0.36, warm = rand() - 0.5;
      if (species.keep) clear = species.keep(side, clear, chunk.index * CHUNK + z - BEHIND, wide, wide + 0.1, true);
      if (clear === null) return;
      dummy.position.set(ROAD_X + side * (edge + clear), -0.01, -z);
      dummy.rotation.set(0, turn, 0);
      dummy.scale.set(sx, s * tall, sz);
      dummy.updateMatrix();
      m.setMatrixAt(m.count, dummy.matrix);
      m.setColorAt(m.count, shade.setRGB(light * (1 + warm * 0.2), light, light * (1 - warm * 0.3)));
      // Under snow only a share of them stand out (thin): which ones goes by where each stands, so the rest stand as ever.
      if (((z * 7.31 + d * 3.17) % 1) < kept) m.count++;
    };
    const spread = () => (rand() + rand() + rand() - 1.5) * 2; // about -2 to 2, most near 0
    for (const side of [-1, 1]) {
      for (let k = 0; k < CLUMPS; k++) {
        const cz = rand() * CHUNK;
        const cd = 0.5 + (REACH - 0.5) * rand() ** 1.5; // more of it near the road, where the light is
        const r = rand();
        const kind = r < 0.54 ? 0 : r < 0.66 ? 1 : 2;
        const n = kind === 2 ? 2 + Math.floor(rand() * 2) : 3 + Math.floor(rand() * 3);
        for (let j = 0; j <= n; j++) {
          const ki = j === n ? [2, 0, rand() < 0.3 ? 1 : 0][kind] : kind; // the last is a stray
          const d = THREE.MathUtils.clamp(cd + spread() * 1.4, 0.5, REACH);
          const z = (((cz + spread() * 1.8) % CHUNK) + CHUNK) % CHUNK;
          put(ki, side, d, z);
        }
      }
    }
    for (const m of chunk.plants) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.computeBoundingSphere();
    }
  }

  // The last jumps: where the chunk left from and where it landed, as the nearest
  // distance of each from the car. Both must be past full fog.
  const jumps = [];
  // Fill the near parts' meshes with whatever now stands within their reach. A part has shrunk to nothing well inside
  // it, so what comes and goes here cannot be seen to.
  let moved = 0;
  const matrix = new THREE.Matrix4();
  const colour = new THREE.Color();
  function refill() {
    moved = 0;
    for (const m of close()) { m.count = 0; m.position.z = 0; }
    for (const ch of chunks) {
      const at = ch.group.position.z;
      if (at - CHUNK > reachMost || at < -reachMost) continue;
      for (const from of [...ch.meshes, ...ch.plants]) {
        const quarters = fine.get(from.geometry);
        if (!quarters) continue;
        const reach = quarters[0].userData.reach;
        for (let i = 0; i < from.count; i++) {
          from.getMatrixAt(i, matrix);
          const x = matrix.elements[12], z = matrix.elements[14] + at;
          if (x * x + z * z > reach * reach) continue;
          const to = room(quarters, QUARTERS > 1 ? (x > 0 ? 1 : 0) + (z > 0 ? 2 : 0) : 0);
          matrix.elements[14] = z;
          to.setMatrixAt(to.count, matrix);
          from.getColorAt(i, colour);
          to.setColorAt(to.count, colour);
          to.count++;
        }
      }
    }
    for (const m of close()) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.computeBoundingSphere();
    }
  }
  // Only the chunks within PLANT_RANGE of the car show their undergrowth.
  const grade = (ch) => {
    const on = Math.abs(ch.group.position.z - CHUNK / 2) < PLANT_RANGE;
    for (const m of ch.plants) m.visible = on;
  };
  chunks.forEach(grade);
  refill();
  function scroll(metres) {
    for (const ch of chunks) {
      ch.group.position.z += metres;
      // Once the chunk's front edge is more than BEHIND metres back, it jumps to the far end.
      while (ch.group.position.z - CHUNK > BEHIND) {
        const left = ch.group.position.z - CHUNK;
        ch.group.position.z -= COUNT * CHUNK;
        ch.index += COUNT;
        place(ch);
        jumps.push({ left: Math.round(left), landed: Math.round(-ch.group.position.z) });
        if (jumps.length > 10) jumps.shift();
      }
      grade(ch);
    }
    for (const m of close()) m.position.z += metres;
    moved += metres;
    if (moved >= REFILL) refill();
  }

  function bounds() {
    const zs = chunks.map((c) => c.group.position.z);
    return { jumps: jumps.slice(), min: Math.min(...zs) - CHUNK, max: Math.max(...zs), count: chunks.length, trees: chunks.reduce((n, c) => n + c.meshes.reduce((k, m) => k + m.count, 0), 0), plants: chunks.reduce((n, c) => n + c.plants.reduce((k, m) => k + m.count, 0), 0) };
  }

  // The whole forest off or on again, for a picture of the car that no tree's shade can fall on.
  function show(on) {
    for (const o of [...chunks.map((c) => c.group), ...close()]) o.visible = on;
  }

  // For the tests: how many triangles of near parts the first shape of each kind close to the road has.
  const needles = () => Object.fromEntries(kinds.map((k, i) => [k, drawnTriangles(geos.near[i][0]) - geos.near[i][0].userData.lean / 3]));

  const state = () => chunks.map((c) => ({ z: c.group.position.z, index: c.index }));
  // Where every trunk of one chunk in three stands, for the tests: the same forest, however it is drawn.
  const trunks = () => chunks.filter((c) => c.index % 3 === 0).map((c) => c.meshes.flatMap((m) => Array.from({ length: m.count }, (_, i) => {
    const e = m.instanceMatrix.array;
    return `${m.userData.band} ${m.userData.kind} ${Math.round(e[i * 16 + 12] * 100)} ${Math.round(e[i * 16 + 14] * 100)}`;
  })).sort());
  // Takes the forest out of the scene and gives back what it held on the graphics card.
  function dispose() {
    const materials = new Set();
    for (const o of [...chunks.map((c) => c.group), ...close()]) {
      o.traverse((m) => {
        if (!m.isInstancedMesh) return;
        materials.add(m.material);
        if (m.customDepthMaterial) materials.add(m.customDepthMaterial);
        m.geometry.dispose();
        m.dispose();
      });
      o.removeFromParent();
    }
    for (const g of [...geos.near.flat(), ...geos.far.flat(), ...plantGeos]) g.dispose();
    for (const m of materials) m.dispose();
  }

  // For the tests: where every chunk stands and its trunks in it, by the chunk's number.
  const stand = () => chunks.map((c) => ({ index: c.index, z: c.group.position.z, trunks: c.meshes.flatMap((m) => Array.from({ length: m.count }, (_, i) => {
    const e = m.instanceMatrix.array;
    return `${m.userData.band} ${m.userData.kind} ${Math.round(e[i * 16 + 12] * 100)} ${Math.round(e[i * 16 + 14] * 100)}`;
  })).sort() }));

  // For the tests: the share of the undergrowth that stands out, and the names of its shaders, which say what it wears.
  const coat = () => ({ share: kept, tree: mat.customProgramCacheKey(), plant: plantMat.customProgramCacheKey() });

  fault('forest');
  return { scroll, bounds, show, needles, state, trunks, stand, coat, thin, dispose, species: species.id, materials: { tree: mat, plant: plantMat } };
}
