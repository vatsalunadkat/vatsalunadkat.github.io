// Run:  node tests/scenes.mjs      (no browser)
//
// What the scenes stand along the road, read off its own geometry: nothing reaches into the way of the car or of the camera
// behind it, nothing stands in anything else, and the rows close up as they come round.
import assert from 'node:assert/strict';
import * as THREE from 'three';

globalThis.location = { search: '?style=smooth' };
const quiet = () => new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'length' ? 0 : quiet()), apply: () => quiet(), set: () => true });
globalThis.document = { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => quiet() }) };
const { torii, streetLamp, SAKURA } = await import('../src/scenes/sakura.js');
const { lampPost, MOOR, STREET, rise } = await import('../src/scenes/moor.js');
const { row, EDGE, ALONG } = await import('../src/scenes/roadside.js');
const { buildForest } = await import('../src/pines.js');
const { ROAD_X, ROAD_W } = await import('../src/world.js');
const { uniforms } = await import('../src/lamps.js');

let failed = 0;
function test(name, fn) {
  try { fn(); console.log(`ok   ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.message}`); }
}
const CLEAR = 3.8; // m: the chase camera rides 2.5 m up, the car's roof is at 1.35
const points = (g, m = new THREE.Matrix4()) => {
  const p = g.attributes.position;
  return Array.from({ length: p.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(m));
};
// Every instanced row a scene builds: its mesh, and the box of each of its things.
function rows(def) {
  const root = new THREE.Group();
  const sky = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({ uniforms: { time: { value: 0 }, sunDir: { value: new THREE.Vector3() } } }));
  sky.name = 'sky';
  root.add(sky);
  const made = def.world.extras({ root, sunDir: new THREE.Vector3(0, 0.1, -1), radius: 1000 });
  const found = [];
  root.traverse((o) => { if (o.isInstancedMesh) found.push(o); });
  return { root, made, found };
}
const boxes = (mesh) => {
  mesh.geometry.computeBoundingBox();
  const m = new THREE.Matrix4();
  return Array.from({ length: mesh.count }, (_, i) => { mesh.getMatrixAt(i, m); return mesh.geometry.boundingBox.clone().applyMatrix4(m); });
};

test('a gate leaves the whole road clear, gravel and all, up to over the camera behind the car', () => {
  const low = points(torii()).filter((v) => v.y < CLEAR);
  assert.ok(low.length > 50, 'the gate has pillars');
  assert.ok(Math.min(...low.map((v) => Math.abs(v.x))) > EDGE, `${Math.min(...low.map((v) => Math.abs(v.x)))}`);
});

for (const [name, def] of [['sakura', SAKURA], ['moor', MOOR]]) {
  const { found, made, root } = rows(def);
  test(`${name}: nothing along the road stands over its asphalt below ${CLEAR} m`, () => {
    assert.ok(found.length >= 5, `${found.length} rows`);
    const m = new THREE.Matrix4();
    for (const mesh of found) {
      if (mesh.material.isShaderMaterial) continue; // a glow
      for (let i = 0; i < Math.min(mesh.count, 12); i++) {
        mesh.getMatrixAt(i, m);
        for (const v of points(mesh.geometry, m)) assert.ok(v.y >= CLEAR || Math.abs(v.x - ROAD_X) > ROAD_W / 2, `(${v.x.toFixed(2)}, ${v.y.toFixed(2)})`);
      }
    }
  });
  test(`${name}: every row still covers the road ahead and behind, however far it has been driven`, () => {
    const before = new Map();
    for (let k = 0; k < 40; k++) {
      made.scroll(37.3, 0.1);
      root.updateMatrixWorld(true);
      for (const mesh of found) {
        const z = boxes(mesh).map((b) => (b.min.z + b.max.z) / 2 + mesh.position.z).sort((a, b) => a - b);
        const gap = Math.max(...z.slice(1).map((v, i) => v - z[i]));
        // What was in the middle of the road's length has moved by just as much as was driven: nothing jumps, comes or goes.
        const was = before.get(mesh);
        if (was) {
          const moved = was.map((v) => v + 37.3).filter((v) => Math.abs(v) < 250), now = z.filter((v) => Math.abs(v) < 250);
          assert.ok(Math.abs(moved.length - now.length) <= 1 && moved.slice(1, -1).every((v) => z.some((w) => Math.abs(v - w) < 0.01)), `${moved.length} then ${now.length}`);
        }
        before.set(mesh, z);
        assert.ok(z[0] < -ALONG + 360 && z.at(-1) > ALONG - 360 - 40, `${z[0]} to ${z.at(-1)}`);
        assert.ok(gap <= 360, `${gap}`);
      }
    }
  });
}

