import * as THREE from 'three';

// The frame round the fastback window and the four bars up the inside of it, built from the glass's
// own edge: the frame lies along that edge, and every bar ends inside the frame, so nothing floats.

export const FRAME_R = 0.016; // the frame's radius
export const BAR_R = 0.01; // a bar's radius: smaller than the frame's, so that a bar's end is lost in it
const SHIFT = FRAME_R + 0.001; // how far under the glass the frame's middle lies: all of it is on the cabin side
const SIDES = 6;
const THIN = 0.002; // how far (m) the frame's path may stray from the glass's edge: invisible on a tube three centimetres across

// The edge of a triangle soup (nine numbers a triangle) as one closed loop of points in order:
// the sides that belong to one triangle only.
export function edgeLoop(p) {
  const ids = new Map();
  const points = [];
  const vertex = (i) => {
    const key = [0, 1, 2].map((k) => Math.round(p[i * 3 + k] * 1e5)).join('|');
    if (!ids.has(key)) {
      ids.set(key, points.length);
      points.push(new THREE.Vector3(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]));
    }
    return ids.get(key);
  };
  const uses = new Map();
  for (let t = 0; t < p.length / 9; t++) {
    const v = [vertex(t * 3), vertex(t * 3 + 1), vertex(t * 3 + 2)];
    for (let k = 0; k < 3; k++) {
      const a = v[k];
      const b = v[(k + 1) % 3];
      const key = a < b ? `${a}|${b}` : `${b}|${a}`;
      uses.set(key, (uses.get(key) ?? 0) + 1);
    }
  }
  const next = new Map();
  for (const [key, n] of uses) {
    if (n !== 1) continue;
    const [a, b] = key.split('|').map(Number);
    next.set(a, [...(next.get(a) ?? []), b]);
    next.set(b, [...(next.get(b) ?? []), a]);
  }
  const start = next.keys().next().value;
  const order = [start];
  for (let prev = -1, at = start; ;) {
    const [a, b] = next.get(at);
    const to = a !== prev ? a : b;
    if (to === start) break;
    order.push(to);
    prev = at;
    at = to;
    if (order.length > next.size) break;
  }
  if (order.length !== next.size || [...next.values()].some((n) => n.length !== 2)) throw new Error('the window pane has no single edge');
  return order.map((i) => points[i]);
}

// The way the glass faces, out of the cabin: the sum of its triangles' normals, turned to point up.
export function faceOf(p) {
  const n = new THREE.Vector3();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  for (let i = 0; i < p.length; i += 9) {
    a.set(p[i + 3] - p[i], p[i + 4] - p[i + 1], p[i + 5] - p[i + 2]);
    b.set(p[i + 6] - p[i], p[i + 7] - p[i + 1], p[i + 8] - p[i + 2]);
    n.add(a.cross(b));
  }
  n.normalize();
  return n.y < 0 ? n.negate() : n;
}

// The loop with every point that lies within `tol` of the line between its neighbours taken out (Douglas-Peucker,
// run on the two halves of the loop, split at the point farthest from the first). The glass's edge carries runs of
// points a few millimetres apart at its corners; a ring of the frame's width at such a corner reaches back past the
// ring before it (the tube folds over itself), so the frame is swept along the corners themselves and the straight
// stretches between them, not along every point of the model's mesh.
function thin(points, tol) {
  const run = (line) => {
    if (line.length < 3) return line;
    const a = line[0];
    const ab = line[line.length - 1].clone().sub(a);
    let worst = 0;
    let at = -1;
    for (let i = 1; i < line.length - 1; i++) {
      const t = Math.min(1, Math.max(0, line[i].clone().sub(a).dot(ab) / Math.max(ab.lengthSq(), 1e-12)));
      const d = line[i].distanceTo(a.clone().addScaledVector(ab, t));
      if (d > worst) { worst = d; at = i; }
    }
    return worst <= tol ? [a, line[line.length - 1]] : [...run(line.slice(0, at + 1)).slice(0, -1), ...run(line.slice(at))];
  };
  let far = 0;
  for (let i = 1; i < points.length; i++) if (points[i].distanceTo(points[0]) > points[far].distanceTo(points[0])) far = i;
  return [...run(points.slice(0, far + 1)).slice(0, -1), ...run([...points.slice(far), points[0]]).slice(0, -1)];
}

