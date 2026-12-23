// Sunrise through cherry trees in blossom, on a road in Japan: its own forest (src/cherry.js), a low warm sun in the gap
// ahead, pale mist between the trunks, blue hills far off, grass and fallen petals, a stone lantern or a length of low
// bamboo fence now and then, paper-lantern street lamps, vermilion gates over the road, petals falling, and the car's lamps still faintly on. Everything that makes this scene is here.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { canvasTexture, rng } from '../util.js';
import { wrapped } from '../tile.js';
import { ROAD_X, drawRoad } from '../world.js';
import { EDGE, painted, box, row, keptOut } from './roadside.js';
import { CHERRIES } from '../cherry.js';

const HORIZON = '#f2cfc4';
const MID = '#d9c2da';
const ZENITH = '#8ea9d6';
const MIST = '#e9c9cc';

// ---- The sky: rose low down to a cool blue overhead, warm gold round the rising sun, a few thin lit clouds.
const SKY_FRAG = /* glsl */ `
uniform vec3 horizon;
uniform vec3 mid;
uniform vec3 zenith;
uniform vec3 sunDir;
uniform float time;
varying vec3 vDir;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 c = mix(horizon, mid, smoothstep(0.02, 0.22, h));
  c = mix(c, zenith, smoothstep(0.18, 0.7, h));
  float m = max(dot(d, sunDir), 0.0);
  // Long thin clouds low down, their sunward side lit.
  if (h > 0.02 && h < 0.45) {
    vec2 at = vec2(atan(d.x, -d.z) * 3.0 + time * 0.004, h * 26.0);
    float band = smoothstep(0.5, 0.85, noise(at) * 0.65 + noise(at * vec2(2.7, 1.9)) * 0.35) * (1.0 - smoothstep(0.2, 0.45, h)) * smoothstep(0.02, 0.08, h);
    c = mix(c, mix(vec3(0.62, 0.4, 0.56), vec3(1.0, 0.66, 0.5), pow(m, 3.0)), band * 0.6);
  }
  c = mix(c, vec3(1.0, 0.56, 0.3), 0.6 * pow(m, 14.0));
  c += vec3(0.25, 0.1, 0.02) * pow(m, 7.0) + vec3(0.45, 0.3, 0.1) * pow(m, 220.0);
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
  gl_FragColor.rgb += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
}`;

function sky(radius) {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      horizon: { value: new THREE.Color(HORIZON) }, mid: { value: new THREE.Color(MID) }, zenith: { value: new THREE.Color(ZENITH) },
      sunDir: { value: new THREE.Vector3(0, 0, -1) }, time: { value: 0 },
    },
    vertexShader: 'varying vec3 vDir;\nvoid main() {\n  vDir = position;\n  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);\n}',
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 40, 20), material);
  mesh.name = 'sky';
  return mesh;
}

const sunTexture = () => canvasTexture(128, 128, (g) => {
  const fade = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  fade.addColorStop(0, 'rgba(255,252,240,1)');
  fade.addColorStop(0.36, 'rgba(255,244,196,1)');
  fade.addColorStop(0.44, 'rgba(255,196,110,0.75)');
  fade.addColorStop(0.7, 'rgba(255,190,130,0.2)');
  fade.addColorStop(1, 'rgba(255,200,150,0)');
  g.fillStyle = fade;
  g.fillRect(0, 0, 128, 128);
});

// ---- The ground.
const PETALS = ['#f9d7e2', '#f2b3c8', '#fff0f3', '#e794b1'];

// `n` fallen petals about `x(rand)`, drawn so that the tile still repeats.
function petals(ctx, rand, w, h, n, x, rx, ry, across = true) {
  for (let i = 0; i < n; i++) {
    const px = x(rand), py = rand() * h, turn = rand() * 3.14, s = 0.7 + rand() * 0.6;
    ctx.fillStyle = PETALS[Math.floor(rand() * PETALS.length)];
    wrapped(rand, w, h, px, py, Math.max(rx, ry) * 1.4, (xx, yy) => {
      ctx.beginPath();
      ctx.ellipse(xx, yy, rx * s, ry * s, turn, 0, 6.2832);
      ctx.fill();
    }, across);
  }
}