test('on the sakura road no lamp, lantern, fence or gate stands in another', () => {
  const { found } = rows(SAKURA);
  const solid = found.filter((m) => !m.material.isMeshBasicMaterial && !m.material.isShaderMaterial).map((m) => boxes(m).filter((b) => Math.abs(b.min.z) < 300));
  let looked = 0;
  solid.forEach((a, i) => solid.slice(i + 1).forEach((b) => a.forEach((x) => b.forEach((y) => { looked++; assert.ok(!x.intersectsBox(y), `${JSON.stringify(x)} ${JSON.stringify(y)}`); }))));
  assert.ok(looked > 100, `${looked} pairs`);
});

test('the moor\'s light comes from where its lamps stand, wherever the car is', () => {
  const { found, made, root } = rows(MOOR);
  const heads = found.find((m) => m.material.isMeshBasicMaterial && m.geometry.boundingBox?.min.y > 5 || (m.geometry.computeBoundingBox(), m.geometry.boundingBox.min.y > 5));
  assert.ok(heads, 'the lamps\' heads');
  const along = boxes(heads).map((b) => b.min.z).sort((a, b) => a - b);
  assert.ok(along.slice(1).every((z, i) => Math.abs(z - along[i] - STREET.gap) < 1e-3), 'one lamp every gap');
  assert.ok(found.some((m) => { const b = boxes(m)[0]; const z = boxes(m).map((v) => v.min.z).sort((p, q) => p - q); return b.max.y < 1.4 && z.every((v, i) => !i || v - z[i - 1] < b.max.z - b.min.z + 0.01); }), 'the wall has no gap');
  for (let k = 0; k < 30; k++) {
    made.scroll(23.9, 0.1);
    root.updateMatrixWorld(true);
    for (const b of boxes(heads).slice(0, 5)) {
      const c = b.getCenter(new THREE.Vector3());
      const off = (c.z + heads.position.z - uniforms.streetAt.value.w) / STREET.gap;
      assert.ok(Math.abs(off - Math.round(off)) < 1e-3, `${off}`);
      assert.ok(Math.abs(c.x - MOOR.street.x) < 0.05 && Math.abs(c.y - MOOR.street.high) < 0.1, `${c.x}, ${c.y}`);
    }
  }
});

test('the hills start under the moor\'s ground and rise over a house, and come round with no step', () => {
  for (const side of [-1, 1]) for (let z = 0; z < 360; z += 30) {
    assert.ok(rise(side, 24, z) < 0, `${rise(side, 24, z)}`);
    assert.ok(rise(side, 200, z) > 6, `${rise(side, 200, z)}`);
    assert.ok(Math.abs(rise(side, 120, z) - rise(side, 120, z + 360)) < 1e-6);
  }
});

test('the street lamps have a foot on the ground and stand over six metres and three and a half tall', () => {
  for (const [g, tall] of [[lampPost(), 6], [streetLamp(), 3.5]]) {
    const y = points(g).map((v) => v.y);
    assert.ok(Math.abs(Math.min(...y)) < 0.02 && Math.max(...y) > tall, `${Math.min(...y)} to ${Math.max(...y)}`);
  }
});

test('the cottages stand in the hillside, none hanging over it', () => {
  const { found, made, root } = rows(MOOR);
  let ran = 0;
  const m = new THREE.Matrix4();
  for (const metres of [0, 211, 500]) {
    made.scroll(metres, 0.1);
    ran += metres;
    root.updateMatrixWorld(true);
    let homes = 0;
    for (const mesh of found) for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      const [x, y, z] = [m.elements[12] - ROAD_X, m.elements[13], m.elements[14] + mesh.position.z];
      if (Math.abs(x) < 30 + EDGE) continue;
      homes++;
      const ground = rise(Math.sign(x), Math.abs(x) - EDGE, z - ran);
      assert.ok(y < ground && y > ground - 1, `${y} on ${ground}`);
    }
    assert.ok(homes >= 6, `${homes}`);
  }
});

