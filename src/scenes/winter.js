// A clear, cold night in a Swedish winter, on the day's road through the day's forest: the same trunks, with snow on their
// boughs and over the ground, a ploughed road of packed snow with banks and marker sticks, a low moon, stars, a faint
// northern light, snow falling, and the car's lamps on. Everything that makes this scene is here.
import * as THREE from 'three';
import { canvasTexture, rng } from '../util.js';
import { wrapped } from '../tile.js';
import { ROAD_X, ROAD_W } from '../world.js';
import { uniforms as lamps, CAR_FRAME, BEAM } from '../lamps.js';

const HORIZON = '#1b2740';
const MID = '#121d37';
const ZENITH = '#060b1c';
const DEPTH = '#0b101b'; // what the far of the forest falls off to

// ---- The sky: a deep blue gradient, the moon's glow round it and a slow, faint northern light, in one dome.
const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const SKY_FRAG = /* glsl */ `
uniform vec3 horizon;
uniform vec3 mid;
uniform vec3 zenith;
uniform vec3 moonDir;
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
  vec3 c = mix(horizon, mid, smoothstep(0.01, 0.2, h));
  c = mix(c, zenith, smoothstep(0.18, 0.75, h));
  // The northern light: green curtains low in the north (ahead and to the right), their feet bright and their tops
  // fading into red-violet, folding slowly.
  // Only where the curtains can be: the sky is drawn over the whole view before anything covers it.
  if (h > 0.04 && h < 0.6 && d.z < 0.6 * d.x + 0.3) {
    float az = atan(d.x, -d.z);
    float fold = az * 3.0 + noise(vec2(az * 2.0, time * 0.02)) * 2.6;
    float foot = 0.13 + 0.07 * sin(fold * 1.3 + time * 0.03) + 0.04 * noise(vec2(fold * 2.0, time * 0.025));
    float up = h - foot;
    float curtain = smoothstep(-0.04, 0.09, up) * exp(-max(up, 0.0) * 8.5);
    float band = noise(vec2(fold * 9.0, time * 0.05));
    float rays = 0.16 + 1.5 * band * band * (0.5 + noise(vec2(fold * 23.0, time * 0.04)));
    float where = smoothstep(-0.5, 0.15, az) * (1.0 - smoothstep(0.9, 1.9, az)) * (0.35 + 0.65 * noise(vec2(fold * 0.8, 3.0 + time * 0.015)));
    vec3 green = mix(vec3(0.015, 0.2, 0.1), vec3(0.07, 0.03, 0.11), smoothstep(0.03, 0.26, up));
    c += green * curtain * rays * where;
  }
  float m = max(dot(d, moonDir), 0.0);
  c += vec3(0.05, 0.075, 0.13) * pow(m, 60.0) + vec3(0.09, 0.12, 0.17) * pow(m, 900.0) + vec3(0.012, 0.02, 0.045) * pow(m, 6.0);
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
  gl_FragColor.rgb += (hash(gl_FragCoord.xy) - 0.5) / 255.0; // so the gradient does not band
}`;

function sky(radius) {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      horizon: { value: new THREE.Color(HORIZON) }, mid: { value: new THREE.Color(MID) }, zenith: { value: new THREE.Color(ZENITH) },
      moonDir: { value: new THREE.Vector3(0, 1, 0) }, time: { value: 0 },
    },
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 40, 20), material);
  mesh.name = 'sky';
  return mesh;
}

// The moon's face: a pale disc with the grey seas on it.
function moonTexture() {
  return canvasTexture(256, 256, (g) => {
    const rand = rng(31);
    g.fillStyle = '#eef2fb';
    g.beginPath();
    g.arc(128, 128, 126, 0, 6.2832);
    g.fill();
    g.save();
    g.clip();
    for (const [x, y, r, a] of [[92, 80, 34, 0.5], [140, 70, 24, 0.45], [158, 112, 30, 0.45], [96, 132, 22, 0.35], [70, 112, 26, 0.4], [178, 148, 18, 0.35], [124, 176, 16, 0.25]]) {
      for (let i = 0; i < 9; i++) {
        g.fillStyle = `rgba(128,140,168,${a / 4})`;
        g.beginPath();
        g.arc(x + (rand() - 0.5) * r, y + (rand() - 0.5) * r, r * (0.4 + rand() * 0.5), 0, 6.2832);
        g.fill();
      }
    }
    const edge = g.createRadialGradient(128, 128, 60, 128, 128, 126);
    edge.addColorStop(0, 'rgba(150,165,200,0)');
    edge.addColorStop(1, 'rgba(150,165,200,0.35)');
    g.fillStyle = edge;
    g.fillRect(0, 0, 256, 256);
    g.restore();
  });
}

