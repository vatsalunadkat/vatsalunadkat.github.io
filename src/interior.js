import { COARSE } from './quality.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { std, mesh, deg, rng, canvasTexture, STYLE } from './util.js';
import { surfaces, boxUVs, PLAIN, METAL_PLAIN, TILE } from './surfaces.js';
import { Mirror } from './mirror.js';
import { LINKS } from './links.js';
import { logoTexture } from './logos.js';

export const HIT_LAYER = 3; // invisible hit volumes for the clickable parts

// The cabin of the owner's pictures (ref/interior/): charcoal paper-craft panels, brushed
// metal, red stitching. +x right (her side), +y up, -z forward; he drives on the left.
// The pictures differ among themselves. The dashboard and the console follow 2-from-behind-passenger.jpg (the
// owner's ruling of 2026-12-12): the instrument pod, whose dials the owner's later message (picture 6) put in this order: a small gauge, the speedometer, the rev counter, a small gauge, a red lamp; the wheel, the two vents on the dash top,
// and the console switches. Two small parts stay as they were, because picture 2 hides them behind the wheel and
// the pod: the switch panel by his knee and the defroster slot. 8-straight-ahead.jpg sets the layout of the rest
// of the cabin, and a control that only another picture shows is added where that picture has it: the owner later asked
// for the face on her side to be as in 6-top-down.jpg and 8-straight-ahead.jpg, so it carries a row of four toggles and a
// knob under the gauges and the glove box (a long lid in a raised frame, hinged at its foot, centred on her seat).
const C = {
  shell: '#34312e', panel: '#3e3a37', light: '#4d4945', dark: '#201e1d', black: '#151312',
  metal: '#c6c3bd', steel: '#928e87', gun: '#524e48', red: '#d42a1f', stitch: '#e8392b',
  strap: '#b8261c', seam: '#e0362b', needle: '#ff7a24', blue: '#2b62a8',
};

const V = (x, y, z) => new THREE.Vector3(x, y, z);

// A seat back leans 17 degrees about its foot: x across, h up the back, d out of it (negative: forward).
const SEAT_LEAN = new THREE.Quaternion().setFromEuler(new THREE.Euler(deg(17), 0, 0));
const seatBack = (x0, x, h, d) => V(x, h, d).applyQuaternion(SEAT_LEAN).add(V(x0, 0.4, 0.645));

// Where a harness ends in the seat at x0, in car-body space: people.js straps them in.
export const harnessAnchors = (x0) => ({
  slot: { [-1]: seatBack(x0, -0.066, 0.535, -0.022), [1]: seatBack(x0, 0.066, 0.535, -0.022) },
  lap: { [-1]: V(x0 - 0.185, 0.43, 0.585), [1]: V(x0 + 0.185, 0.43, 0.585) },
  sub: V(x0, 0.405, 0.34),
});

const chamfer = (w, h, d, r = 0.008) => new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w * 0.45, h * 0.45, d * 0.45));
const cyl = (r, len, sides = 12) => new THREE.CylinderGeometry(r, r, len, sides);
const ball = (r) => new THREE.IcosahedronGeometry(r, 1);
const tube = (pts, r, sides = 5, along = 14) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), along, r, sides);
const flatShape = (pts) => pts.map(([x, y]) => new THREE.Vector2(x, y));

// Quads between consecutive closed cross-sections of equal length, with both ends capped.
function loft(sections) {
  const out = [];
  const tri = (a, b, c) => out.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  const mid = sections.map((s) => s.reduce((p, q) => p.add(q), V(0, 0, 0)).divideScalar(s.length));
  const face = (a, b, c, inside) => {
    const n = b.clone().sub(a).cross(c.clone().sub(a));
    if (n.dot(a.clone().add(b).add(c).divideScalar(3).sub(inside)) < 0) tri(a, c, b); else tri(a, b, c);
  };
  for (let i = 0; i + 1 < sections.length; i++) {
    const inside = mid[i].clone().add(mid[i + 1]).multiplyScalar(0.5);
    sections[i].forEach((a, j) => {
      const k = (j + 1) % sections[i].length;
      face(a, sections[i][k], sections[i + 1][k], inside);
      face(a, sections[i + 1][k], sections[i + 1][j], inside);
    });
  }
  for (const [end, other] of [[0, 1], [sections.length - 1, sections.length - 2]]) {
    const s = sections[end];
    s.forEach((a, j) => face(a, s[(j + 1) % s.length], mid[end], mid[other]));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  return g;
}

// A side profile of [z, y] points drawn across the car, `half(z)` wide on either side.
function across(profile, half) {
  const side = (s) => profile.map(([z, y]) => V(s * half(z), y, z));
  const left = side(-1);
  const right = side(1);
  const out = [];
  const tri = (a, b, c) => out.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  const outline = flatShape(profile);
  const clockwise = THREE.ShapeUtils.isClockWise(outline);
  profile.forEach((_, j) => {
    const k = (j + 1) % profile.length;
    if (clockwise) { tri(left[j], right[k], right[j]); tri(left[j], left[k], right[k]); }
    else { tri(left[j], right[j], right[k]); tri(left[j], right[k], left[k]); }
  });
  for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(outline, [])) {
    // Each end faces outward, whichever way the profile was drawn.
    const e = (outline[b].x - outline[a].x) * (outline[c].y - outline[a].y) - (outline[b].y - outline[a].y) * (outline[c].x - outline[a].x);
    const [p, q, r] = e > 0 ? [a, b, c] : [a, c, b];
    tri(right[p], right[r], right[q]);
    tri(left[p], left[q], left[r]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  return g;
}

// Pieces gathered per surface and merged at the end: the whole cabin is a few draw calls.
// Every face gets its own slightly different shade, and its surface's map laid on by
// position. As in the pictures, chamfers are worn light between two ink lines, other edges
// catch a broken highlight, and it all darkens toward the floor.
function kit(rand) {
  const lists = { paint: [], cloth: [], metal: [] };
  const lines = [];
  const tints = [];
  const colour = new THREE.Color();
  let current = 'paint';
  const ink = new THREE.Color('#0b0a09');
  const worn = new THREE.Color('#6d675f');

  // Cut each edge into short strokes; an ink edge is whole, a worn one broken and uneven.
  function outline(g, dark) {
    const p = new THREE.EdgesGeometry(g, 24).attributes.position;
    const a = V(0, 0, 0);
    const b = V(0, 0, 0);
    for (let i = 0; i < p.count; i += 2) {
      a.fromBufferAttribute(p, i);
      b.fromBufferAttribute(p, i + 1);
      const steps = dark ? 1 : Math.max(1, Math.round(a.distanceTo(b) / 0.028));
      for (let k = 0; k < steps; k++) {
        if (!dark && rand() < 0.3) continue;
        const c = dark ? ink : colour.copy(worn).multiplyScalar(0.2 + rand() * rand() * 1.2);
        for (const t of [k / steps, (k + 1) / steps]) {
          lines.push(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
          tints.push(c.r, c.g, c.b);
        }
      }
    }
  }

  function add(geo, color, { at = [0, 0, 0], rot = [0, 0, 0], quat, metal = false, edge = false, jitter = 0.08, surface } = {}) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const name of Object.keys(g.attributes)) if (name !== 'position') g.deleteAttribute(name);
    const p = g.attributes.position;
    const kind = surface || (metal ? 'metal' : current);
    // A chamfered box's sloping faces: the ones where the paint wears through.
    const bevel = [];
    if (geo instanceof RoundedBoxGeometry) {
      for (let i = 0; i < p.count; i += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => V(0, 0, 0).fromBufferAttribute(p, i + k));
        const n = b.sub(a).cross(c.sub(a)).normalize();
        bevel[i / 3] = Math.max(Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)) < 0.985;
      }
    }
    const q = quat || new THREE.Quaternion().setFromEuler(new THREE.Euler(deg(rot[0]), deg(rot[1]), deg(rot[2])));
    g.applyMatrix4(new THREE.Matrix4().compose(V(...at), q, V(1, 1, 1)));
    const col = new Float32Array(p.count * 3);
    const plain = kind === 'metal' ? METAL_PLAIN : PLAIN;
    for (let i = 0; i < p.count; i += 3) {
      colour.set(color).multiplyScalar((1 + (rand() * 2 - 1) * jitter) / plain);
      if (bevel[i / 3]) colour.multiplyScalar(kind === 'metal' ? 1.15 + rand() * 0.2 : 1.35 + rand() * 1.1);
      for (let k = 0; k < 3; k++) {
        const low = kind === 'metal' ? 1 : 0.68 + 0.32 * THREE.MathUtils.smoothstep(p.getY(i + k), 0.26, 0.74);
        col.set([colour.r * low, colour.g * low, colour.b * low], (i + k) * 3);
      }
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    boxUVs(g, TILE[kind], [rand(), rand()]);
    g.computeVertexNormals();
    lists[kind].push(g);
    if (edge) outline(g, geo instanceof RoundedBoxGeometry || kind === 'cloth'); // seams on a seat are dark
  }
  // A round rod from a to b.
  function rod(a, b, r, color, opts = {}) {
    const d = b.clone().sub(a);
    const quat = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.clone().normalize());
    add(cyl(r, d.length(), opts.sides || 10), color, { ...opts, at: a.clone().add(b).multiplyScalar(0.5).toArray(), quat });
  }
  function build(parent, mats) {
    for (const name of Object.keys(lists)) {
      if (!lists[name].length) continue;
      const m = new THREE.Mesh(mergeGeometries(lists[name], false), mats[name]);
      m.receiveShadow = true;
      parent.add(m);
    }
    if (!lines.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(tints, 3));
    parent.add(new THREE.LineSegments(g, mats.line));
  }
  // The surface the next pieces are made of: 'paint' or 'cloth'.
  const use = (surface) => { current = surface; };
  return { add, rod, build, use };
}

