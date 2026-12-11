// A dev-only studio for the two people. Build: node tools/studio.mjs <out.html>.
// ?mode=ref&who=her|him|casual: standing as in ref/character-reference.png, the camera
// fitted to the picture's landmarks (open it at 736x1308 to compare pixel for pixel).
// ?mode=sheet&who=...: front, three-quarter, side and back, and the head from four angles.
import * as THREE from 'three';
import { V, HER, HIM, HIM_CASUAL, buildFigure, torsoPoint, shoulderOf } from '../src/figure.js';

const q = new URLSearchParams(location.search);
const mode = q.get('mode') ?? 'ref';
const plan = { her: HER, him: HIM, casual: HIM_CASUAL }[q.get('who') ?? 'her'];
const W = innerWidth;
const H = innerHeight;
const PW = 736;
const PH = 1308;
const deg = THREE.MathUtils.degToRad;

// Standing, arms loose, feet apart. p holds what the picture fit may move.
function standing(p) {
  const hipY = plan.thigh + plan.shin + plan.ankle - 0.004;
  const torso = new THREE.Matrix4().makeTranslation(0, hipY, 0);
  const neck = V(0, plan.torso[plan.torso.length - 1].h + hipY, 0);
  const head = neck.clone().add(V(0, 0.032, -0.008));
  const legs = {};
  const arms = {};
  for (const s of [-1, 1]) {
    const [ax, az, yaw] = s > 0 ? [p.rx, p.rz, p.rt] : [p.lx, p.lz, p.lt];
    const hip = V(s * plan.hipX, hipY, 0);
    const ankle = V(s * ax, plan.ankle, az);
    const knee = hip.clone().lerp(ankle, plan.thigh / (plan.thigh + plan.shin)).add(V(0, 0, -0.018));
    legs[s] = { knee, ankle, toe: V(Math.sin(s * yaw), 0, -Math.cos(yaw)) };
    const shoulder = shoulderOf(plan, torso, s);
    const k = plan.arm[0].rx / HER.arm[0].rx > 1.2 ? 1.1 : 1;
    const elbow = shoulder.clone().add(V(s * p.ex, -0.251, p.ez).multiplyScalar(k));
    const wrist = elbow.clone().add(V(s * p.wx, -0.224, p.wz).multiplyScalar(k));
    arms[s] = { elbow, wrist, finger: V(s * 0.08, -1, -0.14), palm: s > 0 ? V(-0.9, -0.1, 0.42) : V(0.62, -0.1, -0.7), grip: 'relaxed' };
  }
  return { torso, legs, arms, head, headTurn: new THREE.Quaternion().setFromEuler(new THREE.Euler(deg(p.hp), deg(p.hy), 0, 'YXZ')) };
}

// Where the picture's features sit on the figure (her space, before its turn).
function landmarks(p) {
  const pose = standing(p);
  const M = pose.torso;
  const head = (x, y, z) => V(x, y - 0.07, z - 0.025).multiplyScalar(plan.headScale).applyQuaternion(pose.headTurn).add(V(0, 0.07, 0.025)).add(pose.head);
  const t = (phi, h, off = 0.008) => torsoPoint(plan, deg(phi), h, off).applyMatrix4(M);
  const R = pose.legs[1];
  const L = pose.legs[-1];
  const sock = (leg) => leg.knee.clone().lerp(leg.ankle, plan.bootTop - 1.165);
  const foot = (leg, u, y) => leg.ankle.clone().add(leg.toe.clone().multiplyScalar(u * plan.foot)).setY(y);
  return {
    hairTop: head(0, plan.crown + plan.hair.thick, 0.0),
    chin: head(0, 0.004, -plan.head[0].zf),
    nose: head(0, plan.head[3].y, -plan.head[3].zf - plan.nose[3]),
    hairBack: head(0, 0.1, plan.head[4].zb + plan.hair.thick),
    earR: head(0.08, 0.09, 0.012),
    shoulderR: shoulderOf(plan, M, 1).add(V(0.042, 0.012, 0)),
    vBottom: t(0, plan.top.edge[0][1]),
    bust: t(-34, 0.29),
    buckle: t(0, plan.belt, 0.016),
    crotch: V(0, plan.crotch, 0).applyMatrix4(M),
    elbowR: pose.arms[1].elbow,
    wristR: pose.arms[1].wrist,
    wristL: pose.arms[-1].wrist,
    kneeR: R.knee,
    kneeL: L.knee,
    sockR: sock(R),
    sockL: sock(L),
    toeR: foot(R, 0.2, 0.035),
    heelR: foot(R, -0.06, 0.012),
    toeL: foot(L, 0.2, 0.035),
    heelL: foot(L, -0.06, 0.012),
  };
}

