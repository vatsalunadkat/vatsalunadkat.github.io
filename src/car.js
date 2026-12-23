import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { std, mesh, box, limb, placeLimb, wobble, seg, rng } from './util.js';
import { surfaces, boxUVs, PLAIN, TILE } from './surfaces.js';
import { UNIT, PARTS, FRONT_WHEEL, REAR_WHEEL } from './car-model.js';
import { unpack } from './pack.js';
import { rearFrame } from './rear.js';
import { doorMirror } from './doormirror.js';

// The car, in car space: +x right (passenger side), +y up, -z forward.
// The shell is the owner's model, a 1970s mid-engined coupe, cut into painted parts by
// tools/model-car.py; the wheels, mirrors, handles and window behaviour are built here.
// u = forward distance (u = -z).

export const PAINT = '#ff2800'; // the owner's red

const TRACK = 0.825; // the wheels' middle, either side of the centre line
const BELT = 0.915; // the bottom edge of the side windows
const BELT_X = 0.89; // and how far out it is

// The wipers: the x of their pivots at the foot of the windscreen; the turn they rest at and how far they sweep from there
// (radians, up from pointing left); how long they are (m); and how many metres up the glass one of height is.
export const WIPERS = { at: [-0.02, 0.52], rest: 0.173, sweep: 1.48, long: 0.5, slope: 1.85 };

function geometry(part) {
  const { positions, normals } = unpack(part);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(positions, (v) => v * UNIT), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(Float32Array.from(normals, (v) => v / 127), 3));
  return g;
}

