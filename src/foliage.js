import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng, FLAT, DENSE as SMOOTH, MIDDLE } from './util.js'; // SMOOTH here: the forest of the smooth look

// What the pines and the undergrowth are made of: ragged pads of needles and leaves, and flat blades and bark coloured face by face.

// A key for a point, so corners that meet get the same random values.
export const keyAt = (x, y, z) => `${Math.round(x * 1e3)},${Math.round(y * 1e3)},${Math.round(z * 1e3)}`;
export function hashOf(key) {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return h >>> 0;
}

// Colour a geometry by fn(point, colour, rand). Flat-shaded: one colour per triangle, from its
// centroid. Smooth-shaded: one colour per corner, with randoms seeded by the corner's position,
// so corners that meet share a colour and the mesh can be welded for smooth normals.
export function colourFaces(geo, fn, rand) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  const p = g.attributes.position;
  const cols = new Float32Array(p.count * 3);
  const v = new THREE.Vector3();
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i += 3) {
    if (FLAT) {
      v.set(0, 0, 0);
      for (let j = 0; j < 3; j++) v.x += p.getX(i + j) / 3, v.y += p.getY(i + j) / 3, v.z += p.getZ(i + j) / 3;
      fn(v, c, rand);
      for (let j = 0; j < 3; j++) cols.set([c.r, c.g, c.b], (i + j) * 3);
    } else {
      for (let j = 0; j < 3; j++) {
        v.fromBufferAttribute(p, i + j);
        fn(v, c, rng(hashOf(keyAt(v.x, v.y, v.z))));
        cols.set([c.r, c.g, c.b], (i + j) * 3);
      }
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return g;
}

// A pad of needles: a ragged star of long and short points, a little domed above and hollow below, tipped and turned. Its
// corners are shaded as part of the whole clump it belongs to (the normals point out from the clump's middle and somewhat
// up), so a clump of pads lights as one soft mass, bright on the sunny side, while its outline stays broken.
// The plain looks' pads are one layer, half the triangles for the same outline. It faces the eye that will see it: down
// for a pad high in a crown, which is only ever seen from below, and up for one near the ground. Drawing both faces of
// every pad instead would cost the fill of the faces turned away.
// `spec`: centre x, y, z; radius r; thickness; tilt and turn (radians); points on the rim; `mid` the clump's middle.
// `paint(colour, where, rand)` colours a corner: `where` is 'top', 'tip', 'notch' or 'under'.
export function pad({ x, y, z, r, thick, tilt, turn, points, mid, notch = 0.66, bristle = 1, stretch = 1, swap = false }, rand, paint) {
  const at = [];
  const where = [];
  const push = (px, py, pz, w) => {
    const v = new THREE.Vector3(px, py, pz).applyAxisAngle(X, tilt).applyAxisAngle(Y, turn);
    at.push(v.set(v.x + x, v.y + y, v.z + z));
    where.push(w);
  };
  push(0, thick * 0.75, 0, 'top');
  push(0, -thick * 0.5, 0, 'under');
  for (let i = 0; i < points; i++) {
    const tip = i % 2 === 0;
    const a = ((i + (rand() - 0.5) * 0.95) / points) * Math.PI * 2;
    const d = r * (tip ? 0.72 + rand() * 0.6 : notch - 0.12 + rand() * 0.22);
    // Every other point stands up and the next hangs, so the pad is a bristling tuft from the side too.
    const lift = bristle * (tip ? (i % 4 === 0 ? 0.6 : -0.5) * (0.5 + rand()) : (rand() - 0.5) * 0.3);
    push(Math.cos(a) * d * stretch, lift * thick, (Math.sin(a) * d) / stretch, tip ? 'tip' : 'notch');
  }
  const pos = new Float32Array(at.length * 3);
  const col = new Float32Array(at.length * 3);
  const nor = new Float32Array(at.length * 3);
  const c = new THREE.Color();
  const n = new THREE.Vector3();
  at.forEach((v, i) => {
    v.toArray(pos, i * 3);
    paint(c, where[i], rand);
    col.set([c.r, c.g, c.b], i * 3);
    n.set(v.x - mid.x, (v.y - mid.y) * 1.4 + mid.r * 0.45, v.z - mid.z).normalize().toArray(nor, i * 3);
  });
  // Turned down by the order of its corners only: its normals still point out of the clump, as toon lights them.
  const down = !SMOOTH && y > OVERHEAD;
  const index = [];
  for (let i = 0; i < points; i++) {
    const a = 2 + i, b = 2 + ((i + 1) % points);
    if (down) index.push(0, a, b);
    else index.push(0, b, a);
    if (SMOOTH) index.push(1, a, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setIndex(index);
  // A pad with near parts in its place grows from its own centre as they shrink.
  if (swap) g.setAttribute('morph', new THREE.BufferAttribute(new Float32Array(at.flatMap(() => [x, y, z, PAD])), 4));
  return g;
}
const OVERHEAD = 3; // m: above every camera that looks at a pad from near by
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);

// ---- Close to the car ----------------------------------------------------------
//
// A pad reads as a broad leaf from a few metres. So close to the car it is not drawn: a spray of needles on a twig (or a
// sprig of small leaves) stands in its place, and as the distance grows these shrink to nothing while the pad grows from
// nothing, a little at every frame, so there is no swap. Each corner carries `morph` (the point it shrinks or grows
// about, and which of the two it is) and `side` (how far it stands off its needle's line: a needle is widened with
// distance so that it does not thin away to a shimmer).
export const NEEDLE = 1; // drawn close by
export const PAD = 2; // drawn further off

// The near parts of one shape, gathered corner by corner.
export const fineParts = () => ({ pos: [], col: [], nor: [], morph: [], side: [], index: [] });

export function corner(f, p, colour, normal, root, side = null) {
  f.pos.push(p.x, p.y, p.z);
  f.col.push(colour.r, colour.g, colour.b);
  f.nor.push(normal.x, normal.y, normal.z);
  f.morph.push(root.x, root.y, root.z, NEEDLE);
  f.side.push(side ? side.x : 0, side ? side.y : 0, side ? side.z : 0);
  return f.pos.length / 3 - 1;
}

// One needle: a long thin triangle from `root` to `tip`, `width` across at its foot, seen from both sides.
export function needle(f, rand, root, tip, width, base, end, normal) {
  const along = tip.clone().sub(root).normalize();
  const side = new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).cross(along).normalize().multiplyScalar(width / 2);
  const back = side.clone().negate();
  const a = corner(f, root.clone().add(side), base, normal, root, side);
  const b = corner(f, root.clone().add(back), base, normal, root, back);
  const c = corner(f, tip, end, normal, root);
  f.index.push(a, b, c, a, c, b);
}

// One small leaf lying nearly flat about `at`: seen from above only.
export function leaf(f, rand, at, long, wide, colour, normal) {
  const a = rand() * Math.PI * 2;
  const u = new THREE.Vector3(Math.cos(a) * long / 2, (rand() - 0.5) * long * 0.5, Math.sin(a) * long / 2);
  const v = new THREE.Vector3(-Math.sin(a) * wide / 2, (rand() - 0.5) * wide * 0.5, Math.cos(a) * wide / 2);
  const tip = corner(f, at.clone().add(u), colour, normal, at);
  const one = corner(f, at.clone().add(v), colour, normal, at);
  const foot = corner(f, at.clone().sub(u), colour, normal, at);
  const two = corner(f, at.clone().sub(v), colour, normal, at);
  f.index.push(tip, foot, one, tip, two, foot);
}

// A thin three-sided twig, open at its ends.
export function twig(f, from, to, r, colour) {
  const along = to.clone().sub(from).normalize();
  const u = new THREE.Vector3(0.3, 0.1, 1).cross(along).normalize();
  const v = along.clone().cross(u);
  const ring = [0, 1, 2].map((i) => u.clone().multiplyScalar(Math.cos((i * Math.PI * 2) / 3)).addScaledVector(v, Math.sin((i * Math.PI * 2) / 3)));
  // Each corner's offset from the twig's line is its `side`, so a twig thickens with distance as the needles do.
  const at = (end, n, out) => { const side = n.clone().multiplyScalar(out); return corner(f, end.clone().add(side), colour, n, from, side); };
  const low = ring.map((n) => at(from, n, r));
  const high = ring.map((n) => at(to, n, r * 0.5));
  for (let i = 0; i < 3; i++) {
    const j = (i + 1) % 3;
    f.index.push(low[i], low[j], high[i], low[j], high[j], high[i]);
  }
}

// How far from the car (m, along the ground) each shape takes over: the pads grow over `pad`, then the near parts shrink
// over `near`, so the two overlap and the crown is never thin in between. `plant` is the same for the undergrowth.
// The middle forest's needles reach further than the plain one's: past them only the pads are seen, too small to read as leaves.
export let SWAP;

// A needle (and a twig) is drawn wider the further off it is, `away` m from the car along the ground.
export let WIDEN;
// Both follow the forest that is being built (src/util.js): called again when it changes.
export function tune() {
  SWAP = SMOOTH
    ? { tree: { pad: [16, 23], near: [20, 28] }, plant: { pad: [11, 17], near: [14, 21] } }
    : { tree: MIDDLE ? { pad: [17, 24], near: [21, 29] } : { pad: [14, 21], near: [18, 25] }, plant: { pad: [11, 17], near: [14, 21] } };
  WIDEN = SMOOTH || MIDDLE ? { per: 6, min: 1.2, max: 3 } : { per: 9, min: 0.7, max: 2.4 };
}
tune();
export const widening = (away) => THREE.MathUtils.clamp(away / WIDEN.per, WIDEN.min, WIDEN.max);

// The vertex shader's part of the swap, to follow <begin_vertex>. `shade` is for drawing into the shadow map, where the
// pads stand in for the near parts at every distance: needles would make shadows that crawl as the road goes by.
export function swapShader({ pad, near }, shade = false) {
  const f = (v) => v.toFixed(1);
  return `
  if (morph.w > 0.5) {
    float away = length((modelMatrix * instanceMatrix * vec4(morph.xyz, 1.0)).xz);
    if (morph.w < 1.5) {
      float kept = ${shade ? '0.0' : `1.0 - smoothstep(${f(near[0])}, ${f(near[1])}, away)`};
      transformed = morph.xyz + (position - side - morph.xyz + side * clamp(away / ${f(WIDEN.per)}, ${f(WIDEN.min)}, ${f(WIDEN.max)})) * kept;
    } else {
      transformed = morph.xyz + (position - morph.xyz) * ${shade ? '0.85' : `smoothstep(${f(pad[0])}, ${f(pad[1])}, away)`};
    }
  }`;
}

// How many triangles one drawing of a geometry draws: those in its draw range.
export const drawnTriangles = (g) => {
  const all = g.index ? g.index.count : g.attributes.position.count;
  return Math.max(0, Math.min(g.drawRange.count, all - g.drawRange.start)) / 3;
};

// A whole plant: its solid parts (bark, stems, blades: `finish` works out their normals) and its pads of needles or
// leaves, which keep the normals they were made with, then the near parts. `userData.lean` is how many of the indices
// come before the near parts: the chunks draw those, and the near parts are drawn apart, for what is close.
export function assemble(solid, pads, fine = fineParts()) {
  const parts = pads.length ? [mergeGeometries(pads.map(morphed))] : [];
  if (solid.length) {
    const g = finish(solid);
    if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
    parts.unshift(morphed(g));
  }
  const lean = parts.reduce((n, g) => n + g.index.count, 0);
  if (fine.index.length) {
    const g = new THREE.BufferGeometry();
    for (const [name, list, size] of [['position', fine.pos, 3], ['color', fine.col, 3], ['normal', fine.nor, 3], ['morph', fine.morph, 4], ['side', fine.side, 3]])
      g.setAttribute(name, new THREE.Float32BufferAttribute(list, size));
    g.setIndex(fine.index);
    parts.push(g);
  }
  const whole = parts.length === 1 ? parts[0] : mergeGeometries(parts);
  whole.userData.lean = lean;
  whole.userData.wood = solid.length ? parts[0].index.count : 0; // how many of them, from the first, are the solid parts
  return whole;
}

// A part with the two attributes of the near parts: none of its corners moves unless it is a pad with near parts in its place.
function morphed(g) {
  const n = g.attributes.position.count;
  if (!g.attributes.morph) g.setAttribute('morph', new THREE.BufferAttribute(new Float32Array(n * 4), 4));
  g.setAttribute('side', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  return g;
}

// Parts joined into one geometry with its normals: flat facets, or in the smooth look corners welded so
// that their normals average across the faces. Every part must be coloured, and none carries normals of
// its own, since a part's own normals are those of the sphere it was cut from.
export function finish(parts) {
  let g = mergeGeometries(parts.map((p) => {
    p.deleteAttribute('uv');
    p.deleteAttribute('normal');
    return p;
  }));
  if (!FLAT) g = mergeVertices(g, 1e-3);
  g.computeVertexNormals();
  return g;
}
