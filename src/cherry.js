// Japanese cherry trees in blossom, for the sakura scene (src/scenes/sakura.js): short dark trunks that lean and fork
// low into crooked limbs, a low, wide crown of many small clumps with sky between them, and on the big ones a long limb
// that reaches out over the road. Each clump is a few ragged pads at a distance and, close to the car, single five-cornered
// blossoms, swapped by distance as the pines' needles are (src/foliage.js). Under them grass, and the petals fallen in it.
import * as THREE from 'three';
import { rng, DENSE as SMOOTH, MIDDLE, FLAT } from './util.js'; // SMOOTH here: the forest of the smooth look
import { colourFaces, pad, assemble, fineParts, corner } from './foliage.js';
import { plant } from './undergrowth.js';

const col = (hex) => new THREE.Color(hex);
// The blossom: three pinks and a near white, and the deeper rose of the shade inside a crown.
const TONES = [col('#fbd3e0'), col('#f3a9c4'), col('#e27fa6'), col('#fff1f3')];
const SHARE = [0.36, 0.33, 0.13, 0.18];
const SHADE = col('#b2567f');
const HEART = col('#c24a78');
const BARK = col('#43302e');
const BARK_BAND = col('#6e5250'); // the cherry's pale bands round its bark
const WOOD = col('#7d5449'); // young wood: what is thin is warmer and lighter than the trunk
const GOLDEN = 2.399963;

function tone(rand) {
  let r = rand();
  for (let i = 0; i < TONES.length; i++) if ((r -= SHARE[i]) <= 0) return TONES[i];
  return TONES[0];
}

// One piece of wood through `way` (points) with a radius at each, bent smoothly from one to the next: rings shared all
// along it, so that no joint in it gapes. Banded as cherry bark is where it is thick.
function stem(way, radii, sides, rand, rings = SMOOTH ? 2.2 : 1) {
  const curve = new THREE.CatmullRomCurve3(way, false, 'centripetal');
  const n = way.length - 1;
  // So many rings between each two points, by the length between them.
  const at = [0];
  for (let i = 0; i < n; i++) {
    const steps = Math.max(1, Math.round(way[i].distanceTo(way[i + 1]) * rings));
    for (let k = 1; k <= steps; k++) at.push(i + k / steps);
  }
  const loop = [];
  const colour = new THREE.Color();
  let side = null;
  for (const u of at) {
    const i = Math.min(n - 1, Math.floor(u));
    const r = radii[i] + (radii[i + 1] - radii[i]) * (u - i);
    const centre = curve.getPoint(u / n);
    const along = curve.getTangent(u / n);
    // The ring's own across, carried on from the last so that the wood does not twist.
    side ??= new THREE.Vector3(1, 0, 0.3).cross(along).cross(along).negate();
    side.addScaledVector(along, -side.dot(along)).normalize();
    const other = along.clone().cross(side);
    loop.push(Array.from({ length: sides }, (_, k) => {
      const a = (k / sides) * 6.2832;
      const v = centre.clone().addScaledVector(side, Math.cos(a) * r).addScaledVector(other, Math.sin(a) * r);
      const band = Math.sin(v.y * 23 + v.x * 3) > 0.82 ? 1 : 0;
      colour.copy(BARK).lerp(BARK_BAND, band * 0.8).lerp(WOOD, 1 - THREE.MathUtils.smoothstep(r, 0.025, 0.11)).multiplyScalar(0.85 + rand() * 0.3);
      return { v, c: [colour.r, colour.g, colour.b] };
    }));
  }
  const pos = [], cols = [];
  const put = (p) => { pos.push(p.v.x, p.v.y, p.v.z); cols.push(...p.c); };
  for (let i = 0; i + 1 < loop.length; i++) {
    for (let k = 0; k < sides; k++) {
      const j = (k + 1) % sides;
      const [a, b, c, d] = [loop[i][k], loop[i][j], loop[i + 1][k], loop[i + 1][j]];
      for (const p of [a, b, c, b, d, c]) put(p);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  return g;
}

// The way from one point to another with a gentle bend or two in it: a point or two put off the straight line, `by` of
// its length. Gives the points after `from`.
function bent(rand, from, to, by = 0.09, bends = 2) {
  const len = from.distanceTo(to);
  const off = new THREE.Vector3(rand() - 0.5, (rand() - 0.5) * 0.6, rand() - 0.5).cross(to.clone().sub(from)).normalize();
  const out = [];
  for (let i = 1; i <= bends; i++) out.push(from.clone().lerp(to, i / (bends + 1)).addScaledVector(off, (i % 2 ? 1 : -0.7) * len * by * (0.6 + rand() * 0.8)));
  out.push(to);
  return out;
}

// One blossom: five notched petals round a deeper heart, seen from the side it faces (the car's side: below), shrinking to
// its own middle as the pads take over. A petal's points, as turns of its fifth and distances: a shoulder, the notch, a shoulder.
const SHAPE = [[-0.43, 0.95], [0, 0.72], [0.43, 0.95]];

function blossom(f, rand, at, r, colour, normal, facing) {
  const u = new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).cross(facing).normalize();
  const v = facing.clone().cross(u).normalize();
  const heart = colour.clone().lerp(HEART, 0.6);
  // It widens with distance by only a part of its own size (`side`), so that a clump stays a clump of small flowers.
  const add = (p, c) => corner(f, p, c, normal, at, p.clone().sub(at).multiplyScalar(0.6));
  const middle = add(at.clone(), heart);
  const turn = rand() * 6.2832;
  for (let i = 0; i < 5; i++) {
    const [a, b, c] = SHAPE.map(([off, d]) => {
      const t = turn + (i + off) * 1.2566;
      return add(at.clone().addScaledVector(u, Math.cos(t) * r * d).addScaledVector(v, Math.sin(t) * r * d), colour);
    });
    f.index.push(middle, a, b, middle, b, c);
  }
}

// A tight bunch of `n` blossoms about `heart`, turned out along `out` (from what they grow round) and down, for whoever
// sees them is under them. `shade`: how deep inside its crown it is, 0 to 1; `at` and `lift` shape how it takes the light.
function posy(near, heart, out, n, own, shade, at, lift) {
  const grow = SMOOTH ? 1 : 1.5;
  const normal = new THREE.Vector3(), facing = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const p = heart.clone().add(new THREE.Vector3(near.rand() - 0.5, (near.rand() - 0.5) * 0.7, near.rand() - 0.5).multiplyScalar(0.24 * grow));
    const colour = own.clone().lerp(SHADE, THREE.MathUtils.clamp(shade + (near.rand() - 0.5) * 0.3, 0, 1)).multiplyScalar(0.94 + near.rand() * 0.14);
    normal.set(p.x - at.x, (p.y - at.y) * 1.4 + lift, p.z - at.z).normalize();
    facing.set(out.x + (near.rand() - 0.5) * 1.4, out.y * 0.3 - 0.15 - near.rand() * 0.9, out.z + (near.rand() - 0.5) * 1.4).normalize();
    blossom(near.fine, near.rand, p, (0.07 + near.rand() * 0.03) * grow, colour, normal.clone(), facing);
  }
}

