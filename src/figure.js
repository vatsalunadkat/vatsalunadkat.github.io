// The two people, built from the owner's reference picture (ref/character-reference.png):
// faceted low-poly figures with plain faces, a white tank top, a dark belt with a square
// silver buckle, rust trousers, mauve sock cuffs and strapped brown boots.
//
// Every part is lofted from rings placed by hand, so the facets fall where the picture has
// them. A figure is built straight into its pose (standing, or sitting in the car).
// Torso space: origin between the hip joints, +y up the spine, -z forward, +x the figure's right.
import * as THREE from 'three';
import { std, deg, rng } from './util.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { surfaces, PLAIN } from './surfaces.js';

export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const mix = (a, b, t) => a + (b - a) * t;
const between = (a, b, t) => a.clone().lerp(b, t);
const sgnPow = (v, p) => Math.sign(v) * Math.abs(v) ** p;
const mean = (pts) => pts.reduce((s, p) => s.add(p), V()).divideScalar(pts.length);
const angles = (list) => list.map(deg);

// Linear interpolation in a table of rows sorted by rows[i][key].
function sample(rows, key, v) {
  if (v <= rows[0][key]) return rows[0];
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1];
    const b = rows[i];
    if (v <= b[key]) {
      const t = (v - a[key]) / (b[key] - a[key]);
      return Object.fromEntries(Object.keys(a).map((k) => [k, mix(a[k], b[k], t)]));
    }
  }
  return rows[rows.length - 1];
}

// ---- A soup of flat triangles, each with its own colour. -----------------------

const colours = new Map();
function rgb(hex) {
  if (!colours.has(hex)) colours.set(hex, new THREE.Color(hex));
  return colours.get(hex);
}
const e1 = V();
const e2 = V();
const cen = V();

// The figures' one material: flat vertex colours, with a little warm light of their own so
// that facets lit only by the scene's greenish ground light do not turn grey.
let material = null;
function figureMaterial() {
  if (material) return material;
  material = std('#ffffff', 0.82, 0, { vertexColors: true }).clone(); // std() shares its materials
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * vec3(0.045, 0.032, 0.052);');
  };
  material.customProgramCacheKey = () => 'figure-fill';
  return material;
}

class Soup {
  constructor() {
    this.p = [];
    this.c = [];
  }

  // One triangle; with `inner`, wound so its face points away from that point.
  tri(a, b, c, hex, inner) {
    e1.subVectors(b, a).cross(e2.subVectors(c, a));
    if (inner && e1.dot(cen.copy(a).add(b).add(c).divideScalar(3).sub(inner)) < 0) [b, c] = [c, b];
    const k = rgb(hex);
    for (const q of [a, b, c]) {
      this.p.push(q.x, q.y, q.z);
      this.c.push(k.r, k.g, k.b);
    }
  }

  quad(a, b, c, d, hex, inner, other = false) {
    if (other) {
      this.tri(a, b, d, hex, inner);
      this.tri(b, c, d, hex, inner);
    } else {
      this.tri(a, b, c, hex, inner);
      this.tri(a, c, d, hex, inner);
    }
  }

  // Lighten the facets that look down, warmly: under a jaw the light is too dim and green,
  // and it reads as stubble.
  lift(k) {
    for (let i = 0; i < this.p.length; i += 9) {
      const [a, b, c] = [0, 3, 6].map((o) => V().fromArray(this.p, i + o));
      const f = k * THREE.MathUtils.clamp(-1.6 * b.sub(a).cross(c.sub(a)).normalize().y, 0, 1);
      if (!f) continue;
      for (let v = i; v < i + 9; v += 3) [1, 0.75, 0.65].forEach((w, j) => { this.c[v + j] = Math.min(1, this.c[v + j] * (1 + f * w)); });
    }
  }

  // The band between two closed rings of equal length; the diagonals mirror left and right.
  band(r0, r1, hex, inner) {
    const n = r0.length;
    const mid = inner ?? mean(r0).add(mean(r1)).multiplyScalar(0.5);
    for (let j = 0; j < n; j++) {
      const k = (j + 1) % n;
      const h = typeof hex === 'function' ? hex(j) : hex;
      this.quad(r0[j], r0[k], r1[k], r1[j], h, mid, j >= n / 2);
    }
  }

  loft(rings, hex) {
    for (let i = 0; i + 1 < rings.length; i++) {
      this.band(rings[i], rings[i + 1], typeof hex === 'function' ? (j) => hex(i, j) : hex);
    }
  }

  // Close a ring toward `tip`; `inner` lies on the other side of the ring.
  cap(ring, tip, hex, inner) {
    for (let j = 0; j < ring.length; j++) this.tri(ring[j], ring[(j + 1) % ring.length], tip, hex, inner);
  }

  // A box from its centre and three half-edge vectors.
  box(c, ax, ay, az, hex) {
    const at = (i, j, k) => c.clone().addScaledVector(ax, i).addScaledVector(ay, j).addScaledVector(az, k);
    const face = (a, b, d, e) => this.quad(a, b, d, e, hex, c);
    for (const s of [-1, 1]) {
      face(at(s, -1, -1), at(s, 1, -1), at(s, 1, 1), at(s, -1, 1));
      face(at(-1, s, -1), at(1, s, -1), at(1, s, 1), at(-1, s, 1));
      face(at(-1, -1, s), at(1, -1, s), at(1, 1, s), at(-1, 1, s));
    }
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.computeVertexNormals(); // not indexed: one normal per face
    return g;
  }

  mesh(parent, offset) {
    const g = this.geometry();
    if (offset) g.translate(-offset.x, -offset.y, -offset.z);
    const m = new THREE.Mesh(g, figureMaterial());
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }
}

// ---- Tubes along a path. ---------------------------------------------------------

// A frame at every point of a path: the tangent, a front carried along from the first by
// the smallest rotation (no twisting), and the side.
function frames(points, front) {
  const tan = points.map((p, i) => {
    const t = V();
    if (i > 0) t.add(V().subVectors(p, points[i - 1]).normalize());
    if (i < points.length - 1) t.add(V().subVectors(points[i + 1], p).normalize());
    return t.normalize();
  });
  const f = front.clone().addScaledVector(tan[0], -front.dot(tan[0])).normalize();
  const q = new THREE.Quaternion();
  return points.map((p, i) => {
    if (i > 0) f.applyQuaternion(q.setFromUnitVectors(tan[i - 1], tan[i]));
    return { p, f: f.clone(), s: V().crossVectors(tan[i], f).normalize() };
  });
}

// A jointed limb a -> b -> c: u runs 0 at a, 1 at b, 2 at c. Its front starts as the torso's
// and turns with each bone by the smallest rotation, so rings never twist. Rings near the
// joint sit on the mitre, widened front to back so a bent joint does not pinch.
function limb(a, b, c, down, front) {
  const d1 = V().subVectors(b, a).normalize();
  const d2 = V().subVectors(c, b).normalize();
  const q = new THREE.Quaternion();
  const f1 = front.clone().applyQuaternion(q.setFromUnitVectors(down, d1));
  const f2 = f1.clone().applyQuaternion(q.setFromUnitVectors(d1, d2));
  const point = (u) => (u <= 1 ? between(a, b, u) : between(b, c, u - 1));
  const frame = (u) => {
    const w = THREE.MathUtils.smoothstep(u, 0.86, 1.14);
    const t = between(d1, d2, w).normalize();
    const f = between(f1, f2, w);
    f.addScaledVector(t, -f.dot(t)).normalize();
    const widen = Math.min(1.3, 1 / Math.max(0.5, t.dot(w < 0.5 ? d1 : d2)));
    return { p: point(u), f, s: V().crossVectors(t, f).normalize(), widen };
  };
  return { point, frame };
}

// A ring of points round a frame: angle 0 is the front, 90 deg the side (times `side`).
const ringAt = (fr, rx, rz, cols, side = 1) => cols.map((a) => fr.p.clone()
  .addScaledVector(fr.s, side * rx * Math.sin(a))
  .addScaledVector(fr.f, rz * (fr.widen ?? 1) * Math.cos(a)));

// ---- Torso, trousers, belt and top. ----------------------------------------------

const COLS = angles([0, 16, 34, 55, 78, 102, 130, 155, 180, -155, -130, -102, -78, -55, -34, -16]);