// ---- Stars: fixed in the sky, each at least a few pixels of soft light, so that none flickers or crawls.
function stars(radius) {
  const rand = rng(57);
  const n = 1100;
  const at = new Float32Array(n * 3);
  const look = new Float32Array(n * 2); // size (CSS px), brightness
  for (let i = 0; i < n; i++) {
    const y = 0.07 + 0.93 * rand();
    const a = rand() * 6.2832;
    const r = Math.sqrt(1 - y * y);
    at.set([Math.cos(a) * r * radius * 0.98, y * radius * 0.98, Math.sin(a) * r * radius * 0.98], i * 3);
    const big = rand() ** 5;
    look.set([1.5 + big * 1.9, (0.22 + 0.45 * rand() + 0.4 * big) * Math.min(1, (y - 0.05) * 5)], i * 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(at, 3));
  g.setAttribute('shine', new THREE.BufferAttribute(look, 2));
  const material = new THREE.ShaderMaterial({
    uniforms: { ratio: { value: 1 } },
    vertexShader: /* glsl */ `
attribute vec2 shine;
uniform float ratio;
varying float vBright;
void main() {
  vBright = shine.y;
  gl_PointSize = max(2.0, shine.x * ratio);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
    fragmentShader: /* glsl */ `
varying float vBright;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  gl_FragColor = vec4(0.82, 0.88, 1.0, vBright * (1.0 - smoothstep(0.35, 1.0, d)));
}`,
    transparent: true,
    depthWrite: false,
  });
  const points = new THREE.Points(g, material);
  points.name = 'stars';
  points.renderOrder = -9;
  points.frustumCulled = false;
  points.onBeforeRender = (renderer) => {
    material.uniforms.ratio.value = renderer.getRenderTarget() ? 1 : renderer.getPixelRatio();
  };
  return points;
}

// ---- The road: snow and ice packed hard by the plough and the traffic, with two darker wheel tracks in each lane.
const ROAD_TILE = 48; // as src/world.js lays it

function roadSnow(rand) {
  return (ctx, w, h) => {
    const pxm = w / ROAD_W;
    ctx.fillStyle = '#aab6cc';
    ctx.fillRect(0, 0, w, h);
    const tiled = (x, y, r, fn) => wrapped(rand, w, h, x, y, r, (xx, yy) => fn(xx - x, yy - y), false);
    const blot = (x, y, rx, ry, colour) => tiled(x, y, Math.max(rx, ry), (dx, dy) => {
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.ellipse(x + dx, y + dy, rx, ry, 0, 0, 6.2832);
      ctx.fill();
    });
    for (let i = 0; i < 1100; i++) {
      const r = 6 + rand() * 26;
      blot(rand() * w, rand() * h, r, r * (1.5 + rand() * 3), rand() < 0.5 ? 'rgba(232,238,250,0.09)' : 'rgba(96,108,138,0.08)');
    }
    // Sines whose lengths divide the tile, so the tracks' wander repeats with it.
    const waves = [2, 5, 11, 23].map((n) => [n, rand() * 6.283, 0.5 / Math.sqrt(n)]);
    const wobble = (y) => waves.reduce((s, [n, p, a]) => s + a * Math.sin((n * y * 6.283) / h + p), 0) / 0.83;
    for (const lane of [1.75, 5.25]) {
      for (let y = 0; y < h; y += 6) {
        for (const off of [-0.8, 0.8]) {
          const cx = (lane + off + wobble(y) * 0.07) * pxm;
          const half = (0.36 + 0.05 * wobble(y * 3 + 200)) * pxm;
          const g = ctx.createLinearGradient(cx - half, 0, cx + half, 0);
          const deep = 0.62 + 0.14 * wobble(y * 2 + off * 500);
          g.addColorStop(0, 'rgba(52,62,86,0)');
          g.addColorStop(0.28, `rgba(52,62,86,${deep})`);
          g.addColorStop(0.72, `rgba(52,62,86,${deep})`);
          g.addColorStop(1, 'rgba(52,62,86,0)');
          ctx.fillStyle = g;
          ctx.fillRect(cx - half, y, 2 * half, 6);
        }
      }
      // Ice polished in the tracks, and tread left along them.
      for (let i = 0; i < 240; i++) {
        const x = (lane + (rand() < 0.5 ? -0.8 : 0.8) + (rand() - 0.5) * 0.45) * pxm;
        blot(x, rand() * h, 1 + rand() * 2.5, 14 + rand() * 60, rand() < 0.55 ? 'rgba(206,220,246,0.14)' : 'rgba(30,38,60,0.18)');
      }
    }
    // The ridge of loose snow between the lanes and at the sides.
    for (const [x, half, a] of [[3.5, 0.34, 0.55], [0.15, 0.4, 0.8], [6.85, 0.4, 0.8]]) {
      const g = ctx.createLinearGradient((x - half) * pxm, 0, (x + half) * pxm, 0);
      g.addColorStop(0, 'rgba(226,234,248,0)');
      g.addColorStop(0.5, `rgba(226,234,248,${a})`);
      g.addColorStop(1, 'rgba(226,234,248,0)');
      ctx.fillStyle = g;
      ctx.fillRect((x - half) * pxm, 0, 2 * half * pxm, h);
      for (let i = 0; i < 700; i++) blot((x + (rand() - 0.5) * half * 2) * pxm, rand() * h, 1 + rand() * 3, 1.5 + rand() * 7, 'rgba(238,244,255,0.3)');
    }
    for (let i = 0; i < 9000; i++) {
      ctx.fillStyle = rand() < 0.5 ? 'rgba(240,245,255,0.34)' : 'rgba(58,70,100,0.3)';
      ctx.fillRect(rand() * w, rand() * h, 1 + rand() * 2, 2 + rand() * (ROAD_TILE / 8));
    }
  };
}

// Snow lying: nearly white, with soft hollows and a fine grain. Drawn wrapped both ways.
const snowField = (base, hollows, grains) => (rand) => (ctx, w, h) => {
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < hollows; i++) {
    const x = rand() * w, y = rand() * h, r = 14 + rand() * 70;
    const colour = rand() < 0.5 ? '120,140,188' : '240,245,255';
    wrapped(rand, w, h, x, y, r, (xx, yy) => {
      const g = ctx.createRadialGradient(xx, yy, 0, xx, yy, r);
      g.addColorStop(0, `rgba(${colour},0.14)`);
      g.addColorStop(1, `rgba(${colour},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(xx - r, yy - r, 2 * r, 2 * r);
    });
  }
  for (let i = 0; i < grains; i++) {
    ctx.fillStyle = rand() < 0.5 ? 'rgba(255,255,255,0.5)' : 'rgba(128,146,190,0.35)';
    ctx.fillRect(rand() * w, rand() * h, 2, 2);
  }
};

