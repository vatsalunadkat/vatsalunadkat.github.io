// Run:  node tests/litter.mjs      (no browser)
//
// Where petals come to rest on the car (src/scenes/dress.js), which is built here on a canvas that draws nothing: every
// face they may lie on must be out in the open, never in the cabin under the glass or the roof.
import './look.mjs'; // first: it sets the look that src/util.js reads when it loads
import assert from 'node:assert/strict';
import * as THREE from 'three';

const quiet = () => new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'length' ? 0 : quiet()), apply: () => quiet(), set: () => true });
globalThis.document = { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => quiet() }) };
globalThis.Path2D = class {};
const { buildCar } = await import('../src/car.js');
const { buildInterior } = await import('../src/interior.js');
const { buildDriver, buildPassenger } = await import('../src/people.js');
const { restingFaces } = await import('../src/scenes/dress.js');

const car = buildCar(null, null);
buildDriver(car.body, buildInterior(car, null));
buildPassenger(car.body);
car.root.updateMatrixWorld(true);
const over = [];
car.body.traverse((o) => { if (o.isMesh && o.geometry.attributes.position.count > 0) { o.material.side = THREE.DoubleSide; over.push(o); } }); // both sides: a ray from below must meet the glass

const up = new THREE.Raycaster();
const covered = (at) => { up.set(at, new THREE.Vector3(0, 1, 0)); return up.intersectObjects(over, false).length > 0; };

assert.ok(covered(new THREE.Vector3(0.35, 0.6, 0.2)), 'a place in the cabin must count as covered');
console.log('ok   a place in the cabin counts as covered');

const zones = restingFaces(car);
for (const [i, where] of ['the bonnet', "the windscreen's foot", 'the tail'].entries()) {
  const middles = zones[i].map(({ a, b, c, n }) => a.clone().add(b).add(c).divideScalar(3).addScaledVector(n, 0.006).applyMatrix4(car.body.matrixWorld));
  const inside = middles.filter(covered);
  assert.ok(middles.length > 100, `only ${middles.length} faces on ${where}`);
  assert.equal(inside.length, 0, `${inside.length} of the ${middles.length} faces on ${where} are in the cabin, the first at ${inside[0]?.toArray().map((x) => x.toFixed(2))}`);
  console.log(`ok   petals can lie on ${where}, and only out in the open`);
}
