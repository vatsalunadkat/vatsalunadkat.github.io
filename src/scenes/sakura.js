// Sunrise through cherry trees in blossom, on a road in Japan: its own forest (src/cherry.js), a low warm sun in the gap
// ahead, pale mist between the trunks, blue hills far off, grass and fallen petals, a stone lantern or a length of low
// bamboo fence now and then, petals falling, and the car's lamps still faintly on. Everything that makes this scene is here.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { canvasTexture, rng } from '../util.js';
import { wrapped } from '../tile.js';
import { ROAD_X, ROAD_W, GRAVEL, drawRoad } from '../world.js';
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

const ALONG = 660; // m each way that the things along the road cover
const LANTERN_GAP = 88;
const FENCE_GAP = 72;

function places(root) {
  const group = new THREE.Group();
  const stone = new THREE.MeshLambertMaterial({ color: '#a29a92' });
  const bamboo = new THREE.MeshLambertMaterial({ color: '#a8915c' });
  const rand = rng(401);
  const dummy = new THREE.Object3D();
  const edge = ROAD_W / 2 + GRAVEL;
  // Both kinds come round every `period` metres, so that scrolling by a modulo shows no jump.
  const set = (geo, material, period, place) => {
    const n = Math.ceil((2 * ALONG) / period);
    const mesh = new THREE.InstancedMesh(geo, material, n * place.length);
    const spots = place.map(([side, out, z]) => [side, out, z]);
    let i = 0;
    for (let k = 0; k < n; k++) {
      for (const [side, out, z] of spots) {
        dummy.position.set(ROAD_X + side * (edge + out), 0, -ALONG + k * period + z);
        dummy.rotation.y = 0;
        dummy.updateMatrix();
        mesh.setMatrixAt(i++, dummy.matrix);
      }
    }
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    group.add(mesh);
    return { mesh, period };
  };
  const lanterns = set(stoneLantern(), stone, 2 * LANTERN_GAP, [[1, 0.75, rand() * 40], [-1, 0.85, LANTERN_GAP + rand() * 40]]);
  const fences = set(fence(), bamboo, 2 * FENCE_GAP, [[1, 0.5, 30], [1, 0.5, 30 + FENCE_RUN], [-1, 0.55, 30 + FENCE_GAP]]);
  root.add(group);
  return { group, materials: [stone, bamboo], sets: [lanterns, fences] };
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
  trees: CHERRIES,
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
