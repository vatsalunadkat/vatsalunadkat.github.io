// Run:  node tests/forest.mjs      (no browser)
//
// The forest, built here from the real code (src/pines.js, src/undergrowth.js) and read back: each pine's foliage
// is measured off its own triangles (what an eye on the road sees of it: the area its crown covers from the side,
// how much of its crown's box that fills, how low the crown starts, whether it hangs to one side, how ragged its
// outline is), and the planted
// forest is read off its instanced meshes (where the plants stand, how many, which are drawn, whether the same
// chunk always grows the same).
// The numbers are what the eye sees, in metres, written here in full. The old forest (a few flat discs a tree)
// fails the foliage checks; the thresholds sit between it and the new one, with room each way.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

// One look to a process: src/util.js reads the page's address when it loads. The plain run starts the other two.
const LOOK = process.argv[2] ?? 'low';
const SMOOTH = LOOK === 'smooth';
globalThis.location = { search: `?style=${LOOK}` };
const quiet = () => new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'length' ? 0 : quiet()), apply: () => quiet(), set: () => true });
globalThis.document = { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => quiet() }) };
const { pine, stub, buildForest, PLANT_RANGE, PLANT_FADE, TRUNK_CLEAR } = await import('../src/pines.js');
const { buildWorld, ROAD_X, ROAD_W, GRAVEL, EDGE_IN, EDGE_OUT, EDGE_TILE } = await import('../src/world.js');
const { rng } = await import('../src/util.js');
const { shadeOnlyTheCar } = await import('../src/post.js');
const { plant } = await import('../src/undergrowth.js');
const { SWAP, WIDEN, widening, drawnTriangles } = await import('../src/foliage.js');
const { cherry } = await import('../src/cherry.js');

let checks = 0;
const test = (name, fn) => { fn(); checks++; console.log(`ok   ${name}`); };
const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;

// A shape has two forms: its pads, drawn at a distance (the first `lean` indices), and the near parts after them.
const farIndices = (g) => g.userData.lean ?? g.index?.count ?? g.attributes.position.count;
// A shape's corner as the shader draws it with needles widened `wide` times: `side` is its offset from its needle's line.
function drawnCorner(g, i, wide, out) {
  out.fromBufferAttribute(g.attributes.position, i);
  const side = g.attributes.side;
  if (side) out.x += side.getX(i) * (wide - 1), out.y += side.getY(i) * (wide - 1), out.z += side.getZ(i) * (wide - 1);
  return out;
}
// The green triangles drawn when the car is close (every one but the pads that have shrunk to nothing): how many, and
// the widest of them, as widened `wide` times. A triangle's width is its area over half its longest edge.
function closeUp(g, wide = 1) {
  const p = g.attributes.position, c = g.attributes.color, morph = g.attributes.morph, index = g.index;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3();
  let count = 0, widest = 0, longest = 0;
  for (let t = 0; t < (index ? index.count : p.count) / 3; t++) {
    const [i, j, k] = [0, 1, 2].map((n) => (index ? index.getX(t * 3 + n) : t * 3 + n));
    if (!(c.getY(i) > c.getX(i)) || morph?.getW(i) === 2) continue;
    drawnCorner(g, i, wide, a); drawnCorner(g, j, wide, b); drawnCorner(g, k, wide, d);
    const long = Math.max(a.distanceTo(b), b.distanceTo(d), d.distanceTo(a));
    widest = Math.max(widest, b.clone().sub(a).cross(d.clone().sub(a)).length() / long);
    longest = Math.max(longest, long);
    count++;
  }
  return { count, widest, longest };
}

// Pixels across of `width` m at `away` m, on a screen 900 px tall through the seat camera's 70 degrees.
const pixels = (width, away) => (width / away) * (450 / Math.tan((35 * Math.PI) / 180));

// The needles alone, from the side (both ways), as drawn close by: the area they cover, how much of the box round
// them that fills, and how evenly they hang round the trunk (the least quarter's needle area over the most).
function needleForm(g, wide) {
  const c = g.attributes.color, morph = g.attributes.morph, index = g.index;
  const tris = [];
  const quarter = [0, 0, 0, 0];
  for (let t = farIndices(g) / 3; t < index.count / 3; t++) {
    const ids = [0, 1, 2].map((n) => index.getX(t * 3 + n));
    if (!(c.getY(ids[0]) > c.getX(ids[0])) || morph.getW(ids[0]) !== 1) continue;
    const [a, b, d] = ids.map((i) => drawnCorner(g, i, wide, new THREE.Vector3()));
    tris.push([a, b, d]);
    quarter[(a.x + b.x + d.x >= 0 ? 1 : 0) + (a.z + b.z + d.z >= 0 ? 2 : 0)] += b.clone().sub(a).cross(d.clone().sub(a)).length() / 2;
  }
  const CELL = 0.05;
  let area = 0, cover = 0;
  for (const along of ['x', 'z']) {
    const flat = tris.map((t) => t.map((v) => [along === 'x' ? v.z : v.x, v.y]));
    const all = flat.flat();
    const u0 = Math.min(...all.map((q) => q[0])), u1 = Math.max(...all.map((q) => q[0]));
    const y0 = Math.min(...all.map((q) => q[1])), y1 = Math.max(...all.map((q) => q[1]));
    const W = Math.ceil((u1 - u0) / CELL) + 1, H = Math.ceil((y1 - y0) / CELL) + 1;
    const grid = new Uint8Array(W * H);
    const side = (p1, p2, q) => (p2[0] - p1[0]) * (q[1] - p1[1]) - (p2[1] - p1[1]) * (q[0] - p1[0]);
    for (const [a, b, d] of flat) {
      for (let gy = Math.floor((Math.min(a[1], b[1], d[1]) - y0) / CELL); gy <= (Math.max(a[1], b[1], d[1]) - y0) / CELL; gy++)
        for (let gx = Math.floor((Math.min(a[0], b[0], d[0]) - u0) / CELL); gx <= (Math.max(a[0], b[0], d[0]) - u0) / CELL; gx++) {
          const q = [u0 + (gx + 0.5) * CELL, y0 + (gy + 0.5) * CELL], s1 = side(a, b, q), s2 = side(b, d, q), s3 = side(d, a, q);
          if ((s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0)) grid[gy * W + gx] = 1;
        }
    }
    let n = 0;
    for (const cell of grid) n += cell;
    area += (n * CELL * CELL) / 2;
    cover += n / (W * H) / 2;
  }
  return { area, cover, balance: Math.min(...quarter) / Math.max(...quarter) };
}

