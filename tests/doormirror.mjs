// Run:  node tests/doormirror.mjs      (no browser)
//
// The two door mirrors (src/doormirror.js): a pod in the car's paint with a dark bezel round a pane that
// reflects what is behind the car. Built on the real car model, this checks what the eye sees: the pod is a
// whole teardrop whose faces turn outward, the pane sits inside its bezel and is mapped edge to edge, each
// pane is turned in so that, from either seat, it shows what is straight behind the car (not the side of the
// road, not the sky), and the pod stands clear of the car's own skin. The numbers are in metres, written in
// full: a bezel is a centimetre wide, a pod a hand across.
import './look.mjs'; // first: it sets the look that src/util.js reads when it loads
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import * as THREE from 'three';
import { PARTS, UNIT } from '../src/car-model.js';
import { GLASS, LENGTH, doorMirror, glassOutline, profile, rearOutline } from '../src/doormirror.js';

let checks = 0;
const test = (name, fn) => { fn(); checks++; console.log(`ok   ${name}`); };

const mats = { paint: new THREE.MeshBasicMaterial(), black: new THREE.MeshBasicMaterial() };
const body = new THREE.Group();
const built = { 1: doorMirror(body, 1, mats), '-1': doorMirror(body, -1, mats) };
body.updateMatrixWorld(true);
const EYE = { 1: new THREE.Vector3(0.38, 1.1, 0.54), '-1': new THREE.Vector3(-0.38, 1.1, 0.54) }; // her seat and his
const deg = (r) => (r * 180) / Math.PI;

const positions = (geo) => {
  const a = geo.attributes.position;
  return Array.from({ length: a.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(a, i));
};
// A mesh's vertices in the car's space.
const world = (m) => positions(m.geometry).map((p) => p.applyMatrix4(m.matrixWorld));
// The way a mirror's glass faces, and its middle, in the car's space.
const normalOf = (b) => new THREE.Vector3(0, 0, 1).transformDirection(b.mirror.mesh.matrixWorld);
const middleOf = (b) => new THREE.Vector3().setFromMatrixPosition(b.mirror.mesh.matrixWorld);
// Where an eye looking at the glass's middle sees: the line of sight, turned about the glass's plane.
function sees(eye, b) {
  const d = middleOf(b).sub(eye).normalize();
  const n = normalOf(b);
  return d.addScaledVector(n, -2 * d.dot(n)).normalize();
}
// The distance from a point to a closed outline in the plane, and whether the point is inside it.
function toOutline(p, pts) {
  let best = Infinity;
  let inside = false;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const ab = b.clone().sub(a);
    const t = Math.min(1, Math.max(0, p.clone().sub(a).dot(ab) / Math.max(ab.lengthSq(), 1e-12)));
    best = Math.min(best, a.clone().addScaledVector(ab, t).distanceTo(p));
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return { distance: best, inside };
}

test('the pod is one whole teardrop, back open on the glass, nose forward, faces turned out', () => {
  for (const side of [1, -1]) {
    const geo = built[side].pod.geometry;
    const p = positions(geo);
    const zs = p.map((v) => v.z);
    assert.ok(Math.abs(Math.max(...zs)) < 1e-6, `the back is on the glass's plane (z = ${Math.max(...zs)})`);
    // LENGTH is the ruler the arm test below measures along, so the pod has to be exactly that long.
    assert.ok(Math.abs(Math.min(...zs) + LENGTH) < 1e-6, `the nose is ${LENGTH} m ahead of it (z = ${Math.min(...zs)})`);
    assert.ok(geo.index, 'an indexed shell');
    const centre = p.reduce((s, v) => s.add(v), new THREE.Vector3()).multiplyScalar(1 / p.length);
    const idx = geo.index.array;
    let worst = Infinity;
    for (let i = 0; i < idx.length; i += 3) {
      const [a, b, c] = [p[idx[i]], p[idx[i + 1]], p[idx[i + 2]]];
      const n = new THREE.Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a));
      if (n.length() < 1e-12) continue;
      const out = n.normalize().dot(a.clone().add(b).add(c).multiplyScalar(1 / 3).sub(centre).normalize());
      worst = Math.min(worst, out);
      assert.ok(out > 0, `triangle ${i / 3} faces into the pod, not out of it (${out.toFixed(3)})`);
    }
    assert.ok(worst > 0.05, `every face turns clearly out (the least is ${worst.toFixed(3)})`);
  }
});

