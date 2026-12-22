// The two people in their seats: the figures of figure.js posed in car-body space
// (+x right, the passenger's side; +y up; -z forward).
import * as THREE from 'three';
import { std, box, solveIK, damp, wobble, deg, rng, canvasTexture } from './util.js';
import { V, HER, HIM_CASUAL as HIM, buildFigure, shoulderOf, footStand } from './figure.js';
import { harnessAnchors, HIT_LAYER } from './interior.js';
import { projectsCover } from './covers.js';
import { overArt, artSize } from './grip.js';

const FLOOR = 0.27;
// His left hand sits where the nine on a clock face would be, a quarter turn from the top toward his side. The
// middle of the hand, which the tests read, comes out one degree short of the place the knuckles take.
const NINE_OCLOCK = 91;

// A torso sitting on `hip`: reclined into the seat back, leaning (+ is toward the left).
const seatedTorso = (hip, recline, lean) => new THREE.Matrix4().compose(
  hip,
  new THREE.Quaternion().setFromEuler(new THREE.Euler(deg(recline), 0, deg(lean), 'ZXY')),
  V(1, 1, 1),
);

// Chin height on the head's axis, held upright over the reclined neck.
const headOn = (plan, torso, offset) => V(0, plan.torso.at(-1).h, 0).applyMatrix4(torso).add(offset);

// Both legs, knees up, each foot with its heel on the floor: flat, or tilted toes-up by `pitch`.
// feet[s] = { x, z, pitch, out, bend } overrides where that ankle stands (x across, z along), how far the
// toes point outward, and how far the knee falls outward.
function seatedLegs(plan, torso, x0, apart, ankleZ, splay, feet = {}) {
  const legs = {};
  for (const s of [-1, 1]) {
    const hip = V(s * plan.hipX, 0, 0).applyMatrix4(torso);
    const { x = x0 + s * apart, z = ankleZ, pitch = 0, out = 0.14, bend = splay } = feet[s] ?? {};
    const knee = V();
    const ankle = V();
    solveIK(hip, V(x, FLOOR + footStand(plan, pitch).height, z), plan.thigh, plan.shin, V(s * bend, 1, 0).normalize(), knee, ankle);
    legs[s] = { knee, ankle, toe: V(s * out, 0, -1), pitch };
  }
  return legs;
}

// A foot resting on a pedal: the heel on the floor, the toes tilted up until the front of the sole just meets the pad.
function onPedal(interior, plan, name, pitch, out, bend) {
  const { reach, rise } = footStand(plan, pitch);
  const face = interior.pedals.face(name, FLOOR + rise) + 0.003;
  return { x: interior.pedals[name].x, z: face + reach, pitch, out, bend };
}

// ---- The driver: relaxed, one hand on the ring, the other on the gear knob, a foot on each pedal. ----

