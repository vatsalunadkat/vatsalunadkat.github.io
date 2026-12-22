// A rainy night on a Scottish moor: open hills under low cloud, heather and drystone walls, a whitewashed cottage here and there
// with its windows lit, and the wet road under a row of street lamps. Everything that makes this scene is here; the lamps' light
// itself is worked out in src/lamps.js, the rain in src/falling.js.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { canvasTexture, rng } from '../util.js';
import { wrapped } from '../tile.js';
import { ROAD_X, SPEED, drawRoad } from '../world.js';
import { EDGE, ALONG, painted, box, row, keptOut } from './roadside.js';
import { HEATH } from '../heath.js';
import { uniforms as lamps, WET_ROUND } from '../lamps.js';

const DEPTH = '#10161f';
export const STREET = { gap: 36, side: 1, out: 0.55, high: 6.4, arm: 2.1 }; // the street lamps: metres apart, which side, how far off the gravel, how high, how far the arm reaches over the road

// ---- The sky: low cloud, a little lighter where it is torn, drifting.
function sky(radius) {
  const material = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, low: { value: new THREE.Color('#1a222e') }, high: { value: new THREE.Color('#0a0e15') } },
    vertexShader: 'varying vec3 vDir;\nvoid main() {\n  vDir = position;\n  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);\n}',
    fragmentShader: /* glsl */ `
uniform float time;
uniform vec3 low;
uniform vec3 high;
varying vec3 vDir;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  vec3 d = normalize(vDir);
  vec3 c = mix(low, high, smoothstep(0.0, 0.5, d.y));
  if (d.y > 0.0) {
    vec2 at = d.xz / (d.y + 0.16) * 1.5 + vec2(0.012, 0.02) * time;
    float cloud = noise(at) * 0.55 + noise(at * 2.3 + 7.0) * 0.3 + noise(at * 5.1) * 0.15;
    c += vec3(0.022, 0.028, 0.04) * smoothstep(0.42, 0.8, cloud) * smoothstep(0.0, 0.16, d.y);
  }
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
  gl_FragColor.rgb += (hash(gl_FragCoord.xy) - 0.5) / 255.0; // so the gradient does not band
}`,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 40, 20), material);
  mesh.name = 'sky';
  return mesh;
}

// ---- What the ground is painted with.
const soft = (ctx, rand, w, h, x, y, r, colour, alpha) => wrapped(rand, w, h, x, y, r, (xx, yy) => {
  const g = ctx.createRadialGradient(xx, yy, 0, xx, yy, r);
  g.addColorStop(0, `rgba(${colour},${alpha})`);
  g.addColorStop(1, `rgba(${colour},0)`);
  ctx.fillStyle = g;
  ctx.fillRect(xx - r, yy - r, 2 * r, 2 * r);
});
const strewn = (base, blots, flecks, n) => (rand) => (ctx, w, h) => {
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 260; i++) soft(ctx, rand, w, h, rand() * w, rand() * h, 14 + rand() * 60, blots[Math.floor(rand() * blots.length)], 0.5);
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = flecks[Math.floor(rand() * flecks.length)];
    ctx.fillRect(rand() * w, rand() * h, 1 + rand() * 2.5, 1 + rand() * 4);
  }
};
const moorland = strewn('#4c4a30', ['98,62,88', '74,78,44', '120,108,62', '52,46,32'], ['#7d4f78', '#8c8250', '#5a6236', '#33301f'], 15000);
const gravel = strewn('#6b6862', ['92,88,80', '66,66,52'], ['#8e8a82', '#524f49', '#a19c92'], 7000);
const patches = (rand) => (ctx, w, h) => {
  for (let i = 0; i < 70; i++) soft(ctx, rand, w, h, rand() * w, rand() * h, 40 + rand() * 120, ['104,58,96', '128,112,62', '40,40,26'][i % 3], 0.5);
};
const road = (rand) => {
  const plain = drawRoad(rand, 1 / 2);
  return (ctx, w, h) => {
    plain(ctx, w, h);
    ctx.fillStyle = 'rgba(14,17,24,0.42)'; // wet asphalt is darker
    ctx.fillRect(0, 0, w, h);
  };
};