test('the glass is a rounded pane, mapped edge to edge so that the whole reflection shows', () => {
  for (const side of [1, -1]) {
    const geo = built[side].mirror.mesh.geometry;
    const p = positions(geo);
    const uv = geo.attributes.uv;
    const u = Array.from({ length: uv.count }, (_, i) => uv.getX(i));
    const v = Array.from({ length: uv.count }, (_, i) => uv.getY(i));
    assert.ok(Math.abs(Math.min(...u)) < 1e-6 && Math.abs(Math.max(...u) - 1) < 1e-6, `u runs 0 to 1 (${Math.min(...u)} to ${Math.max(...u)})`);
    assert.ok(Math.abs(Math.min(...v)) < 1e-6 && Math.abs(Math.max(...v) - 1) < 1e-6, `v runs 0 to 1 (${Math.min(...v)} to ${Math.max(...v)})`);
    // And the right way round: the picture grows to the right and upward along the glass, so the reflection is neither mirrored nor upside down.
    const grows = (along, across) => {
      const order = along.map((_, i) => i).sort((i, j) => along[i] - along[j]);
      return order.every((k, n) => n === 0 || across[k] >= across[order[n - 1]] - 1e-9);
    };
    assert.ok(grows(p.map((q) => q.x), u), 'u grows with x: the picture is not flipped left to right');
    assert.ok(grows(p.map((q) => q.y), v), 'v grows with y: the picture is not upside down');
    assert.ok(Math.abs(Math.max(...p.map((q) => q.x)) - GLASS.w / 2) < 1e-6 && Math.abs(Math.max(...p.map((q) => q.y)) - GLASS.h / 2) < 1e-6, 'it fills the size the mirror renders for');
    assert.ok(p.some((q) => Math.abs(Math.abs(q.x) - GLASS.w / 2) > 0.002 && Math.abs(Math.abs(q.y) - GLASS.h / 2) < 1e-6), 'its corners are rounded off');
  }
});

test('a dark bezel of 6 to 14 mm runs all round the glass, out to the pod\'s rim', () => {
  const rim = rearOutline();
  const edge = glassOutline();
  for (const q of edge) {
    const { distance, inside } = toOutline(q, rim);
    assert.ok(inside, 'the glass lies inside the pod\'s back');
    assert.ok(distance > 0.006 && distance < 0.014, `the bezel is ${(distance * 1000).toFixed(1)} mm wide here`);
  }
  for (const side of [1, -1]) {
    const p = positions(built[side].bezel.geometry);
    const xs = p.map((v) => v.x);
    const ys = p.map((v) => v.y);
    const rx = Math.max(...rim.map((v) => v.x));
    const ry = Math.max(...rim.map((v) => v.y));
    assert.ok(Math.abs(Math.max(...xs) - rx) < 1e-4 && Math.abs(Math.max(...ys) - ry) < 1e-4, 'its outer edge is the pod\'s rim');
    const front = Math.max(...p.map((v) => v.z));
    assert.ok(front > 0.0015 && front < 0.0035, `it stands 2 mm proud of the glass's plane, the glass sunk a little behind it (${front})`);
    const glassZ = built[side].mirror.mesh.position.z;
    assert.ok(glassZ > 0 && glassZ < front - 0.0005, `the glass is behind the bezel's face (${glassZ} < ${front})`);
  }
});

// How far to turn and tilt is decided by what each seat sees (the two tests below); this one is about the shape of it:
// facing back, turned toward the car and up, and the same on both sides.
test('each glass faces back, turned in toward the car and up, and the two sides are mirror images', () => {
  const n = { 1: normalOf(built[1]), '-1': normalOf(built[-1]) };
  for (const side of [1, -1]) {
    assert.ok(n[side].z > 0.9, `it faces back (z = ${n[side].z.toFixed(3)})`);
    assert.ok(-side * n[side].x > 0.1, `it turns in toward the car: x = ${n[side].x.toFixed(3)} on the ${side > 0 ? 'passenger' : 'driver'}'s side`);
    assert.ok(n[side].y > 0, `and up, not down (y = ${n[side].y.toFixed(3)})`);
  }
  const apart = Math.max(Math.abs(n[1].x + n[-1].x), Math.abs(n[1].y - n[-1].y), Math.abs(n[1].z - n[-1].z));
  assert.ok(apart < 1e-9, `the same turn and the same tilt on both sides (they differ by ${apart})`);
});

test('from each seat, the near mirror shows what is straight behind the car, a little out along the flank', () => {
  for (const side of [1, -1]) {
    const r = sees(EYE[side], built[side]);
    assert.ok(r.z > 0.9, `her own side: it looks back (z = ${r.z.toFixed(3)}, ${deg(Math.acos(r.z)).toFixed(1)} degrees off straight back)`);
    assert.ok(Math.sign(r.x) === side && Math.abs(deg(Math.atan2(r.x, r.z))) < 25, `a little outward, not sideways (${deg(Math.atan2(r.x, r.z)).toFixed(1)} degrees)`);
    // The pane is a few degrees tall from the seat (0.058 m at 0.8 m is 4 degrees): the horizon has to be in it,
    // or the mirror shows only the road and the tree trunks' feet.
    assert.ok(r.y > -0.035 && r.y < 0.01, `the horizon is in the pane: it looks ${deg(Math.asin(r.y)).toFixed(1)} degrees below it, the pane being 4 tall`);
  }
});