export function torsoPoint(plan, phi, h, off = 0) {
  const r = sample(plan.torso, 'h', h);
  const c = Math.cos(phi);
  let x = r.w * sgnPow(Math.sin(phi), 0.9);
  let z = c > 0 ? -r.df * sgnPow(c, 0.9) : r.db * sgnPow(-c, 0.9);
  if (plan.bust && c > 0) {
    const a = (Math.abs(phi) - deg(34)) / deg(27);
    const b = (h - plan.bust.h) / (h > plan.bust.h ? 0.04 : 0.05);
    z -= plan.bust.d * Math.exp(-a * a - b * b);
  }
  if (off) {
    const n = V(x, 0, z).normalize();
    x += n.x * off;
    z += n.z * off;
  }
  return V(x, h, z);
}

// The belt dips at the front and rides higher at the back.
const beltLine = (plan, phi) => plan.belt + plan.beltRise * (1 - Math.cos(phi)) * 0.5;

function torso(soup, plan, M) {
  const C = plan.colours;
  const rings = plan.torso.map((row, i) => COLS.map((phi) => torsoPoint(
    plan, phi, i === plan.beltRow ? beltLine(plan, phi) : row.h,
  ).applyMatrix4(M)));
  for (let i = 0; i + 1 < rings.length; i++) soup.band(rings[i], rings[i + 1], i < plan.beltRow ? C.trousers : C.skin);
  const top = rings[rings.length - 1];
  soup.cap(top, mean(top), C.skin, mean(rings[rings.length - 2]));
  const crotch = V(0, plan.torso[0].h - 0.008, 0).applyMatrix4(M);
  soup.cap(rings[0], crotch, C.trousers, mean(rings[1]));
}

function belt(soup, plan, M) {
  const C = plan.colours;
  const ring = (dh, off) => COLS.map((phi) => torsoPoint(plan, phi, beltLine(plan, phi) + dh, off).applyMatrix4(M));
  soup.loft([ring(-0.02, 0.001), ring(-0.017, 0.009), ring(0.017, 0.009), ring(0.02, 0.001)], C.belt);
  const q = new THREE.Quaternion().setFromRotationMatrix(M);
  const axis = (x, y, z) => V(x, y, z).applyQuaternion(q);
  // Loops.
  for (const a of angles([55, -55, 150, -150])) {
    const p = torsoPoint(plan, a, beltLine(plan, a), 0.011).applyMatrix4(M);
    const out = axis(Math.sin(a), 0, -Math.cos(a));
    const along = axis(Math.cos(a), 0, Math.sin(a));
    soup.box(p, along.multiplyScalar(0.006), axis(0, 0.021, 0), out.multiplyScalar(0.003), C.trousers);
  }
  // The buckle: a square silver frame with the dark belt showing through.
  const c = torsoPoint(plan, 0, beltLine(plan, 0), 0.014).applyMatrix4(M);
  const x = axis(1, 0, 0);
  const y = axis(0, 1, 0);
  const z = axis(0, 0, -1).multiplyScalar(0.004);
  const w = 0.027;
  const h = 0.024;
  const bar = 0.0045;
  for (const s of [-1, 1]) {
    soup.box(c.clone().addScaledVector(y, s * (h - bar)), x.clone().multiplyScalar(w), y.clone().multiplyScalar(bar), z, C.buckle);
    soup.box(c.clone().addScaledVector(x, s * (w - bar)), x.clone().multiplyScalar(bar), y.clone().multiplyScalar(h), z, C.buckle);
  }
}

// The tank top: a shell just off the skin, cut along its neckline and armholes.
function tankTop(soup, plan, M) {
  const C = plan.colours;
  const T = plan.top;
  const edge = (phi) => sample(T.edge.map(([a, h]) => ({ a, h })), 'a', Math.abs(THREE.MathUtils.radToDeg(phi))).h;
  const high = Math.max(...T.edge.map(([, h]) => h));
  const levels = [T.bottom, ...plan.torso.map((r) => r.h).filter((h) => h > T.bottom + 0.008 && h < high)];
  const column = (phi) => [...levels.map((h) => Math.min(h, edge(phi))), edge(phi)];
  const columns = COLS.map(column);
  const ring = (i, off) => COLS.map((phi, j) => torsoPoint(plan, phi, columns[j][i], off).applyMatrix4(M));
  const rows = columns[0].map((_, i) => ring(i, 0.0065));
  // Turned-in edges give the cloth a thickness at the hem and the neckline.
  soup.loft([ring(0, 0.0005), ...rows, ring(rows.length - 1, 0.0005)], C.top);

  // Straps over the shoulders: both edges lie on the body, so the ribbon cannot twist.
  const fine = (pts) => {
    const out = [];
    for (let i = 0; i + 1 < pts.length; i++) {
      for (let k = i ? 1 : 0; k <= 4; k++) out.push([mix(pts[i][0], pts[i + 1][0], k / 4), mix(pts[i][1], pts[i + 1][1], k / 4)]);
    }
    return out;
  };
  const inner = fine(T.strap.inner);
  const outer = fine(T.strap.outer);
  for (const s of [-1, 1]) {
    const at = ([a, h], off) => torsoPoint(plan, deg(s * a), h, off).applyMatrix4(M);
    const rects = inner.map((p, i) => [at(p, 0.0085), at(outer[i], 0.0085), at(outer[i], 0.0045), at(p, 0.0045)]);
    soup.loft(rects, C.top);
    const last = rects.length - 1;
    soup.cap(rects[0], mean(rects[0]), C.top, mean(rects[1]));
    soup.cap(rects[last], mean(rects[last]), C.top, mean(rects[last - 1]));
  }
}

// ---- The five-point harness: two shoulder straps, two lap straps and one between the legs.

// A flat strap along a path of { p, n }: the points it passes and the way it faces at each.
// Its width lies as close to `across` as the path allows, so it cannot pinch or twist where
// it turns towards the way it faces, as it does going into the seat. The webbing's weave and
// stitched edges run along it.
function ribbon(path, width, colour, across) {
  const rings = path.map(({ p, n }, i) => {
    const along = path[Math.min(i + 1, path.length - 1)].p.clone().sub(path[Math.max(i - 1, 0)].p).normalize();
    const side = across.clone().addScaledVector(along, -across.dot(along)).normalize();
    const lift = V().crossVectors(side, along).normalize();
    if (lift.dot(n) < 0) lift.negate();
    side.multiplyScalar(width / 2);
    const under = p.clone().addScaledVector(lift, -0.005);
    return [p.clone().add(side), p.clone().sub(side), under.clone().sub(side), under.clone().add(side)];
  });
  const at = [];
  const uv = [];
  const tri = (a, b, c, inside) => {
    const n = b[0].clone().sub(a[0]).cross(c[0].clone().sub(a[0]));
    if (n.dot(a[0].clone().add(b[0]).add(c[0]).divideScalar(3).sub(inside)) < 0) [b, c] = [c, b];
    for (const [q, u, v] of [a, b, c]) {
      at.push(q.x, q.y, q.z);
      uv.push(u, v);
    }
  };
  let v = 0;
  for (let i = 0; i + 1 < rings.length; i++) {
    const [r0, r1] = [rings[i], rings[i + 1]];
    const next = v + path[i + 1].p.distanceTo(path[i].p) / 0.16;
    const inside = mean(r0).add(mean(r1)).multiplyScalar(0.5);
    // Front, one edge, back, the other edge; only the two faces show the stitching.
    [[1, 0], [0, 0.02], [0, 1], [0.98, 1]].forEach(([ua, ub], j) => {
      const k = (j + 1) % 4;
      const corners = [[r0[j], ua, v], [r0[k], ub, v], [r1[k], ub, next], [r1[j], ua, next]];
      tri(corners[0], corners[1], corners[2], inside);
      tri(corners[0], corners[2], corners[3], inside);
    });
    v = next;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const k = new THREE.Color(colour).multiplyScalar(1 / PLAIN);
  g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: at.length / 3 }, () => [k.r, k.g, k.b]).flat(), 3));
  g.computeVertexNormals();
  return g;
}

// More points between each pair, so a strap bends where it has to.
const finer = (path, k) => path.flatMap((a, i) => {
  const b = path[i + 1];
  if (!b) return [a];
  return Array.from({ length: k }, (_, j) => ({ p: between(a.p, b.p, j / k), n: between(a.n, b.n, j / k).normalize() }));
});

