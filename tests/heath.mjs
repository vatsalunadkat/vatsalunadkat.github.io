// Run:  node tests/heath.mjs      (no browser)
//
// What grows on the moor, in every look and in the middle forest: small parts close to the car where there are any, the pads
// elsewhere, and nothing of it under the ground, which hides nothing that lies under it (src/world.js).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

const LOOKS = ['smooth', 'toon', 'paint', 'low'];
const LOOK = process.argv[2];
if (!LOOK) {
  const runs = LOOKS.map((look) => spawnSync(process.execPath, [fileURLToPath(import.meta.url), look], { encoding: 'utf8' }));
  for (const run of runs) console.log(run.stdout + run.stderr);
  process.exit(runs.every((run) => run.status === 0) ? 0 : 1);
}
globalThis.location = { search: `?style=${LOOK}` };
const { setForest } = await import('../src/util.js');
const foliage = await import('../src/foliage.js'); // read through it: tune() puts new values in WIDEN and SWAP
const { NEEDLE, PAD, tune } = foliage;
const { HEATH } = await import('../src/heath.js');
const { buildForest } = await import('../src/pines.js');

let failed = 0;
function test(name, fn) {
  try { fn(); console.log(`ok   ${LOOK}: ${name}`); } catch (e) { failed++; console.log(`FAIL ${LOOK}: ${name}\n     ${e.message}`); }
}
const GROUND = -0.03; // m, src/world.js
// Each corner where the shader draws it with its near parts widened `wide` times.
const drawn = (g, wide) => Array.from({ length: g.attributes.position.count }, (_, i) =>
  new THREE.Vector3().fromBufferAttribute(g.attributes.position, i).addScaledVector(new THREE.Vector3().fromBufferAttribute(g.attributes.side, i), wide - 1));
// The triangles whose corners have this morph.w, as three corners each.
const faces = (g, w, wide = 1) => {
  const at = drawn(g, wide), out = [];
  for (let i = 0; i < g.index.count; i += 3) if (g.attributes.morph.getW(g.index.getX(i)) === w) out.push([0, 1, 2].map((k) => at[g.index.getX(i + k)]));
  return out;
};
const narrow = ([a, b, c]) => { // a triangle's width across its longest side
  return new THREE.Triangle(a, b, c).getArea() * 2 / longest([a, b, c]);
};
const longest = ([a, b, c]) => Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a));
const pixels = (m, away) => (m / away) * (450 / Math.tan((35 * Math.PI) / 180)); // on a screen 900 px tall, through the seat's lens of 70 degrees

function grown(forest) {
  const at = forest === 'full' ? '' : ' in the middle forest';
  const parts = {};
  for (const kind of ['tall', 'young']) {
    const name = kind === 'tall' ? 'mound' : 'thorn tree';
    const g = HEATH.tree(kind, 5, false);
    parts[kind] = faces(g, NEEDLE).length;
    if (LOOK !== 'smooth') {
      test(`a ${name} keeps its pads at every distance`, () => {
        assert.equal(parts[kind], 0);
        assert.equal(faces(g, PAD).length, 0, 'no pad goes away close to the car');
        assert.ok(g.index.count / 3 > 200, `${g.index.count / 3} triangles`);
      });
      continue;
    }
    test(`close to the car a ${name} is small parts${at}, and its pads are gone`, () => {
      assert.ok(parts[kind] > 1000, `${parts[kind]} small parts`);
      assert.ok(faces(g, PAD).length > 100 && faces(g, 0).length * 3 === g.userData.wood, 'every pad has parts in its place');
      const close = Math.max(...faces(g, NEEDLE, foliage.WIDEN.min).map(narrow)), far = Math.max(...faces(g, NEEDLE, foliage.WIDEN.max).map(narrow));
      assert.ok(close <= 0.08, `${close} m wide close by`);
      const long = Math.max(...faces(g, NEEDLE).map(longest));
      assert.ok(long <= 0.36, `${long} m long`);
      assert.ok(pixels(far, foliage.SWAP.tree.near[0]) <= 6, `${pixels(far, foliage.SWAP.tree.near[0])} px wide at ${foliage.SWAP.tree.near[0]} m`);
    });
  }
  if (LOOK === 'smooth') test(`from the seat the crown of a thorn tree is as full as from above${at}`, () => {
    const eye = new THREE.Vector3(6, 1.1, 0), sky = new THREE.Vector3(6, 20, 0), n = new THREE.Vector3();
    const seen = (from) => faces(HEATH.tree('young', 5, false), NEEDLE).filter((t) => new THREE.Triangle(...t).getNormal(n).dot(from.clone().sub(t[0])) > 0).length;
    assert.ok(seen(eye) > seen(sky) * 0.9, `${seen(eye)} from the seat, ${seen(sky)} from above`);
  });
  test(`nothing planted on the moor shows under the ground${at}`, () => {
    const scene = new THREE.Scene();
    buildForest(scene, undefined, undefined, HEATH);
    scene.updateMatrixWorld(true);
    const low = {}, own = new THREE.Matrix4(), v = new THREE.Vector3();
    scene.traverse((o) => {
      if (!o.isInstancedMesh || !['near', 'far', 'floor'].includes(o.userData.band)) return;
      for (const wide of [1, foliage.WIDEN.max]) {
        const at = drawn(o.geometry, wide);
        for (let i = 0; i < o.count; i++) {
          o.getMatrixAt(i, own);
          own.premultiply(o.matrixWorld);
          for (const p of at) low[o.userData.kind] = Math.min(low[o.userData.kind] ?? 9, v.copy(p).applyMatrix4(own).y);
        }
      }
    });
    assert.equal(Object.keys(low).length, 6, `${Object.keys(low)}`);
    for (const [kind, y] of Object.entries(low)) assert.ok(y >= GROUND, `${kind}: ${y} m`);
  });
  return parts;
}
const full = grown('full');
if (LOOK === 'smooth') {
  setForest('middle');
  tune();
  const middle = grown('middle');
  test('the middle forest has at most two thirds of the small parts', () => {
    for (const kind of ['tall', 'young']) assert.ok(middle[kind] <= full[kind] * 0.67, `${kind}: ${middle[kind]} of ${full[kind]}`);
  });
}
process.exit(failed ? 1 : 0);
