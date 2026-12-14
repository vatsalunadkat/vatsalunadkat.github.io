// Run:  node tests/rear.mjs      (no browser)
//
// The frame round the fastback window and the four bars up it (src/rear.js), built on the real pane of the
// owner's car model: the frame must lie along the glass's edge on the cabin side, and every bar must end
// inside it, whole, so that no bar looks as if it hangs in the air. The numbers are in metres, written
// here in full: they are what the eye sees (a bar is two centimetres across, the frame three).
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { PARTS, UNIT } from '../src/car-model.js';
import { BAR_R, FRAME_R, edgeLoop, faceOf, rearFrame } from '../src/rear.js';

let checks = 0;
const test = (name, fn) => { fn(); checks++; console.log(`ok   ${name}`); };

const bytes = Buffer.from(PARTS.rearWindow[0], 'base64');
const pane = Float32Array.from(new Int16Array(bytes.buffer, bytes.byteOffset, bytes.length / 2), (v) => v * UNIT);
const rear = rearFrame(pane);
const edge = edgeLoop(pane);

// The distance from a point to a closed line of points, and the nearest point on it.
function nearest(p, line) {
  let best = null;
  for (let i = 0; i < line.length; i++) {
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

console.log(`${checks} checks passed`);