export function buildDriver(body, interior) {
  const torso = seatedTorso(V(-0.38, 0.49, 0.49), 17, 3);
  const arms = {};

  // His left hand rests loose on the ring, high on his side, the palm on the outside of the rim and the
  // fingers draped over it, away from him. It is read from the wheel, so it turns with it.
  const inv = new THREE.Matrix4();
  const toBody = new THREE.Matrix4();
  const rot = new THREE.Quaternion();
  const at = deg(NINE_OCLOCK); // the hand's place on the ring, from the top toward his side
  const left = {
    shoulder: shoulderOf(HIM, torso, -1), pole: V(-0.45, -0.85, 0.25).normalize(),
    elbow: V(), wrist: V(), finger: V(), palm: V(),
  };
  const turn = new THREE.Quaternion(); // how far the wheel has turned the hand since it was built
  let rot0 = null;
  const readWheel = () => {
    interior.wheel.updateWorldMatrix(true, false);
    body.updateWorldMatrix(true, false);
    toBody.copy(inv.copy(body.matrixWorld).invert()).multiply(interior.wheel.matrixWorld);
    rot.setFromRotationMatrix(toBody);
    rot0 ??= rot.clone();
    turn.copy(rot0).invert().premultiply(rot);
    const h = left;
    h.finger.set(Math.cos(at) * 0.5, Math.sin(at) * 0.5, -1).normalize().applyQuaternion(rot);
    h.palm.set(Math.sin(at), -Math.cos(at), 0).applyQuaternion(rot);
    h.palm.addScaledVector(h.finger, -h.palm.dot(h.finger)).normalize();
    const rim = V(-Math.sin(at), Math.cos(at), 0).multiplyScalar(interior.wheelRadius).applyMatrix4(toBody);
    // The rim lies in the hand just past the knuckles.
    rim.addScaledVector(h.finger, -0.078 * HIM.hand).addScaledVector(h.palm, -0.031 * HIM.hand);
    solveIK(h.shoulder, rim, 0.31, 0.29, h.pole, h.elbow, h.wrist);
    if (h.wrist.distanceTo(rim) > 0.002) console.warn('driver hand out of reach', -1);
  };
  readWheel();
  arms[-1] = { elbow: left.elbow.clone(), wrist: left.wrist.clone(), finger: left.finger.clone(), palm: left.palm.clone(), grip: 'wheel' };

  // His right hand lies on top of the gear knob, the fingers over its front. Nothing moves it.
  const KNOB = V(0, 0.697, 0.061); // the knob's centre; it is a ball of 0.037
  const right = { elbow: V(), wrist: V(), finger: V(0, -0.25, -1).normalize(), palm: V(0.05, -1, 0.12).normalize() };
  const rest = KNOB.clone().addScaledVector(V(0, 1, 0), 0.037 + 0.013 * HIM.hand + 0.002).addScaledVector(right.finger, -0.043 * HIM.hand);
  solveIK(shoulderOf(HIM, torso, 1), rest, 0.31, 0.29, V(0.25, -1, 0.35).normalize(), right.elbow, right.wrist);
  if (right.wrist.distanceTo(rest) > 0.002) console.warn('driver hand out of reach', 1);
  arms[1] = { elbow: right.elbow, wrist: right.wrist, finger: right.finger, palm: right.palm, grip: 'knob' };

  const p = buildFigure(HIM, {
    torso,
    head: headOn(HIM, torso, V(0, 0.034, -0.03)),
    // Right foot on the throttle, left on the clutch, knees falling outward clear of the wheel.
    legs: seatedLegs(HIM, torso, -0.38, 0.14, -0.36, 0.55, {
      [1]: onPedal(interior, HIM, 'throttle', deg(22), 0, 1.2),
      [-1]: onPedal(interior, HIM, 'clutch', deg(18), 0.05, 0.8),
    }),
    harness: harnessAnchors(-0.38),
    arms,
  });
  body.add(p.root);
  // What a click on him hits: his head (it turns with it) and his upper body. Invisible; they live on the hit layer.
  const hits = [];
  const hitBox = (w, hh, d, parent, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), new THREE.MeshBasicMaterial());
    m.position.set(x, y, z);
    m.layers.set(HIT_LAYER);
    m.userData.part = 'driver';
    parent.add(m);
    hits.push(m);
  };
  hitBox(0.3, 0.34, 0.34, p.head, 0, 0.02, -0.02);
  hitBox(0.46, 0.62, 0.42, body, -0.38, 0.8, 0.5);
  // The little camera at the top outer corner of his glasses, where the light of the page comes from: yellow, with a dark lens.
  const podMat = std('#ffc93d', 0.5, 0, { emissive: new THREE.Color('#ffc93d'), emissiveIntensity: 0 });
  const pod = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.008, 0.012), podMat);
  pod.position.set(-0.007, 0.002, 0);
  p.glassesPoint.add(pod);
  const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.0026, 0.0026, 0.0016, 10), std('#2a2238', 0.3));
  lens.rotation.x = Math.PI / 2;
  lens.position.set(-0.007, 0.002, -0.0068);
  p.glassesPoint.add(lens);
  // Where her eyes aim to see his face, in car-body space (m).
  const face = V(-0.38, 1.13, 0.5);


  // For the tests: how far the front of each shoe is from its pedal's pad, in metres (negative is through the pad).
  // It reads the vertices of the figure's own mesh, so it measures the shoe as drawn.
  function feetGap() {
    const pos = p.root.children.find((o) => o.isMesh).geometry.attributes.position;
    const gaps = {};
    for (const name of ['clutch', 'throttle']) {
      gaps[name] = Infinity;
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i);
        if (y < FLOOR || y > 0.55 || Math.abs(pos.getX(i) - interior.pedals[name].x) > 0.05) continue;
        gaps[name] = Math.min(gaps[name], pos.getZ(i) - interior.pedals.face(name, y));
      }
    }
    return gaps;
  }

  // For the tests: how far his left hand has slipped on the ring, in metres. It takes every point of the hand as the
  // wheel sees it, and measures the largest move since the hand was placed: a hand that goes with the wheel,
  // turning as it turns, stays where it was on it.
  const toWheel = new THREE.Matrix4();
  const point = V();
  function handOnWheel() {
    const hand = p.arms[-1].hand;
    hand.updateWorldMatrix(true, false);
    interior.wheel.updateWorldMatrix(true, false);
    toWheel.copy(interior.wheel.matrixWorld).invert().multiply(hand.matrixWorld);
    const pos = hand.geometry.attributes.position;
    const out = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) point.fromBufferAttribute(pos, i).applyMatrix4(toWheel).toArray(out, i * 3);
    return out;
  }
  const placed = handOnWheel();
  function gripSlip() {
    const now = handOnWheel();
    let worst = 0;
    for (let i = 0; i < now.length; i += 3) worst = Math.max(worst, Math.hypot(now[i] - placed[i], now[i + 1] - placed[i + 1], now[i + 2] - placed[i + 2]));
    return worst;
  }

  // For the tests: where his left hand sits on the ring, in degrees from the top toward his side (90 is nine
  // o'clock), read at the middle of the hand in the wheel's own space.
  function handAngle() {
    const now = handOnWheel();
    let x = 0;
    let y = 0;
    for (let i = 0; i < now.length; i += 3) { x += now[i]; y += now[i + 1]; }
    return THREE.MathUtils.radToDeg(Math.atan2(-x, y));
  }

  // For the tests: how far his left wrist has moved from where the hand was built, as drawn (metres).
  const moved = V();
  function handMoved() {
    const a = p.arms[-1];
    a.hand.updateMatrix();
    return moved.copy(a.wrist0).applyMatrix4(a.hand.matrix).sub(a.wrist0);
  }

  const rand = rng(99);
  const targets = {
    road: [0, 0],
    sideMirror: [deg(27), deg(-6)],
    rearMirror: [deg(-36), deg(7)],
    passenger: [deg(-70), deg(-4)],
    you: [deg(-72), deg(-1)], // he turns to the player: the About page is his, and he faces her while it is open
    roadSide: [deg(14), deg(-2)],
  };
  const state = { target: 'road', until: 2, yaw: 0, pitch: 0, visits: {}, holding: false };

  // `steer` is the wheel's angle (radians, + is to the right): he turns it, and his hands go with it.
  function update(t, dt, steer = 0) {
    // Choose where to look next.
    if (state.holding) state.target = 'you'; // held on her until the page is closed
    else if (t >= state.until) {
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
    pose([state.yaw, state.pitch]); // a loose tilt of the head
    // The wheel turns clockwise (- about its own z, which faces him) to steer to the right; his left hand goes with it.
    interior.wheel.rotation.z = -steer;
    readWheel();
    p.setArm(-1, left.elbow, left.wrist, turn);
  }
  // Turn to face her and stay (true), or go back to glancing about (false).
  function faceYou(on) {
    state.holding = on;
    if (!on) { state.target = 'road'; state.until = 0; }
    shine(on);
  }
  // The camera pod shines while the page is open.
  const shine = (on) => { podMat.emissiveIntensity = on ? 1.6 : 0; };
  // The box round his head and hair as drawn, in the world (for fitting it into the room beside a page on a phone). `toYou`:
  // the box as it will be once he has turned to her, whichever way he is looking now.
  const pose = ([yaw, pitch]) => p.turnHead(yaw, pitch, 0.4, deg(-3));
  function headBox(toYou = false, target = new THREE.Box3()) {
    if (toYou) pose(targets.you);
    body.updateWorldMatrix(true, true);
    target.makeEmpty();
    p.head.traverse((o) => { if (o.isMesh && !hits.includes(o)) target.expandByObject(o); });
    if (toYou) pose([state.yaw, state.pitch]);
    return target;
  }

  return { person: p, update, state, faceYou, hits, face, headBox, shine, feetGap, gripSlip, handMoved, handAngle };
}