// The same features in the picture, in its pixels.
const PICTURE = {
  hairTop: [428, 47], chin: [452, 195], nose: [480, 150], hairBack: [364, 124], earR: [381, 127], shoulderR: [306, 258], vBottom: [463, 300], bust: [508, 322],
  buckle: [463, 519], crotch: [437, 576], elbowR: [313, 455], wristR: [320, 598], wristL: [552, 585],
  kneeR: [351, 826], kneeL: [471, 802], sockR: [310, 920], sockL: [470, 886],
  toeR: [366, 1245], heelR: [240, 1215], toeL: [581, 1172], heelL: [454, 1150],
};

function cameraFor(p) {
  const cam = new THREE.PerspectiveCamera(p.fov, PW / PH, 0.05, 60);
  cam.position.set(p.cx, p.cy, -p.dist);
  cam.lookAt(p.cx, p.ty, 0);
  cam.updateMatrixWorld();
  return cam;
}

function residuals(p) {
  const cam = cameraFor(p);
  const turn = new THREE.Matrix4().makeRotationY(deg(p.turn));
  const out = [];
  const lm = landmarks(p);
  for (const [name, [px, py]] of Object.entries(PICTURE)) {
    const s = lm[name].clone().applyMatrix4(turn).project(cam);
    out.push(((s.x + 1) / 2) * PW - px, ((1 - s.y) / 2) * PH - py);
  }
  // Soft priors keep the pose natural and the camera plausible (pixels per unit off).
  for (const [k, [mean, weight]] of Object.entries(PRIOR)) out.push((p[k] - mean) * weight);
  return out;
}

const PRIOR = {
  turn: [35, 0.3], dist: [4.2, 8], fov: [24, 1], cy: [1.1, 20], ty: [0.86, 20], cx: [0, 10],
  rx: [0.15, 80], rz: [-0.06, 60], lx: [0.13, 80], lz: [0.05, 60], rt: [0.2, 20], lt: [0.2, 20],
  ex: [0.05, 200], ez: [0.0, 200], wx: [0.02, 200], wz: [-0.04, 200], hy: [25, 0.15], hp: [0, 0.5],
};

// Levenberg-Marquardt with a numeric Jacobian.
function fit() {
  const keys = Object.keys(PRIOR);
  let p = Object.fromEntries(keys.map((k) => [k, PRIOR[k][0]]));
  const sq = (r) => r.reduce((s, v) => s + v * v, 0);
  let r = residuals(p);
  let lambda = 1e-2;
  for (let it = 0; it < 80; it++) {
    const J = keys.map((k) => {
      const h = 1e-4;
      const r2 = residuals({ ...p, [k]: p[k] + h });
      return r2.map((v, i) => (v - r[i]) / h);
    });
    const n = keys.length;
    const A = Array.from({ length: n }, (_, i) => Array.from({ length: n + 1 }, (_, j) => {
      if (j === n) return -J[i].reduce((s, v, m) => s + v * r[m], 0);
      return J[i].reduce((s, v, m) => s + v * J[j][m], 0);
    }));
    for (let i = 0; i < n; i++) A[i][i] *= 1 + lambda;
    for (let i = 0; i < n; i++) {
      for (let k = i + 1; k < n; k++) {
        const f = A[k][i] / A[i][i];
        for (let j = i; j <= n; j++) A[k][j] -= f * A[i][j];
      }
    }
    const d = new Array(n).fill(0);
    for (let i = n - 1; i >= 0; i--) {
      let s = A[i][n];
      for (let j = i + 1; j < n; j++) s -= A[i][j] * d[j];
      d[i] = s / A[i][i];
    }
    const next = Object.fromEntries(keys.map((k, i) => [k, p[k] + d[i]]));
    const rn = residuals(next);
    if (sq(rn) < sq(r)) {
      p = next;
      r = rn;
      lambda = Math.max(1e-5, lambda / 3);
    } else lambda *= 6;
  }
  const n = Object.keys(PICTURE).length;
  const miss = {};
  Object.keys(PICTURE).forEach((k, i) => { miss[k] = [Math.round(r[2 * i]), Math.round(r[2 * i + 1])]; });
  const rms = Math.sqrt(r.slice(0, 2 * n).reduce((s, v) => s + v * v, 0) / n);
  return { p, miss, rms: Math.round(rms * 10) / 10 };
}

