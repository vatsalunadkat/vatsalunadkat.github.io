// The two people in their seats: the figures of figure.js posed in car-body space
// (+x right, the passenger's side; +y up; -z forward).
import * as THREE from 'three';
import { std, box, solveIK, damp, wobble, deg, rng } from './util.js';
import { V, HER, HIM_CASUAL as HIM, buildFigure, shoulderOf } from './figure.js';
import { harnessAnchors } from './interior.js';

const FLOOR = 0.27;

// A torso sitting on `hip`: reclined into the seat back, leaning (+ is toward the left).
const seatedTorso = (hip, recline, lean) => new THREE.Matrix4().compose(
  hip,
  new THREE.Quaternion().setFromEuler(new THREE.Euler(deg(recline), 0, deg(lean), 'ZXY')),
  V(1, 1, 1),
);

// Chin height on the head's axis, held upright over the reclined neck.
const headOn = (plan, torso, offset) => V(0, plan.torso.at(-1).h, 0).applyMatrix4(torso).add(offset);

// Both legs, feet flat on the floor, knees up.
function seatedLegs(plan, torso, x0, apart, ankleZ, splay) {
  const legs = {};
  for (const s of [-1, 1]) {
    const hip = V(s * plan.hipX, 0, 0).applyMatrix4(torso);
    const knee = V();
    const ankle = V();
    solveIK(hip, V(x0 + s * apart, FLOOR + plan.ankle, ankleZ), plan.thigh, plan.shin, V(s * splay, 1, 0).normalize(), knee, ankle);
    legs[s] = { knee, ankle, toe: V(s * 0.14, 0, -1) };
  }
  return legs;
}

// ---- The driver: relaxed, both hands on the wheel. -----------------------------

export function buildDriver(body, interior) {
  const torso = seatedTorso(V(-0.38, 0.49, 0.49), 14, 3);

  // Both hands on the wheel, either side of the top: the palm on the outside of the rim,
  // the fingers going over it, away from him. Read from the wheel, so they turn with it.
  const inv = new THREE.Matrix4();
  const toBody = new THREE.Matrix4();
  const rot = new THREE.Quaternion();
  const at = deg(72); // each hand's angle from the top of the ring
  const hands = {};
  for (const s of [-1, 1]) {
    const shoulder = shoulderOf(HIM, torso, s);
    const pole = V(s * 0.45, -0.85, 0.25).normalize(); // elbows low, a little out
    hands[s] = { shoulder, pole, elbow: V(), wrist: V(), finger: V(), palm: V() };
  }
  const readWheel = () => {
    interior.wheel.updateWorldMatrix(true, false);
    body.updateWorldMatrix(true, false);
    toBody.copy(inv.copy(body.matrixWorld).invert()).multiply(interior.wheel.matrixWorld);
    rot.setFromRotationMatrix(toBody);
    for (const s of [-1, 1]) {
      const h = hands[s];
      h.finger.set(-s * Math.cos(at) * 0.5, Math.sin(at) * 0.5, -1).normalize().applyQuaternion(rot);
      h.palm.set(-s * Math.sin(at), -Math.cos(at), 0).applyQuaternion(rot);
      h.palm.addScaledVector(h.finger, -h.palm.dot(h.finger)).normalize();
      const rim = V(s * Math.sin(at), Math.cos(at), 0).multiplyScalar(interior.wheelRadius).applyMatrix4(toBody);
      // The rim lies in the hand just past the knuckles.
      rim.addScaledVector(h.finger, -0.078 * HIM.hand).addScaledVector(h.palm, -0.031 * HIM.hand);
      solveIK(h.shoulder, rim, 0.31, 0.29, h.pole, h.elbow, h.wrist);
      if (h.wrist.distanceTo(rim) > 0.002) console.warn('driver hand out of reach', s);
    }
  };
  readWheel();
  const arm = ({ elbow, wrist, finger, palm }) => (
    { elbow: elbow.clone(), wrist: wrist.clone(), finger: finger.clone(), palm: palm.clone(), grip: 'wheel' });

  const p = buildFigure(HIM, {
    torso,
    head: headOn(HIM, torso, V(0, 0.034, -0.03)),
    legs: seatedLegs(HIM, torso, -0.38, 0.14, -0.36, 0.55),
    harness: harnessAnchors(-0.38),
    arms: { [-1]: arm(hands[-1]), [1]: arm(hands[1]) },
  });
  body.add(p.root);

  const rand = rng(99);
  const targets = {
    road: [0, 0],
    sideMirror: [deg(27), deg(-6)],
    rearMirror: [deg(-36), deg(7)],
    passenger: [deg(-70), deg(-4)],
    roadSide: [deg(14), deg(-2)],
  };
  const state = { target: 'road', until: 2, yaw: 0, pitch: 0, visits: {} };

  function update(t, dt) {
    // Choose where to look next.
    if (t >= state.until) {
      if (state.target !== 'road') {
        state.target = 'road';
        state.until = t + 2 + rand() * 6;
      } else {
        const r = rand();
        state.target = r < 0.3 ? 'sideMirror' : r < 0.55 ? 'rearMirror' : r < 0.8 ? 'passenger' : 'roadSide';
        state.until = t + 0.5 + rand() * 1.1;
      }
      state.visits[state.target] = (state.visits[state.target] || 0) + 1;
    }
    const [ty, tp] = targets[state.target];
    state.yaw = damp(state.yaw, ty, 7, dt);
    state.pitch = damp(state.pitch, tp, 7, dt);
    p.turnHead(state.yaw, state.pitch);
    // Small steering moves; both hands stay on the wheel.
    interior.wheel.rotation.z = deg(3) * wobble(t * 0.35, 7);
    readWheel();
    for (const k of [-1, 1]) p.setArm(k, hands[k].elbow, hands[k].wrist);
  }
  return { person: p, update, state };
}

