// Run:  node tests/forest.mjs      (no browser)
//
// The forest, built here from the real code (src/pines.js, src/undergrowth.js) and read back: each pine's foliage
// is measured off its own triangles (what an eye on the road sees of it: the area its crown covers from the side,
// how much of its crown's box that fills, how low the crown starts, whether it hangs to one side), and the planted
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
const { pine, stub, buildForest, PLANT_RANGE, PLANT_FADE } = await import('../src/pines.js');
const { ROAD_X, ROAD_W, GRAVEL } = await import('../src/world.js');
const { rng } = await import('../src/util.js');

let checks = 0;
const test = (name, fn) => { fn(); checks++; console.log(`ok   ${name}`); };
const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;

// ---- One pine: its foliage is the triangles that are green (the bark is brown).
const HEIGHT = { tall: 21, mid: 14, young: 4.2 };
function measure(kind, far) {
  const g = pine(kind, 101, far);
  const p = g.attributes.position;
  const c = g.attributes.color;
  const index = g.index;
  const corner = (t, j) => (index ? index.getX(t * 3 + j) : t * 3 + j);
  const tris = (index ? index.count : p.count) / 3;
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
  test('smooth look: the forest plants undergrowth', () => {
    const f = planted();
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

  // The smooth look has its own run: the look is read when src/util.js loads.
  test('the smooth look builds as well (a second run of this file)', () => {
    const run = spawnSync(process.execPath, [new URL(import.meta.url).pathname, 'smooth'], { encoding: 'utf8' });
    assert.equal(run.status, 0, `the smooth run failed:\n${run.stdout}\n${run.stderr}`);
  });
}

console.log(`\n${checks} checks passed`);