// Whether every needle and twig of a pine's near form hangs on the tree. The bark drawn with the pads (trunk, boughs)
// holds; a twig holds if its foot is within 9 cm (a trunk's or bough's radius) of something that holds; a needle if its
// foot is within 4 cm of it. Returns how many needle feet hang on nothing and the furthest of them (m).
function hanging(g) {
  const c = g.attributes.color, morph = g.attributes.morph, p = g.attributes.position, index = g.index;
  const green = (i) => c.getY(i) > c.getX(i);
  const at = (i) => new THREE.Vector3().fromBufferAttribute(p, i);
  const held = [];
  const twigs = new Map(), feet = new Map();
  for (let t = 0; t < index.count / 3; t++) {
    const ids = [0, 1, 2].map((n) => index.getX(t * 3 + n));
    const i = ids[0];
    const root = () => new THREE.Vector3(morph.getX(i), morph.getY(i), morph.getZ(i));
    if (t < farIndices(g) / 3) { if (!green(i) && morph.getW(i) === 0) held.push(new THREE.Triangle(...ids.map(at))); continue; }
    const key = `${morph.getX(i).toFixed(3)},${morph.getY(i).toFixed(3)},${morph.getZ(i).toFixed(3)}`;
    if (green(i)) feet.set(key, root());
    else {
      // A twig's far end tells two twigs from one foot apart.
      const to = ids.map(at).reduce((far, v) => (v.distanceTo(root()) > far.distanceTo(root()) ? v : far), root());
      const k = `${key}>${to.x.toFixed(1)},${to.y.toFixed(1)},${to.z.toFixed(1)}`;
      if (!twigs.has(k)) twigs.set(k, { from: root(), tris: [] });
      twigs.get(k).tris.push(new THREE.Triangle(...ids.map(at)));
    }
  }
  const near = new THREE.Vector3();
  const off = (v, list, enough) => {
    let best = Infinity;
    for (const tri of list) { best = Math.min(best, tri.closestPointToPoint(v, near).distanceTo(v)); if (best <= enough) break; }
    return best;
  };
  let loose = [...twigs.values()];
  for (;;) {
    const along = (t, k) => {
      const far = t.tris.flatMap((tri) => [tri.a, tri.b, tri.c]).reduce((far, v) => (v.distanceTo(t.from) > far.distanceTo(t.from) ? v : far), t.from);
      return t.from.clone().lerp(far, k / 8);
    };
    const now = loose.filter((t) => [0, 1, 2, 3, 4, 5, 6, 7, 8].some((k) => off(along(t, k), held, 0.09) <= 0.09));
    if (!now.length) break;
    loose = loose.filter((t) => !now.includes(t));
    for (const t of now) held.push(...t.tris);
  }
  let bare = 0, furthest = 0;
  for (const v of feet.values()) {
    const d = off(v, held, 0.04);
    if (d > 0.04) bare++, furthest = Math.max(furthest, d);
  }
  return { feet: feet.size, twigs: twigs.size, loose: loose.length, bare, furthest, lowest: Math.min(...[...feet.values()].map((v) => v.y)) };
}

// ---- One pine: its foliage is the triangles that are green (the bark is brown).
const HEIGHT = { tall: 21, mid: 14, young: 4.2 };
function measure(kind, far) {
  const g = pine(kind, 101, far);
  const p = g.attributes.position;
  const c = g.attributes.color;
  const index = g.index;
  const corner = (t, j) => (index ? index.getX(t * 3 + j) : t * 3 + j);
  const tris = farIndices(g) / 3;
  const leaf = [];
  for (let t = 0; t < tris; t++) {
    const i = corner(t, 0);
    if (c.getY(i) > c.getX(i)) leaf.push(t);
  }
  // The silhouette from the side: the foliage's triangles drawn on a 10 cm grid, along x and along z.
  const CELL = 0.1;
  const v = new THREE.Vector3();
  let area = 0, cover = 0, low = Infinity, high = -Infinity;
  const quadrant = [0, 0, 0, 0];
  for (const along of ['x', 'z']) {
    const pts = (t) => [0, 1, 2].map((j) => { v.fromBufferAttribute(p, corner(t, j)); return [along === 'x' ? v.z : v.x, v.y]; });
    let minU = Infinity, maxU = -Infinity;
    for (const t of leaf) for (const [u, y] of pts(t)) { minU = Math.min(minU, u); maxU = Math.max(maxU, u); low = Math.min(low, y); high = Math.max(high, y); }
    const W = Math.ceil((maxU - minU) / CELL) + 1;
    const H = Math.ceil(high / CELL) + 1;
    const grid = new Uint8Array(W * H);
    for (const t of leaf) {
      const [a, b, d] = pts(t);
      const x0 = Math.max(0, Math.floor((Math.min(a[0], b[0], d[0]) - minU) / CELL)), x1 = Math.min(W - 1, Math.ceil((Math.max(a[0], b[0], d[0]) - minU) / CELL));
      const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], d[1]) / CELL)), y1 = Math.min(H - 1, Math.ceil(Math.max(a[1], b[1], d[1]) / CELL));
      const side = (p1, p2, q) => (p2[0] - p1[0]) * (q[1] - p1[1]) - (p2[1] - p1[1]) * (q[0] - p1[0]);
      for (let gy = y0; gy <= y1; gy++) for (let gx = x0; gx <= x1; gx++) {
        const q = [minU + (gx + 0.5) * CELL, (gy + 0.5) * CELL];
        const s1 = side(a, b, q), s2 = side(b, d, q), s3 = side(d, a, q);
        if ((s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0)) grid[gy * W + gx] = 1;
      }
    }
    let n = 0;
    for (const cell of grid) n += cell;
    area += (n * CELL * CELL) / 2;
    cover += n / (W * Math.ceil((high - low) / CELL)) / 2;
  }
  // Which side of the trunk the foliage hangs on: its area, by quadrant round the trunk.
  const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3();
  for (const t of leaf) {
    a.fromBufferAttribute(p, corner(t, 0)); b.fromBufferAttribute(p, corner(t, 1)); d.fromBufferAttribute(p, corner(t, 2));
    const m = a.clone().add(b).add(d).divideScalar(3);
    quadrant[(m.x >= 0 ? 1 : 0) + (m.z >= 0 ? 2 : 0)] += b.clone().sub(a).cross(d.clone().sub(a)).length() / 2;
  }
  return { tris, area, cover, base: low / HEIGHT[kind], balance: Math.min(...quadrant) / Math.max(...quadrant) };
}