// `anchors` are in car-body space: where the shoulder, lap and middle straps go into the seat.
function harness(soup, plan, M, anchors) {
  const RED = '#c2271c';
  const STITCH = '#4f0d0a';
  const SILVER = '#d6d9de';
  const inv = M.clone().invert();
  const at = (v, n) => ({ p: v.clone().applyMatrix4(inv), n: n.clone().normalize() });
  const proud = (phi, h, off) => {
    const p = torsoPoint(plan, phi, h, off);
    return { p, n: torsoPoint(plan, phi, h, off + 0.01).sub(p).normalize() };
  };
  // The front or back of the torso, x across at height h.
  const on = (x, h, off, back = false) => {
    const a = Math.asin(Math.min(0.97, Math.abs(x) / sample(plan.torso, 'h', h).w) ** (1 / 0.9));
    return proud((Math.sign(x) || 1) * (back ? Math.PI - a : a), h, off);
  };
  // Built in the torso's space, then carried to the body's.
  const straps = [];
  const draw = (path, width, colour, across) => straps.push(ribbon(path.map(({ p, n }) => (
    { p: p.clone().applyMatrix4(M), n: n.clone().transformDirection(M) })), width, colour, across.clone().transformDirection(M)));
  const slab = (c, ax, ay, az, colour) => soup.box(c.clone().applyMatrix4(M), ...[ax, ay, az].map(
    (v) => v.clone().transformDirection(M).multiplyScalar(v.length())), colour);
  // A silver adjuster round a strap: an open frame with a bar across.
  const adjuster = ({ p, n }, along, width) => {
    const t = along.clone().addScaledVector(n, -along.dot(n)).normalize();
    const side = V().crossVectors(t, n).normalize();
    const c = p.clone().addScaledVector(n, 0.004);
    const bar = n.clone().multiplyScalar(0.0028);
    for (const s of [-1, 0, 1]) slab(c.clone().addScaledVector(t, s * 0.016), side.clone().multiplyScalar(s ? width / 2 + 0.007 : width / 2 - 0.004), t.clone().multiplyScalar(0.0038), bar, s ? SILVER : RED);
    for (const s of [-1, 1]) slab(c.clone().addScaledVector(side, s * (width / 2 + 0.004)), side.clone().multiplyScalar(0.0038), t.clone().multiplyScalar(0.018), bar, SILVER);
  };

  const stitched = (p, n, along, side) => {
    const c = p.clone().addScaledVector(n, 0.003);
    const lift = n.clone().multiplyScalar(0.001);
    const line = (at, dir, half) => slab(at, dir.clone().multiplyScalar(half), V().crossVectors(dir, n).normalize().multiplyScalar(0.0012), lift, STITCH);
    for (const k of [-1, 1]) {
      line(c.clone().addScaledVector(along, k * 0.018), side, 0.017);
      line(c.clone().addScaledVector(side, k * 0.017), along, 0.018);
      line(c, side.clone().multiplyScalar(0.017).addScaledVector(along, k * 0.018).normalize(), 0.0245);
    }
  };

  const hb = plan.belt + 0.075; // the buckle's height, low on the belly
  const apex = plan.shoulder.x * 0.54;
  let top = plan.torso.at(-1).h;
  while (sample(plan.torso, 'h', top).w < apex * 1.1) top -= 0.002;

  for (const s of [-1, 1]) {
    // Over the shoulder to the slot in the seat back.
    const front = Array.from({ length: 11 }, (_, k) => {
      const u = k / 10;
      return on(s * mix(0.024, apex, u * u * (3 - 2 * u)), mix(hb + 0.028, top - 0.014, u), 0.017);
    });
    draw([
      ...front,
      { p: V(s * apex, top + 0.017, 0.004), n: V(0, 1, 0) },
      { p: V(s * apex, top + 0.012, 0.04), n: V(0, 1, 0.3).normalize() },
      at(anchors.slot[s], V(0, 1, 0.4).applyQuaternion(new THREE.Quaternion().setFromRotationMatrix(inv))),
    ], 0.044, RED, V(1, 0, 0));
    adjuster(front[6], front[7].p.clone().sub(front[5].p), 0.044);
    // The crossed stitching above the buckle.
    const { p, n } = front[2];
    const along = front[3].p.clone().sub(front[1].p).normalize();
    const side = V().crossVectors(along, n).normalize();
    stitched(p, n, along, side);
    // Round the hips into the side of the seat.
    const lap = [
      on(s * 0.022, hb, 0.024),
      ...[34, 56, 80].map((a, i) => proud(deg(s * a), hb - 0.006 * (i + 1), 0.026)),
      at(anchors.lap[s], V(s, 0.8, 0).applyQuaternion(new THREE.Quaternion().setFromRotationMatrix(inv))),
    ];
    draw(finer(lap, 3), 0.044, RED, V(0, 1, 0));
    // Where her arms leave it in sight.
    const phi = anchors.lapPhi ?? 56;
    const round = (a) => proud(deg(s * a), hb - 0.006 * (1 + (a - 34) / 22), 0.027);
    adjuster(round(phi), round(phi + 6).p.sub(round(phi - 6).p), 0.044);
  }
  // Between the legs to the seat.
  draw(finer([
    on(0, hb - 0.02, 0.022), on(0, hb - 0.05, 0.024), on(0, 0, 0.03),
    at(anchors.sub, V(0, 1, -0.6).applyQuaternion(new THREE.Quaternion().setFromRotationMatrix(inv))),
  ], 3), 0.046, RED, V(1, 0, 0));

  // The round buckle: eight silver sides, a red button, and a tongue for each strap.
  const { p: face, n: out } = on(0, hb, 0.026);
  const x = V(1, 0, 0);
  const y = V().crossVectors(x, out).normalize();
  if (y.y < 0) y.negate();
  const oct = (r, d) => Array.from({ length: 8 }, (_, i) => {
    const a = (i + 0.5) * (Math.PI / 4);
    return face.clone().addScaledVector(x, Math.cos(a) * r).addScaledVector(y, Math.sin(a) * r).addScaledVector(out, d).applyMatrix4(M);
  });
  const disc = (rings, colour) => {
    soup.loft(rings, colour);
    const last = rings.length - 1;
    soup.cap(rings[last], mean(rings[last]), colour, mean(rings[last - 1]));
  };
  disc([oct(0.034, -0.008), oct(0.036, 0.005), oct(0.027, 0.012)], SILVER);
  disc([oct(0.019, 0.011), oct(0.018, 0.014)], '#8d9199');
  disc([oct(0.0095, 0.013), oct(0.009, 0.018)], RED);
  for (const [dx, dy] of [[-0.46, 0.89], [0.46, 0.89], [-1, -0.1], [1, -0.1], [0, -1]]) {
    const d = x.clone().multiplyScalar(dx).addScaledVector(y, dy).normalize();
    const w = V().crossVectors(d, out);
    const flat = out.clone().multiplyScalar(0.0028);
    const plate = (along, across, hw, hl) => slab(face.clone().addScaledVector(d, along).addScaledVector(w, across), w.clone().multiplyScalar(hw), d.clone().multiplyScalar(hl), flat, SILVER);
    plate(0.037, 0, 0.008, 0.008);
    for (const along of [0.047, 0.065]) plate(along, 0, 0.022, 0.0035);
    for (const across of [-0.019, 0.019]) plate(0.056, across, 0.0035, 0.008);
  }
  const webbing = new THREE.Mesh(mergeGeometries(straps, false), new THREE.MeshStandardMaterial({
    vertexColors: true, map: surfaces(rng(11)).webbing, roughness: 0.82, emissive: '#0e0201',
  }));
  webbing.castShadow = webbing.receiveShadow = true;
  return webbing;
}

// ---- Legs and boots. ---------------------------------------------------------------

const LEG_COLS = angles([0, 16, 34, 55, 78, 102, 130, 155, 180, 225, 270, 315]);
const BOOT_COLS = angles([0, 15, 42, 72, 105, 142, 180, -142, -105, -72, -42, -15]);

// A leg is measured by u: 0 at the hip, 1 at the knee, 2 at the ankle.
function legGeometry(plan, M, pose, s) {
  const hip = V(s * plan.hipX, 0, 0).applyMatrix4(M);
  const down = V(0, -1, 0).transformDirection(M);
  const front = V(0, 0, -1).transformDirection(M);
  const l = limb(hip, pose.knee, pose.ankle, down, front);
  const rings = (us, cols, grow = () => 0) => us.map((u, i) => {
    const r = sample(plan.leg, 'u', u);
    const g = grow(u, i);
    return ringAt(l.frame(u), r.rx + g, r.rz + g, cols, s);
  });
  return { hip, point: l.point, rings };
}

