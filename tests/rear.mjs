// Run:  node tests/rear.mjs      (no browser)
//
// The frame round the fastback window and the four bars up it (src/rear.js), built on the real pane of the
// owner's car model: the frame must lie along the glass's edge on the cabin side, and every bar must end
// inside it, whole, so that no bar looks as if it hangs in the air, and along the whole of its length it must
// lie under the glass, which is not flat. Nothing of the frame may be out in the open, and the car itself, built
// here on a canvas that draws nothing, must draw the frame and the rods once, on its body, with no other bar.
// The numbers are in metres, written here in full: they are what the eye sees (a bar is two centimetres across,
// the frame three).
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import * as THREE from 'three';
import { PARTS, UNIT } from '../src/car-model.js';
import { BAR_R, FRAME_R, edgeLoop, faceOf, rearFrame } from '../src/rear.js';

let checks = 0;
const test = (name, fn) => { fn(); checks++; console.log(`ok   ${name}`); };

// The points of one of the model's parts, in metres: nine numbers a triangle.
function positions(name) {
  const bytes = Buffer.from(PARTS[name][0], 'base64');
  return Float32Array.from(new Int16Array(bytes.buffer, bytes.byteOffset, bytes.length / 2), (v) => v * UNIT);
}

const pane = positions('rearWindow');
const rear = rearFrame(pane);
const edge = edgeLoop(pane);

// The distance from a point to a line of points (closed, unless told otherwise), and the nearest point on it.
function nearest(p, line, closed = true) {
  let best = null;
  for (let i = 0; i < (closed ? line.length : line.length - 1); i++) {
    const a = line[i];
    const b = line[(i + 1) % line.length];
    const ab = b.clone().sub(a);
    const t = Math.min(1, Math.max(0, p.clone().sub(a).dot(ab) / Math.max(ab.lengthSq(), 1e-12)));
    const q = a.clone().addScaledVector(ab, t);
    if (!best || q.distanceTo(p) < best.distance) best = { point: q, distance: q.distanceTo(p) };
  }
  return best;
}

test('the real pane has one edge, and it is the glass\'s outline: 0.92 m across, 0.64 m from top to foot', () => {
  const xs = edge.map((p) => p.x);
  const zs = edge.map((p) => p.z);
  assert.ok(Math.max(...xs) - Math.min(...xs) > 0.9 && Math.max(...xs) - Math.min(...xs) < 0.95, 'width');
  assert.ok(Math.max(...zs) - Math.min(...zs) > 0.62 && Math.max(...zs) - Math.min(...zs) < 0.66, 'length');
});

test('a pane with a hole in it has no single edge', () => {
  const square = (x, y) => [x, y, 0, x + 1, y, 0, x + 1, y + 1, 0, x, y, 0, x + 1, y + 1, 0, x, y + 1, 0];
  const ring = [];
  for (let x = 0; x < 3; x++) for (let y = 0; y < 3; y++) if (x !== 1 || y !== 1) ring.push(...square(x, y));
  assert.throws(() => edgeLoop(Float32Array.from(ring)), /no single edge/);
  const whole = [];
  for (let x = 0; x < 2; x++) for (let y = 0; y < 2; y++) whole.push(...square(x, y));
  assert.equal(edgeLoop(Float32Array.from(whole)).length, 8, 'a two by two pane: eight points round its edge');
});

test('the glass faces up and back, out of the cabin', () => {
  assert.ok(rear.face.y > 0.9 && rear.face.z > 0.2 && rear.face.z < 0.4, `${rear.face.toArray().map((v) => v.toFixed(3))}`);
  assert.ok(Math.abs(faceOf(pane).dot(rear.face) - 1) < 1e-9);
});

test('the frame lies along the glass\'s edge, 1.5 to 1.75 cm under it, and none of it is outside the glass', () => {
  for (const p of rear.loop) {
    const { point, distance } = nearest(p, edge);
    assert.ok(distance > 0.015 && distance < 0.0175, `middle line ${(distance * 1000).toFixed(2)} mm from the edge`);
    assert.ok(p.clone().sub(point).dot(rear.face) < -0.014, 'under the glass');
  }
  const g = rear.frame.attributes.position;
  let above = -Infinity;
  const v = rear.loop[0].clone();
  for (let i = 0; i < g.count; i++) {
    v.fromBufferAttribute(g, i);
    const { point } = nearest(v, edge);
    above = Math.max(above, v.clone().sub(point).dot(rear.face));
  }
  assert.ok(above < 0.0005, `the frame comes ${(above * 1000).toFixed(2)} mm out past the glass`);
});