// ---- A pine's outline from the side, along x and along z: its foliage on a 10 cm grid, the cells it fills and the
// cell edges where it ends (against the sky, or round a hole in the crown).
function outline(g) {
  const p = g.attributes.position, c = g.attributes.color, index = g.index;
  const corner = (t, j) => (index ? index.getX(t * 3 + j) : t * 3 + j);
  const CELL = 0.1, W = 160, H = 260;
  return ['x', 'z'].map((along) => {
    const grid = new Uint8Array(W * H);
    for (let t = 0; t < farIndices(g) / 3; t++) {
      if (!(c.getY(corner(t, 0)) > c.getX(corner(t, 0)))) continue;
      const [a, b, d] = [0, 1, 2].map((j) => { const i = corner(t, j); return [(along === 'x' ? p.getZ(i) : p.getX(i)) + 8, p.getY(i)]; });
      const side = (p1, p2, q) => (p2[0] - p1[0]) * (q[1] - p1[1]) - (p2[1] - p1[1]) * (q[0] - p1[0]);
      for (let gy = Math.max(0, Math.floor(Math.min(a[1], b[1], d[1]) / CELL)); gy < Math.min(H, Math.ceil(Math.max(a[1], b[1], d[1]) / CELL)); gy++)
        for (let gx = Math.max(0, Math.floor(Math.min(a[0], b[0], d[0]) / CELL)); gx < Math.min(W, Math.ceil(Math.max(a[0], b[0], d[0]) / CELL)); gx++) {
          const q = [(gx + 0.5) * CELL, (gy + 0.5) * CELL], s1 = side(a, b, q), s2 = side(b, d, q), s3 = side(d, a, q);
          if ((s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0)) grid[gy * W + gx] = 1;
        }
    }
    let area = 0, edge = 0;
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) if (grid[y * W + x]) {
      area++;
      edge += 4 - grid[y * W + x - 1] - grid[y * W + x + 1] - grid[(y - 1) * W + x] - grid[(y + 1) * W + x];
    }
    return { grid, area, edge };
  });
}
// How long the outline is against that of a square of the same area: 1 for a square, about 2 to 2.7 for a stack of discs.
const raggedness = ([a, b]) => (a.edge + b.edge) / (4 * (Math.sqrt(a.area) + Math.sqrt(b.area)));
// The share of two outlines' common ground that only one of them covers.
function difference(A, B) {
  let one = 0, any = 0;
  for (const i of [0, 1]) for (let k = 0; k < A[i].grid.length; k++) { one += A[i].grid[k] ^ B[i].grid[k]; any += A[i].grid[k] | B[i].grid[k]; }
  return one / any;
}

// ---- What the page keeps in each chunk: trees in their bands, plants on the floor.
const ROOM = (ROAD_W / 2 + GRAVEL); // from the road's centre to the moss
function planted() {
  const scene = new THREE.Scene();
  const forest = buildForest(scene);
  const chunks = scene.children.filter((o) => o.isGroup);
  const meshes = (group, floor) => group.children.filter((m) => m.isInstancedMesh && (m.userData.band === 'floor') === floor);
  return { scene, forest, chunks, meshes };
}
// The instances of some meshes as one list of [x, y, z, scale] in their chunk's own space.
function instances(list) {
  const out = [];
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  for (const mesh of list) {
    // How far the shape reaches from its own origin along the ground, before the instance's size is applied.
    const g = mesh.geometry.attributes.position;
    let reach = 0;
    for (let i = 0; i < g.count; i++) reach = Math.max(reach, Math.hypot(g.getX(i), g.getZ(i)));
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      m.decompose(p, q, s);
      // Turned any way, it reaches at most `reach` times its larger size along the ground.
      out.push({ kind: mesh.userData.kind, band: mesh.userData.band, x: p.x, y: p.y, z: p.z, s: (s.x + s.y + s.z) / 3, reach: reach * Math.max(s.x, s.z) });
    }
  }
  return out;
}