function legs(soup, plan, M, pose) {
  const C = plan.colours;
  for (const s of [-1, 1]) {
    const leg = legGeometry(plan, M, pose.legs[s], s);
    const tuck = plan.boots === 'strapped' ? [1.3, 1.5] : [1.3, 1.55, 1.8];
    const rings = leg.rings([0, 0.13, 0.3, 0.5, 0.71, 0.91, 1.0, 1.09, ...tuck], LEG_COLS);
    soup.loft(rings, C.trousers);
    soup.cap(rings[0], leg.hip, C.trousers, mean(rings[1]));
    const end = rings[rings.length - 1];
    soup.cap(end, mean(end), C.trousers, mean(rings[rings.length - 2]));
    if (plan.boots === 'strapped') strappedBoot(soup, plan, M, leg, pose.legs[s], s);
    else sneaker(soup, plan, leg, pose.legs[s], s);
  }
}

// The frame of a foot: u forward from the ankle, x out to the side, y up. The sole lies on the floor, or with
// `pose.pitch` (radians) it tilts toes-up about the ankle: a heel on the floor, the toes up on a pedal.
function footFrame(plan, pose, s) {
  const flat = pose.toe.clone().setY(0).normalize();
  const side = V().crossVectors(flat, UP).normalize().multiplyScalar(s);
  const pitch = pose.pitch ?? 0;
  const f = flat.clone().multiplyScalar(Math.cos(pitch)).addScaledVector(UP, Math.sin(pitch));
  const up = UP.clone().multiplyScalar(Math.cos(pitch)).addScaledVector(flat, -Math.sin(pitch));
  const origin = pose.ankle.clone().addScaledVector(up, -plan.ankle);
  const k = plan.foot;
  return {
    at: (x, y, u) => origin.clone().addScaledVector(side, x * k).addScaledVector(up, y).addScaledVector(f, u * k),
    f,
    up,
    side,
  };
}

// Rounded cross-section of a shoe's upper, as (side, height) fractions.
const UPPER = [[0, 1], [0.5, 0.97], [0.9, 0.74], [1, 0.34], [0.9, 0], [0, 0], [-0.9, 0], [-1, 0.34], [-0.9, 0.74], [-0.5, 0.97]];
// u, half-width, top and bottom of the upper, from heel to toe.
const FOOT = [
  [-0.064, 0.034, 0.108], [-0.045, 0.047, 0.132], [0.0, 0.051, 0.148], [0.048, 0.05, 0.112],
  [0.095, 0.052, 0.09], [0.145, 0.055, 0.078], [0.188, 0.05, 0.07], [0.214, 0.033, 0.058],
];

// A foot tilted toes-up by `pitch` with its heel on the floor: how high the ankle stands, and where the front
// edge of the sole is, ahead of the ankle and above the floor. (The heel is the back of the shoe, the toe its front.)
export function footStand(plan, pitch) {
  const heel = -FOOT[0][0] * plan.foot;
  const toe = FOOT[FOOT.length - 1][0] * plan.foot;
  return {
    height: plan.ankle * Math.cos(pitch) + heel * Math.sin(pitch),
    reach: toe * Math.cos(pitch) + plan.ankle * Math.sin(pitch),
    rise: (heel + toe) * Math.sin(pitch),
  };
}

function shoeSole(soup, fr, colour, thick = 0.04) {
  const rects = FOOT.map(([u, w]) => {
    const wide = w + 0.006;
    const arch = u > -0.01 && u < 0.05 ? 0.009 : 0;
    return [
      fr.at(-wide * 0.86, arch, u), fr.at(wide * 0.86, arch, u), fr.at(wide, 0.012 + arch, u),
      fr.at(wide, thick, u), fr.at(-wide, thick, u), fr.at(-wide, 0.012 + arch, u),
    ];
  });
  soup.loft(rects, colour);
  soup.cap(rects[0], mean(rects[0]), colour, mean(rects[1]));
  soup.cap(rects[rects.length - 1], mean(rects[rects.length - 1]), colour, mean(rects[rects.length - 2]));
}

function upper(soup, fr, colour, bottom = 0.036) {
  const rings = FOOT.map(([u, w, top]) => UPPER.map(([a, b]) => fr.at(a * w, mix(bottom, top, b), u)));
  soup.loft(rings, colour);
  soup.cap(rings[0], mean(rings[0]), colour(0, 5), mean(rings[1]));
  soup.cap(rings[rings.length - 1], mean(rings[rings.length - 1]), colour(rings.length - 2, 5), mean(rings[rings.length - 2]));
  return rings;
}

function strappedBoot(soup, plan, M, leg, pose, s) {
  const C = plan.colours;
  // The sock cuff showing above the boot.
  const cuff = leg.rings([plan.bootTop - 0.16, plan.bootTop - 0.085, plan.bootTop + 0.01], LEG_COLS, (u, i) => (i === 0 ? 0.0045 : 0.007));
  const lip = leg.rings([plan.bootTop - 0.165], LEG_COLS, () => 0.001);
  soup.loft([...lip, ...cuff], C.sock);

  // The shaft, open down the front where the lighter tongue shows.
  const us = [plan.bootTop, 1.55, 1.68, 1.8, 1.9, 2.0, 2.06];
  const shaft = leg.rings(us, BOOT_COLS, (u, i) => (i === 0 ? 0.016 : 0.0105));
  // The tongue sits a little back, between two raised leather edges.
  for (const ring of shaft) {
    const centre = mean(ring);
    ring[0].lerp(centre, 0.09);
    for (const j of [1, 11]) ring[j].lerp(centre, -0.05);
  }
  soup.loft(shaft, (i, j) => (j === 0 || j === 11 ? C.tongue : C.boot));
  const inner = leg.rings([plan.bootTop + 0.004], BOOT_COLS, () => 0.006)[0];
  soup.band(inner, shaft[0], C.strap, mean(shaft[1]));

  // Two straps round the shaft, each with a tab on the outer side.
  for (const u of plan.straps) {
    const band = leg.rings([u - 0.033, u - 0.028, u + 0.028, u + 0.033], BOOT_COLS, (_, i) => (i === 1 || i === 2 ? 0.0185 : 0.01));
    soup.loft(band, C.strap);
    const out = band[1][3].clone().add(band[2][3]).multiplyScalar(0.5);
    const axis = V().subVectors(leg.point(u + 0.05), leg.point(u - 0.05)).normalize();
    const away = V().subVectors(out, leg.point(u)).normalize();
    const flat = V().crossVectors(axis, away).normalize();
    soup.box(out.addScaledVector(away, 0.002), flat.multiplyScalar(0.012), axis.multiplyScalar(0.017), away.multiplyScalar(0.004), C.strap);
  }

  // The foot: a chunky upper on a thick sole.
  const fr = footFrame(plan, pose, s);
  upper(soup, fr, (i, j) => ((j === 0 || j === 9) && (i === 3 || i === 2) ? C.tongue : C.boot));
  shoeSole(soup, fr, C.sole);
  // The strap over the instep.
  const over = (u, grow) => {
    const row = sample(FOOT.map(([a, w, top]) => ({ a, w, top })), 'a', u);
    return UPPER.map(([a, b]) => fr.at(a * (row.w + grow), mix(0.036, row.top + grow, b), u));
  };
  soup.loft([over(0.038, 0.001), over(0.043, 0.008), over(0.072, 0.008), over(0.077, 0.001)], C.strap);
  // The small dark square on the outer side near the toe.
  soup.box(fr.at(0.056, 0.052, 0.128), fr.side.clone().multiplyScalar(0.003), fr.up.clone().multiplyScalar(0.011), fr.f.clone().multiplyScalar(0.014), C.strap);
}

function sneaker(soup, plan, leg, pose, s) {
  const C = plan.colours;
  const hem = leg.rings([1.76, 1.9, 2.05], LEG_COLS, (u, i) => (i ? 0.009 : 0.003));
  soup.loft(hem, C.trousers);
  const fr = footFrame(plan, pose, s);
  upper(soup, fr, () => C.boot, 0.026);
  shoeSole(soup, fr, C.sole, 0.03);
}

// ---- Arms and hands. ---------------------------------------------------------------

const ARM_COLS = angles([0, 45, 90, 135, 180, 225, 270, 315]);

export const shoulderOf = (plan, M, s) => V(s * plan.shoulder.x, plan.shoulder.h, plan.shoulder.z).applyMatrix4(M);