test('the frame is three centimetres across and its faces turn out of it', () => {
  assert.ok(FRAME_R >= 0.0145 && FRAME_R <= 0.0175, 'radius');
  const g = rear.frame;
  const p = g.attributes.position;
  const index = g.index.array;
  const a = new (rear.loop[0].constructor)();
  const b = a.clone();
  const c = a.clone();
  const n = a.clone();
  const mid = a.clone();
  for (let i = 0; i < index.length; i += 3) {
    a.fromBufferAttribute(p, index[i]);
    b.fromBufferAttribute(p, index[i + 1]);
    c.fromBufferAttribute(p, index[i + 2]);
    n.copy(b).sub(a).cross(c.clone().sub(a));
    mid.copy(a).add(b).add(c).multiplyScalar(1 / 3);
    assert.ok(n.dot(mid.clone().sub(nearest(mid, rear.loop).point)) > 0, `triangle ${i / 3} faces into the frame, not out of it`);
  }
});

test('four bars, fanned out toward the foot of the window, each from its top to its foot', () => {
  assert.equal(rear.bars.length, 4);
  for (const { top, foot } of rear.bars) {
    assert.ok(top.z < foot.z - 0.5, 'from the front of the window to the back');
    assert.ok(top.y > foot.y + 0.1, 'the top is higher: the window slopes down toward the deck');
    assert.ok(Math.abs(top.x) < 0.46 && Math.abs(foot.x) < 0.46, 'inside the glass');
  }
  const spread = rear.bars.map(({ top, foot }) => Math.abs(foot.x) - Math.abs(top.x));
  assert.ok(spread.every((s) => s > 0.02 && s < 0.12), `fan ${spread.map((s) => s.toFixed(3))}`);
});

test('every bar ends inside the frame, the whole of its end: its rim lies within 1.3 cm of the frame\'s middle line', () => {
  assert.ok(BAR_R <= 0.0105, 'a bar is two centimetres across');
  for (const { top, foot } of rear.bars) {
    const axis = top.clone().sub(foot).normalize();
    for (const [end, name] of [[top, 'top'], [foot, 'foot']]) {
      assert.ok(nearest(end, rear.loop).distance < 0.001, `the ${name} of a bar is ${(nearest(end, rear.loop).distance * 1000).toFixed(2)} mm off the frame`);
      const across = new (end.constructor)(1, 0, 0).cross(axis).normalize();
      const up = axis.clone().cross(across);
      for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 3;
        const rim = end.clone().addScaledVector(across, Math.cos(a) * BAR_R).addScaledVector(up, Math.sin(a) * BAR_R);
        assert.ok(nearest(rim, rear.loop).distance < 0.013, `rim of the ${name}: ${(nearest(rim, rear.loop).distance * 1000).toFixed(1)} mm`);
      }
    }
  }
});

// ---- The bars along their whole length. The pane is not flat: it dips between the roof and the middle of the window,
// so a straight bar from its top to its foot comes out through the glass there. These tests read the rods' own points.
const glass = [];
for (let i = 0; i < pane.length; i += 9) glass.push([0, 3, 6].map((o) => new THREE.Vector3(pane[i + o], pane[i + o + 1], pane[i + o + 2])));
const ray = new THREE.Ray();
const spot = new THREE.Vector3();

// How far (m) a point lies under the glass, measured the way the glass faces; negative when it is out past it.
// Null where there is no glass over or under it. Seen from 30 cm outside, the first triangle the ray meets is the glass.
function under(point) {
  const out = point.clone().addScaledVector(rear.face, 0.3);
  ray.set(out, rear.face.clone().negate());
  let first = Infinity;
  for (const [a, b, c] of glass) {
    const q = ray.intersectTriangle(a, b, c, false, spot);
    if (q) first = Math.min(first, out.distanceTo(q));
  }
  return first === Infinity ? null : 0.3 - first;
}