// The triangles of several geometries as one, turned to face the other way: the inside of
// the shell. (Turned, not drawn with BackSide, so the ambient-occlusion pass sees it too.)
function insideOf(geometries) {
  const position = [];
  const normal = [];
  for (const g of geometries) {
    const p = g.attributes.position.array;
    const n = g.attributes.normal.array;
    for (let i = 0; i < p.length; i += 9) {
      for (const k of [0, 6, 3]) {
        position.push(p[i + k], p[i + k + 1], p[i + k + 2]);
        normal.push(-n[i + k], -n[i + k + 1], -n[i + k + 2]);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  boxUVs(g, TILE.paint);
  return g;
}

// The inner face of the shell, split by position in the shader so the lines between are
// straight: the windscreen and door window frames in the body colour, a charcoal roof
// lining, dark trim below. Each glows a little, so that none of it falls to a void.
const HEADLINER = 1.215;
function liningMaterial() {
  const m = std('#242220', 0.92, 0).clone();
  m.map = surfaces(rng(11)).paint;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.body = { value: new THREE.Color(PAINT) };
    shader.uniforms.roofing = { value: new THREE.Color('#2b2926') };
    shader.uniforms.roofGlow = { value: new THREE.Color('#1d1b19') };
    shader.uniforms.dim = { value: new THREE.Color('#141211') };
    shader.vertexShader = `varying vec3 vAt;\n${shader.vertexShader}`
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;');
    const frame = '(vAt.y > 0.912 && (vAt.z < 0.2 || (abs(vAt.x) > 0.5 && vAt.z < 0.82)))';
    const roof = `(vAt.y > ${HEADLINER})`;
    shader.fragmentShader = `uniform vec3 body;\nuniform vec3 roofing;\nuniform vec3 roofGlow;\nuniform vec3 dim;\nvarying vec3 vAt;\n${shader.fragmentShader}`
      // The map is the cabin's brushed-on paint; the red frames stay clean and glossy.
      .replace('#include <color_fragment>', `#include <color_fragment>\nvec3 grain = diffuseColor.rgb / diffuse / ${PLAIN.toFixed(4)};\nif ${frame} diffuseColor.rgb = body * 0.8; else diffuseColor.rgb = (${roof} ? roofing : diffuse) * grain;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\nif ${frame} totalEmissiveRadiance += body * 0.16; else totalEmissiveRadiance += (${roof} ? roofGlow : dim) * grain;`);
  };
  m.customProgramCacheKey = () => 'shell-lining';
  return m;
}

// A wheel's turning parts, merged into one mesh per material: tyre, open barrel, drilled
// brake disc, five twin spokes and a polished lip. The axle lies along x.
function buildWheel(radius, width, side, mats) {
  const half = width / 2;
  const face = side * (half - 0.015);
  const sets = new Map();
  const add = (mat, g, x = 0, y = 0, z = 0, q = new THREE.Quaternion()) => {
    const n = g.index ? g.toNonIndexed() : g;
    n.deleteAttribute('uv');
    n.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1)));
    if (!sets.has(mat)) sets.set(mat, []);
    sets.get(mat).push(n);
  };
  const turn = (ax, ay, az, a) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(ax, ay, az), a);
  const alongX = turn(0, 0, 1, -Math.PI / 2); // a cylinder's or lathe's axis, y, turned onto x
  const outward = turn(0, 1, 0, (side * Math.PI) / 2); // a flat disc turned to face out
  const drum = (r, depth, open = false) => new THREE.CylinderGeometry(r, r, depth, seg(24, 2), 1, open);
  const R = radius;

  const profile = [[0.64, -half], [0.9, -half], [0.97, -half * 0.72], [1, -half * 0.4], [1, half * 0.4], [0.97, half * 0.72], [0.9, half], [0.64, half]]
    .map(([r, a]) => new THREE.Vector2(r * R, a));
  add(mats.rubber, new THREE.LatheGeometry(profile, seg(26, 2)), 0, 0, 0, alongX);
  add(mats.barrel, drum(R * 0.645, width * 0.9, true), 0, 0, 0, alongX);
  add(mats.barrel, new THREE.CircleGeometry(R * 0.645, seg(24, 2)), -side * half * 0.7, 0, 0, outward);

  // The brake disc behind the spokes, with its hat and two rings of drillings.
  const disc = face - side * 0.075;
  add(mats.disc, drum(R * 0.55, 0.026), disc, 0, 0, alongX);
  add(mats.barrel, drum(R * 0.24, 0.05), disc + side * 0.012, 0, 0, alongX);
  for (const [r, count, shift] of [[0.34, 12, 0], [0.45, 16, 0.5]]) {
    for (let i = 0; i < count; i++) {
      const a = ((i + shift) / count) * Math.PI * 2;
      add(mats.hole, new THREE.CircleGeometry(R * 0.025, 8), disc + side * 0.0136, Math.cos(a) * r * R, Math.sin(a) * r * R, outward);
    }
  }

  // Five spokes, each split in two toward the rim, gunmetal with a machined face.
  for (let k = 0; k < 5; k++) {
    for (const s of [-1, 1]) {
      const at = (r, d) => { const a = (k / 5) * Math.PI * 2 + (s * d * Math.PI) / 180; return new THREE.Vector3(0, Math.cos(a) * r * R, Math.sin(a) * r * R); };
      const from = at(0.15, 9);
      const to = at(0.61, 12.5);
      const mid = from.clone().add(to).multiplyScalar(0.5);
      const len = from.distanceTo(to);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
      add(mats.spoke, new THREE.BoxGeometry(0.022, len, R * 0.07), face - side * 0.012, mid.y, mid.z, q);
      add(mats.alloy, new THREE.BoxGeometry(0.003, len, R * 0.026), face, mid.y, mid.z, q);
    }
  }
  add(mats.spoke, drum(R * 0.19, 0.04), face - side * 0.012, 0, 0, alongX);
  for (let i = 0; i < 5; i++) {
    const a = ((i + 0.5) / 5) * Math.PI * 2;
    add(mats.alloy, drum(R * 0.027, 0.02), face + side * 0.008, Math.cos(a) * R * 0.125, Math.sin(a) * R * 0.125, alongX);
  }
  add(mats.paint, drum(R * 0.07, 0.026), face + side * 0.01, 0, 0, alongX);
  add(mats.alloy, new THREE.TorusGeometry(R * 0.625, R * 0.04, seg(6), seg(36, 2)), face, 0, 0, turn(0, 1, 0, Math.PI / 2));

  const wheel = new THREE.Group();
  for (const [mat, geos] of sets) mesh(mergeGeometries(geos, false), mat, 0, 0, 0, wheel);

  // The caliper clamps the disc's rear upper quarter and stays put while the wheel turns.
  const arc = new THREE.Shape();
  const point = (r, a) => [Math.sin(a) * r * R, Math.cos(a) * r * R]; // a from the top, toward the rear
  const a0 = (18 * Math.PI) / 180;
  const a1 = (92 * Math.PI) / 180;
  for (let i = 0; i <= 8; i++) arc[i ? 'lineTo' : 'moveTo'](...point(0.6, a0 + ((a1 - a0) * i) / 8));
  for (let i = 8; i >= 0; i--) arc.lineTo(...point(0.37, a0 + ((a1 - a0) * i) / 8));
  const clamp = new THREE.ExtrudeGeometry(arc, { depth: 0.05, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 1 });
  clamp.rotateY(-Math.PI / 2); // the shape's x runs to the rear (+z), its depth along -x
  clamp.translate(disc + 0.025, 0, 0);
  const caliper = new THREE.Group();
  mesh(clamp, mats.caliper, 0, 0, 0, caliper);
  for (const a of [a0 + 0.22, a1 - 0.22]) {
    const [z, y] = point(0.485, a);
    const bolt = mesh(new THREE.CylinderGeometry(R * 0.035, R * 0.035, 0.012, 10), mats.alloy, disc + side * 0.035, y, z, caliper);
    bolt.rotation.z = Math.PI / 2;
  }
  return { wheel, caliper };
}