// The dial faces and the labels, drawn on one sheet of 4 x 3 cells (512 px each, drawn on a 256 grid).
const ROWS = 3;
const CELL = 512;
function dialSheet() {
  return canvasTexture(4 * CELL, CELL * ROWS, (g) => {
    const cell = (col, row, draw) => {
      g.save();
      g.translate(col * CELL + CELL / 2, row * CELL + CELL / 2);
      g.scale(CELL / 256, CELL / 256);
      draw();
      g.restore();
    };
    const white = '#e8e6df';
    const text = (s, x, y, size, colour = white) => {
      g.fillStyle = colour;
      g.font = `bold ${size}px Arial, Helvetica, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(s, x, y);
    };
    const face = (colour = '#0a0a0c') => { g.fillStyle = colour; g.beginPath(); g.arc(0, 0, 128, 0, Math.PI * 2); g.fill(); };
    const at = (a, r) => [Math.cos((a * Math.PI) / 180) * r, -Math.sin((a * Math.PI) / 180) * r];
    const line = (a, from, to, width, colour = white) => {
      g.strokeStyle = colour;
      g.lineWidth = width;
      g.beginPath();
      g.moveTo(...at(a, from));
      g.lineTo(...at(a, to));
      g.stroke();
    };
    // `count` steps over `sweep` degrees from angle `from`: a long tick every `long` steps, a middle one every `mid`.
    const ticks = (count, from, sweep, long, mid = 0) => {
      for (let i = 0; i <= count; i++) {
        const big = i % long === 0;
        const half = mid && i % mid === 0;
        line(from - (i / count) * sweep, big ? 94 : half ? 102 : 108, 119, big ? 7 : half ? 4.5 : 2.6);
      }
    };
    const plate = (w, h, y, s, size) => {
      g.fillStyle = '#e3dfd2';
      g.fillRect(-w / 2, y - h / 2, w, h);
      text(s, 0, y + 1, size, '#17181b');
    };
    cell(0, 0, () => { // the speedometer, 0 to 200 km/h over 270 degrees, 100 at the top
      face();
      ticks(40, 225, 270, 4, 2);
      for (let v = 0; v <= 200; v += 20) text(String(v), ...at(225 - (v / 200) * 270, 71), v >= 100 ? 21 : 25);
      text('KM/H', 0, -36, 17);
      plate(66, 23, 42, 'TRIP', 16);
      g.fillStyle = '#26262a'; // the odometer
      for (let i = 0; i < 6; i++) g.fillRect(-49 + i * 16.5, 76, 14.5, 23);
      for (let i = 0; i < 6; i++) text(String((i * 7 + 3) % 10), -41.7 + i * 16.5, 88, 17);
    });
    cell(1, 0, () => { // the rev counter, 0 to 8 thousand, red from 6.5
      face();
      g.strokeStyle = '#c8231c';
      g.lineWidth = 15;
      g.beginPath();
      g.arc(0, 0, 111, (-5.625 * Math.PI) / 180, (45 * Math.PI) / 180);
      g.stroke();
      ticks(32, 225, 270, 4, 2);
      for (let v = 0; v <= 8; v++) text(String(v), ...at(225 - (v / 8) * 270, 71), 30);
      text('R/MIN', 0, -34, 17);
      text('x 1000', 0, 54, 17);
    });
    cell(2, 0, () => { // a small gauge: temperature, C to H
      face();
      ticks(8, 210, 240, 4, 2);
      text('C', ...at(210, 74), 25);
      text('H', ...at(-30, 74), 25, '#e0402b');
      g.fillStyle = white; // a thermometer
      g.fillRect(-4, 18, 8, 42);
      g.beginPath();
      g.arc(0, 66, 12, 0, Math.PI * 2);
      g.fill();
    });
    cell(3, 0, () => { // a small gauge: oil pressure, 0 to 8
      face();
      ticks(8, 210, 240, 4, 2);
      text('0', ...at(210, 74), 25);
      text('8', ...at(-30, 74), 25, '#e0402b');
      g.fillStyle = white; // an oil can
      g.fillRect(-22, 40, 38, 26);
      g.beginPath();
      g.moveTo(16, 46);
      g.lineTo(38, 34);
      g.lineTo(38, 43);
      g.lineTo(16, 58);
      g.fill();
      g.beginPath();
      g.arc(-3, 78, 4, 0, Math.PI * 2);
      g.fill();
    });
    cell(2, 1, () => { // the labels under the console switches, four strips
      ['FAN', 'WIPE', 'FOG', 'CAM'].forEach((s, i) => {
        g.fillStyle = '#bfbcb2';
        g.fillRect(-128, -128 + i * 64 + 6, 256, 52);
        text(s, 0, -128 + i * 64 + 34, 42, '#17181b');
      });
    });
    cell(3, 1, () => { // the lamp switch's sun
      face();
      g.strokeStyle = white;
      g.lineWidth = 14;
      g.beginPath();
      g.arc(0, 10, 36, 0, Math.PI * 2);
      g.stroke();
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        g.beginPath();
        g.moveTo(Math.cos(a) * 56, 10 + Math.sin(a) * 56);
        g.lineTo(Math.cos(a) * 82, 10 + Math.sin(a) * 82);
        g.stroke();
      }
      g.fillStyle = white;
      g.fillRect(-6, -118, 12, 36);
    });
    cell(2, 2, () => { // the scene knob's label: the word, then the marks of the winter's flake, the summer's sun, the moor's rain drop and the spring's blossom
      const ink = '#17181b', plate = '#bfbcb2';
      g.fillStyle = plate;
      g.fillRect(-128, -122, 256, 52);
      text('SCENE', -84, -95, 25, ink);
      g.strokeStyle = ink;
      g.lineWidth = 5;
      g.lineCap = 'round';
      const mark = (x, draw) => {
        g.save();
        g.translate(x, -96);
        g.scale(0.88, 0.88);
        g.fillStyle = ink;
        draw();
        g.restore();
      };
      const dot = (r) => { g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill(); };
      const rays = (n, from, to, turn) => {
        for (let i = 0; i < n; i++) {
          const a = (i * Math.PI * 2) / n + turn;
          g.beginPath();
          g.moveTo(Math.cos(a) * from, Math.sin(a) * from);
          g.lineTo(Math.cos(a) * to, Math.sin(a) * to);
          g.stroke();
        }
      };
      mark(-20, () => rays(6, 0, 20, Math.PI / 2));
      mark(22, () => { dot(9); rays(8, 14, 21, 0); });
      mark(64, () => { // the drop, with a glint in it
        g.beginPath();
        g.moveTo(0, -24);
        g.bezierCurveTo(5, -11, 15, -3, 15, 7);
        g.arc(0, 7, 15, 0, Math.PI);
        g.bezierCurveTo(-15, -3, -5, -11, 0, -24);
        g.fill();
        g.strokeStyle = plate;
        g.lineWidth = 4;
        g.beginPath();
        g.arc(0, 7, 8.5, Math.PI * 0.6, Math.PI * 0.95);
        g.stroke();
      });
      mark(106, () => { // five round petals apart from each other, each notched at its tip, and the heart
        for (let i = 0; i < 5; i++) {
          g.save();
          g.rotate((i * Math.PI * 2) / 5);
          g.beginPath();
          g.ellipse(0, -15, 8, 11, 0, 0, Math.PI * 2);
          g.fill();
          g.fillStyle = plate;
          g.beginPath();
          g.moveTo(-4, -26);
          g.lineTo(0, -19);
          g.lineTo(4, -26);
          g.fill();
          g.restore();
        }
        dot(3.5);
      });
    });
    cell(0, 2, () => { // beside the hazard rocker: I over O
      g.fillStyle = '#26272c';
      g.fillRect(-128, -128, 256, 256);
      text('I', 0, -62, 100);
      text('O', 0, 66, 100);
    });
    cell(1, 2, () => { // the arrow beside the lamp switch
      g.fillStyle = '#26272c';
      g.fillRect(-128, -128, 256, 256);
      g.fillStyle = white;
      g.fillRect(-96, -14, 130, 28);
      g.beginPath();
      g.moveTo(24, -58);
      g.lineTo(104, 0);
      g.lineTo(24, 58);
      g.fill();
    });
  });
}

// A flat piece of the sheet: cell (col, row), or only the strip `part` of 4 down it.
function decal(geo, col, row, part) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i);
    const v = part === undefined ? uv.getY(i) : (3 - part + uv.getY(i)) / 4;
    uv.setXY(i, (col + u) / 4, 1 - (row + 1 - v) / ROWS);
  }
  return geo;
}

// The cabin as the passenger sees it. Everything hangs on the car's body group.
export function buildInterior(car, env) {
  const body = car.body;
  const paint = car.parts.paint;
  const rand = rng(7);
  const maps = surfaces(rng(11));
  const mats = {
    paint: new THREE.MeshStandardMaterial({
      vertexColors: true, map: maps.paint, roughness: 0.66, metalness: 0.1, flatShading: true,
      envMap: env, envMapIntensity: 0.3, emissive: '#050404',
    }),
    cloth: new THREE.MeshStandardMaterial({
      vertexColors: true, map: maps.cloth, roughness: 0.96, metalness: 0, flatShading: true,
      envMap: env, envMapIntensity: 0.12, emissive: '#050404',
    }),
    metal: new THREE.MeshStandardMaterial({
      vertexColors: true, map: maps.metal, roughness: 0.36, metalness: 0.85, flatShading: true, envMap: env, envMapIntensity: 0.9,
    }),
    line: new THREE.LineBasicMaterial({ vertexColors: true }),
  };
  const cabin = kit(rand);
  const { add, rod } = cabin;
  const sheet = dialSheet();
  const dialMat = new THREE.MeshStandardMaterial({
    map: sheet, emissive: '#ffffff', emissiveMap: sheet, emissiveIntensity: 0.4, roughness: 0.35,
  });
  const dials = [];
  const label = (w, h, col, row, x, y, z, part) => dials.push(decal(new THREE.PlaneGeometry(w, h), col, row, part).translate(x, y, z));
  // Body-colour trim: the car's glossy paint, scratched as in the pictures.
  const frames = [];
  const trim = (w, h, d, x, y, z) => {
    const g = chamfer(w, h, d).translate(x, y, z);
    boxUVs(g, TILE.marred, [rand(), rand()]);
    frames.push(g);
  };
  const screw = (x, y, z, axis = 'z', r = 0.007) => add(cyl(r, 0.006, 8), C.steel, {
    at: [x, y, z], rot: axis === 'z' ? [90, 0, 0] : axis === 'x' ? [0, 0, 90] : [0, 0, 0], metal: true,
  });
  const screwsAt = (xs, ys, z, r) => { for (const x of xs) for (const y of ys) screw(x, y, z, 'z', r); };

  // ---- Floor in panels with seams and screws, and the bulkhead behind the pedals.
  add(chamfer(1.66, 0.03, 1.5, 0.006), C.dark, { at: [0, 0.252, 0.19] });
  for (const x of [-0.47, 0.47]) {
    for (const z of [-0.31, 0.15, 0.61]) add(chamfer(0.66, 0.008, 0.43, 0.004), C.dark, { at: [x, 0.267, z], edge: true });
    for (const dx of [-0.29, 0.29]) for (const z of [-0.49, -0.13, 0.33]) screw(x + dx, 0.272, z, 'y');
  }
  // The riveted rails along the tunnel.
  for (const s of [-1, 1]) {
    add(chamfer(0.035, 0.012, 1.2, 0.003), C.panel, { at: [s * 0.135, 0.272, 0.2], edge: true });
    for (let i = 0; i < 10; i++) screw(s * 0.135, 0.279, -0.36 + i * 0.125, 'y', 0.0055);
  }
  add(chamfer(1.62, 0.66, 0.03), C.dark, { at: [0, 0.58, -0.565] });

  // ---- Dashboard: a deep faceted top running down to the instrument face.
  const dashHalf = (z) => Math.min(0.82, 0.73 + (z + 0.55) * 0.4);
  add(across([[-0.55, 0.875], [-0.55, 0.915], [-0.31, 0.89], [-0.258, 0.85], [-0.244, 0.65], [-0.285, 0.607], [-0.44, 0.607], [-0.55, 0.69]], dashHalf), C.shell, { edge: true });

  // The pod: an angular hood standing out from the face over four gauges, its right end sloping away.
  const cowl = new THREE.Shape(flatShape([[-0.665, 0.735], [-0.665, 0.895], [-0.6, 0.962], [-0.2, 0.962], [-0.085, 0.885], [-0.085, 0.735]]));
  cowl.holes.push(new THREE.Path(flatShape([[-0.641, 0.752], [-0.641, 0.885], [-0.592, 0.938], [-0.208, 0.938], [-0.11, 0.872], [-0.11, 0.752]])));
  add(new THREE.ExtrudeGeometry(cowl, { depth: 0.04, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 1 }), C.dark, { at: [0, 0, -0.255], edge: true });
  // The roof behind the cowl: flat at the windscreen, rising to the cowl's top, its right end following the cowl's slope.
  const roof = (z, pts) => pts.map(([x, y]) => V(x, y, z));
  add(loft([
    roof(-0.42, [[-0.663, 0.87], [-0.663, 0.882], [-0.62, 0.89], [-0.2, 0.89], [-0.093, 0.89], [-0.093, 0.87]]),
    roof(-0.252, [[-0.663, 0.87], [-0.663, 0.897], [-0.6, 0.962], [-0.2, 0.962], [-0.093, 0.89], [-0.093, 0.87]]),
  ]), C.shell, { edge: true });
  add(chamfer(0.58, 0.2, 0.012), C.dark, { at: [-0.375, 0.845, -0.249] });
  for (const x of [-0.5, -0.265]) add(cyl(0.0062, 0.006, 8), C.black, { at: [x, 0.778, -0.24], rot: [90, 0, 0] });

  // A round gauge: dial from the sheet, a thick black bezel, and a fixed needle unless it is live.
  const GZ = -0.2365; // the plane of the dial faces
  const GY = 0.845; // and the line of their centres
  const pod = { gauges: [], lamp: null }; // what the pod holds, for the tests: each dial's sheet cell (0 speed, 1 revs, 2 temperature, 3 oil), centre and radius
  function gauge(x, r, col, row, needle) {
    pod.gauges.push({ dial: col, x, r });
    const tube = Math.max(0.0035, r * 0.07);
    dials.push(decal(new THREE.CircleGeometry(r, 32), col, row).translate(x, GY, GZ));
    add(new THREE.TorusGeometry(r + tube * 0.9, tube, 6, 32), C.black, { at: [x, GY, GZ + 0.001] });
    add(new THREE.TorusGeometry(r + 0.0005, 0.0016, 4, 32), C.gun, { at: [x, GY, GZ + 0.0035], metal: true });
    if (needle === undefined) return;
    const a = deg(needle);
    add(chamfer(0.0034, r * 0.85, 0.002, 0.001), C.needle, { at: [x + Math.cos(a) * r * 0.36, GY + Math.sin(a) * r * 0.36, GZ + 0.006], rot: [0, 0, needle - 90] });
    add(cyl(r * 0.13, 0.008, 10), C.black, { at: [x, GY, GZ + 0.006], rot: [90, 0, 0] });
  }
  const needles = {};
  const needleMat = std('#ff5a1e', 0.5, 0, { emissive: '#5a1804' });
  for (const [name, x, r, col] of [['speed', -0.465, 0.062, 0], ['revs', -0.3, 0.062, 1]]) {
    gauge(x, r, col, 0);
    const n = new THREE.Group();
    n.position.set(x, GY, -0.229);
    n.userData.live = true;
    mesh(new THREE.BoxGeometry(0.0045, r * 0.9, 0.002), needleMat, 0, r * 0.38, 0, n).castShadow = false;
    mesh(new THREE.BoxGeometry(0.0075, r * 0.26, 0.002), std('#101012', 0.6), 0, -r * 0.1, 0, n).castShadow = false; // the short black tail
    body.add(n);
    needles[name] = n;
    add(cyl(r * 0.14, 0.012, 12), C.black, { at: [x, GY, -0.229], rot: [90, 0, 0] });
  }
  // The speedometer reads km/h, 0 to 200 over 270 degrees: 80 is two fifths of the sweep.
  // In one gear the revs follow the speed: 80 km/h is 0.38 of the tachometer's sweep.
  const needleAngle = (kmh) => deg(225 - (kmh / 200) * 270 - 90);
  const setSpeed = (kmh) => {
    needles.speed.rotation.z = needleAngle(kmh);
    needles.revs.rotation.z = deg(225 - 0.38 * (kmh / 80) * 270 - 90);
  };
  setSpeed(80);
  // The two small gauges flank the pair, as in picture 6: temperature at the left end, oil pressure at the right.
  gauge(-0.59, 0.037, 2, 0, 100); // a warm engine: the middle of the scale
  gauge(-0.168, 0.037, 3, 0, 150);

  // ---- Her side of the dash face: see the block before `cabin.build` (it is built last, so that nothing built before it takes other shades).

  // ---- The dash top: her side slopes to her and carries two louvred vents beside the pod.
  const slopeY = (z) => 0.945 - (z + 0.45) * 0.404;
  add(across([[-0.5, 0.9], [-0.45, 0.945], [-0.252, slopeY(-0.252)], [-0.252, 0.835], [-0.45, 0.86]], () => 0.44), C.shell, { at: [0.35, 0, 0], edge: true });
  const tilt = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.atan(0.404), 0, 0));
  // A louvred vent lying on a slope, w across and d down it.
  const vent = (x, y, z, w, d, q) => {
    const on = (dx, h, dz) => V(dx, h, dz).applyQuaternion(q).add(V(x, y, z)).toArray();
    add(chamfer(w, 0.014, d, 0.004), C.panel, { at: on(0, 0.001, 0), quat: q, edge: true });
    add(chamfer(w - 0.024, 0.006, d - 0.022, 0.002), C.black, { at: on(0, 0.0065, 0), quat: q });
    for (const k of [-1, 0, 1]) add(chamfer(w - 0.028, 0.004, 0.0048, 0.001), C.light, { at: on(0, 0.01, k * (d - 0.022) * 0.27), quat: q, edge: true });
    add(chamfer(0.007, 0.0045, d - 0.026, 0.001), C.panel, { at: on(0, 0.011, 0), quat: q, edge: true });
    add(chamfer(0.014, 0.008, 0.014, 0.0015), C.panel, { at: on(0, 0.0125, 0), quat: q, edge: true }); // the pivot
  };
  for (const x of [0.085, 0.26]) vent(x, slopeY(-0.352), -0.352, 0.145, 0.074, tilt);
  for (const x of [-0.05, 0.745]) for (const z of [-0.44, -0.27]) screw(x, slopeY(z) + 0.001, z, 'y', 0.0055);
  // The defroster slot at the foot of the windscreen, in front of him.
  add(chamfer(0.22, 0.008, 0.042, 0.002), C.black, { at: [-0.4, 0.907, -0.47] });
  for (let i = 0; i < 6; i++) add(chamfer(0.006, 0.006, 0.034, 0.001), C.steel, { at: [-0.49 + i * 0.036, 0.91, -0.47], metal: true });

  // ---- Under the dash by his knee: arrow, lamp switch, I / O and the red hazard rocker.
  add(chamfer(0.225, 0.052, 0.04), C.panel, { at: [-0.602, 0.627, -0.262], edge: true });
  const zs = -0.2405;
  label(0.026, 0.026, 1, 2, -0.69, 0.627, zs);
  add(chamfer(0.04, 0.043, 0.016, 0.004), C.black, { at: [-0.648, 0.627, -0.237], edge: true });
  dials.push(decal(new THREE.CircleGeometry(0.017, 16), 3, 1).translate(-0.648, 0.627, -0.2285));
  label(0.014, 0.038, 0, 2, -0.597, 0.627, zs);
  add(chamfer(0.036, 0.046, 0.006, 0.002), C.black, { at: [-0.562, 0.627, -0.241] });
  add(chamfer(0.03, 0.04, 0.026, 0.004), C.red, { at: [-0.562, 0.628, -0.234], rot: [-15, 0, 0], jitter: 0.02, edge: true });
  add(cyl(0.004, 0.006, 8), C.metal, { at: [-0.53, 0.627, -0.24], rot: [90, 0, 0], metal: true });

  // ---- Centre tunnel and console.
  add(across([[-0.55, 0.265], [-0.55, 0.61], [-0.29, 0.61], [-0.13, 0.472], [0.12, 0.455], [0.62, 0.432], [0.93, 0.432], [0.93, 0.265]], () => 0.112), C.shell, { edge: true });
  const tunnelY = (z) => (z < 0.12 ? 0.472 - ((z + 0.13) * 0.017) / 0.25 : z < 0.62 ? 0.455 - (z - 0.12) * 0.046 : 0.432);
  for (const s of [-1, 1]) for (const z of [-0.1, 0.14, 0.31, 0.62, 0.88]) screw(s * 0.098, tunnelY(z) + 0.001, z, 'y', 0.0055);
  add(chamfer(0.19, 0.01, 0.34, 0.003), C.panel, { at: [0, 0.434, 0.74], edge: true }); // the long panel between the seats
  for (const x of [-0.08, 0.08]) for (const z of [0.59, 0.89]) screw(x, 0.441, z, 'y', 0.006);
  // The sloping switch panel: red rocker and black knob, four chrome toggles with their labels.
  const lie = new THREE.Quaternion().setFromEuler(new THREE.Euler(deg(-49), 0, 0));
  const onPanel = (x, y, z) => V(x, y, z).applyQuaternion(lie).add(V(0, 0.546, -0.206));
  const put = (geo, color, x, y, z, opts = {}) => add(geo, color, { ...opts, at: onPanel(x, y, z).toArray(), quat: opts.quat ? lie.clone().multiply(opts.quat) : lie });
  const axisZ = new THREE.Quaternion().setFromEuler(new THREE.Euler(deg(90), 0, 0));
  put(chamfer(0.204, 0.19, 0.012), C.panel, 0, 0, 0, { edge: true });
  for (const x of [-0.09, 0.09]) for (const y of [-0.083, 0.083]) screw(...onPanel(x, y, 0.008).toArray(), 'y', 0.0055);
  put(chamfer(0.036, 0.046, 0.008, 0.002), C.black, -0.058, 0.04, 0.008);
  put(chamfer(0.028, 0.036, 0.022, 0.004), C.red, -0.058, 0.041, 0.017, { jitter: 0.02, edge: true });
  put(cyl(0.02, 0.012, 14), C.black, -0.058, -0.037, 0.012, { quat: axisZ, edge: true });
  put(new THREE.TorusGeometry(0.022, 0.003, 5, 16), C.steel, -0.058, -0.037, 0.008, { metal: true });
  const TOGGLES = [[0.002, 0.04], [0.056, 0.04], [0.002, -0.032], [0.056, -0.032]];
  // The lower right toggle, nearest her, is the camera switch. Its lever is made like the others, in the body's frame and
  // in the same place in the sequence (the maps are laid on by position and the shades drawn in turn, so that it looks
  // the same and nothing built after it comes out any different), but on a kit of its own: it hangs on the body further
  // down as a piece of its own, so that it can light up when she points at it.
  const SWITCH = 3;
  const leverKit = kit(rand);
  TOGGLES.forEach(([x, y], i) => {
    put(cyl(0.0115, 0.007, 8), C.steel, x, y, 0.009, { quat: axisZ, metal: true });
    put(cyl(0.0075, 0.006, 8), C.metal, x, y, 0.014, { quat: axisZ, metal: true });
    const lever = i === SWITCH ? leverKit : cabin;
    lever.rod(onPanel(x, y, 0.01), onPanel(x, y + 0.01, 0.042), 0.0048, C.metal, { metal: true, sides: 8 });
    lever.add(ball(0.0066), C.metal, { at: onPanel(x, y + 0.01, 0.042).toArray(), metal: true });
    const tag = decal(new THREE.PlaneGeometry(0.038, 0.0105), 2, 1, i);
    tag.applyQuaternion(lie);
    tag.translate(...onPanel(x - 0.017, y - 0.026, 0.0075).toArray());
    dials.push(tag);
  });

  // ---- The gear lever: a raised plate, the chrome H gate, the stick and its faceted ball.
  add(chamfer(0.178, 0.014, 0.18, 0.006), C.panel, { at: [0, 0.462, 0.022], edge: true });
  for (const x of [-0.074, 0.074]) for (const z of [-0.053, 0.097]) screw(x, 0.47, z, 'y', 0.0058);
  add(chamfer(0.11, 0.008, 0.12, 0.002), C.steel, { at: [0, 0.471, 0.022], metal: true, edge: true });
  for (const x of [-0.03, 0, 0.03]) add(chamfer(0.012, 0.003, 0.086, 0.001), C.black, { at: [x, 0.4755, 0.022] });
  add(chamfer(0.072, 0.0032, 0.013, 0.001), C.black, { at: [0, 0.4756, 0.022] });
  for (const x of [-0.046, 0.046]) for (const z of [-0.03, 0.074]) screw(x, 0.476, z, 'y', 0.0042);
  rod(V(0, 0.47, 0.022), V(0, 0.504, 0.028), 0.017, C.gun, { metal: true });
  rod(V(0, 0.49, 0.025), V(0, 0.668, 0.056), 0.0088, C.metal, { metal: true });
  rod(V(0, 0.646, 0.052), V(0, 0.668, 0.056), 0.0125, C.steel, { metal: true });
  add(ball(0.037), C.metal, { at: [0, 0.697, 0.061], metal: true, jitter: 0.18 });
  // The small chrome plate behind the gate.
  add(chamfer(0.06, 0.007, 0.036, 0.002), C.steel, { at: [0, tunnelY(0.15) + 0.003, 0.152], metal: true });
  add(chamfer(0.044, 0.003, 0.022, 0.001), C.dark, { at: [0, tunnelY(0.15) + 0.0066, 0.152] });

  // ---- The handbrake: out of its slot, a knurled grip and a chrome button at the tip.
  add(chamfer(0.06, 0.02, 0.17, 0.004), C.panel, { at: [0.056, 0.444, 0.42], edge: true });
  add(chamfer(0.02, 0.004, 0.13, 0.001), C.black, { at: [0.056, 0.4555, 0.42] });
  const brakeFrom = V(0.056, 0.455, 0.47);
  const brakeTo = V(0.056, 0.522, 0.225);
  rod(brakeFrom, brakeTo, 0.0095, C.steel, { metal: true });
  rod(brakeFrom, brakeFrom.clone().lerp(brakeTo, 0.2), 0.0145, C.gun, { metal: true, sides: 4 });
  rod(brakeFrom.clone().lerp(brakeTo, 0.34), brakeFrom.clone().lerp(brakeTo, 0.93), 0.0185, C.black, { sides: 8, edge: true });
  for (let i = 0; i < 7; i++) rod(brakeFrom.clone().lerp(brakeTo, 0.39 + i * 0.08), brakeFrom.clone().lerp(brakeTo, 0.41 + i * 0.08), 0.0207, C.dark, { sides: 8 });
  rod(brakeTo, brakeTo.clone().lerp(brakeFrom, -0.09), 0.0105, C.metal, { metal: true });

  // ---- His pedals, drilled: six holes, seven round a rivet, and sixteen in the long one.
  const lean = deg(10);
  const PEDALS = { clutch: { x: -0.55, y: 0.39 }, brake: { x: -0.415, y: 0.395 }, throttle: { x: -0.268, y: 0.39 } };
  const PEDAL_Z = -0.505;
  // Where a pad's face toward him is, at a height: the pad leans back 10 degrees and is 16 mm thick.
  const padFace = (name, y) => PEDAL_Z + 0.008 / Math.cos(lean) - (y - PEDALS[name].y) * Math.tan(lean);
  const pedal = (x, y, w, h, holes) => {
    const z = PEDAL_Z;
    const on = (dx, dy, out) => [x + dx, y + dy * Math.cos(lean) + out * Math.sin(lean), z - dy * Math.sin(lean) + out * Math.cos(lean)];
    add(chamfer(w, h, 0.016, 0.006), C.steel, { at: [x, y, z], rot: [-10, 0, 0], metal: true, edge: true });
    for (const [dx, dy] of holes) add(cyl(0.0092, 0.004, 10), C.black, { at: on(dx, dy, 0.0092), rot: [80, 0, 0] });
    rod(V(x, y + h * 0.4, z - 0.012), V(x, 0.66, -0.552), 0.008, C.gun, { metal: true, sides: 4 });
  };
  const grid = (cols, rows) => cols.flatMap((dx) => rows.map((dy) => [dx, dy]));
  pedal(PEDALS.clutch.x, PEDALS.clutch.y, 0.078, 0.095, grid([-0.019, 0.019], [-0.029, 0, 0.029]));
  pedal(PEDALS.brake.x, PEDALS.brake.y, 0.095, 0.088, [...grid([-0.029, 0.029], [-0.026, 0, 0.026]), [0, 0.027]]);
  add(cyl(0.0075, 0.004, 10), C.metal, { at: [-0.415, 0.395, -0.4955], rot: [80, 0, 0], metal: true });
  pedal(PEDALS.throttle.x, PEDALS.throttle.y, 0.056, 0.185, grid([-0.013, 0.013], [-0.0735, -0.0525, -0.0315, -0.0105, 0.0105, 0.0315, 0.0525, 0.0735]));
  add(chamfer(0.075, 0.016, 0.05, 0.003), C.gun, { at: [-0.268, 0.277, -0.48], metal: true, edge: true }); // its floor hinge
  // A bolted kick plate on each side of the footwells.
  for (const side of [-1, 1]) {
    add(chamfer(0.016, 0.31, 0.21), C.panel, { at: [side * 0.808, 0.46, -0.41], edge: true });
    for (const y of [0.335, 0.585]) for (const z of [-0.49, -0.33]) screw(side * 0.797, y, z, 'x', 0.011);
  }

  // ---- Doors: black cards with raised panels and ribs, a recessed handle, vents, a red frame.
  for (const side of [-1, 1]) {
    const x = (inward) => side * (0.827 - inward);
    add(chamfer(0.022, 0.6, 1.18, 0.006), C.shell, { at: [x(0), 0.58, 0.31], edge: true });
    add(across([[-0.2, 0.6], [-0.07, 0.855], [0.75, 0.855], [0.87, 0.6]], () => 0.008), C.panel, { at: [x(0.017), 0, 0], edge: true });
    add(across([[-0.12, 0.615], [-0.03, 0.8], [0.3, 0.615]], () => 0.003), C.shell, { at: [x(0.027), 0, 0], edge: true });
    for (const y of [0.345, 0.415, 0.485]) add(chamfer(0.024, 0.032, 0.76, 0.009), C.panel, { at: [x(0.015), y, 0.47], edge: true });
    // The hexagonal pocket and the low slotted vent, toward the front.
    add(new THREE.TorusGeometry(0.058, 0.008, 4, 6), C.panel, { at: [x(0.015), 0.505, -0.045], rot: [0, 90, 0], edge: true });
    add(chamfer(0.008, 0.045, 0.17, 0.003), C.black, { at: [x(0.013), 0.37, -0.1] });
    for (const dy of [-0.01, 0.008]) add(chamfer(0.008, 0.006, 0.155, 0.002), C.steel, { at: [x(0.019), 0.37 + dy, -0.1], metal: true });
    // The handle: a metal surround round a dark recess, with its lever.
    add(chamfer(0.006, 0.05, 0.13, 0.002), C.black, { at: [x(0.0285), 0.665, 0.52] });
    for (const dy of [-0.03, 0.03]) add(chamfer(0.012, 0.011, 0.15, 0.003), C.steel, { at: [x(0.03), 0.665 + dy, 0.52], metal: true });
    for (const dz of [-0.07, 0.07]) add(chamfer(0.012, 0.06, 0.011, 0.003), C.steel, { at: [x(0.03), 0.665, 0.52 + dz], metal: true });
    add(chamfer(0.014, 0.02, 0.06, 0.004), C.metal, { at: [x(0.036), 0.66, 0.545], metal: true });
    for (const y of [0.31, 0.862]) for (const z of [-0.25, 0.31, 0.87]) screw(x(0.013), y, z, 'x', 0.0085);
    trim(0.05, 0.036, 1.24, side * 0.815, 0.902, 0.31);
    trim(0.034, 0.62, 0.036, side * 0.815, 0.59, -0.292);
    trim(0.034, 0.62, 0.036, side * 0.815, 0.59, 0.915);
    trim(0.05, 0.034, 1.24, side * 0.815, 0.288, 0.31);
  }
  // His door has the strap pull, a hanging loop; hers a long pull bar.
  const loop = new THREE.CatmullRomCurve3([
    V(-0.801, 0.778, 0.192), V(-0.787, 0.72, 0.196), V(-0.779, 0.672, 0.222), V(-0.776, 0.653, 0.285),
    V(-0.779, 0.675, 0.348), V(-0.787, 0.728, 0.376), V(-0.801, 0.792, 0.38),
  ]).getPoints(14);
  for (let i = 0; i + 1 < loop.length; i++) {
    const d = loop[i + 1].clone().sub(loop[i]);
    const quat = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.clone().normalize());
    add(chamfer(0.007, d.length() + 0.004, 0.042, 0.002), C.light, { at: loop[i].clone().addScaledVector(d, 0.5).toArray(), quat });
  }
  for (const [y, z] of [[0.778, 0.192], [0.792, 0.38]]) screw(-0.794, y, z, 'x', 0.017);
  rod(V(0.775, 0.7, 0.2), V(0.775, 0.7, 0.42), 0.012, C.gun, { metal: true, sides: 6 });
  for (const z of [0.2, 0.42]) add(chamfer(0.036, 0.032, 0.03, 0.006), C.black, { at: [0.788, 0.7, z], edge: true });

  // Window cranks, one on each door. Hers turns with the window and can be clicked.
  const crankAt = [0.784, 0.752, 0.055];
  const crankArm = (into, x, y, z, side) => {
    into.add(cyl(0.022, 0.03, 12), C.metal, { at: [x + side * 0.007, y, z], rot: [0, 0, 90], metal: true });
    into.add(chamfer(0.012, 0.022, 0.092, 0.004), C.metal, { at: [x - side * 0.012, y, z + 0.04], metal: true, edge: true });
    into.add(cyl(0.009, 0.014, 8), C.steel, { at: [x - side * 0.02, y, z], rot: [0, 0, 90], metal: true });
    into.add(cyl(0.0125, 0.034, 10), C.black, { at: [x - side * 0.033, y, z + 0.078], rot: [0, 0, 90] });
  };
  crankArm(cabin, -crankAt[0], crankAt[1], crankAt[2], -1);
  const crankMats = { arm: mats.metal.clone(), knob: mats.paint.clone() };
  const crank = new THREE.Group();
  crank.userData.live = true;
  crank.position.set(...crankAt);
  body.add(crank);
  const handle = kit(rand);
  crankArm(handle, 0, 0, 0, 1);
  handle.build(crank, { metal: crankMats.arm, paint: crankMats.knob, line: mats.line });
  const crankHit = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), new THREE.MeshBasicMaterial());
  crankHit.position.set(-0.02, 0, 0.04);
  crankHit.layers.set(HIT_LAYER);
  crankHit.userData.part = 'crank';
  crank.add(crankHit);

  // ---- The camera switch: the fourth toggle on the console, its lever with its own metal so that it can light up when she
  // points at it, and a roomy hit volume around it.
  const switchMats = { metal: mats.metal.clone() };
  const switchLever = new THREE.Group();
  switchLever.userData.live = true;
  body.add(switchLever);
  leverKit.build(switchLever, { metal: switchMats.metal, line: mats.line });
  // A roomy hit volume: 4 cm round the lever's tip, which is the toggles' pitch less a centimetre.
  const switchHit = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), new THREE.MeshBasicMaterial());
  switchHit.position.copy(onPanel(TOGGLES[SWITCH][0], TOGGLES[SWITCH][1] + 0.006, 0.036));
  switchHit.layers.set(HIT_LAYER);
  switchHit.userData.part = 'switch';
  switchLever.add(switchHit);

  // ---- The back wall: riveted, a window on the engine, two vent slots, the shelf.
  const W = 0.94;
  add(chamfer(1.64, 0.36, 0.03), C.shell, { at: [0, 0.445, W], edge: true });
  add(chamfer(1.64, 0.12, 0.03), C.shell, { at: [0, 0.865, W], edge: true });
  for (const s of [-1, 1]) add(chamfer(0.6, 0.18, 0.03), C.shell, { at: [s * 0.52, 0.715, W], edge: true });
  screwsAt([-0.77, -0.5, 0.5, 0.77], [0.31, 0.45, 0.6, 0.805], W - 0.018);
  add(chamfer(0.56, 0.03, 0.012, 0.003), C.panel, { at: [0, 0.838, W - 0.019], edge: true });
  add(chamfer(0.56, 0.03, 0.012, 0.003), C.panel, { at: [0, 0.592, W - 0.019], edge: true });
  for (const s of [-1, 1]) add(chamfer(0.046, 0.216, 0.012, 0.003), C.panel, { at: [s * 0.255, 0.715, W - 0.019], edge: true });
  screwsAt([-0.255, -0.085, 0.085, 0.255], [0.592, 0.838], W - 0.027);
  screwsAt([-0.255, 0.255], [0.715], W - 0.027);
  for (const dy of [-0.098, 0.098]) add(chamfer(0.45, 0.016, 0.014, 0.004), C.steel, { at: [0, 0.715 + dy, W - 0.017], metal: true });
  for (const dx of [-0.222, 0.222]) add(chamfer(0.016, 0.2, 0.014, 0.004), C.steel, { at: [dx, 0.715, W - 0.017], metal: true });
  // The engine behind it: pipes, hoses, a stack, a block, red wires and blue fittings.
  add(chamfer(0.46, 0.22, 0.01), C.black, { at: [0, 0.715, W + 0.11] });
  for (const [y, r] of [[0.652, 0.016], [0.708, 0.021], [0.762, 0.014]]) {
    rod(V(-0.22, y, W + 0.055), V(-0.02, y + 0.012, W + 0.062), r, C.gun, { metal: true });
    rod(V(-0.02, y + 0.012, W + 0.062), V(0.22, y - 0.004, W + 0.07), r * 0.7, C.dark);
    for (const x of [-0.16, -0.07]) add(cyl(r * 1.45, 0.014, 10), C.steel, { at: [x, y + 0.005, W + 0.058], rot: [0, 0, 90], metal: true });
  }
  for (let i = 0; i < 6; i++) add(cyl(i % 2 ? 0.019 : 0.028, 0.022, 10), i % 2 ? C.gun : C.steel, { at: [0.045, 0.678 + i * 0.023, W + 0.028], metal: true });
  add(chamfer(0.16, 0.034, 0.05), C.steel, { at: [0.05, 0.642, W + 0.032], metal: true, edge: true });
  screwsAt([-0.015, 0.115], [0.642], W + 0.005, 0.007);
  const wire = (pts, color, r = 0.0052) => add(tube(pts.map(([x, y, z]) => V(x, y, W + z)), r), color);
  wire([[-0.19, 0.79, 0.04], [-0.09, 0.7, -0.002], [0.012, 0.742, 0.016]], C.red);
  wire([[0.2, 0.775, 0.05], [0.12, 0.692, 0.002], [0.07, 0.668, 0.018]], C.red);
  wire([[-0.15, 0.625, 0.04], [-0.07, 0.682, 0.006], [0.0, 0.66, 0.025]], C.red);
  wire([[0.21, 0.63, 0.05], [0.14, 0.73, 0.02], [0.17, 0.805, 0.045]], C.black, 0.009);
  wire([[-0.21, 0.67, 0.045], [-0.14, 0.64, 0.015], [-0.05, 0.62, 0.035]], C.black, 0.009);
  wire([[0.09, 0.81, 0.04], [0.14, 0.75, 0.03], [0.1, 0.69, 0.05]], C.gun, 0.007);
  for (const [x, y] of [[0.13, 0.765], [0.13, 0.735], [-0.115, 0.628]]) add(cyl(0.0105, 0.03, 8), C.blue, { at: [x, y, W + 0.04], rot: [90, 0, 0] });
  for (const s of [-1, 1]) {
    add(chamfer(0.25, 0.046, 0.012, 0.004), C.black, { at: [s * 0.5, 0.868, W - 0.012] });
    for (const dy of [-0.01, 0.01]) add(chamfer(0.23, 0.006, 0.012, 0.002), C.steel, { at: [s * 0.5, 0.868 + dy, W - 0.016], metal: true });
    screwsAt([s * 0.35, s * 0.65], [0.868], W - 0.018, 0.007);
  }
  add(chamfer(1.6, 0.022, 0.64), C.dark, { at: [0, 0.915, 1.27], edge: true });
  add(chamfer(1.62, 0.036, 0.05), C.panel, { at: [0, 0.922, W + 0.004], edge: true });

  // ---- Seats: faceted buckets with a rolled rim round the back and red stitching.
  // A run of stitches along a line of points.
  const stitches = (pts) => {
    for (let i = 0; i + 1 < pts.length; i++) {
      const d = pts[i + 1].clone().sub(pts[i]);
      const n = Math.max(1, Math.round(d.length() / 0.017));
      const quat = new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), d.clone().normalize());
      for (let k = 0; k < n; k++) add(new THREE.BoxGeometry(0.0036, 0.0036, 0.01), C.seam, { at: pts[i].clone().addScaledVector(d, (k + 0.5) / n).toArray(), quat, jitter: 0 });
    }
  };
  const seats = {};
  cabin.use('cloth');
  for (const x0 of [-0.38, 0.38]) {
    const P = (x, y, z) => V(x0 + x, y, z);
    const section = (z, lift, flare) => [
      P(-0.24 - flare, 0.29, z), P(-0.262 - flare, 0.4 + lift, z), P(-0.215, 0.468 + lift, z), P(-0.158, 0.413, z),
      P(0.158, 0.413, z), P(0.215, 0.468 + lift, z), P(0.262 + flare, 0.4 + lift, z), P(0.24 + flare, 0.29, z),
    ];
    add(loft([section(0.12, -0.062, 0), section(0.18, -0.012, 0), section(0.43, 0, 0.004), section(0.69, 0.012, 0.012)]), C.shell, { edge: true });
    add(chamfer(0.25, 0.012, 0.44, 0.004), C.panel, { at: [x0, 0.414, 0.4], edge: true });
    add(chamfer(0.46, 0.045, 0.46), C.black, { at: [x0, 0.292, 0.4] });
    for (const s of [-1, 1]) {
      stitches([P(s * 0.138, 0.4225, 0.2), P(s * 0.138, 0.4225, 0.6)]);
      stitches([P(s * 0.234, 0.4575, 0.13), P(s * 0.234, 0.4575, 0.18), P(s * 0.234, 0.4685, 0.43), P(s * 0.234, 0.48, 0.67)]);
    }
    stitches([P(-0.138, 0.4225, 0.2), P(0.138, 0.4225, 0.2)]);

    // The back.
    const B = (x, h, d) => seatBack(x0, x, h, d);
    const rows = [ // h, half width, how far the bolsters stand forward, half width of the middle
      [-0.03, 0.245, 0.085, 0.15], [0.12, 0.25, 0.102, 0.15], [0.3, 0.226, 0.064, 0.142],
      [0.45, 0.268, 0.09, 0.14], [0.55, 0.258, 0.066, 0.128], [0.625, 0.188, 0.032, 0.11], [0.668, 0.128, 0.012, 0.085],
    ];
    add(loft(rows.map(([h, w, f, m]) => [
      B(-w * 0.8, h, 0.075), B(-w, h, 0.02), B(-w + 0.022, h, -f), B(-m - 0.016, h, -f * 0.86), B(-m + 0.012, h, -0.02),
      B(m - 0.012, h, -0.02), B(m + 0.016, h, -f * 0.86), B(w - 0.022, h, -f), B(w, h, 0.02), B(w * 0.8, h, 0.075),
    ])), C.shell, { edge: true });
    // The rolled rim: up one side, over the top and down the other.
    const flank = (s) => rows.slice(1).map(([h, w, f]) => B(s * (w - 0.016), h, -f + 0.002));
    add(tube([...flank(-1), B(0, 0.688, -0.002), ...flank(1).reverse()], 0.0165, 5, 48), C.panel, { edge: true });
    for (const s of [-1, 1]) {
      stitches(rows.slice(1, 6).map(([h, , , m]) => B(s * (m - 0.026), h, -0.0235)));
      stitches(rows.slice(1).map(([h, w, f]) => B(s * (w - 0.046), h, -f - 0.001)));
      // The slots the shoulder straps pass through, and the straps coming out behind.
      add(chamfer(0.064, 0.038, 0.008, 0.003), C.steel, { at: B(s * 0.066, 0.535, -0.02).toArray(), quat: SEAT_LEAN, metal: true });
      add(chamfer(0.052, 0.024, 0.008, 0.002), C.black, { at: B(s * 0.066, 0.535, -0.025).toArray(), quat: SEAT_LEAN });
      add(chamfer(0.046, 0.5, 0.006, 0.001), C.strap, { at: B(s * 0.066, 0.29, 0.082).toArray(), quat: SEAT_LEAN });
    }
    stitches([B(-0.085, 0.598, -0.0235), B(0.085, 0.598, -0.0235)]);
    stitches([B(-0.11, 0.14, -0.0235), B(0.11, 0.14, -0.0235)]);
    seats[x0 < 0 ? 'driver' : 'passenger'] = true;
  }
  cabin.use('paint');

  // ---- Steering wheel: a thick rim on three solid spokes, on a column with two stalks.
  const colBase = V(-0.38, 0.64, -0.36);
  const wheelC = V(-0.38, 0.86, 0.12);
  const column = (t) => colBase.clone().lerp(wheelC, t);
  rod(colBase, column(0.96), 0.027, C.dark, { edge: true });
  rod(colBase, column(0.55), 0.042, C.panel, { sides: 8, edge: true });
  for (let i = 0; i < 4; i++) rod(column(0.7 + i * 0.055), column(0.725 + i * 0.055), 0.037, C.gun, { sides: 12, metal: true });
  for (const s of [-1, 1]) {
    const from = column(0.58);
    const to = from.clone().add(V(s * 0.122, -0.012, 0.012));
    rod(from, to, 0.0085, C.black, { sides: 8 });
    rod(from.clone().lerp(to, 0.68), to, 0.0128, C.dark, { sides: 8, edge: true });
    add(ball(0.0075), C.steel, { at: to.toArray(), metal: true });
  }
  const wheel = new THREE.Group();
  wheel.position.copy(wheelC);
  wheel.lookAt(wheelC.clone().add(wheelC.clone().sub(colBase)));
  body.add(wheel);
  const steer = new THREE.Group(); // turns for steering
  steer.userData.live = true;
  wheel.add(steer);
  const WHEEL_R = 0.19;
  const ring = kit(rand);
  ring.add(new THREE.TorusGeometry(WHEEL_R, 0.0158, 8, 36), C.black);
  ring.add(new THREE.TorusGeometry(WHEEL_R, 0.0035, 4, 36), C.light, { at: [0, 0, 0.0153] });
  // Three flat solid spokes at nine, three and six o'clock, each ending in a squared block at the rim.
  for (const a of [0, 180, 270]) {
    const dir = V(Math.cos(deg(a)), Math.sin(deg(a)), 0);
    const place = (r, z) => dir.clone().multiplyScalar(r).setZ(z).toArray();
    ring.add(chamfer(WHEEL_R - 0.05, 0.046, 0.011, 0.003), C.black, { at: place(WHEEL_R / 2 + 0.018, -0.004), rot: [0, 0, a], edge: true });
    ring.add(chamfer(0.058, 0.064, 0.026, 0.004), C.dark, { at: place(WHEEL_R - 0.034, -0.002), rot: [0, 0, a], edge: true });
  }
  // The hub: a round disc with six bolts round it and a cap in the middle.
  ring.add(cyl(0.058, 0.022, 16), C.black, { at: [0, 0, -0.004], rot: [90, 0, 0], edge: true });
  ring.add(cyl(0.031, 0.016, 12), C.dark, { at: [0, 0, 0.012], rot: [90, 0, 0], edge: true });
  for (let i = 0; i < 6; i++) ring.add(cyl(0.0052, 0.008, 8), C.gun, { at: [Math.cos(deg(i * 60 + 30)) * 0.046, Math.sin(deg(i * 60 + 30)) * 0.046, 0.009], rot: [90, 0, 0], metal: true });
  ring.build(steer, mats);

  // ---- Visors hinged along the top of the windscreen; the passenger's has the makeup mirror.
  const visors = {};
  const visorMats = {};
  let visorSlab; // hers, for the words under it
  const VISOR = { w: 0.29, d: 0.135 }; // the slab; the cloth's map covers each of its big faces once
  for (const x of [-0.38, 0.38]) {
    const hinge = new THREE.Group();
    hinge.position.set(x, car.ROOF_Y + 0.008, -car.RF - 0.02);
    body.add(hinge);
    const mat = std('#1f1d1c', 0.95, 0, { emissive: '#000000' }).clone();
    mat.map = maps.cloth;
    mat.color.multiplyScalar(1 / PLAIN);
    const slab = mesh(chamfer(VISOR.w, 0.011, VISOR.d, 0.004), mat, 0, -0.0055, 0.076, hinge);
    if (x > 0) visorSlab = slab;
    mesh(cyl(0.005, 0.34, 6), std('#131417', 0.7), 0, 0, 0, hinge).rotation.z = Math.PI / 2;
    hinge.userData.live = true;
    visors[x < 0 ? 'driver' : 'passenger'] = hinge;
    visorMats[x < 0 ? 'driver' : 'passenger'] = mat;
  }
  const makeup = new Mirror(0.15, 0.095, 384, 256);
  // On the visor's top side: hidden against the headliner when up, facing her when down.
  makeup.mesh.rotation.x = -Math.PI / 2;
  makeup.mesh.position.set(0, 0.0015, 0.076);
  visors.passenger.add(makeup.mesh);
  mesh(new THREE.BoxGeometry(0.165, 0.002, 0.11), std('#cfcfcf', 0.4), 0, -0.0002, 0.076, visors.passenger);
  // On a phone or a tablet, how to use the car, stitched into the underside of her visor: the face she sees while it is up. (At a desk the visor is plain: the
  // words about the pointer are on the glove box, below.) A plane just under the cloth, turned to face down with the top of the letters toward the free edge, so from her seat they read upright and not
  // mirrored. They sit toward the hinge, which from her seat is the lower part of the shut visor: there the whole line is on screen in the view the drive opens
  // with (in the middle of the visor the top edge of the window cuts it). The thread is the visor's own weave (the same map at the same size), so it takes the
  // cloth's grain and light; the letters' coverage is the alpha, cut across by slanted satin stitches. She sees that face at a slant, so the letters are drawn
  // `tall` times their natural height and look right from the seat.
  let visorLabel = null;
  if (COARSE) {
    const LABEL = { text: 'Drag to look around, tap the rings', w: 0.222, h: 0.032, tall: 1.7, px: 2048, color: '#b8b19f', glow: '#a09a8c' };
    const thread = canvasTexture(LABEL.px, Math.round(LABEL.px * LABEL.h / LABEL.w), (g, w, h) => {
      g.fillStyle = '#000';
      g.fillRect(0, 0, w, h);
      g.textAlign = 'center';
      g.textBaseline = 'alphabetic';
      g.font = '600 100px Arial, Helvetica, sans-serif';
      const size = 100 * (w * 0.95) / g.measureText(LABEL.text).width;
      g.font = `600 ${size}px Arial, Helvetica, sans-serif`;
      g.save();
      g.translate(w / 2, h / 2);
      g.scale(1, LABEL.tall);
      g.fillStyle = '#fff';
      g.fillText(LABEL.text, 0, size * 0.27); // between the middle of the capitals and of the small letters, leaving room for the descenders
      g.restore();
      // The stitches: thin, part-clear slants across the letters (on the black ground they change nothing).
      g.strokeStyle = 'rgba(0,0,0,0.22)';
      g.lineWidth = size * 0.045;
      for (let x = -h; x < w; x += size * 0.13) {
        g.beginPath();
        g.moveTo(x, h);
        g.lineTo(x + h, 0);
        g.stroke();
      }
    }, { aniso: 16 });
    thread.colorSpace = THREE.NoColorSpace; // read as plain numbers (alpha), not as a colour
    thread.wrapS = thread.wrapT = THREE.ClampToEdgeWrapping;
    // The cloth's map over the same stretch of visor, its light and dark patches softened, so that no word comes out paler than the next.
    const weave = canvasTexture(LABEL.px, Math.round(LABEL.px * LABEL.h / LABEL.w), (g, w, h) => {
      const cloth = maps.cloth.image;
      g.drawImage(cloth, 0, 0, cloth.width * LABEL.w / VISOR.w, cloth.height * LABEL.h / VISOR.d, 0, 0, w, h); // as large as on the slab
      g.fillStyle = 'rgba(137,137,137,0.6)'; // the map's plain spot (PLAIN)
      g.fillRect(0, 0, w, h);
    }, { aniso: 16 });
    const dyed = (hex) => new THREE.Color(hex).multiplyScalar(1 / PLAIN); // the weave's plain spot keeps the thread's own colour
    const labelMat = new THREE.MeshStandardMaterial({
      color: dyed(LABEL.color), map: weave, emissive: dyed(LABEL.glow), emissiveMap: weave, roughness: 0.96, metalness: 0,
      alphaMap: thread, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    visorLabel = mesh(new THREE.PlaneGeometry(LABEL.w, LABEL.h), labelMat, 0, -0.0113, 0.042, visors.passenger);
    visorLabel.rotation.x = Math.PI / 2;
    visorLabel.userData.text = LABEL.text;
    visorLabel.castShadow = false;
    labelMat.userData.hoverGlow = dyed('#dcd4c0'); // pointed at: more light of its own, warm, so the words keep their step from the lit cloth (src/look.js)
    visorMats.label = labelMat;
  }
  const visorHit = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.05, 0.17), new THREE.MeshBasicMaterial());
  visorHit.position.set(0, -0.008, 0.076);
  visorHit.layers.set(HIT_LAYER);
  visorHit.userData.part = 'visor';
  visors.passenger.add(visorHit);

  // ---- Rear-view mirror on a stem at the top middle of the windscreen.
  const rv = new THREE.Group();
  rv.position.set(0, 1.215, 0.09);
  rv.rotation.set(deg(6), deg(19), 0); // from her seat it looks straight back, through the rear window
  body.add(rv);
  rod(V(0, car.ROOF_Y - 0.035, 0.08), V(0, 1.245, 0.085), 0.0075, C.black, { sides: 6 });
  add(chamfer(0.045, 0.018, 0.04, 0.004), C.black, { at: [0, car.ROOF_Y - 0.036, 0.08], edge: true });
  mesh(chamfer(0.268, 0.084, 0.03, 0.012), std('#131417', 0.5), 0, 0, -0.012, rv);
  mesh(chamfer(0.256, 0.072, 0.004, 0.001), std('#c3c7cf', 0.25, 0.9, { envMap: env }), 0, 0, 0.002, rv);
  const rear = new Mirror(0.245, 0.062, 512, 150);
  rear.mesh.position.z = 0.0048;
  rv.add(rear.mesh);

  // ---- The dash face on her side, as in 6-top-down.jpg and 8-straight-ahead.jpg: a row of five toggles under the gauges and the
  // glove box (a long lid in a raised frame, hinged at its foot, centred on her seat). Built late: the shades are drawn in turn, so
  // that everything built before it comes out as it did, and what is built after it (the pod's lamp housing and button, below)
  // takes different draws when a part here is added or taken away, as it did when the round vent went.
  // The face leans back from the driver: 0.014 m over 0.2 m. These put a part on it: `x` across, `y` up the face, `w` out of it.
  const FA = Math.atan(0.07);
  const faceUp = V(0, Math.cos(FA), -Math.sin(FA));
  const faceOut = V(0, Math.sin(FA), Math.cos(FA));
  const FQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(-FA, 0, 0));
  const ALONG = new THREE.Quaternion().setFromEuler(new THREE.Euler(deg(90), 0, 0)); // a cylinder's axis out of the face
  const onFace = (x, y, w = 0) => V(x, 0.65, -0.244).addScaledVector(faceUp, (y - 0.65) / Math.cos(FA)).addScaledVector(faceOut, w);
  const spin = (a) => new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, deg(a)));
  const faceQ = (round, turn) => FQ.clone().multiply(round ? ALONG : spin(turn || 0));
  const onDash = (into, geo, color, x, y, w, { round = false, turn = 0, ...opts } = {}) => into.add(geo, color, { ...opts, at: onFace(x, y, w).toArray(), quat: faceQ(round, turn) });

  // Five toggles on a dark plate under the gauges, the last a knob with a red pointer.
  const PX = -0.005;
  const PY = 0.7;
  onDash(cabin, chamfer(0.276, 0.074, 0.008, 0.002), C.black, PX, PY, 0.004, { edge: true });
  for (const x of [PX - 0.1, PX - 0.05, PX, PX + 0.05]) {
    onDash(cabin, cyl(0.0105, 0.007, 10), C.steel, x, PY, 0.011, { round: true, metal: true });
    onDash(cabin, cyl(0.0075, 0.006, 8), C.metal, x, PY, 0.017, { round: true, metal: true });
    cabin.rod(onFace(x, PY, 0.013), onFace(x, PY + 0.008, 0.041), 0.0045, C.metal, { metal: true, sides: 8 });
    cabin.add(ball(0.0063), C.metal, { at: onFace(x, PY + 0.008, 0.041).toArray(), metal: true });
  }
  const knobKit = kit(rand); // the knob is a piece of its own, which turns
  onDash(knobKit, cyl(0.0185, 0.012, 18), C.black, PX + 0.1, PY, 0.01, { round: true, edge: true });
  cabin.add(new THREE.TorusGeometry(0.0205, 0.0025, 5, 18), C.steel, { at: onFace(PX + 0.1, PY, 0.008).toArray(), quat: FQ, metal: true });
  onDash(knobKit, chamfer(0.0042, 0.015, 0.003, 0.001), C.red, PX + 0.1 + 0.0035, PY + 0.0065, 0.0165, { turn: -28 });
  // The knob chooses the scene: its pointer stands at the scene's mark on the label over it. It turns about its own
  // axis, so it hangs on a pivot at its middle and keeps its own paint, to light up when it is pointed at.
  const knobMats = { paint: mats.paint.clone() };
  const knobAt = onFace(PX + 0.1, PY, 0);
  const pivot = new THREE.Group();
  pivot.userData.live = true;
  pivot.position.copy(knobAt);
  body.add(pivot);
  const turned = new THREE.Group();
  turned.position.copy(knobAt).negate();
  pivot.add(turned);
  knobKit.build(turned, { paint: knobMats.paint, line: mats.line });
  const sceneHit = new THREE.Mesh(new THREE.SphereGeometry(0.036, 8, 6), new THREE.MeshBasicMaterial());
  sceneHit.position.copy(onFace(PX + 0.1, PY, 0.022));
  sceneHit.layers.set(HIT_LAYER);
  sceneHit.userData.part = 'scene';
  body.add(sceneHit);
  const sceneLabel = decal(new THREE.PlaneGeometry(0.084, 0.021), 2, 2, 0).applyQuaternion(FQ).translate(...onFace(PX + 0.096, PY + 0.054, 0.0025).toArray());
  dials.push(sceneLabel);
  sceneLabel.computeBoundingBox();
  const KNOB_AT = [24.6, 39.1, 358.3, 370.5]; // degrees round from the pointer as built to each scene's mark on the label, in the order of src/themes.js
  let knobTo = 0, knobNow = 0;
  const knob = {
    angle: () => knobNow,
    // It only ever turns onward, as a selector does.
    set(i, at) {
      knobTo = KNOB_AT[i];
      if (at) knobNow = knobTo;
      else while (knobTo < knobNow) knobTo += 360;
      pivot.quaternion.setFromAxisAngle(faceOut, deg(knobNow));
    },
    update(dt) {
      if (knobNow === knobTo) return;
      const d = knobTo - knobNow;
      knobNow += Math.sign(d) * Math.min(Math.abs(d), dt * 260);
      pivot.quaternion.setFromAxisAngle(faceOut, deg(knobNow));
    },
  };
  for (const x of [PX - 0.1315, PX + 0.1315]) onDash(cabin, cyl(0.003, 0.005, 8), C.steel, x, PY, 0.009, { round: true, metal: true });

  // The glove box: a raised frame round a black pocket, and the lid, a piece of its own (live) hinged at the pocket's floor.
  const BX = 0.38; // centred on her seat (people.js: x0)
  const BY = 0.7425;
  const LID_W = 0.42;
  const LID_H = 0.085;
  const BAR = 0.024;
  const DEEP = 0.026; // how far the frame stands out of the face; the lid's front is flush with it
  const sill = BY - LID_H / 2;
  const lintel = BY + LID_H / 2;
  for (const y of [lintel + BAR / 2, sill - BAR / 2]) onDash(cabin, chamfer(LID_W + 2 * BAR, BAR, DEEP, 0.004), C.panel, BX, y, DEEP / 2, { edge: true });
  for (const s of [-1, 1]) onDash(cabin, chamfer(BAR, LID_H, DEEP, 0.004), C.panel, BX + s * (LID_W / 2 + BAR / 2), BY, DEEP / 2, { edge: true });
  onDash(cabin, chamfer(LID_W, LID_H, 0.004, 0.001), C.black, BX, BY, 0.002);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    onDash(cabin, cyl(0.0045, 0.004, 8), C.steel, BX + sx * (LID_W / 2 + BAR / 2), BY + sy * (LID_H / 2 + BAR / 2), DEEP + 0.001, { round: true, metal: true });
  }

  const gloveMats = { paint: mats.paint.clone(), metal: mats.metal.clone() };
  const hingeAt = onFace(BX, sill + 0.002, DEEP - 0.007);
  const glove = new THREE.Group(); // its origin is the hinge line: x across, at the lid's foot
  glove.position.copy(hingeAt);
  glove.userData.live = true;
  body.add(glove);
  const lidKit = kit(rand);
  const lidH = LID_H - 0.004;
  const lidAt = (x, y, w) => onFace(x, y, DEEP - 0.007 + w).toArray();
  lidKit.add(chamfer(LID_W - 0.006, lidH, 0.014, 0.004), C.panel, { at: lidAt(BX, sill + 0.002 + lidH / 2, 0), quat: FQ, edge: true });
  lidKit.add(chamfer(0.05, 0.011, 0.01, 0.003), C.metal, { at: lidAt(BX, lintel - 0.016, 0.01), quat: FQ, metal: true, edge: true }); // the latch
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    lidKit.add(cyl(0.0042, 0.004, 8), C.steel, { at: lidAt(BX + sx * (LID_W / 2 - 0.016), BY + sy * (LID_H / 2 - 0.014), 0.008), quat: FQ.clone().multiply(ALONG), metal: true });
  }
  const lidMesh = new THREE.Group();
  lidMesh.position.copy(hingeAt).negate(); // the pieces are drawn where they sit shut: this puts the hinge at the group's origin
  glove.add(lidMesh);
  lidKit.build(lidMesh, { paint: gloveMats.paint, metal: gloveMats.metal, line: mats.line });
  // For a visitor who does not know how to give the pointer back (the game captures it): printed on the face of the lid under its handle, with Esc drawn as a
  // key. It swings with the lid. A phone has no cursor and no Esc, and its ring is here.
  let esc = null;
  if (!COARSE) {
    const E = { w: 0.33, h: 0.044, px: 2048, y: BY - 0.009, tall: 1.12 };
    const art = canvasTexture(E.px, Math.round((E.px * E.h) / E.w), (g, w, h) => {
      const font = (s, weight = 600) => `${weight} ${s}px Arial, Helvetica, sans-serif`;
      const [before, after] = ['Press', 'to free your cursor'];
      // Measured at 100 px: the line is the two runs of words, the key, and a generous space each side of it.
      const wide = (t, s) => { g.font = font(s); return g.measureText(t).width; };
      const parts = [wide(before, 100), 50, wide('Esc', 80) + 90, 50, wide(after, 100)];
      const S = (100 * w * 0.97) / parts.reduce((a, b) => a + b, 0);
      const [wb, gap, kw] = parts.map((v) => (v * S) / 100);
      g.translate(w / 2, h / 2);
      g.scale(1, E.tall);
      const left = (-w * 0.97) / 2;
      const base = 0.36 * S; // the capitals stand centred
      g.textBaseline = 'alphabetic';
      g.fillStyle = '#eee8da';
      g.font = font(S);
      g.textAlign = 'left';
      g.fillText(before, left, base);
      g.fillText(after, left + wb + gap + kw + gap, base);
      // The key: a dark foot that gives it thickness, its border, a lighter top face, and Esc.
      const kx = left + wb + gap, kh = 1.34 * S, ky = -kh / 2 - 0.06 * S;
      const cap = (x, y, cw, ch, r, colour) => { g.fillStyle = colour; g.beginPath(); g.roundRect(x, y, cw, ch, r); g.fill(); };
      cap(kx, ky + 0.14 * S, kw, kh, 0.24 * S, '#777164');
      cap(kx, ky, kw, kh, 0.24 * S, '#a39c8c');
      cap(kx + 0.09 * S, ky + 0.05 * S, kw - 0.18 * S, kh - 0.17 * S, 0.17 * S, '#d3cdbd');
      g.fillStyle = '#101113';
      g.font = font(0.8 * S, 700);
      g.textAlign = 'center';
      g.fillText('Esc', kx + kw / 2, ky + kh / 2 + 0.24 * S);
      // The lid's grain shows through the print: small flecks taken out of it.
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalCompositeOperation = 'destination-out';
      const fleck = rng(907);
      for (let i = 0; i < 2600; i++) {
        g.fillStyle = `rgba(0,0,0,${0.2 + fleck() * 0.45})`;
        g.fillRect(fleck() * w, fleck() * h, 2 + fleck() * 4, 2 + fleck() * 3);
      }
    }, { aniso: 16 });
    art.wrapS = art.wrapT = THREE.ClampToEdgeWrapping;
    // A light paint, lighter than white would be: the lid sits in the shade under the dash, and it takes only the light that falls there.
    // Pointed at, the lid brightens, and the print with it by more, so it stays as far ahead.
    const mat = new THREE.MeshStandardMaterial({ map: art, emissiveMap: art, color: new THREE.Color(2.4, 2.4, 2.4), roughness: 0.92, metalness: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const label = mesh(new THREE.PlaneGeometry(E.w, E.h), mat, 0, 0, 0, glove);
    label.position.copy(onFace(BX, E.y, DEEP + 0.0008)).sub(hingeAt);
    label.quaternion.copy(FQ);
    label.castShadow = false;
    mat.userData.hoverGlow = new THREE.Color('#bab29e');
    // The painted look would smear the words into the lid: there the print leaves a mark in the picture's alpha, and the
    // strokes pass over what is marked (src/post.js).
    if (STYLE === 'paint') {
      Object.assign(mat, { blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor });
    }
    gloveMats.label = mat;
    // For the tests: the lid's face, its front and the foot of its handle, in the face's own terms (x across, y up the face, z out of it).
    const at = (y) => (y - 0.65) / Math.cos(FA);
    esc = {
      text: 'Press Esc to free your cursor', label,
      lid: { min: [BX - (LID_W - 0.006) / 2, at(sill + 0.002)], max: [BX + (LID_W - 0.006) / 2, at(sill + 0.002 + lidH)], front: DEEP },
      handle: at(lintel - 0.016) - 0.0055,
      face: (p) => { const q = p.clone().sub(onFace(0, 0.65)); return [p.x, q.dot(faceUp), q.dot(faceOut)]; }, // of a point of the shut car's body
    };
  }
  // The hit volume stays where it is and reaches from the face out past the open lid's tip (a lid that carried it away would
  // leave the dot above a thin slab, so that a second click at the same spot missed).
  const gloveHit = new THREE.Mesh(new THREE.BoxGeometry(LID_W + 0.04, lidH + 0.03, 0.115), new THREE.MeshBasicMaterial());
  gloveHit.quaternion.copy(FQ);
  gloveHit.position.copy(onFace(BX, BY, 0.0575));
  gloveHit.layers.set(HIT_LAYER);
  gloveHit.userData.part = 'glovebox';
  body.add(gloveHit);

  // The CV: a paper folder lying on the dash slope on her side, right of the two vents. A click on it opens the reader (src/cv.js). It has a
  // paint of its own (like the glove lid), so that the hover can light it, and a hit volume that sits where it does.
  const cvMats = { paint: mats.paint.clone() };
  cvMats.paint.map = null; // paper: no worn-paint grain (the kit divides its colours by the grain's mean, so the material takes it back)
  cvMats.paint.color.multiplyScalar(PLAIN);
  const cvAt = V(0.545, slopeY(-0.355) + 0.004, -0.355);
  const cvQ = tilt.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, deg(-9), 0)));
  const cvKit = kit(rand);
  const onCv = (dx, h, dz) => V(dx, h, dz).applyQuaternion(cvQ).add(cvAt).toArray();
  cvKit.add(chamfer(0.236, 0.007, 0.168, 0.003), '#caa35c', { at: onCv(0, 0.0035, 0), quat: cvQ, edge: true }); // the back cover
  cvKit.add(chamfer(0.216, 0.004, 0.156, 0.0012), '#f3eddc', { at: onCv(0.002, 0.0085, -0.003), quat: cvQ }); // the sheets
  cvKit.add(chamfer(0.236, 0.005, 0.148, 0.003), '#dcb86d', { at: onCv(0, 0.0125, 0.01), quat: cvQ, edge: true }); // the front cover
  cvKit.add(chamfer(0.072, 0.005, 0.02, 0.002), '#dcb86d', { at: onCv(-0.07, 0.0125, -0.074), quat: cvQ, edge: true }); // the tab on its far edge
  cvKit.add(chamfer(0.092, 0.002, 0.036, 0.001), '#f6f3ea', { at: onCv(-0.04, 0.0158, 0.03), quat: cvQ }); // the label
  cvKit.add(chamfer(0.092, 0.0024, 0.006, 0.0008), '#d42a1f', { at: onCv(-0.04, 0.0166, 0.0405), quat: cvQ }); // its red stripe
  cvKit.build(body, { paint: cvMats.paint, metal: mats.metal, line: mats.line });
  const cvHit = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.05, 0.185), new THREE.MeshBasicMaterial());
  cvHit.quaternion.copy(cvQ);
  cvHit.position.set(...onCv(0, 0.02, 0));
  cvHit.layers.set(HIT_LAYER);
  cvHit.userData.part = 'cv';
  body.add(cvHit);

  // The pod's two small round parts in picture 6: a red lamp up beside the oil gauge, and a blank black button between the big dials.
  const LAMP = { x: -0.199, y: 0.902 };
  cabin.add(cyl(0.0135, 0.01, 14), C.black, { at: [LAMP.x, LAMP.y, GZ + 0.003], rot: [90, 0, 0] });
  // The lens is a piece of its own (live, so that it is not baked into the cabin) in a lit red, so that the tests measure the lamp as drawn.
  const lens = mesh(new THREE.CylinderGeometry(0.0105, 0.0105, 0.008, 14), std('#e0301f', 0.35, 0, { emissive: '#7a1008' }), LAMP.x, LAMP.y, GZ + 0.005, body);
  lens.rotation.x = deg(90);
  lens.userData.live = true;
  pod.lamp = lens;
  cabin.add(cyl(0.0095, 0.007, 12), C.dark, { at: [-0.39, 0.917, GZ + 0.0015], rot: [90, 0, 0] });
  cabin.add(new THREE.TorusGeometry(0.0095, 0.0016, 4, 14), C.gun, { at: [-0.39, 0.917, GZ + 0.005], metal: true });

  // ---- The arcade buttons: a small overhead console hung on the roof's lining above the rear-view mirror, like the one a car has over its
  // windscreen: a wedge of shell, with its face tipped toward the back of the car (and not toward her side), so that the face stands up
  // toward her seat and she can see and press it from where she sits. It has a square retro button for each link in links.js and that
  // site's logo on it. The panel and bezels are cabin; each cap is a piece of its own (live, with its own glossy plastic, and its logo) so
  // that it can light up when she points at it and sink into the panel when it is pressed. Built last: the shades are drawn in turn, so
  // that everything built before it comes out as it did.
  const ARC_PITCH = 0.056;
  const ARC_CAP = 0.032;
  const ARC_BAR = 0.008; // the panel's thickness
  const ARC_BEZEL = 0.004;
  const ARC_UP = 0.0065; // how far a cap stands out of its bezel
  const ARC_H = 0.052; // the panel's depth (up its face, toward her seat)
  const GLOW = 0.55;
  const LIFT = 1.3; // the plastic is lifted a little, and lit from within (below): a face that looks down gets almost no light from outside
  const ROOF_UNDER = 1.348; // the lowest the roof's lining is over the panel (read from the car model: 1.3478 to 1.3496 over x -0.12 to 0.12, z 0.16 to 0.23)
  const ARC_TILT = deg(35); // how far the face looks below level, toward the back: 0 is an upright wall, 90 is flat against the lining (face straight down)
  const ARC_Z = 0.205; // the middle of the panel, along the car (z grows toward the back)
  const barW = LINKS.length * ARC_PITCH + 0.012;
  const arcade = { caps: {}, mats: {}, hits: [], restZ: ARC_BAR / 2 + ARC_BEZEL + ARC_UP / 2, console: null };
  // The panel's own frame: x along it (to her right), y up its face (up and toward the back), z out of it (down and toward the back, to her
  // seat). Its upper back corner is 1.5 mm under the lining.
  const sinT = Math.sin(ARC_TILT);
  const cosT = Math.cos(ARC_TILT);
  const con = new THREE.Group();
  con.userData.live = true;
  con.rotation.x = ARC_TILT;
  con.position.set(0, ROOF_UNDER - 0.0015 - (ARC_BAR / 2) * sinT - (ARC_H / 2) * cosT, ARC_Z);
  const corners = [];
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) corners.push(V(sx * barW / 2, sy * ARC_H / 2, sz * ARC_BAR / 2).applyEuler(con.rotation));
  body.add(con);
  const inCon = (x, y, z) => V(x, y, z).applyQuaternion(con.quaternion).add(con.position).toArray();
  arcade.console = {
    centre: con.position.clone(),
    normal: V(0, 0, 1).applyQuaternion(con.quaternion),
    corners: corners.map((c) => c.clone().add(con.position)),
    halfW: barW / 2, halfH: ARC_H / 2, quaternion: con.quaternion.clone(),
  };
  cabin.add(chamfer(barW, ARC_H, ARC_BAR, 0.003), C.shell, { at: con.position.toArray(), quat: con.quaternion });
  // The housing behind the panel: a wedge from the panel's back up to the lining, with a straight wall at its front, the whole width of the panel.
  {
    const back = con.position.clone().add(V(0, -sinT, cosT).multiplyScalar(-ARC_BAR / 2)); // the middle of the panel's back
    const along = V(0, cosT, sinT);
    const low = back.clone().addScaledVector(along, -ARC_H / 2);
    const high = back.clone().addScaledVector(along, ARC_H / 2);
    const shape = new THREE.Shape([new THREE.Vector2(-low.z, low.y), new THREE.Vector2(-high.z, high.y), new THREE.Vector2(-low.z, high.y)]);
    const w = barW + 0.008;
    const wedge = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false }).rotateY(Math.PI / 2).translate(-w / 2, 0, 0);
    cabin.add(wedge, C.shell);
  }
  LINKS.forEach((link, i) => {
    const x = (i - (LINKS.length - 1) / 2) * ARC_PITCH;
    cabin.add(chamfer(0.044, 0.044, ARC_BEZEL, 0.0015), C.dark, { at: inCon(x, 0, ARC_BAR / 2 + ARC_BEZEL / 2), quat: con.quaternion, edge: true }); // the bezel
    const mat = std(link.colour, 0.3, 0, { emissive: '#000000' }).clone();
    mat.color.multiplyScalar(LIFT);
    mat.emissive.set(link.colour).multiplyScalar(GLOW); // an arcade button is lit from within: its resting shade (pointing at it adds to it)
    const cap = mesh(chamfer(ARC_CAP, ARC_CAP, ARC_UP, 0.003), mat, x, 0, arcade.restZ, con);
    cap.userData.live = true;
    // The logo, a thin transparent sheet on the cap's face (it sinks with the cap).
    // (a little of its own light: a white logo in the roof's shade would otherwise read as grey)
    const logoMat = std('#ffffff', 0.4, 0, { map: logoTexture(link.id, link.ink), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, emissive: link.ink, emissiveIntensity: 0.55 });
    logoMat.color.setScalar(LIFT);
    const logo = new THREE.Mesh(new THREE.PlaneGeometry(0.026, 0.026), logoMat);
    logo.position.z = ARC_UP / 2 + 0.0004;
    logo.name = `logo:${link.id}`;
    cap.add(logo);
    // The hit volumes are the button's own shape, a box for its frame and one for its cap (1 mm bigger all round). She looks up at the panel
    // from the side, so one bigger box (a deep one, or one as wide as the pitch allows) would stand in front of the next button's and take
    // its clicks: a neighbour gets in the way of the pointer only where it really is in the way of the eye.
    for (const [w, d, z] of [[0.046, ARC_BEZEL + 0.001, ARC_BAR / 2 + ARC_BEZEL / 2], [ARC_CAP + 0.002, ARC_UP + 0.001, arcade.restZ]]) {
      const hit = new THREE.Mesh(new THREE.BoxGeometry(w, w, d), new THREE.MeshBasicMaterial());
      hit.position.set(x, 0, z);
      hit.layers.set(HIT_LAYER);
      hit.userData.part = `link-${link.id}`;
      con.add(hit);
      arcade.hits.push(hit);
    }
    arcade.caps[link.id] = cap;
    arcade.mats[link.id] = mat;
  });
  cabin.build(body, mats);
  const scratched = paint.clone();
  scratched.map = maps.marred;
  mesh(mergeGeometries(frames, false), scratched, 0, 0, 0, body);
  body.add(new THREE.Mesh(mergeGeometries(dials, false), dialMat));

  return {
    lamps: { dial: dialMat, needle: needleMat }, knob, knobMats, sceneHit, sceneLabel: sceneLabel.boundingBox.clone(),
    words: esc ? esc.text : visorLabel.userData.text, esc, // as built, on the glove box or the visor
    wheel: steer, wheelRadius: WHEEL_R, needles, setSpeed, pedals: { ...PEDALS, face: padFace }, seats, crank, crankMats, crankHit, switchMats, switchHit,
    visors, visorMats, visorHit, visorLabel, visorSlab, mirrors: { makeup, rear },
    glove, gloveHit, gloveMats, cvHit, cvMats, pod, arcade,
  };
}