// The trees and plants of a scene's forest, as points in the world, with what stands along its road, after some driving.
function planted(def, trees, metres) {
  const { found, made, root } = rows(def);
  made.scroll(metres, 0.1);
  root.updateMatrixWorld(true);
  const scene = new THREE.Scene();
  const forest = buildForest(scene, undefined, undefined, trees);
  forest.scroll(metres);
  scene.updateMatrixWorld(true);
  const stands = [];
  const m = new THREE.Matrix4();
  scene.traverse((o) => {
    if (!o.isInstancedMesh || !['near', 'floor'].includes(o.userData.band)) return;
    o.geometry.computeBoundingBox();
    for (let i = 0; i < o.count; i++) {
      const own = new THREE.Matrix4();
      o.getMatrixAt(i, own);
      own.premultiply(o.matrixWorld);
      const box = o.geometry.boundingBox.clone().applyMatrix4(own);
      if (box.min.x < ROAD_X + 16 && box.max.x > ROAD_X - 16) stands.push({ band: o.userData.band, kind: o.userData.kind, turn: Math.atan2(-own.elements[2], own.elements[0]), box, at: () => points(o.geometry, own) });
    }
  });
  // The foot of each thing, below a metre: one box for each side of the road.
  const feet = [];
  for (const mesh of found) {
    if (mesh.material.isMeshBasicMaterial || mesh.material.isShaderMaterial) continue;
    const low = points(mesh.geometry).filter((v) => v.y < 1);
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      m.premultiply(mesh.matrixWorld);
      const at = low.map((v) => v.clone().applyMatrix4(m));
      if (!at.length || Math.abs(at[0].x) > 25) continue;
      for (const s of [-1, 1]) {
        const half = at.filter((v) => Math.sign(v.x - ROAD_X) === s);
        if (half.length) feet.push(new THREE.Box3().setFromPoints(half));
      }
    }
  }
  forest.dispose?.();
  return { stands, feet, found };
}
const through = ({ stands, feet }, band) => {
  let hits = 0;
  for (const t of stands) {
    if (t.band !== band) continue;
    const near = feet.filter((f) => f.intersectsBox(t.box));
    if (near.length && t.at().some((v) => near.some((f) => f.containsPoint(v)))) hits++;
  }
  return hits;
};
for (const [name, def] of [['sakura', SAKURA], ['moor', MOOR]]) {
  test(`${name}: no tree, mound, stone or low plant grows through what stands along the road`, () => {
    for (const metres of [0, 1337]) {
      const seen = planted(def, def.trees, metres);
      assert.ok(seen.feet.length > 20 && seen.stands.length > 200, `${seen.feet.length} feet, ${seen.stands.length} plants`);
      for (const band of ['near', 'floor']) assert.equal(through(seen, band), 0, band);
    }
    const free = planted(def, { ...def.trees, keep: undefined }, 0);
    for (const band of ['near', 'floor']) assert.ok(through(free, band) > 0, `the check sees them when nothing keeps them out: ${band}`);
  });
}
test('no limb or blossom of a cherry tree reaches through a gate', () => {
  const hits = (trees, metres) => {
    const { stands, found } = planted(SAKURA, trees, metres);
    const gate = found.find((m) => (m.geometry.computeBoundingBox(), m.geometry.boundingBox.max.y > 6.5 && m.geometry.boundingBox.max.x > 5));
    const m = new THREE.Matrix4();
    const at = Array.from({ length: gate.count }, (_, i) => (gate.getMatrixAt(i, m), m.premultiply(gate.matrixWorld), m.elements[14]));
    return stands.filter((t) => t.band === 'near' && at.some((z) => z > t.box.min.z - 1 && z < t.box.max.z + 1) && t.at().some((v) => v.y < 7.3 && Math.abs(v.x - ROAD_X) < EDGE + 2 && at.some((z) => Math.abs(v.z - z) < 0.35))).length;
  };
  for (const metres of [0, 700, 2100, 4300]) assert.equal(hits(SAKURA.trees, metres), 0, `${metres} m`);
  assert.ok(hits({ ...SAKURA.trees, keep: undefined }, 700) > 0, 'the check sees them when nothing keeps them out');
});
test('the heather and stones of the moor stay off the gravel, and all its thorns lean one way', () => {
  const { stands } = planted(MOOR, MOOR.trees, 0);
  for (const t of stands) if (t.box.min.x < ROAD_X + EDGE && t.box.max.x > ROAD_X - EDGE) for (const v of t.at()) if (v.y < 0.8) assert.ok(Math.abs(v.x - ROAD_X) > EDGE, `${v.x}`);
  const turns = (kind) => stands.filter((t) => t.kind === kind).map((t) => t.turn);
  assert.ok(turns('young').length > 5 && turns('young').every((a) => Math.abs(a) < 0.5), `${turns('young')}`);
  assert.ok(turns('tall').some((a) => Math.abs(a) > 2), 'the mounds are turned every way');
});
test('what grows on the moor is drawn in small parts close to the car, and nothing of it shows under the ground', () => {
  for (const kind of ['tall', 'mid', 'young']) for (const far of [false, true]) {
    const g = MOOR.trees.tree(kind, 5, far), at = points(g), morph = g.attributes.morph;
    // A pad (morph.w of 2) is gone close to the car, and is only what stands there from further off.
    for (let i = 0; i < at.length; i++) if (morph.getW(i) < 1.5) assert.ok(at[i].y > (kind === 'young' ? -0.15 : -0.05), `${kind}: ${at[i].y}`);
    if (far || kind === 'mid') continue;
    let widest = 0, small = 0;
    for (let i = 0; i < g.index.count; i += 3) {
      const t = [0, 1, 2].map((k) => g.index.getX(i + k));
      if (morph.getW(t[0]) >= 1.5 || i < g.userData.wood) continue;
      small++;
      widest = Math.max(widest, at[t[0]].distanceTo(at[t[1]]), at[t[1]].distanceTo(at[t[2]]), at[t[2]].distanceTo(at[t[0]]));
    }
    assert.ok(small > 2000 && widest < 0.45, `${kind}: ${small} small parts, the widest ${widest} m`);
  }
});

process.exit(failed ? 1 : 0);
