import * as THREE from 'three';
import { Mirror } from './mirror.js';
import { limb, mesh, placeLimb } from './util.js';

// The two door mirrors: a pod in the car's own paint, tapering to a rounded nose, with a dark bezel round
// a pane that really reflects what is behind the car (src/mirror.js), turned in so that each seat sees
// straight back along the flank. In the car's space; the pod's own frame has +z out of the glass.

export const YAW = 19; // degrees the glass is turned in toward the car
export const PITCH = 3.5; // and tilted up, so that the horizon and not only the road lies in the pane
export const GLASS = { w: 0.114, h: 0.058, r: 0.014 }; // the pane, and how round its corners are
export const BACK = { a: 0.066, b: 0.038, n: 4.4 }; // half the pod's width and height where it meets the glass, and how square that is
export const LENGTH = 0.115; // from the glass to the nose
const AT = { x: 0.99, y: 1.0, z: 0.0 }; // the glass's middle, for the passenger's side
const FOOT = { x: 0.862, y: 0.9, z: -0.02 }; // where the arm leaves the door
const POINTS = 36; // round a section
const RINGS = 9; // along the pod

// A rounded square: |x/a|^n + |y/b|^n = 1, counter-clockwise from the +x axis.
function superellipse(a, b, n, count = POINTS) {
  const pts = [];
  for (let j = 0; j < count; j++) {
    const th = (j / count) * Math.PI * 2;
    const c = Math.cos(th);
    const s = Math.sin(th);
    pts.push(new THREE.Vector2(a * Math.sign(c) * Math.abs(c) ** (2 / n), b * Math.sign(s) * Math.abs(s) ** (2 / n)));
  }
  return pts;
}

// A rectangle with rounded corners, counter-clockwise.
function roundedRect(w, h, r, steps = 6) {
  const pts = [];
  for (const [i, [cx, cy]] of [[1, -1], [1, 1], [-1, 1], [-1, -1]].entries()) {
    for (let k = 0; k <= steps; k++) {
      const th = ((i - 1) / 2 + k / steps / 2) * Math.PI;
      pts.push(new THREE.Vector2(cx * (w / 2 - r) + r * Math.cos(th), cy * (h / 2 - r) + r * Math.sin(th)));
    }
  }
  return pts;
}

export const rearOutline = () => superellipse(BACK.a, BACK.b, BACK.n);
export const glassOutline = (w = GLASS.w, h = GLASS.h, r = GLASS.r) => roundedRect(w, h, r);

// The pod's section t of the way (0 to 1) from the glass to the nose: its size, how square it still is,
// how far it has dropped, and where it lies. A teardrop: full at the glass, quickly round and small at the nose.
export function profile(t) {
  return { s: (1 - t ** 2.3) ** 0.5, n: BACK.n - 1.6 * t, cy: -0.01 * t ** 1.6, z: -LENGTH * t };
}

// The pod: rings of rounded squares from the glass to near the nose, a fan closing the nose, smooth normals.
// Open at the back, where the glass and bezel cover it.
function podGeometry() {
  const pos = [];
  const index = [];
  for (let i = 0; i < RINGS; i++) {
    const at = profile((0.95 * i) / (RINGS - 1));
    for (const q of superellipse(BACK.a * at.s, BACK.b * at.s, at.n)) pos.push(q.x, q.y + at.cy, at.z);
  }
  const nose = profile(1);
  pos.push(0, nose.cy, nose.z);
  for (let i = 0; i < RINGS - 1; i++) {
    for (let j = 0; j < POINTS; j++) {
      const a = i * POINTS + j;
      const b = i * POINTS + ((j + 1) % POINTS);
      const c = a + POINTS;
      const d = b + POINTS;
      index.push(a, c, b, b, c, d);
    }
  }
  const last = (RINGS - 1) * POINTS;
  for (let j = 0; j < POINTS; j++) index.push(last + ((j + 1) % POINTS), last + j, RINGS * POINTS);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

// The bezel: a ring from the pod's rim in to just under the glass's edge, 4 mm thick, its face 2 mm proud of the glass's plane.
function bezelGeometry() {
  const shape = new THREE.Shape(rearOutline());
  shape.holes.push(new THREE.Path(glassOutline(GLASS.w - 0.002, GLASS.h - 0.002, GLASS.r - 0.001)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.004, bevelEnabled: false, curveSegments: 1 });
  g.translate(0, 0, -0.002);
  return g;
}

// The pane: a rounded shape, its texture coordinates 0 to 1 over the box the mirror renders for.
function glassGeometry() {
  const g = new THREE.ShapeGeometry(new THREE.Shape(glassOutline()), 1);
  const p = g.attributes.position;
  const uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / GLASS.w + 0.5, p.getY(i) / GLASS.h + 0.5);
  return g;
}

// Build one door mirror on `parent` (the car's body), on `side` (+1 the passenger's, -1 the driver's);
// `paint` is the car's paint, `black` the dark plastic.
export function doorMirror(parent, side, { paint, black }) {
  const head = new THREE.Group();
  head.position.set(side * AT.x, AT.y, AT.z);
  head.rotation.set(-THREE.MathUtils.degToRad(PITCH), -side * THREE.MathUtils.degToRad(YAW), 0); // turned in first, then tilted up
  parent.add(head);
  const pod = mesh(podGeometry(), paint, 0, 0, 0, head);
  const bezel = mesh(bezelGeometry(), black, 0, 0, 0, head);
  const mirror = new Mirror(GLASS.w, GLASS.h, 320, 162, '#dfe8f0');
  mirror.mesh.geometry.dispose();
  mirror.mesh.geometry = glassGeometry();
  mirror.mesh.position.z = 0.001;
  head.add(mirror.mesh);
  // The arm: from the door's top edge into the pod's belly, where its end is hidden.
  head.updateMatrix();
  const foot = new THREE.Vector3(side * FOOT.x, FOOT.y, FOOT.z);
  const top = new THREE.Vector3(0, -0.018, -0.05).applyMatrix4(head.matrix);
  const arm = limb(black, 0.02, 0.012, parent, 8);
  placeLimb(arm, foot, top);
  return { head, mirror, pod, bezel, arm, foot, top };
}