// An arm is measured by u: 0 at the shoulder, 1 at the elbow, 2 at the wrist.
function armSoup(plan, M, shoulder, elbow, wrist, s) {
  const soup = new Soup();
  const C = plan.colours;
  const up = V(0, 1, 0).transformDirection(M);
  const front = V(0, 0, -1).transformDirection(M);
  const us = [-0.1, -0.04, 0.08, 0.3, 0.55, 0.84, 1.0, 1.16, 1.42, 1.72, 2.0];
  const l = limb(shoulder, elbow, wrist, up.clone().negate(), front);
  const rings = us.map((u) => {
    const r = sample(plan.arm, 'u', u);
    const k = u < -0.07 ? 0.6 : 1; // the shoulder rounds off
    return ringAt(l.frame(u), r.rx * k, r.rz * k, ARM_COLS, s);
  });
  const sleeve = (u) => (u < plan.sleeve ? C.top : C.skin);
  soup.loft(rings, (i) => sleeve((us[i] + us[i + 1]) / 2));
  const dir = V().subVectors(elbow, shoulder).normalize();
  const cap = shoulder.clone().addScaledVector(dir, -0.036).addScaledVector(up, 0.004);
  soup.cap(rings[0], cap, sleeve(0), mean(rings[1]));
  soup.cap(rings[rings.length - 1], wrist.clone(), C.skin, mean(rings[rings.length - 2]));
  return soup;
}

// Finger curl at each of three joints (degrees), index to little finger.
export const GRIPS = {
  relaxed: [[6, 12, 8], [12, 18, 10], [18, 22, 12], [24, 28, 14]],
  wheel: [[34, 24, 10], [36, 26, 10], [38, 28, 10], [42, 30, 10]], // long and straight, draped over the rim
  book: [[4, 6, 5], [3, 6, 5], [3, 6, 5], [5, 7, 5]], // lying flat on the cover
  knob: [[24, 34, 22], [26, 36, 24], [30, 38, 26], [34, 40, 26]], // draped over a round knob
};
// Per finger: x across the palm (+ is the thumb side), the knuckle's y, and its length.
const FINGERS = [[0.0183, 0.072, 0.082], [0.0062, 0.076, 0.093], [-0.0062, 0.073, 0.088], [-0.0182, 0.067, 0.07]];
const PALM = [[-0.006, 0.017, 0.0125], [0.026, 0.024, 0.012], [0.056, 0.0265, 0.0096], [0.075, 0.0245, 0.0072]];
const OCT = [[1, 0.45], [0.55, 1], [-0.55, 1], [-1, 0.45], [-1, -0.45], [-0.55, -1], [0.55, -1], [1, -0.45]];

// A hand from the wrist: `finger` where the fingers point, `palm` where the palm faces.
export function handSoup(plan, wrist, finger, palm, grip, s) {
  const soup = new Soup();
  const skin = plan.colours.skin;
  const k = plan.hand;
  const f = finger.clone().normalize();
  const n = palm.clone().addScaledVector(f, -palm.dot(f)).normalize();
  const t = V().crossVectors(f, n).multiplyScalar(s).normalize(); // toward the thumb
  const at = (x, y, z) => wrist.clone().addScaledVector(t, x * k).addScaledVector(f, y * k).addScaledVector(n, z * k);
  const palmRings = PALM.map(([y, w, th]) => OCT.map(([a, b]) => at(a * w, y, b * th)));
  soup.loft(palmRings, skin);
  soup.cap(palmRings[0], at(0, -0.01, 0), skin, at(0, 0.03, 0));
  soup.cap(palmRings[palmRings.length - 1], at(0, 0.079, 0), skin, at(0, 0.045, 0));

  // A square-section tube through points in hand space, ending in a blunt tip.
  const tube = (pts, radii) => {
    const world = pts.map((p) => at(p.x, p.y, p.z));
    const rings = world.map((p, i) => {
      const d = V().subVectors(world[Math.min(i + 1, world.length - 1)], world[Math.max(i - 1, 0)]).normalize();
      const a = V().crossVectors(d, n).normalize().multiplyScalar(radii[i] * k);
      const b = V().crossVectors(a, d).normalize().multiplyScalar(radii[i] * k * 0.92);
      return [p.clone().add(a).add(b), p.clone().sub(a).add(b), p.clone().sub(a).sub(b), p.clone().add(a).sub(b)];
    });
    soup.loft(rings, skin);
    soup.cap(rings[rings.length - 1], world[world.length - 1].clone().addScaledVector(
      V().subVectors(world[world.length - 1], world[world.length - 2]).normalize(), 0.003 * k,
    ), skin, mean(rings[rings.length - 2]));
  };

  const curls = GRIPS[grip];
  // A relaxed hand spreads its fingers; a resting or holding one keeps them closer.
  const spread = grip === 'relaxed' ? 0.34 : 0.2;
  FINGERS.forEach(([x, y, len], i) => {
    const pts = [V(x, y - 0.008, 0)];
    let bend = 0;
    [0.46, 0.31, 0.23].forEach((part, j) => {
      bend += deg(curls[i][j]);
      const prev = pts[pts.length - 1];
      const l = len * part + (j ? 0 : 0.008);
      pts.push(V(prev.x + x * spread * (j ? 0.6 : 1), prev.y + Math.cos(bend) * l, prev.z + Math.sin(bend) * l));
    });
    tube(pts, [0.0071, 0.0062, 0.0052, 0.0037]);
  });
  const wrap = grip === 'wheel' ? 1 : 0;
  const flat = grip === 'book' ? 1 : 0; // the thumb lies along a cover instead of under the palm
  tube([
    V(0.012, 0.012, 0.001),
    V(0.034, 0.038, 0.011 + wrap * 0.008 - flat * 0.005),
    V(0.047 - wrap * 0.008, 0.066, 0.02 + wrap * 0.022 - flat * 0.012),
    V(0.052 - wrap * 0.016, 0.092, 0.026 + wrap * 0.036 - flat * 0.017),
  ], [0.0118, 0.0092, 0.0068, 0.0045]);
  return soup;
}

// ---- Head, face, ears, hair and glasses. --------------------------------------------
// Head space: origin on the head's axis at the height of the chin, the face toward -z.

const HEAD_COLS = angles([0, 22, 48, 78, 105, 120, 140, 160, 180, -160, -140, -120, -105, -78, -48, -22]);
const SKULL = V(0, 0.11, 0.008);

function headPoint(plan, phi, y, off = 0) {
  const r = sample(plan.head, 'y', y);
  const c = Math.cos(phi);
  const p = V(
    r.w * sgnPow(Math.sin(phi), 0.82),
    y,
    c > 0 ? -r.zf * sgnPow(c, 0.82) : r.zb * sgnPow(-c, 0.82),
  );
  if (off) p.addScaledVector(V().subVectors(p, SKULL).normalize(), off);
  return p;
}

function face(soup, plan) {
  const C = { ...plan.colours, skin: plan.colours.face };
  const rings = plan.head.map((row, i) => HEAD_COLS.map((phi) => {
    const p = headPoint(plan, phi, row.y);
    if (phi === 0) p.z -= plan.nose[i] ?? 0;
    return p;
  }));
  soup.loft(rings, C.skin);
  const first = rings[0];
  const last = rings[rings.length - 1];
  soup.cap(first, mean(first), C.skin, SKULL);
  soup.cap(last, V(0, plan.crown, 0.012), C.skin, SKULL);

  // Ears: a flat six-sided shape standing a little off the head.
  for (const s of [-1, 1]) {
    const w = sample(plan.head, 'y', 0.09).w;
    const outline = [[0.004, 0.056], [0.021, 0.066], [0.03, 0.102], [0.021, 0.122], [0.001, 0.118], [-0.006, 0.084]];
    const ring = (x, k) => outline.map(([z, y]) => V(s * x, mix(0.09, y, k), mix(0.01, z, k)));
    const rings2 = [ring(w - 0.008, 0.9), ring(w + 0.008, 1.05), ring(w + 0.006, 0.62)];
    soup.loft(rings2, C.skin);
    soup.cap(rings2[2], V(s * (w + 0.002), 0.09, 0.01), C.ear, V(s * (w - 0.03), 0.09, 0.01));
  }
}

// The shell of hair over the skull, down to the hairline.
function hairCap(soup, plan) {
  const C = plan.colours;
  const H = plan.hair;
  const line = H.line.map(([a, y]) => ({ a, y }));
  const hl = (phi) => sample(line, 'a', THREE.MathUtils.radToDeg(phi)).y;
  const ring = (t, off) => HEAD_COLS.map((phi) => {
    const y = mix(hl(phi), plan.crown - 0.006, t);
    if (Math.abs(phi) > deg(100) && y < 0.082) return headPoint(plan, phi, 0.082, off).setY(y);
    return headPoint(plan, phi, y, off);
  });
  const rings = [ring(0, 0.002), ring(0, H.thick * 0.75), ring(0.34, H.thick), ring(0.66, H.thick * 1.1), ring(0.88, H.thick * 1.1), ring(1, H.thick)];
  soup.loft(rings, C.hair);
  soup.cap(rings[rings.length - 1], V(0, plan.crown + H.thick * 0.8, 0.012), C.hair, SKULL);
}