const road = (rand) => {
  const plain = drawRoad(rand, 1 / 3); // a road looked after: under the low sun its cracks would stand out too much
  return (ctx, w, h) => {
    plain(ctx, w, h);
    // Petals blown to the sides and along the crown of the road; few where the wheels run. The road's tile is stretched
    // along its length, so they are drawn that much taller.
    const own = rng(311);
    ctx.globalAlpha = 0.85;
    petals(ctx, own, w, h, 700, (r) => (r() < 0.5 ? r() ** 2.2 * 0.14 : 1 - r() ** 2.2 * 0.14) * w, 2.6, 3.2, false);
    petals(ctx, own, w, h, 220, (r) => (0.5 + (r() - 0.5) * 0.09) * w, 2.6, 3.2, false);
    petals(ctx, own, w, h, 130, (r) => r() * w, 2.6, 3.2, false);
    ctx.globalAlpha = 1;
  };
};

const gravel = (rand) => (ctx, w, h) => {
  ctx.fillStyle = '#9a8676';
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 7000; i++) {
    ctx.fillStyle = ['#b7a492', '#7d6c5e', '#c8b8a6', '#8a7866'][Math.floor(rand() * 4)];
    ctx.fillRect(rand() * w, rand() * h, 1 + rand() * 3, 1 + rand() * 3);
  }
  petals(ctx, rand, w, h, 520, (r) => r() * w, 4.5, 3, false);
};

