import * as THREE from 'three';

// The frame round the fastback window and the four bars up the inside of it, built from the glass's
// own edge: the frame lies along that edge, and every bar ends inside the frame, so nothing floats.
// The glass is not flat (it dips between the roof and the middle of the window), so each bar is the
// shortest path under the glass from its foot to its top, instead of running straight, where it would
// come out through the glass.

export const FRAME_R = 0.016; // the frame's radius
export const BAR_R = 0.01; // a bar's radius: smaller than the frame's, so that a bar's end is lost in it
const SHIFT = FRAME_R + 0.001; // how far under the glass the frame's middle lies: all of it is on the cabin side
const SIDES = 6;
const BAR_SIDES = 6;
const BAR_STEP = 0.015; // how far apart (m) the rings along a bar are: a bar may bend at any of them
const OUTSIDE = 0.3; // how far outside the glass (m) the search for it starts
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

// A pane's triangles, from the flat list of nine numbers a triangle.
function trianglesOf(p) {
  const out = [];
  for (let i = 0; i < p.length; i += 9) out.push([0, 3, 6].map((o) => new THREE.Vector3(p[i + o], p[i + o + 1], p[i + o + 2])));
  return out;
}

// How far (m) the glass is above a point, the way the glass faces; negative where the point is above the glass, null
// where there is no glass over it or under it. Seen from OUTSIDE the glass, the first triangle the ray meets is the glass.
function glassAbove(glass, point, face) {
  const out = point.clone().addScaledVector(face, OUTSIDE);
  const ray = new THREE.Ray(out, face.clone().negate());
  const hit = new THREE.Vector3();
  let first = Infinity;
  for (const [a, b, c] of glass) if (ray.intersectTriangle(a, b, c, false, hit)) first = Math.min(first, out.distanceTo(hit));
  return first === Infinity ? null : OUTSIDE - first;
}

// A bar's path, from its foot to its top: the shortest way between its two ends that stays SHIFT under the glass, the
// same depth as the frame's middle line, as a string pulled tight under the glass would lie: straight, except where the
// glass dips and the bar has to bend to stay under it. The glass is not flat (it dips between the roof and the middle of
// the window), and a bar straight from end to end would come out through it there.
function follow(foot, top, glass, face) {
  const n = Math.max(2, Math.round(foot.distanceTo(top) / BAR_STEP));
  const chord = (i) => foot.clone().lerp(top, i / n);
  const high = []; // how far the glass is above the straight line from the foot to the top, ring by ring
  for (let i = 0; i <= n; i++) high.push(i === 0 || i === n ? SHIFT : (glassAbove(glass, chord(i), face) ?? SHIFT));
  // The lowest convex line under all those heights (a monotone chain): the string, touching the glass where it must.
  const touch = [];
  for (let i = 0; i <= n; i++) {
    while (touch.length >= 2) {
      const a = touch[touch.length - 2];
      const b = touch[touch.length - 1];
      if ((high[b] - high[a]) * (i - a) < (high[i] - high[a]) * (b - a)) break;
      touch.pop();
    }
    touch.push(i);
  }
  const level = new Array(n + 1);
  for (let k = 0; k < touch.length - 1; k++) {
    const [a, b] = [touch[k], touch[k + 1]];
    for (let i = a; i <= b; i++) level[i] = high[a] + ((high[b] - high[a]) * (i - a)) / (b - a);
  }
  return level.map((l, i) => chord(i).addScaledVector(face, l - SHIFT));
}

// The bars as tubes of BAR_SIDES sides and radius BAR_R, one along each path, in one geometry. A ring is turned to the
// bend it is on and made taller across it, so that the bar keeps its thickness; the ends are open, inside the frame.
function tubes(paths, face) {
  const position = [];
  const index = [];
  for (const path of paths) {
    const base = position.length / 3;
    const last = path.length - 1;
    for (let i = 0; i <= last; i++) {
      const before = path[i].clone().sub(path[Math.max(0, i - 1)]);
      const after = path[Math.min(last, i + 1)].clone().sub(path[i]);
      if (i === 0) before.copy(after);
      if (i === last) after.copy(before);
      before.normalize();
      after.normalize();
      const t = before.clone().add(after).normalize();
      const side = new THREE.Vector3().crossVectors(t, face).normalize();
      const lift = new THREE.Vector3().crossVectors(side, t);
      const miter = 1 / Math.max(0.4, t.dot(before));
      for (let k = 0; k < BAR_SIDES; k++) {
        const a = (k * 2 * Math.PI) / BAR_SIDES;
        const q = path[i].clone().addScaledVector(side, Math.cos(a) * BAR_R).addScaledVector(lift, Math.sin(a) * BAR_R * miter);
        position.push(q.x, q.y, q.z);
      }
    }
    for (let i = 0; i < last; i++) {
      for (let k = 0; k < BAR_SIDES; k++) {
        const a = base + i * BAR_SIDES + k;
        const b = base + i * BAR_SIDES + ((k + 1) % BAR_SIDES);
        index.push(a, a + BAR_SIDES, b, b, a + BAR_SIDES, b + BAR_SIDES);
      }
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

// The frame and the bars (each a geometry), from the pane's triangles; and for each bar its ends, an end at the top
// and one at the foot of the window, and its path between them. The bars fan out toward the foot, as in the owner's pictures.
export function rearFrame(p, { tops = [-0.3, -0.1, 0.1, 0.3], foots = [-0.39, -0.13, 0.13, 0.39] } = {}) {
  const face = faceOf(p);
  const glass = trianglesOf(p);
  const edge = unfold(thin(edgeLoop(p), THIN));
  const loop = edge.map((q) => q.clone().addScaledVector(face, -SHIFT));
  const bars = [];
  for (let i = 0; i < tops.length; i++) {
    const top = across(loop, tops[i])?.top;
    const foot = across(loop, foots[i])?.foot;
    if (top && foot) bars.push({ top, foot, path: follow(foot, top, glass, face) });
  }
  return { frame: sweep(loop, face), rods: tubes(bars.map((b) => b.path), face), loop, face, bars };
}