// One lock of hair: a three-cornered blade along a path, coming to a point.
function lockSoup(plan, pts, widths, facing) {
  const soup = new Soup();
  const path = pts.map(([x, y, z]) => V(x, y, z));
  const sections = path.map((p, i) => {
    const t = V().subVectors(path[Math.min(i + 1, path.length - 1)], path[Math.max(i - 1, 0)]).normalize();
    const out = facing ? V(...facing) : V(p.x, Math.max(0, p.y - 0.15) * 2, p.z - 0.01);
    out.normalize();
    out.addScaledVector(t, -out.dot(t)).normalize();
    const side = V().crossVectors(t, out).normalize().multiplyScalar(widths[i] / 2);
    return [p.clone().add(side), p.clone().addScaledVector(out, widths[i] * 0.22), p.clone().sub(side)];
  });
  for (let i = 0; i + 1 < sections.length; i++) {
    const mid = mean(sections[i]).add(mean(sections[i + 1])).multiplyScalar(0.5);
    soup.band(sections[i], sections[i + 1], plan.colours.hair, mid);
  }
  soup.cap(sections[0], path[0], plan.colours.hair, mean(sections[1]));
  return soup;
}

function glasses(soup, plan) {
  const rims = []; // points round the two rims, for the tests
  const hex = plan.colours.frame;
  const z = -sample(plan.head, 'y', 0.1).zf - 0.012;
  const y = 0.101;
  // A thin square tube along a path.
  const tube = (pts, r, closed = false) => {
    const rings = pts.map((p, i) => {
      const n = pts.length;
      const a = pts[closed ? (i + n - 1) % n : Math.max(i - 1, 0)];
      const b = pts[closed ? (i + 1) % n : Math.min(i + 1, n - 1)];
      const t = V().subVectors(b, a).normalize();
      const u = V().crossVectors(t, Math.abs(t.z) > 0.8 ? UP : V(0, 0, 1)).normalize().multiplyScalar(r);
      const v = V().crossVectors(t, u).normalize().multiplyScalar(r);
      return [p.clone().add(u), p.clone().add(v), p.clone().sub(u), p.clone().sub(v)];
    });
    if (closed) rings.push(rings[0]);
    soup.loft(rings, hex);
  };
  for (const s of [-1, 1]) {
    const rim = [[-0.022, 0.008], [-0.016, 0.016], [0.015, 0.016], [0.023, 0.008], [0.022, -0.009], [0.014, -0.016], [-0.015, -0.016], [-0.022, -0.009]]
      .map(([x, dy]) => V(s * (0.034 + x), y + dy, z + Math.max(0, x) * 0.12));
    tube(rim, 0.0027, true);
    rims.push(...rim);
    const w = sample(plan.head, 'y', 0.1).w;
    tube([V(s * 0.056, y + 0.007, z + 0.003), V(s * (w + 0.004), y + 0.008, z + 0.035), V(s * (w + 0.016), y + 0.006, 0.014), V(s * (w + 0.012), y - 0.018, 0.036)], 0.0024);
  }
  tube([V(-0.013, y + 0.009, z), V(0, y + 0.015, z - 0.003), V(0.013, y + 0.009, z)], 0.0024);
  // The top outer corner of the lens on his left (the viewer's right when he faces you), in head space: where the page's light leaves.
  return { corner: V(-0.053, y + 0.016, z + 0.002), rims };
}

// Cat-eye sunglasses with no frame: only the two dark lenses, each a thin plate that follows the face, LENS_GAP off the skin, the outer top
// corner swept up to a point and the underside rounded off. Returns the front outline of each lens (head space, from the nose out and up), keyed by side.
const CAT_EYE = [[-0.021, 0.002], [-0.019, 0.012], [-0.008, 0.017], [0.006, 0.021], [0.02, 0.027], [0.034, 0.038], [0.033, 0.026], [0.027, 0.01], [0.019, -0.004], [0.008, -0.013], [-0.006, -0.016], [-0.016, -0.011]];
const LENS_AT = [0.0075, 0.012]; // the middle of that outline, which is kept where it is while the lens is scaled and moved
const LENS_SCALE = 0.85; // a lens that suits a small face
const LENS_X = 0.031; // how far out from the nose the middle of a lens lies: it sets the gap over her nose (about 15 mm, a bridge's width, so the two read as one pair)
const LENS_GAP = 0.022; // how far the back of a lens stands off the skin: far enough that the locks of her hair beside her face do not cover its swept-up corner
const LENS_THICK = 0.0025;

// The point on the face at sideways x and height y (head space), `off` out from the skin along the face.
function onFace(plan, x, y, off) {
  const w = sample(plan.head, 'y', y).w;
  const phi = Math.sign(x) * Math.asin(Math.min(0.97, Math.abs(x) / w) ** (1 / 0.82));
  return headPoint(plan, phi, y, off);
}

function sunglasses(soup, plan) {
  const { lens } = plan.sunglasses;
  const y = 0.101;
  const rings = {};
  for (const s of [-1, 1]) {
    const at = (off) => CAT_EYE.map(([x, dy]) => onFace(plan, s * (LENS_X + (x - LENS_AT[0]) * LENS_SCALE), y + LENS_AT[1] + (dy - LENS_AT[1]) * LENS_SCALE, off));
    const front = at(LENS_GAP + LENS_THICK);
    const back = at(LENS_GAP);
    const outward = V(s * 0.04, y, -0.4); // a point out in front of the lens, for which way a face points
    soup.cap(front, mean(front), lens, V(s * 0.04, y, 0.3));
    soup.cap(back, mean(back), lens, outward);
    soup.loft([front, back], lens); // the edge of the plate
    rings[s] = front;
  }
  return rings;
}

// ---- A whole figure in a pose. --------------------------------------------------------
// pose: { torso: Matrix4, head: Vector3 (chin height on the head's axis), headTurn,
//         legs: { -1|1: { knee, ankle, toe, pitch? } },   (pitch: the foot's toes-up tilt about the ankle, radians)
//         arms: { -1|1: { elbow, wrist, finger, palm, grip } } }

const ATLAS = V(0, 0.07, 0.025); // where the head turns on the neck, in head space