export function buildCar(env, gloss) {
  const root = new THREE.Group(); // fixed at the origin; the wheels hang here
  const body = new THREE.Group(); // bounces and sways
  root.add(body);

  // A clear coat over the red: it shines without the sky washing the colour out.
  const paint = new THREE.MeshPhysicalMaterial({
    color: PAINT, roughness: 0.36, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.09,
    envMap: gloss, envMapIntensity: 0.8,
  });
  const chrome = std('#e8e8ea', 0.14, 1.0, { envMap: env, envMapIntensity: 1.1 });
  const black = std('#131316', 0.6);
  const rubber = std('#1b1b1d', 0.9);
  const wheelMats = {
    rubber,
    paint,
    barrel: std('#17181c', 0.55, 0.4, { envMap: env, side: THREE.DoubleSide }),
    disc: std('#aeb2b9', 0.32, 0.9, { envMap: env }),
    hole: std('#15161a', 0.8),
    spoke: std('#34373f', 0.22, 0.85, { envMap: env, envMapIntensity: 0.9 }),
    alloy: std('#e4e6ea', 0.16, 1.0, { envMap: env, envMapIntensity: 1.1 }),
    caliper: std('#e3120b', 0.25, 0.1, { envMap: env, emissive: '#3a0300' }),
  };
  const glass = new THREE.MeshStandardMaterial({
    color: '#cfe0da', transparent: true, opacity: 0.14, roughness: 0.05, metalness: 0.0,
    envMap: env, envMapIntensity: 0.45, depthWrite: false, side: THREE.DoubleSide,
  });
  const rearGlass = glass.clone();
  rearGlass.color.set('#8fa3a8');
  rearGlass.opacity = 0.3;
  rearGlass.side = THREE.FrontSide; // seen from outside only: from inside its glare streaks the mirror
  const roofGlass = new THREE.MeshStandardMaterial({
    color: '#33424c', roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.32,
    envMap: env, depthWrite: false, side: THREE.DoubleSide,
  });
  const parts = { paint, chrome, black, glass };

  // ---- The shell.
  const solid = {
    paint,
    chrome,
    trim: black,
    seam: std('#05060a', 0.8),
    lamp: std('#fff4d6', 0.2, 0, { emissive: '#6b6450', envMap: env, flatShading: false }),
    tail: std('#b5121b', 0.3, 0, { emissive: '#4a0808' }),
    plate: std('#e9e4d6', 0.7),
  };
  const shapes = Object.fromEntries(Object.entries(PARTS).map(([name, data]) => [name, geometry(data)]));
  // The same shell seen from inside, as one mesh: headliner above, dark trim below.
  const inside = mesh(insideOf(Object.keys(solid).map((name) => shapes[name])), liningMaterial(), 0, 0, 0, body);
  inside.castShadow = false;
  inside.receiveShadow = false; // it lies in the shell's own surface: shadows would speckle it
  for (const [name, material] of Object.entries(solid)) mesh(shapes[name], material, 0, 0, 0, body);

  // ---- Glass: the windscreen, the fastback window, the roof window and the two door windows.
  const pane = (name, material, parent) => {
    const m = new THREE.Mesh(shapes[name], material);
    m.name = name;
    m.renderOrder = 5;
    parent.add(m);
  };
  pane('windscreen', glass, body);
  pane('rearWindow', rearGlass, body);
  pane('roofGlass', roofGlass, body);
  const sideGlass = {};
  for (const [side, name] of [[-1, 'glassL'], [1, 'glassR']]) {
    const holder = new THREE.Group();
    holder.userData.live = true;
    pane(name, glass, holder);
    body.add(holder);
    sideGlass[side] = holder;
  }
  // The driver's window is down for the whole drive.
  sideGlass[-1].visible = false;
  // The passenger's window, v from 0 (shut) to 1: it shrinks along its own slant into the door.
  function rollWindow(v) {
    const holder = sideGlass[1];
    holder.visible = v < 0.98;
    holder.scale.set(1 - v, 1 - v, 1);
    holder.position.set(BELT_X * v, BELT * v, 0);
  }

  // ---- Door mirrors behind the windscreen pillars, which reflect (src/doormirror.js), and chrome door handles.
  const doorMirrors = {};
  for (const side of [-1, 1]) {
    doorMirrors[side < 0 ? 'left' : 'right'] = doorMirror(body, side, { paint, black }).mirror;
    box(0.016, 0.026, 0.13, chrome, side * 0.903, 0.775, 0.65, body);
  }

  // ---- Two wipers resting along the foot of the windscreen, laid on the glass.
  const ray = new THREE.Raycaster();
  const screen = new THREE.Mesh(shapes.windscreen, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const onGlass = (x, y) => {
    ray.set(new THREE.Vector3(x, y, -3), new THREE.Vector3(0, 0, 1));
    const hit = ray.intersectObject(screen)[0];
    return hit ? hit.point.clone().add(new THREE.Vector3(0, 0.008, -0.01)) : null;
  };
  const wipers = [];
  const blades = []; // each blade's two ends, where petals come to rest (src/scenes/dress.js)
  for (const pivot of WIPERS.at) {
    const from = onGlass(pivot, 0.965);
    const to = onGlass(pivot - 0.5, 1.012);
    if (!from || !to) continue;
    const live = new THREE.Group();
    live.userData.live = true;
    body.add(live);
    const arm = limb(black, 0.008, 0.006, live, 5);
    placeLimb(arm, from, to);
    const a = from.clone().lerp(to, 0.28).add(new THREE.Vector3(0, 0.016, 0.004));
    const b = to.clone().add(new THREE.Vector3(-0.04, 0.018, 0.004));
    const blade = limb(black, 0.006, 0.006, live, 4);
    placeLimb(blade, a, b);
    blades.push([a, b]);
    for (const m of [arm, blade]) m.geometry.deleteAttribute('uv'); // as the merged parts have none: a shader is made for the attributes it gets
    wipers.push({ pivot, arm, blade, rest: [from, to, a, b] });
  }
  // The wipers `turn` radians up from where they rest. The glass is curved, so where they lie on it is looked up, once for each
  // of a few turns.
  const STOPS = 24;
  const spots = [];
  let wiped = 0;
  function wipe(turn) {
    wiped = turn;
    if (!spots.length) {
      for (const { pivot, rest } of wipers) {
        spots.push(Array.from({ length: STOPS + 1 }, (_, i) => {
          if (i === 0) return rest;
          const on = (r, ahead) => {
            const a = WIPERS.rest + (WIPERS.sweep * i) / STOPS + ahead;
            return onGlass(pivot - Math.cos(a) * r, 0.965 + (Math.sin(a) * r) / WIPERS.slope);
          };
          return [rest[0], on(WIPERS.long, 0), on(WIPERS.long * 0.28, 0.1), on(WIPERS.long * 1.08, 0.03)];
        }));
      }
    }
    const k = THREE.MathUtils.clamp((turn / WIPERS.sweep) * STOPS, 0, STOPS), i = Math.min(Math.floor(k), STOPS - 1);
    wipers.forEach(({ arm, blade }, w) => {
      const [from, to, a, b] = spots[w][i].map((v, j) => (v && spots[w][i + 1][j] ? v.clone().lerp(spots[w][i + 1][j], k - i) : v ?? wipers[w].rest[j]));
      placeLimb(arm, from, to);
      placeLimb(blade, a, b);
    });
  }

  // ---- A dark frame round the rear window and four bars up the inside of it, splayed, as in the owner's pictures:
  // the frame lies along the glass's own edge and every bar ends inside it, so that nothing hangs loose, and each
  // bar is the shortest path under the glass between its ends, so that none comes out through it (src/rear.js).
  const rear = rearFrame(shapes.rearWindow.attributes.position.array);
  mesh(rear.frame, black, 0, 0, 0, body);
  const barMetal = std('#4a4e57', 0.35, 0.8, { envMap: env });
  mesh(rear.rods, barMetal, 0, 0, 0, body);

  // ---- Wheels: they stay on the road while the body moves.
  const wheels = [];
  for (const side of [-1, 1]) for (const [[u, height, radius], width] of [[FRONT_WHEEL, 0.2], [REAR_WHEEL, 0.25]]) {
    const { wheel, caliper } = buildWheel(radius, width, side, wheelMats);
    for (const part of [wheel, caliper]) {
      part.position.set(side * TRACK, height, -u);
      root.add(part);
    }
    wheels.push({ group: wheel, radius });
  }

  // ---- Motion: gentle bounce, roll and pitch; wheels turn at road speed.
  // `lean` is the driving's own roll and pitch (radians), laid over the road's: roll + lifts the right side, pitch + the nose.
  let spin = 0; // the rear wheels' angle, kept over many turns so the front pair never jumps
  function update(t, dt, speed, lean = { roll: 0, pitch: 0 }) {
    spin -= (speed / REAR_WHEEL[2]) * dt;
    for (const { group, radius } of wheels) group.rotation.x = (spin * (REAR_WHEEL[2] / radius)) % (Math.PI * 2);
    body.position.y = 0.012 * wobble(t * 2.1, 1) + 0.004 * Math.sin(t * 13.7);
    body.rotation.z = THREE.MathUtils.degToRad(0.4) * wobble(t * 0.9, 2) + lean.roll;
    body.rotation.x = THREE.MathUtils.degToRad(0.3) * wobble(t * 1.3, 3) + lean.pitch;
  }

  const ROOF_Y = 1.3; // the visors and the rear-view mirror hang from here
  const RF = -0.14; // u of the roof's front edge
  return { lamps: { head: solid.lamp, tail: solid.tail, lining: inside.material }, root, body, update, wheelAngle: () => spin % (Math.PI * 2), sideGlass, rollWindow, parts, ROOF_Y, RF, doorMirrors, wipe, wiped: () => wiped, blades, skin: [paint, black] };
}