const grass = (rand) => (ctx, w, h) => {
  ctx.fillStyle = '#66803a';
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 420; i++) {
    const x = rand() * w, y = rand() * h, r = 10 + rand() * 40;
    const colour = ['120,146,60', '74,98,44', '146,152,74', '110,104,62'][Math.floor(rand() * 4)];
    wrapped(rand, w, h, x, y, r, (xx, yy) => {
      const g = ctx.createRadialGradient(xx, yy, 0, xx, yy, r);
      g.addColorStop(0, `rgba(${colour},0.55)`);
      g.addColorStop(1, `rgba(${colour},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(xx - r, yy - r, 2 * r, 2 * r);
    });
  }
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 9000; i++) {
    const x = rand() * w, y = rand() * h, a = rand() * 6.2832, len = 5 + rand() * 9;
    ctx.strokeStyle = ['rgba(150,178,70,0.8)', 'rgba(82,112,42,0.8)', 'rgba(176,178,96,0.7)'][Math.floor(rand() * 3)];
    wrapped(rand, w, h, x, y, len, (xx, yy) => {
      ctx.beginPath();
      ctx.moveTo(xx, yy);
      ctx.lineTo(xx + Math.cos(a) * len, yy + Math.sin(a) * len);
      ctx.stroke();
    });
  }
  petals(ctx, rand, w, h, 2600, (r) => r() * w, 4, 2.8);
};

// Drifts of petals many metres across, and darker damp grass between them.
const patches = (rand) => (ctx, w, h) => {
  for (let i = 0; i < 46; i++) {
    const x = rand() * w, y = rand() * h, r = 30 + rand() * 110;
    if (i % 3 === 0) {
      wrapped(rand, w, h, x, y, r, (xx, yy) => {
        const g = ctx.createRadialGradient(xx, yy, 0, xx, yy, r);
        g.addColorStop(0, 'rgba(58,78,36,0.6)');
        g.addColorStop(1, 'rgba(58,78,36,0)');
        ctx.fillStyle = g;
        ctx.fillRect(xx - r, yy - r, 2 * r, 2 * r);
      });
      continue;
    }
    for (let j = 0; j < 260; j++) {
      const a = rand() * 6.2832, d = r * rand() ** 0.8;
      ctx.fillStyle = PETALS[Math.floor(rand() * 3)];
      const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d * 0.7, s = 1 + rand() * 1.6;
      wrapped(rand, w, h, px, py, s, (xx, yy) => ctx.fillRect(xx - s / 2, yy - s / 2, s, s));
    }
  }
};

// The verge, from over the gravel (x = 0) out on to the grass: tongues of grass reaching in, petals lodged along them.
const verge = (rand) => (ctx, w, h) => {
  for (let i = 0; i < 2300; i++) {
    const y = rand() * h, out = rand() ** 1.5, x = w * (0.3 + 0.12 * Math.sin((y / h) * 6.2832 * 7)) + out * w * 0.55 + (rand() - 0.5) * 20;
    const r = 2 + rand() * 7;
    ctx.fillStyle = `rgba(${['104,132,50', '80,106,40', '134,148,66'][Math.floor(rand() * 3)]},${0.9 - out * 0.7})`;
    wrapped(rand, w, h, x, y, r, (xx, yy) => {
      ctx.beginPath();
      ctx.ellipse(xx, yy, r, r * 0.6, 0, 0, 6.2832);
      ctx.fill();
    }, false);
  }
  petals(ctx, rand, w, h, 900, (r) => w * (0.12 + r() * 0.55), 3.4, 2.4, false);
};

// ---- A stone lantern, and a low fence of bamboo.
function stoneLantern() {
  const part = (g, y) => g.translate(0, y, 0);
  return mergeGeometries([
    part(new THREE.CylinderGeometry(0.28, 0.34, 0.14, 6), 0.07),
    part(new THREE.CylinderGeometry(0.11, 0.15, 0.62, 6), 0.45),
    part(new THREE.CylinderGeometry(0.26, 0.17, 0.12, 6), 0.82),
    ...[0, 1, 2, 3].map((i) => new THREE.BoxGeometry(0.06, 0.24, 0.06).translate(i & 1 ? 0.13 : -0.13, 1.0, i & 2 ? 0.13 : -0.13)),
    part(new THREE.ConeGeometry(0.44, 0.24, 6), 1.24),
    part(new THREE.SphereGeometry(0.07, 8, 6), 1.39),
  ]);
}

const FENCE_RUN = 6; // metres of fence in one piece
function fence() {
  const parts = [];
  for (let i = 0; i <= 4; i++) parts.push(new THREE.CylinderGeometry(0.04, 0.045, 0.62, 6).translate(0, 0.31, i * (FENCE_RUN / 4)));
  for (const y of [0.3, 0.52]) parts.push(new THREE.CylinderGeometry(0.028, 0.028, FENCE_RUN, 6).rotateX(Math.PI / 2).translate(0.045, y, FENCE_RUN / 2));
  return mergeGeometries(parts);
}

// ---- A street lamp: a dark timber post with a little roof, an arm toward the road, and a paper lantern in a wooden frame hung
// from it. It stands at its foot with the arm along -x.
const TIMBER = '#4a3228';
const TILE = '#3d4450';
const LANTERN = { x: -0.62, y: 2.72, w: 0.4, h: 0.56 };
const hipRoof = (w, h, x, y, z) => painted(new THREE.CylinderGeometry(w * 0.16, w * 0.72, h, 4, 1).rotateY(Math.PI / 4).translate(x, y, z), TILE);
export function streetLamp() {
  const { x, y, w, h } = LANTERN;
  const at = (px, py, pz) => [x + px, y + py, pz];
  return mergeGeometries([
    box(0.3, 0.26, 0.3, 0, 0.13, 0, '#8f8984'), // its stone foot
    box(0.15, 3.35, 0.15, 0, 1.8, 0, TIMBER),
    hipRoof(0.42, 0.16, 0, 3.55, 0),
    box(1.0, 0.09, 0.09, -0.42, 3.3, 0, TIMBER),
    painted(new THREE.BoxGeometry(0.5, 0.06, 0.06).rotateZ(0.8).translate(-0.2, 3.1, 0), TIMBER), // the brace
    box(0.02, 0.2, 0.02, x, 3.18, 0, '#26262a'),
    hipRoof(0.62, 0.17, x, y + h / 2 + 0.07, 0),
    box(w + 0.06, 0.05, w + 0.06, ...at(0, -h / 2, 0), TIMBER),
    ...[[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([a, b]) => box(0.035, h, 0.035, ...at((a * w) / 2, 0, (b * w) / 2), TIMBER)),
    ...[-1, 1].flatMap((s) => [box(w, 0.018, 0.016, ...at(0, 0.07, (s * w) / 2), TIMBER), box(0.016, 0.018, w, ...at((s * w) / 2, 0.07, 0), TIMBER),
      box(0.016, h, 0.016, ...at(0, 0, (s * w) / 2), TIMBER), box(0.016, h, 0.016, ...at((s * w) / 2, 0, 0), TIMBER)]),
  ]);
}
const paper = () => new THREE.BoxGeometry(LANTERN.w - 0.02, LANTERN.h - 0.02, LANTERN.w - 0.02).translate(LANTERN.x, LANTERN.y, 0);

// ---- A torii over the road: two vermilion pillars on black feet leaning in a little, a tie beam through them, and the long
// lintel above, its ends turned up under a dark cap. A straw rope with paper streamers hangs under the tie beam.
const GATE = { half: EDGE + 0.8, tie: 5.1, top: 6.35 }; // m: the pillars' feet from the road's middle, and the heights of the beams
export function torii() {
  const red = '#e64a2a', black = '#2a2526', straw = '#e0c68c';
  const { half, tie, top } = GATE;
  const lean = 0.35; // m that each pillar comes in on its way up
  const parts = [];
  const pillar = (side, y0, y1, r, colour) => {
    const g = new THREE.CylinderGeometry(r * 0.88, r, y1 - y0, 14).translate(0, (y0 + y1) / 2, 0);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) + side * (half - (lean * p.getY(i)) / top));
    parts.push(painted(g, colour));
  };
  for (const side of [-1, 1]) {
    pillar(side, 0, 0.75, 0.33, black);
    pillar(side, 0.75, top, 0.27, red);
    parts.push(painted(new THREE.CylinderGeometry(0.42, 0.42, 0.12, 14).translate(side * (half - lean), top - 0.02, 0), red));
  }
  // A beam that rises toward its ends.
  const beam = (long, h, d, y, up, colour) => {
    const g = new THREE.BoxGeometry(long * 2, h, d, 24, 1, 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + y + up * Math.abs(p.getX(i) / long) ** 2.6);
    g.computeVertexNormals();
    parts.push(painted(g, colour));
  };
  beam(half + 0.55, 0.36, 0.26, tie, 0, red);
  beam(half + 1.0, 0.34, 0.46, top + 0.2, 0.42, red);
  beam(half + 1.25, 0.2, 0.62, top + 0.47, 0.5, black);
  parts.push(box(0.3, top - tie, 0.2, 0, (top + tie) / 2, 0, red), box(0.72, 0.9, 0.12, 0, (top + tie) / 2 + 0.02, 0.14, black), box(0.56, 0.74, 0.14, 0, (top + tie) / 2 + 0.02, 0.15, '#c9a24e'));
  parts.push(box(0.56, 0.74, 0.02, 0, (top + tie) / 2 + 0.02, -0.11, black));
  // The rope.
  const path = new THREE.CatmullRomCurve3(Array.from({ length: 13 }, (_, i) => { const x = (i / 6 - 1) * (half - 0.6); return new THREE.Vector3(x, sag(x), 0); }));
  const rope = new THREE.TubeGeometry(path, 40, 0.1, 7);
  parts.push(painted(rope, straw));
  return mergeGeometries(parts);
}
const sag = (x) => GATE.tie - 0.2 - 0.5 * (1 - (x / (GATE.half - 0.6)) ** 2); // the height the rope hangs at
// Its four paper streamers, each cut and folded into a zigzag of slanting strips.
function streamers() {
  const pos = [];
  for (const x of [-2.4, -0.8, 0.8, 2.4]) {
    let [cx, cy] = [x, sag(x) - 0.06];
    for (let k = 0; k < 3; k++) {
      const side = k % 2 ? -1 : 1, w = 0.13, z = 0.03 * side;
      const [nx, ny] = [cx + side * 0.13, cy - 0.2];
      pos.push(cx - w, cy, z, nx - w, ny, z, nx + w, ny, z, cx - w, cy, z, nx + w, ny, z, cx + w, cy, z);
      [cx, cy] = [nx - side * 0.05, ny + 0.03];
    }
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
}

// The soft glow round each lit lantern, a quad turned to the eye.
function glow(period, spots) {
  const heads = row(new THREE.PlaneGeometry(1.9, 1.9), new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
varying vec2 vAt;
varying float vThin;
void main() {
  vAt = uv * 2.0 - 1.0;
  vec4 c = viewMatrix * modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  vThin = exp(c.z / 90.0) * smoothstep(1.5, 5.0, -c.z);
  gl_Position = projectionMatrix * (c + vec4(position.xy, 0.0, 0.0));
}`,
    fragmentShader: /* glsl */ `
varying vec2 vAt;
varying float vThin;
void main() {
  float r = length(vAt);
  gl_FragColor = vec4(vec3(1.0, 0.62, 0.3) * (exp(-r * 3.4) * 0.6 * (1.0 - smoothstep(0.6, 1.0, r))) * vThin, 1.0);
}`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }), period, spots.map(([side, out, z]) => [side, out + LANTERN.x, z, 0, LANTERN.y]));
  heads.mesh.userData.band = 'fx';
  heads.mesh.renderOrder = 3;
  return heads;
}