// ---- The passenger: relaxed, a book on her lap; her head follows the player's look. ----

export function buildPassenger(body) {
  const x0 = 0.38;
  const torso = seatedTorso(V(x0, 0.5, 0.5), 15, -2);

  // A closed paperback held in both hands on her lap.
  const book = new THREE.Group();
  book.position.set(x0, 0.64, 0.29);
  book.rotation.set(deg(18), deg(4), 0);
  body.add(book);
  box(0.15, 0.024, 0.21, std('#7a2f52', 0.8), 0, 0, 0, book);
  box(0.14, 0.02, 0.2, std('#efe6d0', 0.9), 0.006, 0, 0, book);
  book.updateWorldMatrix(false, false);

  // Her hands lie on the cover: placed in the book's own space, so they tilt with it.
  const onBook = (v) => v.applyQuaternion(book.quaternion);
  const yaw = deg(8);
  const roll = deg(4);
  const arms = {};
  for (const s of [-1, 1]) {
    const target = V(s * 0.079, 0.0305, 0.096).applyMatrix4(book.matrix);
    const elbow = V();
    const wrist = V();
    solveIK(shoulderOf(HER, torso, s), target, 0.26, 0.23, V(s * 0.65, -0.3, 0.7).normalize(), elbow, wrist);
    arms[s] = {
      elbow, wrist, grip: 'book',
      finger: onBook(V(-s * Math.sin(yaw), 0, -Math.cos(yaw))),
      palm: onBook(V(-s * Math.sin(roll), -Math.cos(roll), 0)),
    };
    if (wrist.distanceTo(target) > 0.002) console.warn('passenger hand out of reach', s);
  }

  const p = buildFigure(HER, {
    torso,
    head: headOn(HER, torso, V(0, 0.044, -0.022)),
    legs: seatedLegs(HER, torso, x0, 0.1, -0.3, 0.12),
    harness: { ...harnessAnchors(x0), lapPhi: 40 },
    arms,
  });
  body.add(p.root);
  // Her neck, head and hair are hidden from her own eyes (layer 1).
  p.neck.traverse((o) => o.layers.set(1));

  let amp = 0;
  function update(t, dt, yaw, pitch, windowOpen) {
    p.turnHead(-yaw, pitch, 0.45);
    // Hair: a little sway always, more with the window open.
    amp = damp(amp, 0.04 + 0.32 * windowOpen, 2, dt);
    p.locks.forEach((lock, i) => {
      const k = i < 5 ? 0.45 : 1; // the locks round her face move less, so they do not cut into it
      lock.rotation.x = k * amp * 0.5 * (0.6 + 0.4 * wobble(t * 3.1, i * 1.37));
      lock.rotation.z = k * amp * 0.4 * wobble(t * 2.3, i * 1.37 + 4);
    });
  }
  return { person: p, update, amp: () => amp, book };
}