const rodPoints = Array.from({ length: rear.rods.attributes.position.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(rear.rods.attributes.position, i));
const rodIndex = rear.rods.index.array;

test('the rods are the bars: each bar\'s path runs from its foot to its top, with a ring of six points round every point of it', () => {
  for (const { top, foot, path } of rear.bars) {
    assert.ok(path[0].distanceTo(foot) < 1e-9 && path[path.length - 1].distanceTo(top) < 1e-9, 'a bar\'s path runs from its foot to its top');
    for (const q of path) {
      const ring = rodPoints.filter((v) => v.distanceTo(q) < BAR_R * 1.1);
      assert.ok(ring.length >= 6, `${ring.length} points of a rod within a bar's radius of a point of its bar, at z = ${q.z.toFixed(2)}`);
    }
  }
});

test('every bar lies under the glass along its whole length: none of it comes out past the glass, and every ring of it is within 3.5 cm of the glass', () => {
  const points = rodPoints.slice();
  for (let i = 0; i < rodIndex.length; i += 3) points.push(rodPoints[rodIndex[i]].clone().add(rodPoints[rodIndex[i + 1]]).add(rodPoints[rodIndex[i + 2]]).multiplyScalar(1 / 3));
  const inFrame = (v) => nearest(v, rear.loop).distance < FRAME_R; // the ends are in the frame's tube: the tests above are about them
  let checked = 0;
  for (const v of points) {
    if (inFrame(v)) continue;
    checked++;
    const depth = under(v);
    const where = `a bar's point at z = ${v.z.toFixed(2)}, x = ${v.x.toFixed(2)}`;
    assert.ok(depth !== null, `${where} has no glass over it or under it`);
    assert.ok(depth > 0.0005, `${where} is ${(-depth * 1000).toFixed(1)} mm out past the glass`);
  }
  assert.ok(checked > 0.8 * points.length, `only ${checked} of ${points.length} points were looked at`);
  let rings = 0;
  for (const { path } of rear.bars) {
    for (const q of path) {
      if (inFrame(q)) continue;
      rings++;
      const approach = Math.min(...rodPoints.filter((v) => v.distanceTo(q) < BAR_R * 1.1).map(under));
      assert.ok(approach < 0.035, `a bar hangs ${(approach * 1000).toFixed(1)} mm from the glass at z = ${q.z.toFixed(2)}: it looks detached from it`);
    }
  }
  assert.ok(rings > 100, `only ${rings} rings were looked at`);
});

test('the bars are straight where the glass lets them be: away from their ends no bar bends in more than 5 places, and no bend is sharper than 25 degrees', () => {
  for (const { path } of rear.bars) {
    let bends = 0;
    for (let i = 3; i < path.length - 3; i++) {
      const before = path[i].clone().sub(path[i - 1]).normalize();
      const after = path[i + 1].clone().sub(path[i]).normalize();
      const bend = (Math.acos(Math.min(1, before.dot(after))) * 180) / Math.PI;
      assert.ok(bend < 25, `a bar bends ${bend.toFixed(1)} degrees at z = ${path[i].z.toFixed(2)}`);
      if (bend > 1) bends++;
    }
    assert.ok(bends <= 5, `a bar bends in ${bends} places: it copies the glass's facets`);
  }
});

test('the rods are whole: every triangle faces out of its rod, and none of it is a sliver', () => {
  for (let i = 0; i < rodIndex.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => rodPoints[rodIndex[i + k]]);
    const n = b.clone().sub(a).cross(c.clone().sub(a));
    const mid = a.clone().add(b).add(c).multiplyScalar(1 / 3);
    const axis = rear.bars.map((bar) => nearest(mid, bar.path, false));
    const near = axis.reduce((best, h) => (h.distance < best.distance ? h : best));
    assert.ok(n.length() > 1e-7, `triangle ${i / 3} has no area`);
    assert.ok(n.dot(mid.clone().sub(near.point)) > 0, `triangle ${i / 3} faces into its rod, not out of it`);
  }
});