// The soft blue patches many metres across on the ground: where the snow has drifted and where it lies thin.
const patches = (rand) => (ctx, w, h) => {
  for (let i = 0; i < 90; i++) {
    const x = rand() * w, y = rand() * h, r = 40 + rand() * 150;
    const colour = rand() < 0.62 ? '50,66,108' : '150,168,206';
    wrapped(rand, w, h, x, y, r, (xx, yy) => {
      const g = ctx.createRadialGradient(xx, yy, 0, xx, yy, r);
      g.addColorStop(0, `rgba(${colour},0.3)`);
      g.addColorStop(1, `rgba(${colour},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(xx - r, yy - r, 2 * r, 2 * r);
    });
  }
};

// ---- The ploughed banks along both edges, and the marker sticks standing in them.
const BANK_PERIOD = 30; // metres the banks' lumps take to come round
const BANK_HALF = 690;
const BANK_STEP = 1.25;
// Across a bank, from the road's edge outwards: [metres from the road's edge, height, how much it is lumped].
const PROFILE = [[-0.12, -0.01, 0], [0.1, 0.13, 0.5], [0.36, 0.36, 1], [0.7, 0.44, 1], [1.05, 0.34, 0.9], [1.4, 0.14, 0.6], [1.8, -0.035, 0]];

function banks(root) {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  const group = new THREE.Group();
  const steps = Math.round((2 * BANK_HALF) / BANK_STEP);
  const per = Math.round(BANK_PERIOD / BANK_STEP);
  const white = new THREE.Color('#c9d3ea'), road = new THREE.Color('#8e9ab4'), c = new THREE.Color();
  for (const side of [-1, 1]) {
    const rand = rng(side < 0 ? 201 : 202);
    const lumps = Array.from({ length: per }, () => PROFILE.map(() => [rand(), rand(), rand()]));
    const pos = [], col = [], index = [];
    for (let i = 0; i <= steps; i++) {
      const l = lumps[i % per];
      const swell = 0.85 + 0.2 * Math.sin((i % per) / per * 6.2832 * 2 + side) + 0.12 * Math.sin((i % per) / per * 6.2832 * 5);
      PROFILE.forEach(([out, high, rough], k) => {
        const [a, b, d] = l[k];
        pos.push(side * (ROAD_W / 2 + out + (a - 0.5) * 0.16 * rough), high * swell + (b - 0.5) * 0.11 * rough, -BANK_HALF + i * BANK_STEP);
        c.copy(white).lerp(road, k < 2 ? 0.8 - k * 0.3 : 0).multiplyScalar(0.92 + d * 0.16);
        col.push(c.r, c.g, c.b);
      });
      if (i === steps) break;
      for (let k = 0; k < PROFILE.length - 1; k++) {
        const p = i * PROFILE.length + k, q = p + PROFILE.length;
        if (side > 0) index.push(p, q, p + 1, p + 1, q, q + 1);
        else index.push(p, p + 1, q, p + 1, q + 1, q);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, material);
    m.position.x = ROAD_X;
    m.receiveShadow = true;
    group.add(m);
  }
  root.add(group);
  return { group, material };
}

const STICK_GAP = 14; // metres between the sticks on each side
const STICK_OUT = 0.72; // metres from the road's edge
const STICK_H = 1.35;

function sticks(root) {
  const group = new THREE.Group();
  const n = 80;
  const pole = new THREE.CylinderGeometry(0.014, 0.022, STICK_H, 5).translate(0, STICK_H / 2, 0);
  const band = new THREE.CylinderGeometry(0.042, 0.042, 0.24, 8).translate(0, STICK_H - 0.16, 0);
  const poleMat = new THREE.MeshLambertMaterial({ color: '#a8431c' });
  // The reflecting band sends the car's own light straight back: dim until the beam finds it.
  const bandMat = new THREE.ShaderMaterial({
    uniforms: { lampCar: lamps.lampCar, lampTurn: lamps.lampTurn, lampPitch: lamps.lampPitch, lampBeam: lamps.lampBeam, lampTail: lamps.lampTail },
    vertexShader: /* glsl */ `
uniform vec3 lampBeam;
uniform vec3 lampTail;
varying vec3 vColour;
${CAR_FRAME}
${BEAM}
void main() {
  vec4 at = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vec3 q = inCar(at.xyz);
  float found = beamAt(vec3(q.x * 0.5, ${(0.3).toFixed(1)}, q.z));
  float haze = 1.0 - smoothstep(90.0, 320.0, distance(at.xyz, cameraPosition));
  vColour = vec3(0.09, 0.1, 0.13) * (0.4 + 0.6 * haze) + vec3(1.0, 0.86, 0.5) * min(1.0, found * 5.0) * haze + vec3(1.0, 0.05, 0.02) * tailAt(q) * 1.5;
  gl_Position = projectionMatrix * viewMatrix * at;
}`,
    fragmentShader: /* glsl */ `
varying vec3 vColour;
void main() {
  gl_FragColor = vec4(vColour, 1.0);
  #include <colorspace_fragment>
}`,
  });
  const rand = rng(203);
  const poles = new THREE.InstancedMesh(pole, poleMat, n * 2);
  const bands = new THREE.InstancedMesh(band, bandMat, n * 2);
  const dummy = new THREE.Object3D();
  let i = 0;
  for (const side of [-1, 1]) {
    for (let k = 0; k < n; k++, i++) {
      dummy.position.set(ROAD_X + side * (ROAD_W / 2 + STICK_OUT + (rand() - 0.5) * 0.12), 0.08, (k - n / 2) * STICK_GAP + (side > 0 ? STICK_GAP / 2 : 0));
      dummy.rotation.set((rand() - 0.5) * 0.09, rand() * 6.28, (rand() - 0.5) * 0.09);
      dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix);
      bands.setMatrixAt(i, dummy.matrix);
    }
  }
  for (const m of [poles, bands]) {
    m.frustumCulled = false;
    group.add(m);
  }
  root.add(group);
  return { group, material: poleMat };
}

function extras({ root, sunDir, radius }) {
  const dome = root.getObjectByName('sky');
  dome.material.uniforms.moonDir.value.copy(sunDir);
  root.add(stars(radius));
  const bank = banks(root);
  const marker = sticks(root);
  let ran = 0;
  return {
    lit: [bank.material, marker.material],
    scroll(metres, dt) {
      ran += metres;
      bank.group.position.z = ran % BANK_PERIOD;
      marker.group.position.z = ran % STICK_GAP;
      dome.material.uniforms.time.value += dt;
    },
  };
}

export const WINTER = {
  id: 'winter',
  // What src/world.js builds with: see there for what a scene that says nothing gets.
  world: {
    fog: { color: DEPTH, near: 26, far: 320 },
    sky,
    sun: { color: '#bccbe8', intensity: 1.85, elevation: 24, azimuth: 7, shadowMap: 1024, disc: { radius: 19, color: '#ffffff', map: moonTexture } },
    hemi: { sky: '#66789e', ground: '#1f2430', intensity: 1.15 },
    hills: '#1a2640',
    wall: '#090d16',
    clouds: 0,
    paint: {
      road: roadSnow,
      gravel: snowField('#b9c4dc', 60, 3000),
      moss: snowField('#c6d0e8', 240, 9000),
      patches,
      edge: null,
    },
    extras,
  },
  reflect: {
    sky: { top: '#0a1230', mid: '#24345e', ground: '#3a4668' },
    gloss: { dome: [0.014, 0.024, 0.062], floor: [0.05, 0.065, 0.11], strips: 0.07 },
  },
  // The car's lamps (src/scenes/dress.js): the headlights' and tail lights' colour and strength, the lamps in the cabin
  // ([at, towards, reach (m), colour, strength, half angle (degrees; 180: all round)], in the body's own frame), and how
  // much of its daytime shade the shell's lining keeps.
  night: {
    beam: [1.0, 0.79, 0.52, 2.5],
    tail: [1.0, 0.025, 0.004, 0.13],
    trees: 2.6, // how much more of the headlights the boughs and trunks beside the road catch than their angle gives
    mirrors: 1.7, // the door and rear mirrors show a dark road: lifted a little
    cabin: [
      // the passenger's reading lamp over her door, on her lap, the glove box and the console
      [[0.5, 1.26, 0.42], [-0.15, -0.75, -0.64], 1.35, [1.0, 0.76, 0.5], 0.62, 58],
      // what the instruments throw back on the driver's face and hands
      [[-0.3, 0.9, -0.1], [-0.15, 0.45, 0.88], 1.05, [1.0, 0.74, 0.5], 0.62, 75],
      // a dim amber lamp low under the dash, for the pedals and the console's switches
      [[0.16, 0.66, -0.08], [0.0, -0.6, 0.3], 1.1, [1.0, 0.62, 0.32], 0.46, 180],
      // a faint light under the roof behind them, on the shelf and the books
      [[0.02, 1.24, 0.5], [0.0, -0.8, 0.5], 1.0, [0.72, 0.8, 1.0], 0.2, 180],
    ],
    lining: 0.2,
    dials: 1.15,
    needle: '#d8420c',
  },
  // `shade` and `keep`: how much of its light and of its green a needle keeps under the night. `dry`: the colour of what
  // stands out of the snow on the ground, last summer's grass, with snow on its tips; `floor`: how many of the floor's
  // plants stand out of it at all.
  snow: { colour: '#c6d0e2', frost: '#4f5c7c', shade: 0.42, keep: 0.3, dry: '#b09258', floor: 0.3 },
  falling: {
    speed: 80 / 3.6, fall: 1.15, drift: 0.32, shutter: 0.0035, tint: '#a2adc8', beamGlow: 1.15,
    layers: [
      // near the car: what streams past the windows
      { count: 800, box: [-7, 7, 0, 5.5, -13, 9], size: 0.017, opacity: 0.85 },
      // the middle of it: what makes it read as steady snowfall from every window
      { count: 4200, box: [-13, 13, 0, 8, -28, 14], size: 0.023, opacity: 1 },
      // further out: the depth of it, down the road and into the trees
      { count: 6000, box: [-24, 24, 0, 13, -55, 22], size: 0.034, opacity: 0.8 },
    ],
    wake: { count: 420, size: 0.022, opacity: 0.55 },
  },
};