// ---- What stands along the road. The rounds are all whole multiples of 88 m, and each kind has its own place in them, so that
// none ever stands in another: by the metre (z modulo 88) the lanterns at 10, the lamps at 20 and 64 on the right and 2 and 46 on the left, the fence
// from 30 to 42, the gates from 74 to 86.
const ROUND = 88;
export const LAMPS = [[1, 0.42, 20], [1, 0.42, 64], [-1, 0.42, 2, Math.PI], [-1, 0.42, 46, Math.PI]];
const STONES = [[1, 0.75, 10], [-1, 0.85, ROUND + 10]];
const FENCES = [[1, 0.5, 30], [1, 0.5, 30 + FENCE_RUN], [-1, 0.55, 30 + ROUND]];
export const GATES = [[0, 0, 80], [0, 0, 2 * ROUND + 74], [0, 0, 2 * ROUND + 80], [0, 0, 2 * ROUND + 86]]; // one alone, and three in a row to pass through
// What the cherry trees and the ferns keep out of. A gate has no tree beside it, whose limbs would reach through its beams.
const TAKEN = [
  ...LAMPS.map(([side, out, z]) => ({ side, out, z, period: ROUND, across: 0.2, along: 0.2 })),
  ...STONES.map(([side, out, z]) => ({ side, out, z, period: 2 * ROUND, across: 0.4, along: 0.4 })),
  ...FENCES.map(([side, out, z]) => ({ side, out, z: z + FENCE_RUN / 2, period: 2 * ROUND, across: 0.1, along: FENCE_RUN / 2 })),
  ...GATES.flatMap(([, , z]) => [
    { side: 0, out: 0, z, period: 3 * ROUND, across: 10, along: 6.5, bare: true },
    { side: 0, out: GATE.half - EDGE, z, period: 3 * ROUND, across: 0.34, along: 0.34 },
  ]),
];
function places(root) {
  const group = new THREE.Group();
  // Two shader programs for all of these, as each one more takes the browser some ms at load: so the plain ones are painted by
  // the corner too, and the lanterns' paper has two sides like the streamers, though its back never shows.
  const plain = new THREE.MeshLambertMaterial({ vertexColors: true });
  const wood = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: '#1c1210' }); // a little of its own light, as its shaded side faces her
  const lit = new THREE.MeshBasicMaterial({ color: '#ffd9a0', side: THREE.DoubleSide });
  const set = (geometry, material, period, spots, shadow = false) => {
    const made = row(geometry, material, period, spots);
    made.mesh.receiveShadow = !material.isMeshBasicMaterial;
    made.mesh.castShadow = shadow;
    group.add(made.mesh);
    return made;
  };
  const flags = new THREE.MeshBasicMaterial({ color: '#f1e6e0', side: THREE.DoubleSide });
  const sets = [
    set(painted(stoneLantern(), '#a29a92'), plain, 2 * ROUND, STONES),
    set(painted(fence(), '#a8915c'), plain, 2 * ROUND, FENCES),
    set(streetLamp(), wood, ROUND, LAMPS),
    set(paper(), lit, ROUND, LAMPS),
    set(torii(), wood, 3 * ROUND, GATES, true),
    set(streamers(), flags, 3 * ROUND, GATES),
    glow(ROUND, LAMPS),
  ];
  group.add(sets.at(-1).mesh);
  root.add(group);
  return { group, materials: [plain, wood], sets };
}