// ---- What the car draws. The car is built here the way the page builds it, on a canvas that draws nothing (the
// paint on its textures is no part of this), and read back: these tests look at what the car shows, not at how
// src/car.js is written. The page merges the car's static meshes afterwards; that is left out here.
globalThis.location = { search: '' }; // src/util.js reads the page's address when it loads
const quiet = () => new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'length' ? 0 : quiet()), apply: () => quiet(), set: () => true });
globalThis.document = { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => quiet() }) };
const { buildCar } = await import('../src/car.js');
const car = buildCar(null, null);
car.root.updateMatrixWorld(true);
const meshes = [];
car.root.traverse((o) => { if (o.isMesh && o.geometry.attributes.position.count > 0) meshes.push(o); });

// The meshes of the car made of exactly these points (to a micrometre).
const madeOf = (geometry) => meshes.filter((m) => {
  const a = m.geometry.attributes.position;
  const b = geometry.attributes.position;
  return a.count === b.count && a.array.every((v, i) => Math.abs(v - b.array[i]) < 1e-6);
});

test('the car draws the frame and the rods once each, solid and in view, on its body where they were made', () => {
  for (const [name, geometry] of [['frame', rear.frame], ['rods', rear.rods]]) {
    const drawn = madeOf(geometry);
    assert.equal(drawn.length, 1, `the car must draw the ${name} once, not ${drawn.length} times`);
    const m = drawn[0];
    assert.ok(m.parent === car.body, `the ${name} must be on the body, so that it bounces and sways with it`); // not assert.equal: it would print both scene graphs
    assert.ok(m.matrix.equals(new THREE.Matrix4()), `the ${name} must be drawn where it was made, not moved, turned or scaled`);
    for (let o = m; o; o = o.parent) assert.ok(o.visible, `the ${name} must be in view`);
    assert.ok(!m.material.transparent && m.material.opacity === 1, `the ${name} must be solid, not glass`);
  }
});

test('the car draws no other bar: nothing else it draws is a thin straight tube along the line from a bar\'s foot to its top', () => {
  const rods = madeOf(rear.rods)[0];
  const at = new THREE.Vector3();
  for (const m of meshes) {
    if (m === rods) continue;
    const p = m.geometry.attributes.position;
    for (const { foot, top } of rear.bars) {
      const line = new THREE.Line3(foot, top);
      let hugs = true;
      for (let i = 0; i < p.count && hugs; i++) {
        at.fromBufferAttribute(p, i);
        m.localToWorld(at);
        hugs = line.closestPointToPoint(at, true, spot).distanceTo(at) < BAR_R * 1.5;
      }
      assert.ok(!hugs, `a mesh of the car is a straight bar from (${foot.toArray().map((x) => x.toFixed(2))}) to (${top.toArray().map((x) => x.toFixed(2))}): it would come out through the glass`);
    }
  }
});

test('no part of the frame is out in the open: along the way the glass faces, the glass or the body\'s own skin is over every point of it', () => {
  const skin = [];
  for (const name of Object.keys(PARTS)) {
    const a = positions(name);
    for (let i = 0; i < a.length; i += 9) skin.push([0, 3, 6].map((o) => new THREE.Vector3(a[i + o], a[i + o + 1], a[i + o + 2])));
  }
  const positionsOfFrame = rear.frame.attributes.position;
  const closest = new THREE.Vector3();
  let seen = 0;
  for (let i = 0; i < positionsOfFrame.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(positionsOfFrame, i);
    ray.set(v, rear.face);
    if (skin.some(([a, b, c]) => ray.intersectTriangle(a, b, c, false, spot))) { seen++; continue; }
    // Nothing is over it: all right only where the frame's path strays out past the pane's own edge, by up to 2 mm.
    const gap = Math.min(...skin.map((t) => new THREE.Triangle(...t).closestPointToPoint(v, closest).distanceTo(v)));
    assert.ok(gap < 0.002, `a point of the frame at (${v.toArray().map((x) => x.toFixed(3))}) is in the open: nothing is over it, and the nearest skin is ${(gap * 1000).toFixed(1)} mm away`);
  }
  assert.ok(seen > positionsOfFrame.count * 0.9, `${seen} of ${positionsOfFrame.count} points of the frame have the glass or the body over them`);
});

console.log(`${checks} checks passed`);