// Blossom growing close round a length of wood (`way`, its points), from `start` of it (0 to 1) to its end, so that a
// bough seen from under it is a bough in bloom.
function sleeve(near, way, start) {
  const curve = new THREE.CatmullRomCurve3(way, false, 'centripetal');
  const n = Math.round((curve.getLength() * (1 - start)) / (SMOOTH ? 0.24 : 0.42));
  const out = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const at = curve.getPoint(start + ((i + near.rand()) / n) * (1 - start));
    const a = near.rand() * 6.2832;
    out.set(Math.cos(a), near.rand() * 1.4 - 0.8, Math.sin(a)).normalize();
    const heart = at.clone().addScaledVector(out, 0.07 + near.rand() * 0.09);
    posy(near, heart, out, SMOOTH ? 6 : 3, tone(near.rand), near.rand() * 0.25, at, 0.15);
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
  // The blossoms grow in tight bunches, one over another, through a squat ball about the clump's middle, most of them
  // toward its outside, so that sky shows between them.
  const flowers = Math.round((SMOOTH ? 72 : MIDDLE ? 17 : 20) * THREE.MathUtils.clamp(size * size, 0.45, 1.5));
  const bunches = Math.ceil(flowers / 6);
  const out = new THREE.Vector3();
  for (let b = 0; b < bunches; b++) {
    const y = near.rand() * 2 - 1, a = near.rand() * 6.2832, round = Math.sqrt(1 - y * y);
    out.set(Math.cos(a) * round, y, Math.sin(a) * round);
    const deep = near.rand() ** 0.55;
    const heart = new THREE.Vector3(at.x + out.x * size * deep, at.y + out.y * size * 0.62 * deep, at.z + out.z * size * deep);
    const own = near.rand() < 0.72 ? main : tone(near.rand);
    posy(near, heart, out, Math.round(((b + 1) * flowers) / bunches) - Math.round((b * flowers) / bunches), own, Math.max(0, (1 - deep) * 0.7 + dim * 0.35 - out.y * 0.2), at, size * 0.45);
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
  // The trunk is one piece from the ground to a little over the fork, closed off there among the limbs that leave it.
  const tip = fork.clone().addScaledVector(fork.clone().sub(knee).normalize(), k.trunk * 1.3);
  solid.push(stem([V(0, -0.05, 0), knee, fork, tip], [k.trunk * 1.3, k.trunk * 0.92, k.trunk * 0.78, 0.01], far ? 5 : sides + 2, rand, far ? 0.5 : undefined));
  // A limb starts inside the trunk, under the fork.
  const root = fork.clone().lerp(knee, Math.min(0.5, (k.trunk * 0.7) / fork.distanceTo(knee)));
  // A branch from `from` to `to`, with a bend or two, tapering from one radius to the other. Far off it is straight.
  const branch = (from, to, r0, r1, n, bends = 2) => {
    const way = [from, ...(far ? [to] : bent(rand, from, to, 0.085, bends))];
    solid.push(stem(way, way.map((_, i) => r0 + (r1 - r0) * (i / (way.length - 1))), n, rand, far ? 0.01 : undefined));
    if (near) sleeve(near, way, 0.3);
  };
  const bunch = (at, size, dim) => clump(pads, rand, { at, size, dim }, near, far);

  const first = rand() * 6.2832;
  const ends = [];
  for (let i = 0; i < k.limbs; i++) {
    const a = first + (i * 6.2832) / k.limbs + (rand() - 0.5) * 0.7;
    const out = k.reach[0] + rand() * (k.reach[1] - k.reach[0]);
    const end = V(fork.x + lean.x * 0.4 + Math.cos(a) * out, k.top[0] + rand() * (k.top[1] - k.top[0]), fork.z + lean.z * 0.4 + Math.sin(a) * out);
    const elbow = fork.clone().lerp(end, 0.4 + rand() * 0.2).add(V((rand() - 0.5) * 1.3, (end.y - fork.y) * 0.2 + (rand() - 0.5) * 0.7, (rand() - 0.5) * 1.3));
    const thick = 0.75 + rand() * 0.5; // no two limbs of a size
    const [at0, at1] = [k.trunk * 0.62 * thick, k.trunk * 0.34 * thick];
    const way = far ? [root, elbow, end] : [root, fork.clone().lerp(elbow, 0.12), ...bent(rand, fork.clone().lerp(elbow, 0.12), elbow, 0.09, 1), ...bent(rand, elbow, end, 0.08, 1)];
    const wide = way.map((_, i) => (i < way.length / 2 ? at0 + (at1 - at0) * (i / (way.length / 2)) : at1 + (0.012 - at1) * ((i - way.length / 2) / (way.length / 2 - 1))));
    solid.push(stem(way, wide, far ? 3 : sides, rand, far ? 0.01 : undefined));
    if (near) sleeve(near, way, 0.45);
    ends.push({ elbow, end });
    bunch(end, k.size * (0.8 + rand() * 0.3), 0);
    bunch(elbow.clone().lerp(end, 0.45 + rand() * 0.2).add(V(0, 0.15, 0)), k.size * (0.8 + rand() * 0.35), 0.15);
    // A side branch off the elbow, and its clump.
    const side = a + (rand() < 0.5 ? -1 : 1) * (0.8 + rand() * 0.5);
    const tip2 = elbow.clone().add(V(Math.cos(side) * out * 0.45, 0.3 + rand() * 1.0, Math.sin(side) * out * 0.45));
    if (!far) branch(elbow, tip2, Math.min(k.trunk * 0.24, at1 * 0.9), 0.01, 4);
    if (!far || i % 2) bunch(tip2, k.size * (0.65 + rand() * 0.3), 0.1);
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
    const way = far ? [root, a, b, c] : [root, ...bent(rand, root, a, 0.07, 1), ...bent(rand, a, b, 0.07, 1), ...bent(rand, b, c, 0.08, 1)];
    const wide = far ? [0.6, 0.4, 0.22, 0.05] : [0.6, 0.5, 0.4, 0.31, 0.22, 0.13, 0.05];
    solid.push(stem(way, wide.map((w) => w * k.trunk), far ? 3 : Math.min(sides, 6), rand, far ? 0.01 : undefined));
    if (near) sleeve(near, way, 0.25);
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
  trunk: 0.75, // m: what a trunk's foot takes up
  avenue: { every: 14, from: 1.4, to: 3.2 },
  // Which way a tree by the road is turned: its long limb (+x) toward the road, a little either way.
  face: (side, d, rand) => (d < 9 ? (side > 0 ? Math.PI : 0) + (rand - 0.5) * 0.9 : null),
};