// ---- The passenger: relaxed, a pile of books on her lap; her head follows the player's look. ----

// The lettering on a cover: gold on the cover's own colour, a framed plaque at the far end of the cover (her hands lie on the
// near part, and her fingertips stop short of it), set so that it reads upright from her seat. It lies a hair above the cover and takes no depth, so it cannot
// fight the cover for the pixel.
// The art over the whole top cover (people.js lays it, covers.js draws its texture; grip.js says how big it is): opaque, a hair above the cover and under the plaque, so it
// cannot fight either for the pixel, and it takes the shadows the cover takes.
function coverArt(w, d, top, colour, dark) {
  const [aw, ad] = artSize(w, d);
  const art = new THREE.Mesh(
    new THREE.PlaneGeometry(aw, ad),
    std('#ffffff', 0.7, 0, { map: projectsCover(colour, dark, aw / ad), polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
  );
  art.name = 'cover-art';
  art.receiveShadow = true;
  art.rotation.x = -Math.PI / 2; // its top edge toward the windscreen, like the plaque
  art.position.set(0, top + 0.0003, 0);
  return art;
}

function coverTitle(text, top, z) {
  const W = 0.12, H = 0.05;
  const tex = canvasTexture(768, 320, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.strokeStyle = '#e3c473';
    g.lineWidth = 7;
    g.strokeRect(14, 14, w - 28, h - 28);
    g.lineWidth = 3;
    g.strokeRect(30, 30, w - 60, h - 60);
    g.fillStyle = '#f0d58a';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = 'bold 150px Georgia, "Times New Roman", serif';
    g.fillText(text, w / 2, h / 2 + 8);
  });
  const plaque = new THREE.Mesh(
    new THREE.PlaneGeometry(W, H),
    std('#ffffff', 0.6, 0, { map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  );
  plaque.name = `cover-title:${text}`;
  plaque.receiveShadow = true; // the cover under it does: a shadow across the book must darken the gold as well
  plaque.rotation.x = -Math.PI / 2; // lying on the cover, its top edge toward the windscreen
  plaque.position.set(0, top + 0.0006, z);
  return plaque;
}

export function buildPassenger(body) {
  const x0 = 0.38;
  const torso = seatedTorso(V(x0, 0.5, 0.5), 15, -2);

  // A pile of books on her lap, held in both hands. Each: [width, thickness, depth, cover colour, across, along,
  // turn in degrees]. The pile is built from the lap up, and the last one is the paperback she held before: it sits
  // square on the pile, and her hands lie on its cover.
  const BOOKS = [
    [0.18, 0.036, 0.245, '#2f5b6e', 0.004, 0.006, -7],
    [0.165, 0.028, 0.225, '#c28a2c', -0.006, -0.003, 5],
    [0.15, 0.024, 0.27, '#7a2f52', 0, -0.03, 0, 'Projects'], // a taller book: its near end is where it was, and its far end leaves room for the title beyond her fingertips
  ];
  const book = new THREE.Group();
  book.position.set(x0, 0.632, 0.29); // the underside of the pile, resting on her thighs
  book.rotation.set(deg(12), deg(4), 0); // the thighs rise a little toward her knees: a pile this big sinks in at 18
  book.userData.live = true; // the people are not part of the static cabin, and the cabin without them has no books
  body.add(book);
  let coverTop = 0; // the top of the pile, in its own space
  let plaque = null; // the lettering on the top cover
  let art = null; // the picture on the top cover
  for (const [w, h, d, colour, across, along, turn, title] of BOOKS) {
    const leaf = new THREE.Group();
    leaf.position.set(across, coverTop + h / 2, along);
    leaf.rotation.y = deg(turn);
    book.add(leaf);
    box(w, h, d, std(colour, 0.8), 0, 0, 0, leaf);
    box(w - 0.01, h - 0.004, d - 0.01, std('#efe6d0', 0.9), 0.006, 0, 0, leaf); // the pages, a little in from the cover
    if (title) {
      leaf.add((art = coverArt(w, d, h / 2, colour, '#54183a'))); // after the cover and the pages: the cover stays the leaf's first child
      leaf.add((plaque = coverTitle(title, h / 2, -0.09)));
    }
    coverTop += h;
  }
  book.updateWorldMatrix(false, false);

  // Her hands lie on the top cover: placed in the pile's own space, so they tilt with it.
  const onBook = (v) => v.applyQuaternion(book.quaternion);
  const yaw = deg(8);
  const roll = deg(4);
  const arms = {};
  for (const s of [-1, 1]) {
    const target = V(s * 0.079, coverTop + 0.0185, 0.096).applyMatrix4(book.matrix);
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

  // What a click on the pile hits: a box round the books that goes with them. Invisible; it lives on the hit layer.
  const hit = new THREE.Mesh(new THREE.BoxGeometry(0.21, coverTop + 0.02, 0.31), new THREE.MeshBasicMaterial());
  hit.position.set(0, coverTop / 2, -0.01);
  hit.layers.set(HIT_LAYER);
  hit.userData.part = 'books';
  book.add(hit);

  // Lifting the pile: she raises the books toward her face (the shelf of projects opens from them) and her arms go with them.
  // The arms are solved again each frame the pile moves. On her lap her hands lie on the top cover; as the pile rises they slide off it,
  // turn on their side, and take it by its two sides (the palm against the side, the fingers along it, the thumb up by the cover's edge),
  // so that the cover she looks at is clear of them.
  const rest = { pos: book.position.clone(), rotX: book.rotation.x };
  const HOLD = { y: 0.07, z: 0.095, toeIn: 0 }; // where on the pile's side the palm lies (its own space: up the pile, toward her), and how far the fingers point in (0: along the side)
  const PALM_Y = 0.028; // how far the palm reaches up and down from its middle (m)
  const PALM_Z = [-0.09, 0.1]; // the stretch of the side it lies along, from the fingertips to the wrist
  // How far out each side of the pile is where the palm lies: the outermost point of the books it meets there (the pile is not square: each book sits a little off).
  const sideOut = (s) => {
    let out = 0;
    let low = 0;
    for (const [w, h, d, , across, along, turn] of BOOKS) {
      const [y0, y1] = [low, low + h];
      low = y1;
      if (Math.min(y1, HOLD.y + PALM_Y) - Math.max(y0, HOLD.y - PALM_Y) < 0.004) continue; // a book the palm only grazes is left out
      const t = deg(turn);
      for (let i = 0; i <= 40; i++) {
        for (let j = 0; j <= 60; j++) {
          const [u, v] = [(i / 40 - 0.5) * w, (j / 60 - 0.5) * d];
          const z = along - u * Math.sin(t) + v * Math.cos(t);
          if (z >= PALM_Z[0] && z <= PALM_Z[1]) out = Math.max(out, s * (across + u * Math.cos(t) + v * Math.sin(t)));
        }
      }
    }
    return out;
  };
  const holdAt = {};
  const hold = {};
  const basis = (f, n) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(f.clone().normalize(), n.clone().normalize(), f.clone().cross(n).normalize()));
  for (const s of [-1, 1]) {
    holdAt[s] = V(s * (sideOut(s) + 0.004 + 0.0125 * HER.hand), HOLD.y, HOLD.z);
    // the hand's turn from how it lies on the cover to how it holds the side, in the pile's own space
    const onCover = basis(V(-s * Math.sin(yaw), 0, -Math.cos(yaw)), V(-s * Math.sin(roll), -Math.cos(roll), 0));
    const onSide = basis(V(-s * Math.sin(HOLD.toeIn), 0, -Math.cos(HOLD.toeIn)), V(-s, 0, 0));
    hold[s] = onSide.multiply(onCover.invert());
  }
  const coverAt = (s) => V(s * 0.079, coverTop + 0.0185, 0.096);
  const handAt = (s, e, into) => into.set(
    THREE.MathUtils.lerp(coverAt(s).x, holdAt[s].x, THREE.MathUtils.smoothstep(e, 0, 0.55)), // out past the pile's edge first,
    THREE.MathUtils.lerp(coverAt(s).y, holdAt[s].y, THREE.MathUtils.smoothstep(e, 0.25, 1)), // then down its side
    THREE.MathUtils.lerp(coverAt(s).z, holdAt[s].z, e),
  );
  const noTurn = new THREE.Quaternion();
  const mid = V();
  const pole = V();
  const LIFT = { up: 0.2, toward: 0, tilt: deg(32) }; // metres up and toward her, radians the cover tips more toward her eyes
  const bookQ0 = book.quaternion.clone();
  const handQ0 = { [-1]: p.arms[-1].hand.quaternion.clone(), 1: p.arms[1].hand.quaternion.clone() };
  const elbow = V();
  const wrist = V();
  const turn = new THREE.Quaternion();
  let lifted = 0; // 0 on her lap, 1 raised
  let liftTo = 0;
  let reach = 0; // how far a wrist is from where the hand should be (m), the worst of the two, last time the arms were solved
  function liftBy(e) {
    lifted = e;
    book.position.copy(rest.pos);
    book.position.y += LIFT.up * e;
    book.position.z += LIFT.toward * e;
    book.rotation.x = rest.rotX + LIFT.tilt * e;
    book.updateMatrix();
    reach = 0;
    for (const s of [-1, 1]) {
      const target = handAt(s, e, mid).applyMatrix4(book.matrix);
      solveIK(shoulderOf(HER, torso, s), target, 0.26, 0.23, pole.set(s * (0.65 - 0.3 * e), -0.3 - 0.4 * e, 0.7 - 0.2 * e).normalize(), elbow, wrist); // the elbows come in a little as she holds it
      reach = Math.max(reach, wrist.distanceTo(target));
      // the pile's turn since it lay on her lap, with the hand's own turn (onto its side) inside it
      turn.copy(book.quaternion).multiply(noTurn.identity().slerp(hold[s], THREE.MathUtils.smoothstep(e, 0.1, 0.8))).multiply(bookQ0.clone().invert()).multiply(handQ0[s]);
      p.setArm(s, elbow, wrist, turn);
    }
  }
  // Where the middle of the top cover is when the pile is raised, in car-body space (the view is framed on it).
  function spot() {
    const m = new THREE.Matrix4().compose(
      rest.pos.clone().add(V(0, LIFT.up, LIFT.toward)),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rest.rotX + LIFT.tilt, book.rotation.y, 0)),
      V(1, 1, 1),
    );
    return V(0, coverTop, 0).applyMatrix4(m);
  }
  // Raise the pile (true) or lay it back on her lap (false). It moves with reduced motion too: at once would be a jump in front of her.
  function lift(on) {
    liftTo = on ? 1 : 0;
  }

  let amp = 0;
  function update(t, dt, yaw, pitch, windowOpen) {
    if (lifted !== liftTo) {
      const next = damp(lifted, liftTo, 5, Math.min(dt, 1 / 30)); // after a slow frame it takes longer instead of jumping ahead
      liftBy(Math.abs(next - liftTo) < 0.002 ? liftTo : next);
    }
    p.turnHead(-yaw, pitch, 0.45);
    // Hair: a little sway always, more with the window open.
    amp = damp(amp, 0.04 + 0.32 * windowOpen, 2, dt);
    p.locks.forEach((lock, i) => {
      const k = i < 5 ? 0.45 : 1; // the locks round her face move less, so they do not cut into it
      lock.rotation.x = k * amp * 0.5 * (0.6 + 0.4 * wobble(t * 3.1, i * 1.37));
      lock.rotation.z = k * amp * 0.4 * wobble(t * 2.3, i * 1.37 + 4);
    });
  }
  // For the tests: how many books she holds, and how far each hand lies above the top cover (metres; negative is
  // through it), the lowest point of the hand read in the top book's own space.
  const toTop = new THREE.Matrix4();
  const at = V();
  function handsOnBooks() {
    const gap = {};
    book.updateWorldMatrix(true, true);
    for (const s of [-1, 1]) {
      const hand = p.arms[s].hand;
      hand.updateWorldMatrix(true, false);
      toTop.copy(book.matrixWorld).invert().multiply(hand.matrixWorld);
      const pos = hand.geometry.attributes.position;
      let low = Infinity;
      for (let i = 0; i < pos.count; i++) low = Math.min(low, at.fromBufferAttribute(pos, i).applyMatrix4(toTop).y);
      gap[s] = low - coverTop;
    }
    // A book counts while its cover is still there to see: baked into the cabin, it is gone from the pile.
    return { count: book.children.filter((leaf) => leaf.children[0]?.isMesh).length, gap };
  }
  // For the tests: how each hand lies on the pile, read in the pile's own space (metres): `sink` is how far the worst point of the hand is inside a
  // book, `touch` how far its nearest point is from the books (0 when it lies on them or in them), and `over` how many of its points are above the
  // top cover's picture (its whole rectangle, in the top book's own space: grip.js), which is what a hand lying on the cover hides.
  const rel = new THREE.Matrix4();
  const local = V();
  function gripFit() {
    book.updateWorldMatrix(true, true);
    const toPile = book.matrixWorld.clone().invert();
    const leaves = BOOKS.map(([w, h, d], k) => ({ w, h, d, inv: book.children[k].matrix.clone().invert() }));
    const out = {};
    for (const s of [-1, 1]) {
      const hand = p.arms[s].hand;
      hand.updateWorldMatrix(true, false);
      rel.copy(toPile).multiply(hand.matrixWorld);
      const pos = hand.geometry.attributes.position;
      let sink = 0;
      let touch = Infinity;
      let over = 0;
      for (let i = 0; i < pos.count; i++) {
        at.fromBufferAttribute(pos, i).applyMatrix4(rel);
        if (overArt(local.copy(at).applyMatrix4(leaves[leaves.length - 1].inv).toArray(), BOOKS[BOOKS.length - 1])) over++;
        for (const { w, h, d, inv } of leaves) {
          local.copy(at).applyMatrix4(inv);
          const [dx, dy, dz] = [Math.abs(local.x) - w / 2, Math.abs(local.y) - h / 2, Math.abs(local.z) - d / 2];
          const deepest = Math.max(dx, dy, dz);
          if (deepest < 0) { sink = Math.max(sink, -deepest); touch = 0; } else touch = Math.min(touch, Math.hypot(Math.max(dx, 0), Math.max(dy, 0), Math.max(dz, 0)));
        }
      }
      out[s] = { sink, touch, over };
    }
    return out;
  }
  // For the tests: the lettering's text, and where to put a camera to look straight down at it from `d` metres, in car-body space.
  const titleView = (d) => {
    if (!plaque) return null;
    book.updateWorldMatrix(true, true);
    const at = plaque.getWorldPosition(new THREE.Vector3());
    const eye = at.clone().addScaledVector(new THREE.Vector3(0, 0, 1).transformDirection(plaque.matrixWorld), d); // the plane's front
    const img = art.material.map.image;
    const { width, height } = art.geometry.parameters;
    return {
      text: plaque.name.replace('cover-title:', ''), material: plaque.material.type, at: body.worldToLocal(at).toArray(), eye: body.worldToLocal(eye).toArray(),
      art: { board: [width, height], image: [img.width, img.height] }, // metres, and pixels: one pixel must be as long across as along
    };
  };
  // For the tests: how the pile lies on her, in metres. `sink` is how far its underside goes into her (0 when it rests on
  // her or above); `float` is how far the nearest point of the underside that is not in her hangs above her (0 when
  // one touches). A pile that rests on her has both near 0. Her arms and hands are left out: they lie on the pile,
  // not under it.
  const ray = new THREE.Raycaster();
  const up = V(0, 1, 0);
  const down = V(0, -1, 0);
  const under = V();
  function pileFit() {
    const lying = new Set();
    for (const s of [-1, 1]) for (const part of Object.values(p.arms[s])) if (part?.isMesh) lying.add(part);
    const meshes = [];
    p.root.traverse((o) => { if (o.isMesh && !lying.has(o)) meshes.push(o); });
    const sides = meshes.map((m) => m.material.side);
    meshes.forEach((m) => { m.material.side = THREE.DoubleSide; }); // a ray counts the faces it crosses, front or back
    book.updateWorldMatrix(true, true);
    const [w, h, d] = BOOKS[0];
    let sink = 0;
    let float = Infinity;
    for (let ix = 0; ix <= 4; ix++) {
      for (let iz = 0; iz <= 6; iz++) {
        under.set((ix / 4 - 0.5) * w, -h / 2, (iz / 6 - 0.5) * d).applyMatrix4(book.children[0].matrixWorld);
        const crossings = [];
        ray.set(under, up);
        for (const hit of ray.intersectObjects(meshes, false)) {
          if (!crossings.some((c) => Math.abs(c - hit.distance) < 1e-5)) crossings.push(hit.distance); // a shared edge is one
        }
        if (crossings.length % 2 === 1) { // inside: the way out is up
          sink = Math.max(sink, Math.min(...crossings));
          float = 0;
        } else {
          ray.set(under, down);
          const below = ray.intersectObjects(meshes, false)[0];
          if (below) float = Math.min(float, below.distance);
        }
      }
    }
    meshes.forEach((m, i) => { m.material.side = sides[i]; });
    return { sink, float };
  }
  // Where the ring that asks for a tap stands on a phone (src/look.js): on the top cover, on the near side of its title.
  const mark = (target) => {
    plaque.updateWorldMatrix(true, false);
    return plaque.localToWorld(target.set(0, -0.045, 0));
  };
  return { person: p, update, mark, amp: () => amp, book, handsOnBooks, gripFit, pileFit, titleView, seatX: x0, hits: [hit], lift, spot, lifted: () => lifted, reach: () => reach };
}