test('the far mirror shows the rear quarter on its own side: backward, not forward and not up', () => {
  for (const side of [1, -1]) {
    const r = sees(EYE[-side], built[side]);
    assert.ok(r.z > 0.7, `it looks back (z = ${r.z.toFixed(3)})`);
    assert.ok(Math.sign(r.x) === side, `to its own side (x = ${r.x.toFixed(3)})`);
    assert.ok(r.y < 0.05, `not at the sky (y = ${r.y.toFixed(3)})`);
  }
});

test('the pod is a hand across and stands clear of the car\'s skin, beside the windscreen pillar', () => {
  const skin = [];
  for (const [key, [pos]] of Object.entries(PARTS)) {
    if (key === 'rearWindow') continue;
    const bytes = Buffer.from(pos, 'base64');
    const a = Float32Array.from(new Int16Array(bytes.buffer, bytes.byteOffset, bytes.length / 2), (v) => v * UNIT);
    for (let i = 0; i < a.length; i += 3) skin.push(new THREE.Vector3(a[i], a[i + 1], a[i + 2]));
  }
  for (const side of [1, -1]) {
    const b = built[side];
    const pts = world(b.pod).concat(world(b.bezel));
    const box = new THREE.Box3().setFromPoints(pts);
    const h = box.max.y - box.min.y;
    assert.ok(h > 0.07 && h < 0.09, `the pod is ${(h * 1000).toFixed(0)} mm tall`);
    const own = new THREE.Box3().setFromPoints(positions(b.pod.geometry).concat(positions(b.bezel.geometry)));
    const w = own.max.x - own.min.x;
    const l = own.max.z - own.min.z;
    assert.ok(w > 0.12 && w < 0.15, `${(w * 1000).toFixed(0)} mm across`);
    assert.ok(l > 0.10 && l < 0.14, `and ${(l * 1000).toFixed(0)} mm from the glass to the nose`);
    const inner = side > 0 ? box.min.x : -box.max.x;
    const outer = side > 0 ? box.max.x : -box.min.x;
    assert.ok(inner > 0.9, `the pod's inboard edge is ${(inner * 1000).toFixed(0)} mm out, beyond the belt line (890 mm)`);
    assert.ok(outer < 1.12, `and its outboard edge no more than ${(outer * 1000).toFixed(0)} mm out`);
    // The pod's own box (turned with it), a little larger: not one point of the car's skin may lie inside.
    own.expandByScalar(0.002);
    const inside = skin.filter((q) => own.containsPoint(b.head.worldToLocal(q.clone())));
    assert.equal(inside.length, 0, `${inside.length} points of the car's skin lie inside the pod's box`);
  }
});

test('the arm runs from the door into the pod, and ends inside it where it cannot be seen', () => {
  for (const side of [1, -1]) {
    const b = built[side];
    assert.ok(Math.abs(b.foot.x) > 0.85 && Math.abs(b.foot.x) < 0.89 && Math.sign(b.foot.x) === side, `its foot is in the door's top edge (x = ${b.foot.x})`);
    const local = b.head.worldToLocal(b.top.clone());
    const t = -local.z / LENGTH;
    assert.ok(t > 0.1 && t < 0.9, `its end is inside the pod's length (${(t * 100).toFixed(0)} % of the way to the nose)`);
    const at = profile(t);
    const section = rearOutline().map((q) => q.clone().multiplyScalar(at.s * 0.8));
    assert.ok(toOutline(new THREE.Vector2(local.x, local.y - at.cy), section).inside, `and inside the section there, not in the air (${local.x.toFixed(3)}, ${local.y.toFixed(3)})`);
    // How thick it looks at each end: its own points' distance from the line between its two ends.
    const line = b.top.clone().sub(b.foot);
    const rings = world(b.arm).map((q) => {
      const t = q.clone().sub(b.foot).dot(line) / line.lengthSq();
      return { t, r: q.clone().sub(b.foot).addScaledVector(line, -t).length() };
    });
    const thickness = (from, to) => Math.max(...rings.filter(({ t }) => t >= from && t <= to).map(({ r }) => r));
    const atDoor = thickness(-0.01, 0.01);
    const atPod = thickness(0.99, 1.01);
    assert.ok(atPod <= 0.016 && atDoor >= 0.016 && atDoor > atPod, `it is thinner where it meets the pod (${(atPod * 1000).toFixed(0)} mm) than at the door (${(atDoor * 1000).toFixed(0)} mm), a stalk and not a post`);
  }
});

console.log(`${checks} checks passed`);