// ---- The hills to both sides. They come round every ROUND metres.
const ROUND = 360;
const FOOT = 26; // m from the heather's edge
export function rise(side, out, z) { // metres of ground above the road's own level, `out` metres from the heather's edge
  const k = (z / ROUND) * Math.PI * 2, s = side > 0 ? 1.7 : 0;
  const far = THREE.MathUtils.smoothstep(out, FOOT, 210);
  const swell = 0.62 + 0.24 * Math.sin(k + s) + 0.14 * Math.sin(k * 3 + s * 2.3 + out * 0.012);
  return far * swell * 34 + THREE.MathUtils.smoothstep(out, FOOT, FOOT + 24) * (0.7 + 0.5 * Math.sin(k * 5 + s + out * 0.05)) - 0.3 * (1 - THREE.MathUtils.smoothstep(out, FOOT - 2, FOOT + 3));
}
function hills(root) {
  const cols = [FOOT - 2, FOOT + 2, 34, 44, 58, 76, 98, 124, 154, 188, 226, 270, 320];
  const STEP = 10; // m; goes a whole number of times into ROUND and into the length
  const rows = (2 * ALONG + ROUND) / STEP;
  const map = canvasTexture(512, 512, moorland(rng(601)), { repeat: [1, 1] });
  const material = new THREE.MeshLambertMaterial({ map });
  const group = new THREE.Group();
  for (const side of [-1, 1]) {
    const pos = [], uv = [], index = [];
    for (let i = 0; i <= rows; i++) {
      const z = i * STEP - ALONG - ROUND;
      for (const out of cols) {
        pos.push(ROAD_X + side * (EDGE + out), rise(side, out, z), z);
        uv.push(out / 12, z / 12);
      }
      if (i === rows) break;
      for (let c = 0; c < cols.length - 1; c++) {
        const a = i * cols.length + c, b = a + cols.length;
        if (side > 0) index.push(a, b, a + 1, a + 1, b, b + 1);
        else index.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(index);
    g.computeVertexNormals();
    group.add(new THREE.Mesh(g, material));
  }
  root.add(group);
  return { group, material };
}

// ---- Things that stand along the road.
const WALL_RUN = 4; // m of wall in one piece
const WALLS = [[-1, 6.5, 0], [1, 9, 0]];
const FLOCK = (() => { const rand = rng(621); return Array.from({ length: 11 }, (_, i) => { const s = i % 3 ? -1 : 1, o = 12 + rand() * 11; return [s, o, 120 + i * 5 + rand() * 6, rand() * 6.28]; }); })();
// What the heather, stones and thorns keep out of.
const TAKEN = [
  ...WALLS.map(([side, out]) => ({ side, out, across: 0.3 })),
  { side: STREET.side, out: STREET.out, z: 0, period: STREET.gap, across: 0.2, along: 0.2 },
  ...FLOCK.map(([side, out, z]) => ({ side, out, z, period: ROUND, across: 0.5, along: 0.5 })),
];
function wall() {
  const rand = rng(611);
  const parts = [box(0.42, 0.9, WALL_RUN, 0, 0.4, 0, '#3f4144')];
  const greys = ['#6d6f70', '#5b5d60', '#7c7b74', '#66675f'];
  for (let row = 0; row < 3; row++) {
    for (let z = -WALL_RUN / 2; z < WALL_RUN / 2 - 0.05;) {
      const long = Math.min(0.34 + rand() * 0.4, WALL_RUN / 2 - z);
      parts.push(box(0.5 + rand() * 0.07 - row * 0.03, 0.25, long - 0.035, 0, 0.13 + row * 0.28, z + long / 2, greys[Math.floor(rand() * 4)]));
      z += long;
    }
  }
  for (let z = -WALL_RUN / 2 + 0.1; z < WALL_RUN / 2; z += 0.2) { // the coping: stones on edge
    parts.push(painted(new THREE.BoxGeometry(0.4, 0.24 + rand() * 0.08, 0.15).rotateX((rand() - 0.5) * 0.4).translate(0, 0.98, z), greys[Math.floor(rand() * 4)]));
  }
  return mergeGeometries(parts);
}
export function lampPost() { // at the foot, its arm reaching to -x
  const { high, arm } = STREET;
  const tone = '#4a5358';
  const pole = (r0, r1, h, y) => painted(new THREE.CylinderGeometry(r1, r0, h, 8).translate(0, y + h / 2, 0), tone);
  const bend = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, high - 0.9, 0), new THREE.Vector3(0, high + 0.15, 0), new THREE.Vector3(-arm, high + 0.12, 0));
  return mergeGeometries([pole(0.1, 0.09, 1.1, 0), pole(0.065, 0.045, high - 1.9, 1.1), painted(new THREE.TubeGeometry(bend, 10, 0.035, 6), tone), box(0.62, 0.11, 0.24, -arm - 0.12, high + 0.12, 0, tone)]);
}
function cottage() {
  const roof = new THREE.CylinderGeometry(0.01, 3.1, 2.1, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 2.05).translate(0, 3.55, 0);
  return mergeGeometries([box(4.2, 2.6, 8.4, 0, 1.2, 0, '#b9bab4'), painted(roof, '#33363c'), box(0.8, 1.5, 0.7, 0, 4.0, 3.4, '#a3a49e'), box(0.8, 1.5, 0.7, 0, 4.0, -3.4, '#a3a49e'), box(0.06, 1.8, 0.8, -2.12, 0.9, 0, '#5d2d22')]);
}
const panes = () => mergeGeometries([-2.6, 2.6].map((z) => new THREE.BoxGeometry(0.08, 0.85, 0.8).translate(-2.12, 1.45, z)));
function sheep() {
  const ball = (r, sx, sy, sz, x, y, z, c) => painted(new THREE.IcosahedronGeometry(r, 2).scale(sx, sy, sz).translate(x, y, z), c);
  return mergeGeometries([ball(0.36, 0.85, 0.75, 1.3, 0, 0.3, 0, '#b8b5a8'), ball(0.13, 0.8, 0.9, 1.3, 0, 0.5, 0.52, '#26231f')]);
}

