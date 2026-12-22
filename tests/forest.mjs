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
import * as THREE from 'three';

const SMOOTH = process.argv.includes('smooth');
globalThis.location = { search: SMOOTH ? '?style=smooth' : '?style=low' }; // src/util.js reads the page's address when it loads
const quiet = () => new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'length' ? 0 : quiet()), apply: () => quiet(), set: () => true });
globalThis.document = { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => quiet() }) };
const { pine, stub, buildForest, PLANT_RANGE, PLANT_FADE, TRUNK_CLEAR } = await import('../src/pines.js');
const { buildWorld, ROAD_X, ROAD_W, GRAVEL, EDGE_IN, EDGE_OUT, EDGE_TILE } = await import('../src/world.js');
const { rng } = await import('../src/util.js');
const { shadeOnlyTheCar } = await import('../src/post.js');
const { plant } = await import('../src/undergrowth.js');
const { SWAP } = await import('../src/foliage.js');

let checks = 0;
const test = (name, fn) => { fn(); checks++; console.log(`ok   ${name}`); };
const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;

// A shape has two forms: its pads, drawn at a distance (the first `lean` indices), and the near parts after them.
const farIndices = (g) => g.userData.lean ?? g.index?.count ?? g.attributes.position.count;
// The green triangles drawn when the car is right beside it (every one but the pads that have shrunk to nothing):
// how many, and the widest and longest of them. A triangle's width is its area over half its longest edge.
function closeUp(g) {
  const p = g.attributes.position, c = g.attributes.color, morph = g.attributes.morph, index = g.index;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3();
  let count = 0, widest = 0, longest = 0;
  for (let t = 0; t < (index ? index.count : p.count) / 3; t++) {
    const [i, j, k] = [0, 1, 2].map((n) => (index ? index.getX(t * 3 + n) : t * 3 + n));
    if (!(c.getY(i) > c.getX(i)) || morph?.getW(i) === 2) continue;
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, j); d.fromBufferAttribute(p, k);
    const long = Math.max(a.distanceTo(b), b.distanceTo(d), d.distanceTo(a));
    widest = Math.max(widest, b.clone().sub(a).cross(d.clone().sub(a)).length() / long);
    longest = Math.max(longest, long);
    count++;
  }
  return { count, widest, longest };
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
  // Close to the car the foliage is needles: a face 5 cm across or more would read as a leaf.
  for (const kind of ['tall', 'mid', 'young']) {
    const got = [101, 211].map((seed) => closeUp(pine(kind, seed, false)));
    test(`smooth look: close by, a near ${kind} pine is needles (${got.map((o) => o.count).join(' and ')} faces, none wider than ${r2(Math.max(...got.map((o) => o.widest)) * 100)} cm, at most 5)`, () => {
      for (const o of got) {
        assert.ok(o.widest <= 0.05, `near ${kind}: a face ${r2(o.widest * 100)} cm wide is drawn close by`);
        assert.ok(o.count >= 1500, `near ${kind}: only ${o.count} needle faces close by`);
      }
    });
    const tris = pine(kind, 101, false).index.count / 3;
    test(`smooth look: a near ${kind} pine with its needles is ${tris} triangles (at most 16000)`, () => {
      assert.ok(tris <= 16000, `near ${kind}: ${tris} triangles`);
    });
  }
  test('smooth look: close by, bilberry is small leaves and blades of grass, none wider than 8 cm', () => {
    const o = closeUp(plant('heath', 501));
    assert.ok(o.widest <= 0.08, `a face ${r2(o.widest * 100)} cm wide is drawn close by`);
    assert.ok(o.count >= 800, `only ${o.count} faces close by`);
  });
  // Two shapes of the old forest differed by at most 0.28 near the road: they read as copies.
  for (const kind of ['tall', 'mid', 'young']) {
    const [a, b] = shapesOf('near', kind);
    test(`smooth look: the two near ${kind} shapes are not copies (${r2(difference(a, b))} of their outlines differs, at least 0.35)`, () => {
      assert.ok(difference(a, b) >= 0.35, `near ${kind}: only ${r2(difference(a, b))} differs`);
    });
  }
  test('smooth look: the forest plants undergrowth', () => {
    assert.ok(f.forest.bounds().plants > 1000, `${f.forest.bounds().plants} plants`);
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

  // The plain looks have few triangles: only the young pines, at window height, take needles, and coarser ones.
  test('close by, a young pine is narrow needles, none wider than 13 cm', () => {
    for (const seed of [101, 211]) {
      const o = closeUp(pine('young', seed, false));
      assert.ok(o.widest <= 0.13, `a face ${r2(o.widest * 100)} cm wide is drawn close by`);
      assert.ok(o.count >= 300, `only ${o.count} needle faces close by`);
    }
  });
  test('the plain look\'s bilberry is small leaves, none wider than 16 cm', () => {
    const o = closeUp(plant('heath', 501));
    assert.ok(o.widest <= 0.16, `a face ${r2(o.widest * 100)} cm wide is drawn close by`);
  });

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
    const shader = { vertexShader: '#include <begin_vertex>\n#include <project_vertex>', uniforms: {} };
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

  // The smooth look has its own run: the look is read when src/util.js loads.
  test('the smooth look builds as well (a second run of this file)', () => {
    const run = spawnSync(process.execPath, [new URL(import.meta.url).pathname, 'smooth'], { encoding: 'utf8' });
    assert.equal(run.status, 0, `the smooth run failed:\n${run.stdout}\n${run.stderr}`);
  });
}

console.log(`\n${checks} checks passed`);