// How far back along each of its two segments a mitred ring of the frame's radius reaches at `b`: FRAME_R * tan(turn / 2).
const reach = (a, b, c) => {
  const u = b.clone().sub(a).normalize();
  const v = c.clone().sub(b).normalize();
  return FRAME_R * Math.tan(Math.acos(Math.min(1, Math.max(-1, u.dot(v)))) / 2);
};

// Two neighbouring points closer than the sum of their two reaches would fold the tube between them (the inner side of
// the one ring lies past the other ring), so the gentler of the two is taken out, until none is left. A little over the
// sum is asked, so that no triangle between two rings is left with no area.
function unfold(points) {
  const out = points.slice();
  for (let again = true; again && out.length > 4;) {
    again = false;
    for (let i = 0; i < out.length; i++) {
      const j = (i + 1) % out.length;
      const ri = reach(out[(i + out.length - 1) % out.length], out[i], out[j]);
      const rj = reach(out[i], out[j], out[(j + 1) % out.length]);
      if (out[i].distanceTo(out[j]) < (ri + rj) * 1.05 + 0.001) {
        out.splice(ri < rj ? i : j, 1);
        again = true;
        break;
      }
    }
  }
  return out;
}

// A tube of SIDES sides and radius FRAME_R along a closed loop of points, mitred at the corners.
function sweep(loop, face) {
  const n = loop.length;
  const position = [];
  const index = [];
  for (let i = 0; i < n; i++) {
    const before = loop[i].clone().sub(loop[(i + n - 1) % n]).normalize();
    const after = loop[(i + 1) % n].clone().sub(loop[i]).normalize();
    const t = before.clone().add(after).normalize();
    const side = new THREE.Vector3().crossVectors(t, face).normalize();
    const lift = new THREE.Vector3().crossVectors(side, t);
    const miter = 1 / Math.max(0.4, t.dot(before)); // wider across a corner, so that the tube keeps its width
    for (let k = 0; k < SIDES; k++) {
      const a = (k * 2 * Math.PI) / SIDES;
      const q = loop[i].clone().addScaledVector(side, Math.cos(a) * FRAME_R * miter).addScaledVector(lift, Math.sin(a) * FRAME_R);
      position.push(q.x, q.y, q.z);
    }
    for (let k = 0; k < SIDES; k++) {
      const a = i * SIDES + k;
      const b = i * SIDES + ((k + 1) % SIDES);
      const c = ((i + 1) % n) * SIDES + k;
      const d = ((i + 1) % n) * SIDES + ((k + 1) % SIDES);
      index.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

// Where the loop crosses the plane x = x0: the crossing nearest the front of the car (the top of the
// window) and the one nearest the back (its foot).
function across(loop, x0) {
  const hits = [];
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i];
    const b = loop[(i + 1) % loop.length];
    if ((a.x - x0) * (b.x - x0) > 0 || a.x === b.x) continue;
    hits.push(a.clone().lerp(b, (x0 - a.x) / (b.x - a.x)));
  }
  if (hits.length < 2) return null;
  hits.sort((u, v) => u.z - v.z);
  return { top: hits[0], foot: hits[hits.length - 1] };
}

// The frame (a geometry) and the bars (an end each at the top and at the foot of the window), from
// the pane's triangles. The bars fan out toward the foot, as in the owner's pictures.
export function rearFrame(p, { tops = [-0.3, -0.1, 0.1, 0.3], foots = [-0.39, -0.13, 0.13, 0.39] } = {}) {
  const face = faceOf(p);
  const edge = unfold(thin(edgeLoop(p), THIN));
  const loop = edge.map((q) => q.clone().addScaledVector(face, -SHIFT));
  const bars = [];
  for (let i = 0; i < tops.length; i++) {
    const top = across(loop, tops[i])?.top;
    const foot = across(loop, foots[i])?.foot;
    if (top && foot) bars.push({ top, foot });
  }
  return { frame: sweep(loop, face), loop, face, bars };
}