function things(root) {
  const group = new THREE.Group();
  const matte = new THREE.MeshLambertMaterial({ vertexColors: true });
  const glow = (colour) => new THREE.MeshBasicMaterial({ color: colour, fog: false }); // seen a long way off
  const window_ = glow('#ffb452'), bulb = glow('#ffd9a0');
  const set = (...row_) => { const made = row(...row_); group.add(made.mesh); return made; };
  const rand = rng(621);
  const { gap, side, out, high, arm } = STREET;
  const homes = [[1, 46, 70, 0.25], [-1, 62, 190, Math.PI - 0.2], [1, 88, 285, -0.15]].map(([s, o, z, t]) => [s, o, z, t, rise(s, o, z - ALONG) - 0.3]); // the hills' z runs from the car, a row's from its far end
  const sets = [
    set(lampPost(), matte, gap, [[side, out, 0, side > 0 ? 0 : Math.PI]]),
    set(new THREE.BoxGeometry(0.46, 0.05, 0.18).translate(-arm - 0.12, high + 0.05, 0), bulb, gap, [[side, out, 0, side > 0 ? 0 : Math.PI]]),
    set(wall(), matte, WALL_RUN, WALLS),
    set(cottage(), matte, ROUND, homes),
    set(panes(), window_, ROUND, homes),
    set(sheep(), matte, ROUND, FLOCK),
  ];
  root.add(group);
  return { matte, sets };
}