export function buildFigure(plan, pose) {
  const root = new THREE.Group();
  root.userData.live = true; // posed and animated: never merged into the static cabin
  const M = pose.torso;
  const C = plan.colours;

  const body = new Soup();
  torso(body, plan, M);
  legs(body, plan, M, pose);
  belt(body, plan, M);
  tankTop(body, plan, M);
  const webbing = pose.harness && harness(body, plan, M, pose.harness);
  body.mesh(root);
  if (webbing) root.add(webbing);

  const arms = {};
  for (const s of [-1, 1]) {
    const a = pose.arms[s];
    const shoulder = shoulderOf(plan, M, s);
    const mesh = armSoup(plan, M, shoulder, a.elbow, a.wrist, s).mesh(root);
    const hand = handSoup(plan, a.wrist, a.finger, a.palm, a.grip, s).mesh(root);
    arms[s] = { mesh, hand, shoulder, wrist0: a.wrist.clone() };
  }
  // Re-shape an arm to a new elbow and wrist; the hand goes with the wrist, and `turn` (a rotation of the body's
  // space, from how the hand was built) turns it about the wrist, so a hand on a wheel turns with the wheel.
  const lever = V();
  function setArm(s, elbow, wrist, turn) {
    const a = arms[s];
    const soup = armSoup(plan, M, a.shoulder, elbow, wrist, s);
    const g = a.mesh.geometry;
    g.attributes.position.array.set(soup.p);
    g.attributes.position.needsUpdate = true;
    g.computeVertexNormals();
    g.computeBoundingSphere();
    if (turn) a.hand.quaternion.copy(turn);
    a.hand.position.copy(wrist).sub(lever.copy(a.wrist0).applyQuaternion(a.hand.quaternion));
  }

  // Neck and head, each turning about its own joint.
  const q0 = pose.headTurn ?? new THREE.Quaternion();
  const neckBase = V(0, plan.torso[plan.torso.length - 1].h, 0).applyMatrix4(M);
  const neck = new THREE.Group();
  neck.position.copy(neckBase);
  root.add(neck);
  const atlas = ATLAS.clone().applyQuaternion(q0).add(pose.head);
  const up = V(0, 1, 0).transformDirection(M);
  const column = [
    { p: neckBase.clone().addScaledVector(up, -0.045), r: plan.neck * 1.35 },
    { p: neckBase.clone().addScaledVector(up, 0.006), r: plan.neck * 1.02 },
    { p: between(neckBase, atlas, 0.55), r: plan.neck * 0.96 },
    { p: atlas.clone(), r: plan.neck * 0.98 },
  ];
  const neckSoup = new Soup();
  const fr = frames(column.map((c) => c.p), V(0, 0, -1));
  const cols = angles([0, 36, 72, 108, 144, 180, 216, 252, 288, 324]);
  neckSoup.loft(column.map((c, i) => ringAt(fr[i], c.r, c.r * 1.05, cols).map((q) => {
    // The foot of the neck is pulled back at the front, so it stays inside the chest.
    const ahead = i ? 0 : Math.max(0, q.clone().sub(fr[i].p).dot(fr[i].f));
    return q.addScaledVector(fr[i].f, -0.3 * ahead);
  })), C.skin);
  neckSoup.lift(0.35);
  neckSoup.mesh(neck, neckBase).receiveShadow = false; // its own shadow speckles it

  const head = new THREE.Group();
  head.position.subVectors(atlas, neckBase);
  head.quaternion.copy(q0);
  head.scale.setScalar(plan.headScale);
  neck.add(head);
  const skullSoup = new Soup();
  face(skullSoup, plan);
  skullSoup.lift(0.35);
  hairCap(skullSoup, plan);
  const { corner, rims } = plan.glasses ? glasses(skullSoup, plan) : {};
  const lensRings = plan.sunglasses ? sunglasses(skullSoup, plan) : null;
  skullSoup.mesh(head, ATLAS).receiveShadow = false;
  let lensMarks = null; // a marker on each point of each lens's outline, on the head, for the tests
  if (lensRings) {
    lensMarks = {};
    for (const s of [-1, 1]) {
      lensMarks[s] = lensRings[s].map((pt) => {
        const o = new THREE.Object3D();
        o.position.subVectors(pt, ATLAS);
        head.add(o);
        return o;
      });
    }
  }
  let glassesPoint = null; // a marker on the head that turns with it, for the pages that open from his glasses
  if (corner) {
    glassesPoint = new THREE.Object3D();
    glassesPoint.position.subVectors(corner, ATLAS);
    head.add(glassesPoint);
  }
  const rimMarks = (rims ?? []).map((pt) => {
    const o = new THREE.Object3D();
    o.position.subVectors(pt, ATLAS);
    head.add(o);
    return o;
  });
  // Locks hang from their first point, so they can sway about it.
  const locks = plan.hair.locks.map(([pts, widths, facing]) => {
    const root0 = V(...pts[0]);
    const m = lockSoup(plan, pts, widths, facing).mesh(head, root0);
    m.position.subVectors(root0, ATLAS);
    return m;
  });

  const qTurn = new THREE.Quaternion();
  const qNeck = new THREE.Quaternion();
  const ID = new THREE.Quaternion();
  const eul = new THREE.Euler(0, 0, 0, 'YXZ');
  // Turn the head: the neck takes part of the turn, the head the rest.
  function turnHead(yaw, pitch, neckShare = 0.4, roll = 0) {
    eul.set(pitch, yaw, roll);
    qTurn.setFromEuler(eul);
    qNeck.slerpQuaternions(ID, qTurn, neckShare);
    neck.quaternion.copy(qNeck);
    head.quaternion.copy(qNeck).invert().multiply(qTurn).multiply(q0);
  }

  return { root, neck, head, locks, arms, setArm, turnHead, glassesPoint, rimMarks, lensMarks };
}

// ---- The two people. -----------------------------------------------------------------

const COLOURS = {
  skin: '#e8c3c6',
  face: '#f1d3d4',
  ear: '#dfa9aa',
  top: '#ebe5e4',
  trousers: '#bc7266',
  belt: '#2c1f27',
  buckle: '#eee8ee',
  sock: '#c99ea9',
  boot: '#8a423d',
  strap: '#632c2c',
  tongue: '#e4aaa0',
  sole: '#97524a',
  hair: '#453050',
  frame: '#17131a',
};

// Her, as in the picture.
export const HER = {
  colours: { ...COLOURS, top: '#2f7f56', trousers: '#2b2a31' }, // green top, black jeans
  torso: [
    { h: -0.064, w: 0.056, df: 0.05, db: 0.072 },
    { h: -0.022, w: 0.141, df: 0.072, db: 0.102 },
    { h: 0.02, w: 0.123, df: 0.071, db: 0.084 },
    { h: 0.065, w: 0.101, df: 0.064, db: 0.063 },
    { h: 0.105, w: 0.083, df: 0.06, db: 0.056 },
    { h: 0.155, w: 0.08, df: 0.062, db: 0.055 },
    { h: 0.2, w: 0.091, df: 0.07, db: 0.063 },
    { h: 0.245, w: 0.107, df: 0.076, db: 0.071 },
    { h: 0.29, w: 0.118, df: 0.076, db: 0.078 },
    { h: 0.33, w: 0.126, df: 0.072, db: 0.079 },
    { h: 0.375, w: 0.147, df: 0.061, db: 0.072 },
    { h: 0.405, w: 0.132, df: 0.05, db: 0.065 },
    { h: 0.428, w: 0.088, df: 0.044, db: 0.058 },
    { h: 0.45, w: 0.045, df: 0.041, db: 0.048 },
  ],
  bust: { h: 0.29, d: 0.04 },
  beltRow: 2,
  belt: 0.018,
  beltRise: 0.042,
  crotch: -0.064,
  hipX: 0.071,
  top: {
    bottom: 0.092,
    edge: [[0, 0.312], [16, 0.342], [34, 0.386], [55, 0.396], [78, 0.322], [102, 0.312], [130, 0.34], [155, 0.352], [180, 0.352]],
    strap: {
      inner: [[29, 0.37], [39, 0.416], [72, 0.438], [112, 0.434], [148, 0.348]],
      outer: [[41, 0.372], [52, 0.41], [76, 0.424], [108, 0.419], [136, 0.348]],
    },
  },
  sleeve: -1, // bare arms
  shoulder: { x: 0.151, h: 0.363, z: 0.006 },
  arm: [
    { u: -0.05, rx: 0.039, rz: 0.041 }, { u: 0.08, rx: 0.046, rz: 0.047 }, { u: 0.3, rx: 0.037, rz: 0.039 },
    { u: 0.55, rx: 0.032, rz: 0.034 }, { u: 0.84, rx: 0.027, rz: 0.029 }, { u: 1.0, rx: 0.027, rz: 0.028 },
    { u: 1.16, rx: 0.031, rz: 0.032 }, { u: 1.42, rx: 0.027, rz: 0.028 }, { u: 1.72, rx: 0.02, rz: 0.02 },
    { u: 2.0, rx: 0.019, rz: 0.014 },
  ],
  hand: 1.06,
  leg: [
    { u: 0, rx: 0.061, rz: 0.076 }, { u: 0.13, rx: 0.069, rz: 0.077 }, { u: 0.42, rx: 0.061, rz: 0.065 },
    { u: 0.68, rx: 0.05, rz: 0.054 }, { u: 0.91, rx: 0.042, rz: 0.046 }, { u: 1.0, rx: 0.041, rz: 0.048 },
    { u: 1.09, rx: 0.039, rz: 0.043 }, { u: 1.28, rx: 0.043, rz: 0.048 }, { u: 1.46, rx: 0.04, rz: 0.043 },
    { u: 1.8, rx: 0.031, rz: 0.033 }, { u: 2.0, rx: 0.031, rz: 0.034 }, { u: 2.06, rx: 0.033, rz: 0.036 },
  ],
  thigh: 0.42,
  shin: 0.465,
  ankle: 0.12,
  foot: 1,
  boots: 'strapped',
  bootTop: 1.44,
  straps: [1.57, 1.8],
  neck: 0.04,
  head: [
    { y: 0.0, w: 0.019, zf: 0.076, zb: -0.036 },
    { y: 0.021, w: 0.038, zf: 0.087, zb: 0.014 },
    { y: 0.045, w: 0.054, zf: 0.09, zb: 0.053 },
    { y: 0.07, w: 0.064, zf: 0.091, zb: 0.079 },
    { y: 0.1, w: 0.069, zf: 0.09, zb: 0.093 },
    { y: 0.128, w: 0.071, zf: 0.092, zb: 0.098 },
    { y: 0.16, w: 0.067, zf: 0.084, zb: 0.094 },
    { y: 0.188, w: 0.052, zf: 0.061, zb: 0.076 },
    { y: 0.199, w: 0.032, zf: 0.036, zb: 0.052 },
  ],
  nose: { 2: 0.004, 3: 0.016, 4: 0.005 },
  headScale: 0.88,
  crown: 0.202,
  glasses: false,
  sunglasses: { lens: '#171220' }, // cat-eye sunglasses without a frame: near-black lenses
  hair: {
    thick: 0.012,
    // [angle round the head (+ is her right), height of the hairline there]
    line: [[-180, 0], [-160, 0.004], [-140, 0.012], [-120, 0.04], [-105, 0.08], [-78, 0.11], [-48, 0.145], [-22, 0.168],
      [0, 0.17], [22, 0.162], [48, 0.108], [78, 0.12], [105, 0.118], [120, 0.035], [140, 0.012], [160, 0.004], [180, 0]],
    // [path of points in head space, widths along it, the way it faces]
    locks: [
      // The long sweep over her left eye, curving down past the cheek.
      [[[0.02, 0.188, -0.058], [-0.012, 0.193, -0.092], [-0.052, 0.176, -0.098], [-0.079, 0.136, -0.09], [-0.087, 0.09, -0.078], [-0.074, 0.042, -0.07]],
        [0.028, 0.05, 0.064, 0.056, 0.036, 0], [-0.45, 0.2, -0.87]],
      [[[-0.015, 0.2, -0.01], [-0.062, 0.186, -0.042], [-0.08, 0.14, -0.044], [-0.081, 0.095, -0.028], [-0.07, 0.06, -0.018]],
        [0.04, 0.05, 0.038, 0.022, 0], [-1, 0.15, -0.3]],
      // Down the right of her forehead.
      [[[0.016, 0.201, -0.044], [0.04, 0.184, -0.09], [0.055, 0.142, -0.094], [0.064, 0.09, -0.083]],
        [0.032, 0.05, 0.034, 0], [0.35, 0.2, -0.92]],
      // A thin strand down the face.
      [[[0.016, 0.2, -0.056], [0.008, 0.17, -0.1], [0.018, 0.128, -0.106], [0.012, 0.076, -0.106]],
        [0.022, 0.017, 0.01, 0], [0, 0, -1]],
      // In front of her right ear, down past the jaw.
      [[[0.044, 0.195, -0.036], [0.066, 0.17, -0.058], [0.074, 0.12, -0.05], [0.071, 0.062, -0.042], [0.05, -0.01, -0.056]],
        [0.036, 0.058, 0.048, 0.032, 0], [1, 0.1, -0.35]],
      // The nape.
      [[[0.052, 0.05, 0.058], [0.052, 0.014, 0.056], [0.042, -0.016, 0.042]], [0.04, 0.028, 0]],
      [[[0.022, 0.05, 0.086], [0.024, 0.012, 0.082], [0.016, -0.018, 0.068]], [0.05, 0.034, 0]],
      [[[-0.022, 0.05, 0.086], [-0.026, 0.014, 0.082], [-0.02, -0.012, 0.068]], [0.05, 0.034, 0]],
      [[[-0.052, 0.05, 0.056], [-0.055, 0.018, 0.054], [-0.046, -0.006, 0.04]], [0.04, 0.026, 0]],
    ],
  },
};