// ---- The scene: a lavender studio. --------------------------------------------------

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(devicePixelRatio);
renderer.setSize(W, H);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.style.margin = 0;
document.body.appendChild(renderer.domElement);

const backdrop = document.createElement('canvas');
backdrop.width = 4;
backdrop.height = 256;
const g = backdrop.getContext('2d');
const grad = g.createLinearGradient(0, 0, 0, 256);
for (const [at, c] of [[0, '#c9c3da'], [0.5, '#abaacc'], [0.8, '#9e9fc4'], [1, '#8b8db4']]) grad.addColorStop(at, c);
g.fillStyle = grad;
g.fillRect(0, 0, 4, 256);
const bg = new THREE.CanvasTexture(backdrop);
bg.colorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = bg;
scene.add(new THREE.HemisphereLight('#ece8ff', '#9a82ac', 2.15));
const fill = new THREE.DirectionalLight('#bfaef0', 0.45);
fill.position.set(3, 1.2, -1.2);
scene.add(fill);
const key = new THREE.DirectionalLight('#ffe2d8', 2.1);
key.position.set(-1.7, 3.2, -2.9);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
Object.assign(key.shadow.camera, { left: -2, right: 2, top: 2.4, bottom: -1, near: 0.5, far: 10 });
key.shadow.bias = -0.0004;
key.shadow.normalBias = 0.012;
key.shadow.radius = 9;
scene.add(key);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), new THREE.ShadowMaterial({ opacity: 0.15 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

const t0 = performance.now();
const best = fit();
const fig = buildFigure(plan, standing(best.p));
fig.root.rotation.y = deg(best.p.turn);
scene.add(fig.root);
let triangles = 0;
fig.root.traverse((o) => { if (o.isMesh) triangles += o.geometry.attributes.position.count / 3; });

if (mode === 'ref') {
  renderer.render(scene, cameraFor(best.p));
} else {
  // Front, three-quarter, side, back, and a head close-up from four angles.
  const hipY = plan.thigh + plan.shin + plan.ankle;
  const headY = hipY + plan.torso[plan.torso.length - 1].h + 0.13;
  const views = [0, 35, 90, 180].map((a) => ({ a, y: 0.9, at: 0.86, dist: 4.6, fov: 24 }))
    .concat([20, -55, 90, 160].map((a) => ({ a, y: headY, at: headY, dist: 1.25, fov: 24 })));
  const cw = W / 4;
  const ch = H / 2;
  renderer.setScissorTest(true);
  views.forEach((v, i) => {
    fig.root.rotation.y = deg(v.a);
    const cam = new THREE.PerspectiveCamera(v.fov, cw / ch, 0.05, 60);
    cam.position.set(0, v.y, -v.dist);
    cam.lookAt(0, v.at, 0);
    const x = (i % 4) * cw;
    const y = H - (Math.floor(i / 4) + 1) * ch;
    renderer.setViewport(x, y, cw, ch);
    renderer.setScissor(x, y, cw, ch);
    renderer.render(scene, cam);
  });
}
window.__studio = {
  done: true, ms: Math.round(performance.now() - t0), triangles, rms: best.rms, miss: best.miss,
  fit: Object.fromEntries(Object.entries(best.p).map(([k, v]) => [k, Math.round(v * 1000) / 1000])),
};