// ---- Mist lying between the trunks: soft banks of it, each turned to the eye.
const MIST_ROUND = 640;
function mist(root) {
  const rand = rng(409);
  const n = 120;
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  const at = new Float32Array(n * 4); // x, y, z, half width
  for (let i = 0; i < n; i++) {
    const side = i % 2 ? 1 : -1;
    at.set([ROAD_X + side * (13 + rand() * 60), 0.4 + rand() * 1.1, rand() * MIST_ROUND, 7 + rand() * 9], i * 4);
  }
  g.setAttribute('spot', new THREE.InstancedBufferAttribute(at, 4));
  g.instanceCount = n;
  const material = new THREE.ShaderMaterial({
    uniforms: { travel: { value: 0 }, colour: { value: new THREE.Color('#f6d9d2') } },
    vertexShader: /* glsl */ `
attribute vec4 spot;
uniform float travel;
varying vec2 vAt;
varying float vThin;
void main() {
  vec3 c = vec3(spot.x, spot.y, mod(spot.z + travel, ${MIST_ROUND.toFixed(1)}) - ${(MIST_ROUND - 140).toFixed(1)});
  vec4 eye = viewMatrix * vec4(c, 1.0);
  eye.xy += position.xy * vec2(spot.w, 1.7);
  vAt = position.xy;
  float far_ = length(eye.xyz);
  // Faint near the eye, where its flatness would show, and gone at both ends of its round, so that none pops.
  vThin = smoothstep(14.0, 40.0, far_) * (1.0 - smoothstep(180.0, 300.0, far_)) * smoothstep(-500.0, -420.0, c.z) * (1.0 - smoothstep(100.0, 140.0, c.z));
  gl_Position = projectionMatrix * eye;
}`,
    fragmentShader: /* glsl */ `
uniform vec3 colour;
varying vec2 vAt;
varying float vThin;
void main() {
  float k = max(0.0, 1.0 - dot(vAt, vAt));
  gl_FragColor = vec4(colour, 0.3 * vThin * k * k);
  if (gl_FragColor.a < 0.004) discard;
  #include <colorspace_fragment>
}`,
    transparent: true,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(g, material);
  mesh.frustumCulled = false;
  mesh.name = 'mist';
  mesh.userData.band = 'fx';
  root.add(mesh);
  return material;
}

function extras({ root, sunDir }) {
  const dome = root.getObjectByName('sky');
  dome.material.uniforms.sunDir.value.copy(sunDir);
  const made = places(root);
  const haze = mist(root);
  let ran = 0;
  return {
    lit: [],
    scroll(metres, dt) {
      ran += metres;
      for (const s of made.sets) s.mesh.position.z = ran % s.period;
      haze.uniforms.travel.value = ran % MIST_ROUND;
      dome.material.uniforms.time.value += dt;
    },
  };
}

export const SAKURA = {
  id: 'sakura',
  trees: { ...CHERRIES, keep: keptOut(TAKEN) },
  world: {
    fog: { color: MIST, near: 30, far: 420 },
    sky,
    // The light comes from well to the left, so that the trunks' shadows lie long across the road; the sun itself is
    // drawn low in the gap ahead, where she sees it from her seat.
    sun: { color: '#ffbd85', intensity: 4.0, elevation: 19, azimuth: 46, disc: { radius: 46, color: '#ffffff', map: sunTexture, elevation: 6.5, azimuth: 4 } },
    hemi: { sky: '#dfd0f2', ground: '#8a6a62', intensity: 1.5 },
    hills: '#7d92c2',
    wall: '#b98ea8',
    round: true, // the far tree line in crowns, not in spires
    clouds: 0,
    paint: { road, gravel, moss: grass, patches, edge: verge },
    extras,
  },
  reflect: {
    sky: { top: '#93aad8', mid: '#f3cdc2', ground: '#7d6a5c' },
    gloss: {
      dome: [0.1, 0.07, 0.11], floor: [0.012, 0.008, 0.007], strips: 0.55,
      // the blue overhead, the blossom to both sides and behind, and the sunrise ahead
      panels: [['#8ea9d6', 16, 7, 0, 8.6, 1], ['#f3b0c8', 4, 3, -9, 2.6, -3], ['#e78fae', 5, 2.4, -9, 2.2, 3], ['#f6c3d5', 4, 2.6, 9, 2.8, -1], ['#e78fae', 3.5, 2, 9, 1.8, 4], ['#f3b0c8', 7, 3, 1, 3, 9], ['#ffd2a8', 9, 2.4, 0, 1.8, -9]],
    },
  },
  // Full light from two sides would wash the red to coral: under this sky it is taken deeper, and shines more.
  coat: { colour: '#c60200', gloss: 0.95 },
  night: null,
  // The car's lamps left on from the dark before dawn: their glass lit and a small glow, no beam to speak of.
  dawn: { head: ['#ffdca0', 1.3], tail: ['#ff1a0c', 0.9], halo: 0.5 },
  snow: null,
  litter: true, // petals that have settled on the car
  falling: {
    petals: true, speed: 80 / 3.6, fall: 0.6, drift: 0.75, shutter: 0.0012, tint: '#ffd3df', beamGlow: 0,
    layers: [
      { count: 450, box: [-7, 7, 0, 5.5, -13, 9], size: 0.028, opacity: 1 },
      { count: 1700, box: [-12, 12, 0, 8, -34, 14], size: 0.032, opacity: 1 },
      { count: 3200, box: [-24, 24, 0, 11, -60, 22], size: 0.045, opacity: 0.92 },
    ],
    wake: { count: 260, size: 0.028, opacity: 1 },
  },
};