// Him: the same clothes on a broader frame, short black hair, his glasses.
export const HIM = {
  ...HER,
  colours: { ...COLOURS, skin: '#e6b09d', face: '#eebba8', ear: '#da988c', hair: '#2c222e' },
  torso: [
    { h: -0.07, w: 0.06, df: 0.044, db: 0.076 },
    { h: -0.025, w: 0.151, df: 0.083, db: 0.104 },
    { h: 0.02, w: 0.134, df: 0.081, db: 0.09 },
    { h: 0.07, w: 0.128, df: 0.08, db: 0.08 },
    { h: 0.115, w: 0.125, df: 0.08, db: 0.078 },
    { h: 0.165, w: 0.129, df: 0.084, db: 0.081 },
    { h: 0.215, w: 0.139, df: 0.092, db: 0.087 },
    { h: 0.265, w: 0.152, df: 0.1, db: 0.094 },
    { h: 0.32, w: 0.167, df: 0.11, db: 0.098 },
    { h: 0.37, w: 0.18, df: 0.103, db: 0.101 },
    { h: 0.42, w: 0.194, df: 0.08, db: 0.095 },
    { h: 0.455, w: 0.125, df: 0.063, db: 0.076 },
    { h: 0.485, w: 0.065, df: 0.054, db: 0.063 },
  ],
  bust: null,
  beltRise: 0.025,
  crotch: -0.07,
  hipX: 0.082,
  top: {
    bottom: 0.012,
    edge: [[0, 0.405], [16, 0.415], [34, 0.438], [55, 0.447], [78, 0.352], [102, 0.34], [130, 0.4], [155, 0.425], [180, 0.43]],
    strap: {
      inner: [[24, 0.412], [34, 0.456], [74, 0.476], [112, 0.47], [152, 0.42]],
      outer: [[46, 0.416], [56, 0.446], [78, 0.452], [108, 0.446], [136, 0.416]],
    },
  },
  shoulder: { x: 0.19, h: 0.376, z: 0.006 },
  arm: HER.arm.map(({ u, rx, rz }) => ({ u, rx: rx * 1.3, rz: rz * 1.3 })),
  hand: 1.07,
  leg: HER.leg.map(({ u, rx, rz }) => ({ u, rx: rx * 1.14, rz: rz * 1.12 })),
  thigh: 0.45,
  shin: 0.48,
  ankle: 0.125,
  foot: 1.1,
  neck: 0.058,
  head: [
    { y: 0.0, w: 0.032, zf: 0.087, zb: -0.034 },
    { y: 0.022, w: 0.06, zf: 0.093, zb: 0.022 },
    { y: 0.047, w: 0.068, zf: 0.09, zb: 0.06 },
    { y: 0.072, w: 0.071, zf: 0.095, zb: 0.084 },
    { y: 0.102, w: 0.074, zf: 0.09, zb: 0.098 },
    { y: 0.13, w: 0.076, zf: 0.096, zb: 0.103 },
    { y: 0.164, w: 0.073, zf: 0.087, zb: 0.099 },
    { y: 0.192, w: 0.058, zf: 0.064, zb: 0.082 },
    { y: 0.206, w: 0.036, zf: 0.04, zb: 0.056 },
  ],
  nose: { 2: 0.005, 3: 0.016, 4: 0.006 },
  headScale: 0.9,
  crown: 0.211,
  glasses: true,
  sunglasses: null, // the dark lenses are hers alone
  hair: {
    thick: 0.011,
    line: [[-180, 0.048], [-160, 0.048], [-140, 0.056], [-120, 0.1], [-105, 0.12], [-78, 0.126], [-48, 0.162], [-22, 0.17],
      [0, 0.172], [22, 0.17], [48, 0.162], [78, 0.126], [105, 0.12], [120, 0.1], [140, 0.056], [160, 0.048], [180, 0.048]],
    locks: [
      [[[0.04, 0.212, -0.01], [0.012, 0.214, -0.068], [-0.034, 0.198, -0.092], [-0.066, 0.166, -0.086]], [0.04, 0.052, 0.034, 0]],
      [[[0.012, 0.215, 0.015], [-0.03, 0.218, -0.04], [-0.07, 0.19, -0.056], [-0.084, 0.148, -0.05]], [0.04, 0.05, 0.034, 0]],
      [[[0.05, 0.205, -0.02], [0.048, 0.192, -0.076], [0.022, 0.174, -0.1]], [0.034, 0.026, 0]],
      [[[0.07, 0.16, -0.045], [0.08, 0.12, -0.036], [0.077, 0.075, -0.026]], [0.028, 0.02, 0]],
      [[[-0.07, 0.16, -0.045], [-0.08, 0.12, -0.036], [-0.077, 0.075, -0.026]], [0.028, 0.02, 0]],
    ],
  },
};

// His earlier outfit (black t-shirt, jeans, white shoes), in the same style, to compare.
export const HIM_CASUAL = {
  ...HIM,
  colours: { ...HIM.colours, top: '#26232b', trousers: '#41608f', belt: '#221b20', boot: '#ece9ec', sole: '#d9d2cf' },
  top: {
    ...HIM.top,
    bottom: 0.0,
    edge: [[0, 0.452], [16, 0.456], [34, 0.462], [55, 0.462], [78, 0.46], [102, 0.46], [130, 0.465], [155, 0.468], [180, 0.47]],
  },
  sleeve: 0.58,
  boots: 'sneaker',
};