// The glow round each lamp's head and the lit rain under it: one quad a lamp, standing upright and turned to the eye.
function glows(root) {
  const n = Math.ceil((2 * ALONG) / STREET.gap) + 1;
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setAttribute('nth', new THREE.InstancedBufferAttribute(Float32Array.from({ length: n }, (_, i) => i), 1));
  g.instanceCount = n;
  const material = new THREE.ShaderMaterial({
    uniforms: { streetAt: lamps.streetAt, streetColour: lamps.streetColour },
    vertexShader: /* glsl */ `
attribute float nth;
uniform vec4 streetAt;
varying vec2 vAt; // metres from the lamp's head
varying float vThin;
void main() {
  vec3 c = vec3(streetAt.x, streetAt.y, streetAt.w + (nth - ${Math.floor(n / 2).toFixed(1)}) * streetAt.z);
  vec2 to = cameraPosition.xz - c.xz;
  float d = length(to);
  vec2 right = vec2(to.y, -to.x) / max(d, 0.01);
  vAt = position.xy * vec2(4.6, 3.9) - vec2(0.0, 2.5);
  vThin = exp(-d / 170.0) * smoothstep(3.0, 9.0, d); // none of it stands before the lens
  gl_Position = projectionMatrix * viewMatrix * vec4(c + vec3(right.x * vAt.x, vAt.y, right.y * vAt.x), 1.0);
}`,
    fragmentShader: /* glsl */ `
uniform vec3 streetColour;
varying vec2 vAt;
varying float vThin;
void main() {
  float r = length(vAt * vec2(0.8, 1.0));
  float edge = 1.0 - smoothstep(0.9, 1.35, r);
  float halo = (0.5 * exp(-r * r * 22.0) + 0.16 * exp(-r * 2.6)) * edge;
  float down = -vAt.y;
  float cone = step(0.0, down) * smoothstep(0.0, 0.5, down) * (1.0 - smoothstep(1.5, 6.2, down)) * exp(-pow(vAt.x / (0.35 + down * 0.5), 2.0) * 1.6) * 0.055;
  cone *= 1.0 - smoothstep(3.4, 4.5, abs(vAt.x));
  gl_FragColor = vec4(streetColour * (halo + cone) * vThin, 1.0);
}`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(g, material);
  mesh.name = 'glows';
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  mesh.userData.band = 'fx';
  root.add(mesh);
}

function extras({ root }) {
  const dome = root.getObjectByName('sky');
  const land = hills(root);
  const made = things(root);
  glows(root);
  let ran = 0;
  return {
    lit: [land.material, made.matte],
    scroll(metres, dt) {
      ran += metres;
      land.group.position.z = ran % ROUND;
      for (const s of made.sets) s.mesh.position.z = ran % s.period;
      dome.material.uniforms.time.value += dt;
      lamps.streetAt.value.w = (ran - ALONG) % STREET.gap;
      lamps.wetRan.value = ran % WET_ROUND;
    },
  };
}

export const MOOR = {
  id: 'moor',
  trees: { ...HEATH, keep: keptOut(TAKEN) },
  world: {
    fog: { color: DEPTH, near: 18, far: 270 },
    sky,
    sun: { color: '#8fa6c8', intensity: 0.75, elevation: 52, azimuth: 30, shadowMap: 1024, disc: null }, // what comes through the cloud
    hemi: { sky: '#5c6c88', ground: '#1d1f22', intensity: 0.95 },
    hills: null,
    wall: null,
    clouds: 0,
    paint: { road, gravel, moss: moorland, patches, edge: null },
    extras,
  },
  reflect: {
    sky: { top: '#0b1018', mid: '#1c2634', ground: '#20242b' },
    gloss: { dome: [0.012, 0.017, 0.028], floor: [0.03, 0.03, 0.034], strips: 0.09 },
  },
  night: {
    beam: [1.0, 0.8, 0.54, 2.1],
    tail: [1.0, 0.025, 0.004, 0.2],
    trees: 2.0,
    mirrors: 1.6,
    cabin: [
      [[0.5, 1.26, 0.42], [-0.15, -0.75, -0.64], 1.35, [1.0, 0.76, 0.5], 0.5, 58],
      [[-0.3, 0.9, -0.1], [-0.15, 0.45, 0.88], 1.05, [1.0, 0.74, 0.5], 0.55, 75],
      [[0.16, 0.66, -0.08], [0.0, -0.6, 0.3], 1.1, [1.0, 0.62, 0.32], 0.42, 180],
      [[0.02, 1.24, 0.5], [0.0, -0.8, 0.5], 1.0, [0.72, 0.8, 1.0], 0.18, 180],
    ],
    lining: 0.2,
    dials: 1.15,
    needle: '#d8420c',
  },
  snow: null,
  street: { x: ROAD_X + STREET.side * (EDGE + STREET.out - STREET.arm - 0.12), high: STREET.high, gap: STREET.gap, colour: '#ffb45e', strength: 2.6 },
  // Heavy rain, slanted by the car's own speed. The spray hangs behind the wheels.
  falling: {
    rain: true, speed: SPEED, fall: 9, drift: 0, shutter: 0.028, tint: '#3c4654', beamGlow: 0.5,
    layers: [
      { count: 1500, box: [-7, 7, 0, 7, -16, 7], size: 0.0016, opacity: 0.34 },
      { count: 1700, box: [-20, 17, 0, 12, -48, 12], size: 0.0026, opacity: 0.3 },
    ],
    wake: { count: 150, size: 0.13, opacity: 0.028 },
  },
};