// ---- Both looks: the needles close by, and the planted forest.
function shared() {
  // The factor the shader widens by is the one these checks use.
  const look = SMOOTH ? 'smooth look' : 'plain look';
  const kinds = SMOOTH ? ['tall', 'mid', 'young'] : ['young']; // the plain look gives only the young pine needles
  // [near-part triangles at most, needle area from the side at least (m2), share of their box at least, balance at least]
  const NEEDLE = SMOOTH
    ? { tall: [10400, 15, 0.17, 0.6], mid: [10700, 13, 0.25, 0.4], young: [4400, 2, 0.19, 0.4], heath: 1300, fern: 0, tussock: 0 }
    : { young: [1300, 2.2, 0.17, 0.4], heath: 0, fern: 0, tussock: 0 };
  // A needle reads as a needle up to a width: in centimetres where it is closest, in pixels where it is furthest at
  // its full length (SWAP.tree.near[0] m), on a screen 900 px tall through the seat camera.
  const CLOSE_CM = SMOOTH ? 6 : 9, FAR_PX = SMOOTH ? 6 : 10;
  const full = SWAP.tree.near[0];
  for (const kind of kinds) {
    const shapes = [101, 211].map((seed) => pine(kind, seed, false));
    const close = Math.max(...shapes.map((g) => closeUp(g, WIDEN.min).widest));
    const far = Math.max(...shapes.map((g) => closeUp(g, widening(full)).widest));
    test(`${look}: a near ${kind} pine's needles are drawn ${r2(close * 100)} cm wide close by (at most ${CLOSE_CM}: wider reads as a leaf) and ${r2(pixels(far, full))} px at ${full} m, the furthest at full length (at most ${FAR_PX}: wider reads as a flat blade)`, () => {
      assert.ok(close * 100 <= CLOSE_CM, `${kind}: ${r2(close * 100)} cm wide close by`);
      assert.ok(pixels(far, full) <= FAR_PX, `${kind}: ${r2(pixels(far, full))} px wide at ${full} m`);
    });
    const [most, area, cover, balance] = NEEDLE[kind];
    const count = shapes.map((g) => closeUp(g, WIDEN.min).count);
    test(`${look}: a near ${kind} pine draws ${count.join(' and ')} faces close by (at least ${SMOOTH ? 1500 : 300}), ${shapes.map((g) => g.index.count / 3).join(' and ')} triangles with everything (at most ${SMOOTH ? 16000 : 2500})`, () => {
      for (const n of count) assert.ok(n >= (SMOOTH ? 1500 : 300), `${kind}: only ${n} faces close by`);
      for (const g of shapes) assert.ok(g.index.count / 3 <= (SMOOTH ? 16000 : 2500), `${kind}: ${g.index.count / 3} triangles`);
    });
    const tris = shapes.map((g) => g.index.count / 3 - farIndices(g) / 3);
    test(`${look}: a near ${kind} pine's needle form is ${tris.join(' and ')} triangles (at most ${most})`, () => {
      for (const n of tris) assert.ok(n <= most, `${kind}: ${n} triangles of near parts`);
    });
    const form = shapes.map((g) => needleForm(g, WIDEN.min));
    test(`${look}: close by, a near ${kind} pine is full (needles cover ${form.map((o) => r2(o.area)).join(' and ')} m2 from the side, at least ${area}; ${form.map((o) => Math.round(o.cover * 100)).join(' and ')}% of their box, at least ${Math.round(cover * 100)}) and even round the trunk (${form.map((o) => r2(o.balance)).join(' and ')}, at least ${balance})`, () => {
      for (const o of form) {
        assert.ok(o.area >= area, `${kind}: only ${r2(o.area)} m2 of needles`);
        assert.ok(o.cover >= cover, `${kind}: the needles fill ${Math.round(o.cover * 100)}%`);
        assert.ok(o.balance >= balance, `${kind}: the needles hang to one side (${r2(o.balance)})`);
      }
    });
    const hung = shapes.map(hanging);
    test(`${look}: no needle of a near ${kind} pine starts on the ground (lowest ${hung.map((o) => r2(o.lowest)).join(' and ')} m, at least 0.4)`, () => {
      for (const o of hung) assert.ok(o.lowest >= 0.4, `${kind}: a needle starts ${r2(o.lowest)} m up`);
    });
    test(`${look}: every needle tuft of a near ${kind} pine hangs on a twig that hangs on the tree (${hung.map((o) => `${o.feet} needle feet, ${o.twigs} twigs`).join('; ')})`, () => {
      for (const o of hung) assert.ok(o.bare === 0 && o.loose === 0, `${kind}: ${o.bare} of ${o.feet} needle feet on nothing (up to ${r2(o.furthest * 100)} cm off), ${o.loose} of ${o.twigs} twigs hanging free`);
    });
  }
  for (const kind of ['heath', 'fern', 'tussock']) {
    const g = plant(kind, 501 + ['heath', 'fern', 'tussock'].indexOf(kind));
    const n = g.index.count / 3 - farIndices(g) / 3, lean = farIndices(g) / 3;
    test(`${look}: ${kind} has ${n} triangles of near parts (at most ${NEEDLE[kind]}) and ${lean} drawn at any distance`, () => {
      assert.ok(n <= NEEDLE[kind], `${kind}: ${n} triangles of near parts`);
    });
  }
  const CLOSE_LEAF = SMOOTH ? 8 : 16; // cm
  test(`${look}: close by, bilberry is small leaves, stems and blades of grass, none wider than ${CLOSE_LEAF} cm`, () => {
    const o = closeUp(plant('heath', 501), WIDEN.min);
    assert.ok(o.widest * 100 <= CLOSE_LEAF, `a face ${r2(o.widest * 100)} cm wide is drawn close by`);
    assert.ok(o.count >= (SMOOTH ? 800 : 100), `only ${o.count} faces close by`);
  });

  test('a geometry that draws only a run of its indices counts as that run', () => {
    const g = pine('young', 101, false);
    const whole = g.index.count / 3;
    assert.equal(drawnTriangles(g), whole);
    g.setDrawRange(0, g.userData.lean);
    assert.equal(drawnTriangles(g), g.userData.lean / 3, 'the chunk run');
    g.setDrawRange(g.userData.lean, g.index.count - g.userData.lean);
    assert.equal(drawnTriangles(g), whole - g.userData.lean / 3, 'the near run');
  });

  test('over 1320 chunk indexes no mesh of any kind is ever full, so nothing is left out, and both sides of the road get about as many plants', () => {
    const g = planted();
    const all = () => [...g.chunks.flatMap((c) => c.children), ...g.scene.children.filter((o) => o.userData.band === 'fine')];
    let left = 0, right = 0;
    for (let k = 0; k < 60; k++) {
      if (k) g.forest.scroll(1320 + 0.7);
      const bad = all().filter((m) => m.count >= m.instanceMatrix.count);
      assert.equal(bad.length, 0, `a ${bad[0]?.userData.band} ${bad[0]?.userData.kind ?? ''} mesh is full at ${bad[0]?.count}`);
      for (const p of g.chunks.flatMap((c) => instances(g.meshes(c, true)))) p.x < ROAD_X ? left++ : right++;
    }
    assert.ok(Math.min(left, right) / Math.max(left, right) > 0.97, `${left} plants left of the road, ${right} right of it`);
  });

  test('a forest that starts with room for two of everything grows into the same forest, and the occlusion still leaves all of it out', () => {
    const planting = (start) => {
      const scene = new THREE.Scene();
      const forest = buildForest(scene, start);
      const car = new THREE.Mesh(new THREE.BoxGeometry(2, 1.2, 4.4));
      car.position.set(0.3, 0.6, 0);
      scene.add(car);
      const drawn = () => { const out = []; scene.traverse((o) => { if (o.userData.band && o.visible) out.push(o); }); return out; };
      let seen = null;
      const ao = { setSceneClipBox: () => {}, render: () => { seen = drawn().length; } };
      shadeOnlyTheCar(ao, scene, car);
      forest.scroll(200.7);
      forest.scroll(1234);
      ao.render();
      scene.updateMatrixWorld(true);
      const all = [];
      scene.traverse((o) => {
        if (!o.userData.band) return;
        const { band, kind, variant, quarter } = o.userData;
        const size = o.geometry.drawRange.start + o.geometry.index.count;
        for (let i = 0; i < o.count; i++) all.push([band, kind, variant, quarter, size, o.castShadow, o.receiveShadow, !!o.customDepthMaterial, o.visible, r2(o.matrixWorld.elements[14]), ...o.instanceMatrix.array.slice(i * 16, i * 16 + 16), ...o.instanceColor.array.slice(i * 3, i * 3 + 3)].join());
      });
      return { all: all.sort(), seen, drawn: drawn().length };
    };
    const small = planting({ near: 2, far: 2, plant: 2, fine: 2 }), usual = planting();
    assert.equal(small.all.length, usual.all.length, 'instances were lost while the meshes grew');
    assert.ok(small.all.every((s, i) => s === usual.all[i]), 'an instance changed while its mesh grew');
    assert.ok(small.drawn > 0, 'the forest is not put back after the occlusion');
    assert.equal(small.seen, 0, `${small.seen} meshes made again are drawn for the occlusion`);
  });

  // ---- The planted forest.
  const f = planted();
  const bounds = f.forest.bounds();
  const plants = f.chunks.flatMap((g) => instances(f.meshes(g, true)));
  const trees = f.chunks.flatMap((g) => instances(f.meshes(g, false)));

  test(`${bounds.plants} plants stand among ${bounds.trees} trees, and the two are counted apart`, () => {
    assert.ok(bounds.plants >= 3000, `only ${bounds.plants} plants`);
    assert.equal(bounds.plants, plants.length, 'plants reported are not the plants planted');
    assert.equal(bounds.trees, trees.length, 'trees reported are not the trees planted');
    assert.ok(trees.every((t) => t.band === 'near' || t.band === 'far'), 'a plant is counted as a tree');
  });

  test('every kind of plant is there: heath, fern and tussock, each between a twentieth and three fifths of the plants', () => {
    for (const kind of ['heath', 'fern', 'tussock']) {
      const share = plants.filter((p) => p.kind === kind).length / plants.length;
      assert.ok(share > 0.05 && share < 0.6, `${kind} is ${Math.round(share * 100)}% of the plants`);
    }
  });

  test('no rocks: the spec allows none, so every plant is green (berries are the only blue) and no kind is gray', () => {
    const seen = new Set();
    for (const g of f.chunks) for (const m of g.children.filter((o) => o.isInstancedMesh && o.userData.band === 'floor')) {
      if (seen.has(m.userData.kind)) continue;
      seen.add(m.userData.kind);
      const c = m.geometry.attributes.color;
      let other = 0, gray = 0;
      for (let i = 0; i < c.count; i++) {
        const [r, gr, b] = [c.getX(i), c.getY(i), c.getZ(i)];
        if (gr < r || gr < b) other++;
        if (Math.max(r, gr, b) - Math.min(r, gr, b) < 0.03) gray++;
      }
      assert.ok(other / c.count < 0.12, `${m.userData.kind}: ${Math.round((100 * other) / c.count)}% of it is not green`);
      assert.equal(gray, 0, `${m.userData.kind} has gray parts`);
    }
    assert.equal(seen.size, 3);
  });

  test('no plant, turned any way, reaches the gravel or the road: it stands clear of the outer edge by its own reach', () => {
    for (const p of plants) {
      const clear = Math.abs(p.x - ROAD_X) - ROOM - p.reach; // from the nearest it can reach to the gravel's outer edge
      assert.ok(clear >= 0.1 - 1e-6, `a ${p.kind} reaches ${r2(-clear)} m over the gravel's edge`);
    }
  });

  test('plants stand on the ground, in their chunk, between 0.5 and 22 m from the gravel and never on the road', () => {
    for (const p of plants) {
      const off = Math.abs(p.x - ROAD_X) - ROOM; // from the gravel's outer edge
      assert.ok(off >= 0.5 - 1e-6 && off <= 22 + 1e-6, `a ${p.kind} stands ${r2(off)} m from the gravel`);
      assert.ok(p.z <= 1e-6 && p.z >= -60 - 1e-6, `a ${p.kind} stands outside its chunk, at ${r2(p.z)}`);
      assert.ok(Math.abs(p.y) < 0.05, `a ${p.kind} floats or sinks: ${r2(p.y)} m`);
      assert.ok(p.s > 0.4 && p.s < 2.2, `a ${p.kind} is ${r2(p.s)} times its size`);
    }
  });

  test('both sides of the road have undergrowth, and more of it near the road than far from it', () => {
    const near = plants.filter((p) => Math.abs(p.x - ROAD_X) - ROOM < 8).length;
    const far = plants.filter((p) => Math.abs(p.x - ROAD_X) - ROOM >= 14).length;
    assert.ok(plants.some((p) => p.x < ROAD_X) && plants.some((p) => p.x > ROAD_X), 'one side of the road is bare');
    assert.ok(near > far * 1.2, `${near} within 8 m, ${far} beyond 14 m`);
  });

  test('plants are drawn only where they can be seen: every chunk within 150 m, none beyond 260 m, wherever the scroll has got to', () => {
    // The chunks are 60 m long, so the nearest ones sit at a different distance at each step of the scroll.
    const g = planted();
    for (const step of [0, 23, 17, 29, 11, 40, 7]) {
      g.forest.scroll(step);
      for (const chunk of g.chunks) {
        const centre = Math.abs(chunk.position.z - 30);
        for (const m of g.meshes(chunk, true)) {
          if (centre < 150) assert.ok(m.visible, `a chunk ${Math.round(centre)} m off has no undergrowth`);
          if (centre > 260) assert.ok(!m.visible, `a chunk ${Math.round(centre)} m off still draws its undergrowth`);
        }
      }
    }
  });

  test(`plants fade out by shrinking to nothing between ${PLANT_FADE[0]} and ${PLANT_FADE[1]} m, before any chunk is dropped (${PLANT_RANGE} m), so nothing pops`, () => {
    // A chunk is dropped when its centre is PLANT_RANGE off; its nearest plant is then half a chunk nearer.
    assert.ok(PLANT_FADE[1] + 30 <= PLANT_RANGE, `a chunk is dropped while its nearest plants are still ${PLANT_RANGE - 30} m off, ${PLANT_FADE[1]} m is where they are gone`);
    assert.ok(PLANT_FADE[0] < PLANT_FADE[1] && PLANT_FADE[0] >= 60, 'the fade does not start between 60 m and where it ends');
    const mat = plants.length && f.chunks[0].children.find((o) => o.isInstancedMesh && o.userData.band === 'floor').material;
    const shader = { vertexShader: '#include <begin_vertex>\n#include <project_vertex>', fragmentShader: '', uniforms: {} };
    mat.onBeforeCompile(shader);
    const at = shader.vertexShader.indexOf('transformed *=');
    assert.ok(at > shader.vertexShader.indexOf('#include <begin_vertex>') && at < shader.vertexShader.indexOf('#include <project_vertex>'), 'the shrink does not sit between begin_vertex and project_vertex');
    assert.ok(shader.vertexShader.includes(`smoothstep(${PLANT_FADE[0].toFixed(1)}, ${PLANT_FADE[1].toFixed(1)}`), 'the shrink does not use the fade range');
    assert.ok(shader.vertexShader.includes('instanceMatrix'), 'the shrink is not measured at each instance');
  });

  test('the same chunk grows the same: scrolled in one jump or in many steps, the trees and plants come out equal', () => {
    const a = planted(), b = planted();
    a.forest.scroll(7777);
    for (let i = 0; i < 1000; i++) b.forest.scroll(7.777);
    const key = (list) => list.map((i) => `${i.kind}:${i.x.toFixed(3)},${i.z.toFixed(3)},${i.s.toFixed(3)}`).join('|');
    const byIndex = (set) => set.chunks.map((g) => [Math.round(g.position.z), key(instances(set.meshes(g, true))), key(instances(set.meshes(g, false)))]).sort((x, y) => x[0] - y[0]);
    const A = byIndex(a), B = byIndex(b);
    assert.equal(A.length, B.length);
    for (let i = 0; i < A.length; i++) {
      assert.ok(Math.abs(A[i][0] - B[i][0]) <= 1, `chunk ${i} is not in the same place`);
      assert.ok(A[i][1] === B[i][1], `chunk ${i}: the plants differ`);
      assert.ok(A[i][2] === B[i][2], `chunk ${i}: the trees differ`);
    }
    assert.ok(a.forest.bounds().jumps.length > 0, 'nothing jumped');
  });

  test('every tree has a green of its own, so no two neighbours match', () => {
    for (const chunk of f.chunks) for (const m of f.meshes(chunk, false)) {
      assert.ok(m.count === 0 || m.instanceColor, `${m.userData.band} ${m.userData.kind} trees are not tinted`);
      const seen = new Set();
      const c = new THREE.Color();
      for (let i = 0; i < m.count; i++) { m.getColorAt(i, c); seen.add(c.toArray().map((v) => v.toFixed(3)).join()); }
      assert.ok(seen.size >= m.count * 0.9, `${m.count} ${m.userData.band} ${m.userData.kind} trees share ${seen.size} greens`);
    }
  });

  test(`no tree stands on the road or gravel: every trunk is ${TRUNK_CLEAR} m or more off, and a young pine's low boughs stop short of the gravel`, () => {
    for (const t of trees) {
      const off = Math.abs(t.x - ROAD_X) - ROOM;
      assert.ok(off >= TRUNK_CLEAR - 1e-6, `a ${t.band} tree stands ${r2(off)} m from the gravel`);
      if (t.kind === 'young' && t.band === 'near') assert.ok(off - t.reach >= 0, `a young pine reaches ${r2(t.reach - off)} m over the gravel`);
    }
  });

  test('the floor\'s patches and ragged verge stream past with the ground, and the verge stops short of the asphalt', () => {
    assert.ok(EDGE_IN > ROAD_W / 2 && EDGE_OUT > ROOM, `the verge lies from ${r2(EDGE_IN)} to ${r2(EDGE_OUT)} m from the road's centre`);
    const world = buildWorld(new THREE.Scene());
    world.scroll(5, 0.1);
    const [, , , , , moss, patch, edge] = world.textureOffsets();
    for (const [name, offset, tile] of [['moss', moss, 9], ['patches', patch, 47], ['verge', edge, EDGE_TILE]])
      assert.ok(Math.abs(offset - 5 / tile) < 1e-9, `after 5 m the ${name} has moved ${r2(offset * tile)} m`);
  });

  // Stored with straight alpha, a clear texel is black, and the mipmaps average that black into what is drawn: the
  // further off, the darker (the verge to under half its colour).
  test('the floor\'s see-through patches and verge are stored premultiplied, so their clear texels darken nothing with distance', () => {
    const scene = new THREE.Scene();
    buildWorld(scene);
    const meshes = [];
    scene.traverse((o) => { if (o.isMesh) meshes.push(o); });
    const fake = () => ({ uniforms: {}, vertexShader: '#include <common>\n#include <uv_vertex>', fragmentShader: '#include <common>\n#include <map_fragment>' });
    const compiled = (m) => { const shader = fake(); m.material.onBeforeCompile(shader); return shader; };
    const verge = meshes.find((m) => m.name === 'verge');
    const ground = meshes.find((m) => compiled(m).uniforms.patchMap);
    const vergeShader = compiled(verge).fragmentShader, groundShader = compiled(ground);
    for (const [name, map] of [['patches', groundShader.uniforms.patchMap.value], ['verge', verge.material.map]]) {
      assert.ok(map.premultiplyAlpha && map.colorSpace === THREE.NoColorSpace, `the ${name} are stored with straight alpha, or decoded before the colour is taken back out`);
    }
    for (const [name, code] of [['patches', groundShader.fragmentShader], ['verge', vergeShader]])
      assert.match(code, /sRGBTransferEOTF\([^;]*\.rgb \/ max\([^;]*\.a, /, `the ${name}' colour is not taken back out by its alpha`);
  });

  test('the occlusion leaves the forest out of its drawing only while it shades a box round the car that no tree stands in', () => {
    const g = planted();
    const car = new THREE.Mesh(new THREE.BoxGeometry(2, 1.2, 4.4));
    car.position.set(0.3, 0.6, 0);
    g.scene.add(car);
    const forest = [];
    g.scene.traverse((o) => { if (o.userData.band) forest.push(o); });
    const hidden = forest.filter((o) => !o.visible); // plants too far off to be drawn stay hidden afterwards
    let box = null, seen = null;
    const ao = { setSceneClipBox: (b) => { box = b.clone(); }, render: () => { seen = forest.filter((o) => o.visible).length; } };
    shadeOnlyTheCar(ao, g.scene, car);
    car.position.x = 1.1;
    ao.render();
    assert.equal(seen, 0, `${seen} meshes of the forest are drawn for the occlusion`);
    assert.ok(forest.every((o) => o.visible === !hidden.includes(o)), 'the forest is not put back as it was');
    assert.ok(box, 'the forest is left out, but the shade is not limited to a box: it would show through the trees');
    assert.ok(box.containsBox(new THREE.Box3().setFromObject(car)), 'the box does not follow the car');
    // The trees' own space is their chunk's; across the road it is the world's.
    for (const t of g.chunks.flatMap((c) => instances(g.meshes(c, false))))
      assert.ok(t.x < box.min.x || t.x > box.max.x, `a tree at ${r2(t.x)} m stands inside the box`);
  });

  test('the pads and the near parts change places a little at a time, and the pads are there before the near parts go', () => {
    for (const { pad, near } of [SWAP.tree, SWAP.plant]) assert.ok(pad[0] < pad[1] && near[0] < near[1] && pad[0] < near[0] && pad[1] < near[1] && pad[1] - pad[0] >= 4 && near[1] - near[0] >= 4, `pads grow over ${pad}, near parts shrink over ${near}`);
    const g = planted();
    const young = g.chunks[0].children.find((m) => m.userData.band === 'near' && m.userData.kind === 'young');
    const shader = { vertexShader: '#include <common>\n#include <begin_vertex>', fragmentShader: '', uniforms: {} };
    young.material.onBeforeCompile(shader);
    for (const v of [...SWAP.tree.pad, ...SWAP.tree.near]) assert.ok(shader.vertexShader.includes(v.toFixed(1)), `the shader does not use ${v} m`);
  });

  test('the chunks draw no near parts, and everything near enough to show them has them drawn, wherever the scroll has got to', () => {
    const g = planted();
    const fine = g.scene.children.filter((o) => o.userData.band === 'fine');
    assert.ok(fine.length > 0, 'no near parts are drawn');
    for (const chunk of g.chunks) for (const m of chunk.children) if (m.geometry.index.count > m.geometry.userData.lean) assert.equal(m.geometry.drawRange.count, m.geometry.userData.lean, 'a chunk draws near parts');
    for (const m of fine) assert.equal(m.geometry.drawRange.start, m.geometry.userData.lean, 'a mesh of near parts draws pads too');
    const at = new THREE.Vector3();
    const matrix = new THREE.Matrix4();
    for (const step of [0, 0.4, 2.9, 3.1, 1.7, 45, 200, 0.37, 0.37, 0.37, 0.37, 0.37, 0.37, 0.37, 0.37, 0.37, 1234]) {
      g.forest.scroll(step);
      g.scene.updateMatrixWorld(true);
      // Each mesh of near parts holds its own quarter round the car (the plain look has one, which holds all), as
      // of the last filling, which was less than 3 m of road ago.
      for (const m of fine) for (let i = 0; i < (SMOOTH ? m.count : 0); i++) {
        m.getMatrixAt(i, matrix); at.setFromMatrixPosition(matrix.premultiply(m.matrixWorld));
        const q = m.userData.quarter;
        assert.ok((q & 1 ? at.x > -1e-6 : at.x < 1e-6) && (q & 2 ? at.z > -1e-6 : at.z < 3), `after ${step} m quarter ${q} holds an instance at ${r2(at.x)}, ${r2(at.z)}`);
      }
      // Where each near part's plant is drawn now.
      const drawn = new Set();
      for (const m of fine) {
        assert.ok(m.count < m.instanceMatrix.count, 'a mesh of near parts is full: what does not fit is not drawn');
        for (let i = 0; i < m.count; i++) { m.getMatrixAt(i, matrix); at.setFromMatrixPosition(matrix.premultiply(m.matrixWorld)); drawn.add(`${m.geometry.attributes.position.id ?? m.geometry.attributes.position.count}:${at.x.toFixed(2)},${at.z.toFixed(2)}`); }
      }
      for (const chunk of g.chunks) for (const m of chunk.children) {
        const lean = m.geometry.userData.lean;
        if (!lean || m.geometry.drawRange.count !== lean) continue;
        // The furthest off its foot any near part stands, and how far out they show.
        const p = m.geometry.attributes.position;
        let girth = 0;
        for (let i = 0; i < p.count; i++) girth = Math.max(girth, Math.hypot(p.getX(i), p.getZ(i)));
        const show = (m.userData.band === 'floor' ? SWAP.plant : SWAP.tree).near[1];
        for (let i = 0; i < m.count; i++) {
          m.getMatrixAt(i, matrix);
          const e = matrix.elements;
          const stretch = Math.max(Math.hypot(e[0], e[1], e[2]), Math.hypot(e[8], e[9], e[10]));
          at.setFromMatrixPosition(matrix.premultiply(m.matrixWorld));
          if (Math.hypot(at.x, at.z) < show + girth * stretch) assert.ok(drawn.has(`${m.geometry.attributes.position.id ?? p.count}:${at.x.toFixed(2)},${at.z.toFixed(2)}`), `after ${step} m a ${m.userData.kind} ${Math.round(Math.hypot(at.x, at.z))} m off has no near parts`);
        }
      }
    }
  });

}

if (SMOOTH) {
  // The smooth look has several times the polygons: it must still build every shape, and not blow up.
  test('smooth look: every pine and plant builds, and stays under 4000 triangles', () => {
    for (const far of [false, true]) for (const kind of ['tall', 'mid', 'young']) {
      const m = measure(kind, far);
      assert.ok(m.tris > 0 && m.tris <= 4000, `${far ? 'far' : 'near'} ${kind}: ${m.tris} triangles`);
      assert.ok(m.area > 0, `${far ? 'far' : 'near'} ${kind} has no foliage`);
    }
  });
  const f = planted();
  // The shapes the forest really plants, by band and kind: one mesh of each in the first chunk.
  const shapesOf = (band, kind) => f.chunks[0].children.filter((m) => m.userData.band === band && m.userData.kind === kind).map((m) => outline(m.geometry));
  // Outline thresholds: the old stacks of smooth discs measure at most 2.74 near and 2.38 far.
  for (const [band, kind, ragged] of [['near', 'tall', 3], ['near', 'mid', 3], ['near', 'young', 3], ['far', 'tall', 2.8], ['far', 'mid', 2.8], ['far', 'young', 2.2]]) {
    const shapes = shapesOf(band, kind);
    test(`smooth look: ${band} ${kind} crowns are broken masses, not discs (outline ${shapes.map((o) => r2(raggedness(o))).join(' and ')}, at least ${ragged})`, () => {
      assert.ok(shapes.length >= 2, `only ${shapes.length} shape`);
      for (const o of shapes) assert.ok(raggedness(o) >= ragged, `${band} ${kind}: the outline is ${r2(raggedness(o))}, wanted ${ragged}`);
    });
  }
  // Two shapes of the old forest differed by at most 0.28 near the road: they read as copies.
  for (const kind of ['tall', 'mid', 'young']) {
    const [a, b] = shapesOf('near', kind);
    test(`smooth look: the two near ${kind} shapes are not copies (${r2(difference(a, b))} of their outlines differs, at least 0.35)`, () => {
      assert.ok(difference(a, b) >= 0.35, `near ${kind}: only ${r2(difference(a, b))} differs`);
    });
  }
  shared();
} else if (LOOK === 'toon') {
  // Toon lights its pads by their own normals (it is not flat shaded), so none may be turned away from its clump.
  test('toon look: a high pad is lit like the clump it belongs to: its normals are not turned about', () => {
    for (const kind of ['tall', 'mid']) {
      const g = pine(kind, 101, false);
      const n = g.attributes.normal, c = g.attributes.color, p = g.attributes.position;
      let sum = 0, count = 0;
      for (let i = 0; i < p.count; i++) if (p.getY(i) > 4 && c.getY(i) > c.getX(i)) sum += n.getY(i), count++;
      assert.ok(sum / count > 0.15, `${kind}: the crown's normals point ${r2(sum / count)} up on average`);
    }
  });
  // An outline round every needle and blade, a few pixels wide each, would blacken them.
  test('toon look: needles and floor plants mark their pixels for the outline pass (tests/e2e.py, T25, looks at its lines)', () => {
    const g = planted();
    const compiled = (mat) => {
      const shader = { vertexShader: '#include <common>\n#include <begin_vertex>\n#include <project_vertex>', fragmentShader: '#include <common>\n#include <dithering_fragment>', uniforms: {} };
      mat.onBeforeCompile(shader);
      return shader.fragmentShader;
    };
    const tree = g.chunks[0].children.find((m) => m.userData.band === 'near').material;
    const floor = g.chunks[0].children.find((m) => m.userData.band === 'floor').material;
    assert.match(compiled(tree), /gl_FragColor\.a = 1\.0 - vFine;/, 'trees do not mark their needles');
    assert.match(compiled(floor), /gl_FragColor\.a = 0\.0;/, 'floor plants are not marked');
  });
} else {
  // ---- The pines.
  const SHAPES = [
    // kind, far, [foliage m2 at least, cover at least, crown starts at most (share of the height), balance at least, most triangles]
    // Between the old forest (near tall 25 m2, mid 12, young 5.9; far tall 23, mid 16, young 3.9) and the new.
    ['tall', false, [32, 0.42, 0.55, 0.55, 700]],
    ['mid', false, [17, 0.4, 0.5, 0.5, 560]],
    ['young', false, [6.5, 0.45, 0.2, 0.55, 300]],
    ['tall', true, [29, 0.34, 0.56, 0.5, 150]],
    ['mid', true, [20, 0.34, 0.45, 0.5, 150]],
    ['young', true, [4.5, 0.3, 0.2, 0.5, 130]],
  ];
  for (const [kind, far, [area, cover, base, balance, budget]] of SHAPES) {
    const m = measure(kind, far);
    const what = `${far ? 'far' : 'near'} ${kind}`;
    test(`${what}: foliage ${r1(m.area)} m2 from the side (at least ${area}), ${Math.round(m.cover * 100)}% of its crown's box (at least ${Math.round(cover * 100)}%)`, () => {
      assert.ok(m.area >= area, `${what}: only ${r1(m.area)} m2 of foliage, wanted ${area}`);
      assert.ok(m.cover >= cover, `${what}: its crown is ${Math.round(m.cover * 100)}% full, wanted ${Math.round(cover * 100)}%`);
    });
    test(`${what}: the crown starts at ${Math.round(m.base * 100)}% of the height (at most ${Math.round(base * 100)}%), hangs evenly round the trunk (${r2(m.balance)}, at least ${balance}), and is ${m.tris} triangles (at most ${budget})`, () => {
      assert.ok(m.base <= base, `${what}: the crown starts at ${Math.round(m.base * 100)}% of the height, wanted ${Math.round(base * 100)}% or lower`);
      assert.ok(m.balance >= balance, `${what}: the foliage hangs to one side (${r2(m.balance)})`);
      assert.ok(m.tris <= budget, `${what}: ${m.tris} triangles, over the budget of ${budget}`);
    });
  }

  test('a dead branch ends in a point: its open tip shows no hole to the sky', () => {
    for (const seed of [1, 2, 3]) {
      const g = stub(0, 0, 0, 1, rng(seed));
      const p = g.attributes.position;
      const tip = [];
      for (let i = 0; i < p.count; i++) if (Math.hypot(p.getX(i), p.getY(i), p.getZ(i)) > 0.9) tip.push([p.getX(i), p.getY(i), p.getZ(i)]);
      assert.ok(tip.length > 0, 'no vertices at the far end');
      for (const v of tip) assert.ok(Math.hypot(v[0] - tip[0][0], v[1] - tip[0][1], v[2] - tip[0][2]) < 1e-6, `the tip is a ring ${r2(Math.hypot(v[0] - tip[0][0], v[2] - tip[0][2]))} m wide, not a point`);
    }
  });

  shared();

  // A cherry's trunk is crooked, and was built of lengths that gaped where one took over from the next. So below where
  // it forks, no side of a triangle of its wood is that triangle's alone, save round its foot.
  test('no cherry trunk has a gap in it: its lower and upper parts meet', () => {
    for (const [kind, under] of [['tall', 1.35], ['mid', 1.0], ['young', 0.9]]) {
      for (const [seed, far] of [[101, false], [211, false], [333, false], [301, true], [411, true]]) {
        const g = cherry(kind, seed, far);
        const p = g.attributes.position;
        const sides = new Map();
        const key = (i) => `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
        for (let i = 0; i < g.userData.wood; i += 3) {
          const t = [0, 1, 2].map((k) => g.index.getX(i + k));
          for (let k = 0; k < 3; k++) {
            const [a, b] = [t[k], t[(k + 1) % 3]];
            if (![a, b].every((v) => p.getY(v) > 0.05 && p.getY(v) < under)) continue;
            const name = [key(a), key(b)].sort().join(' ');
            sides.set(name, (sides.get(name) ?? 0) + 1);
          }
        }
        const open = [...sides.values()].filter((n) => n === 1).length;
        assert.ok(sides.size > 0, `${kind} ${seed}: no wood found`);
        assert.equal(open, 0, `${kind} ${seed}${far ? ' (far)' : ''}: ${open} open sides in the trunk under ${under} m`);
      }
    }
  });

  // The smooth and toon looks have their own runs.
  for (const look of ['smooth', 'toon']) test(`the ${look} look builds as well (a second run of this file)`, () => {
    const run = spawnSync(process.execPath, [fileURLToPath(import.meta.url), look], { encoding: 'utf8' });
    console.log(run.stdout.replace(/^/gm, '  | '));
    assert.equal(run.status, 0, `the ${look} run failed:\n${run.stderr}`);
  });
}

console.log(`\n${checks} checks passed`);
