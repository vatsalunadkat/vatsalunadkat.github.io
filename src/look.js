import * as THREE from 'three';
import { clamp, damp, deg, easeInOut } from './util.js';
import { HIT_LAYER } from './interior.js';
import { MIRROR_LAYER } from './mirror.js';
import { LINKS } from './links.js';

const YAW_MAX = deg(90);
const PITCH_MIN = deg(-50);
const PITCH_MAX = deg(70);
const RAD_PER_PX = 0.0022;
const RELOCK_WAIT = 1500; // ms: Chrome refuses a re-lock this soon after Esc
const REACH = 1.2;
const HOVER = new THREE.Color('#5a3d00');
const PRESS = 0.18; // s: an arcade button sinks and comes back
const PRESS_DEPTH = 0.0045; // m

// The two cameras, the looking state machine and everything the player can click.
// ready(): whether the scene is up; before that, and after a failed build, the keys and the mouse do nothing.
export function buildLook({ canvas, body, scene, interior, car, ui, ready = () => true }) {
  // ---- The eyes: a neck pivot in the body, pitch on a child joint, the eye ahead of it.
  const neck = new THREE.Group();
  neck.position.set(0.38, 1.0, 0.62);
  body.add(neck);
  const nod = new THREE.Group();
  neck.add(nod);
  const eyes = new THREE.PerspectiveCamera(70, 1, 0.05, 1200);
  eyes.position.set(0, 0.1, -0.08);
  eyes.layers.set(0);
  eyes.layers.enable(MIRROR_LAYER);
  nod.add(eyes);

  // ---- The chase cam: trails the body softly from 6 m behind and 2.5 m up.
  const chase = new THREE.PerspectiveCamera(55, 1, 0.1, 1200);
  chase.layers.set(0);
  chase.layers.enable(1);
  chase.layers.enable(MIRROR_LAYER);
  scene.add(chase);
  const aim = new THREE.Vector3();
  const lookAt = new THREE.Vector3();
  const chaseAim = () => {
    body.updateWorldMatrix(true, false);
    aim.set(0, 2.5, 6).applyMatrix4(body.matrixWorld);
    lookAt.set(0, 0.7, -4).applyMatrix4(body.matrixWorld);
  };
  chaseAim();
  chase.position.copy(aim);
  chase.lookAt(lookAt);

  const s = {
    mode: 'fp', looking: 'idle', yaw: 0, pitch: deg(-4),
    win: 0, winTarget: 0, visorT: 0, visorTarget: 0, gloveT: 0, gloveTarget: 0, hovered: null,
    lockBlockedUntil: 0, pending: false, fps: false,
  };

  const linkOf = (part) => LINKS.find((l) => `link-${l.id}` === part);
  const pressed = {}; // arcade button id -> seconds of its press left

  // The label that names the camera switch: under the dot while the pointer is locked, beside the pointer while it is free.
  const cursor = { x: 0, y: 0 };
  function placeTip() {
    const free = s.looking === 'drag';
    ui.tip.style.setProperty('--tx', free ? `${cursor.x}px` : '');
    ui.tip.style.setProperty('--ty', free ? `${cursor.y + 30}px` : '');
  }

  // ---- The card, the dot and the corner button follow the state after every change.
  function refresh() {
    const card = s.mode === 'fp' && s.looking === 'idle';
    ui.card.hidden = !card;
    ui.dot.hidden = !(s.mode === 'fp' && s.looking === 'locked');
    ui.dot.classList.toggle('on', s.looking === 'locked' && !!s.hovered);
    ui.cam.textContent = s.mode === 'fp' ? 'Behind the car' : 'Passenger seat';
    const link = linkOf(s.hovered);
    ui.tip.hidden = s.hovered !== 'switch' && !link;
    ui.tipText.textContent = link ? `Open ${link.label}` : 'Change camera';
    ui.tipKey.hidden = !!link;
    if (!ui.tip.hidden) placeTip();
    canvas.style.cursor = s.mode === 'fp' && s.looking === 'drag' && s.hovered ? 'pointer' : '';
  }

  function blockRelock() {
    s.lockBlockedUntil = performance.now() + RELOCK_WAIT;
    ui.go.disabled = true;
    setTimeout(() => { ui.go.disabled = false; }, RELOCK_WAIT);
  }

  function fallBack() {
    if (!s.pending) return;
    s.pending = false;
    s.looking = 'drag';
    refresh();
  }

  // Starting to look: always from inside a click handler, as the artifact frame requires.
  function start() {
    if (performance.now() < s.lockBlockedUntil) return;
    s.pending = true;
    let p;
    try {
      p = canvas.requestPointerLock();
    } catch {
      fallBack();
      return;
    }
    if (p && typeof p.catch === 'function') p.catch(fallBack);
  }

  document.addEventListener('pointerlockerror', fallBack);
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement === canvas) {
      s.pending = false;
      s.looking = 'locked';
    } else if (s.looking === 'locked') {
      s.looking = 'idle';
      blockRelock();
    }
    refresh();
  });

  function turn(dx, dy) {
    s.yaw = clamp(s.yaw + dx * RAD_PER_PX, -YAW_MAX, YAW_MAX);
    s.pitch = clamp(s.pitch - dy * RAD_PER_PX, PITCH_MIN, PITCH_MAX);
  }

  // ---- Mouse.
  const pointer = new THREE.Vector2();
  let drag = null;
  canvas.addEventListener('mousemove', (e) => {
    pointer.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    cursor.x = e.clientX;
    cursor.y = e.clientY;
    if (!ui.tip.hidden) placeTip();
    if (s.mode !== 'fp') return;
    if (s.looking === 'locked') turn(e.movementX, e.movementY);
    else if (s.looking === 'drag' && drag) {
      turn(e.clientX - drag.x, e.clientY - drag.y);
      drag.moved += Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y);
      drag.x = e.clientX;
      drag.y = e.clientY;
    }
  });
  canvas.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || !ready()) return;
    if (s.looking === 'locked') { if (s.mode === 'fp') act(); return; }
    if (s.looking === 'drag') drag = { x: e.clientX, y: e.clientY, moved: 0 };
  });
  window.addEventListener('mouseup', () => {
    if (drag && drag.moved < 5 && s.mode === 'fp') act();
    drag = null;
  });
  canvas.addEventListener('click', () => {
    if (ready() && s.mode === 'fp' && s.looking === 'idle') start();
  });
  ui.go.addEventListener('click', () => { if (ready()) start(); });
  ui.cam.addEventListener('click', () => { if (ready()) setMode(s.mode === 'fp' ? 'chase' : 'fp'); });

  // ---- Keys.
  window.addEventListener('keydown', (e) => {
    if (!ready() || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'KeyC') setMode(s.mode === 'fp' ? 'chase' : 'fp');
    else if (e.code === 'KeyF') { s.fps = !s.fps; ui.fps.hidden = !s.fps; }
    else if (e.code === 'Escape' && s.looking === 'drag') { s.looking = 'idle'; drag = null; refresh(); }
  });

  function setMode(m) {
    if (m === s.mode) return;
    s.mode = m;
    if (m === 'chase') {
      chaseAim();
      chase.position.copy(aim);
    }
    tint(s.hovered, false);
    s.hovered = null;
    refresh();
  }

  // ---- The parts.
  const ray = new THREE.Raycaster();
  ray.layers.set(HIT_LAYER);
  ray.far = REACH;
  const targets = [interior.crankHit, interior.visorHit, interior.gloveHit, interior.switchHit, ...interior.arcade.hits];
  const CENTRE = new THREE.Vector2(0, 0);

  function act() {
    if (s.hovered === 'crank') s.winTarget = s.winTarget > 0.5 ? 0 : 1;
    else if (s.hovered === 'visor') s.visorTarget = s.visorTarget > 0.5 ? 0 : 1;
    else if (s.hovered === 'glovebox') s.gloveTarget = s.gloveTarget > 0.5 ? 0 : 1;
    else if (s.hovered === 'switch') setMode('chase');
    else if (linkOf(s.hovered)) {
      const link = linkOf(s.hovered);
      if (pressed[link.id] > 0) return; // still sinking from the last click: a double click is one tab, not two
      pressed[link.id] = PRESS;
      window.open(link.url, '_blank', 'noopener,noreferrer');
    }
  }

  // What lights up for each part when she points at it.
  const glow = {
    crank: [interior.crankMats.arm, interior.crankMats.knob],
    visor: [interior.visorMats.passenger],
    glovebox: [interior.gloveMats.paint, interior.gloveMats.metal],
    switch: [interior.switchMats.metal],
    ...Object.fromEntries(LINKS.map((l) => [`link-${l.id}`, [interior.arcade.mats[l.id]]])),
  };
  // Each part goes back to the shade it had (cabin paint is not quite black), not to black.
  const rest = new Map(Object.values(glow).flat().map((m) => [m, m.emissive.clone()]));
  // A button that shines at rest (lit from within) keeps that light and adds the hover tint to it; the others take the hover tint.
  for (const l of LINKS) interior.arcade.mats[l.id].userData.hoverGlow = rest.get(interior.arcade.mats[l.id]).clone().add(HOVER.clone().multiplyScalar(2));
  function tint(part, on) {
    for (const m of glow[part] ?? []) m.emissive.copy(on ? (m.userData.hoverGlow ?? HOVER) : rest.get(m));
  }
  const lit = () => Object.keys(glow).filter((part) => glow[part].some((m) => !m.emissive.equals(rest.get(m))));

  function hover() {
    let hit = null;
    if (s.mode === 'fp' && (s.looking === 'locked' || s.looking === 'drag')) {
      // The ray and what it hits must be from the same moment: the car sways, and matrices
      // are otherwise only brought up to date when a frame is drawn.
      eyes.updateWorldMatrix(true, false);
      for (const t of targets) t.updateWorldMatrix(true, false);
      ray.setFromCamera(s.looking === 'locked' ? CENTRE : pointer, eyes);
      const h = ray.intersectObjects(targets, false)[0];
      hit = h ? h.object.userData.part : null;
    }
    if (hit !== s.hovered) {
      tint(s.hovered, false);
      tint(hit, true);
      s.hovered = hit;
      refresh();
    }
  }

  function update(dt) {
    neck.rotation.y = -s.yaw;
    nod.rotation.x = s.pitch;
    // The window: a third of the travel per second; the glass slides into the door.
    const step = dt / 3;
    s.win = s.win < s.winTarget ? Math.min(s.winTarget, s.win + step) : Math.max(s.winTarget, s.win - step);
    car.rollWindow(s.win);
    interior.crank.rotation.x = -s.win * 5 * Math.PI * 2;
    // The visor: 0.6 s, eased.
    const vs = dt / 0.6;
    s.visorT = s.visorT < s.visorTarget ? Math.min(s.visorTarget, s.visorT + vs) : Math.max(s.visorTarget, s.visorT - vs);
    interior.visors.passenger.rotation.x = deg(108) * easeInOut(s.visorT);
    // The glove box lid: the same 0.6 s, swinging down on its hinge at the foot of the opening until it lies open as a shelf.
    s.gloveT = s.gloveT < s.gloveTarget ? Math.min(s.gloveTarget, s.gloveT + vs) : Math.max(s.gloveTarget, s.gloveT - vs);
    interior.glove.rotation.x = deg(82) * easeInOut(s.gloveT);
    // The arcade buttons: a pressed one sinks into its bezel and comes back.
    for (const l of LINKS) {
      pressed[l.id] = Math.max(0, (pressed[l.id] ?? 0) - dt);
      interior.arcade.caps[l.id].position.z = interior.arcade.restZ - PRESS_DEPTH * Math.sin(Math.PI * (1 - pressed[l.id] / PRESS)) * (pressed[l.id] > 0 ? 1 : 0);
    }
    // The chase cam trails its aim.
    chaseAim();
    const k = 1 - Math.exp(-4 * dt);
    chase.position.lerp(aim, k);
    chase.lookAt(lookAt);
    hover();
  }

  function resize(w, h) {
    for (const c of [eyes, chase]) {
      c.aspect = w / h;
      c.updateProjectionMatrix();
    }
  }

  refresh();
  return {
    eyes, chase, state: s, update, resize, refresh, setMode,
    camera: () => (s.mode === 'fp' ? eyes : chase),
    visorOpen: () => easeInOut(s.visorT),
    gloveOpen: () => easeInOut(s.gloveT),
    glowHex: () => Object.fromEntries(Object.entries(glow).map(([part, ms]) => [part, ms.map((m) => m.emissive.getHex())])),
    lit,
    look(yawDeg, pitchDeg) {
      s.yaw = clamp(deg(yawDeg), -YAW_MAX, YAW_MAX);
      s.pitch = clamp(deg(pitchDeg), PITCH_MIN, PITCH_MAX);
    },
    windowTo(v) { s.win = s.winTarget = clamp(v, 0, 1); },
    visorTo(v) { s.visorT = s.visorTarget = clamp(v, 0, 1); },
    gloveTo(v) { s.gloveT = s.gloveTarget = clamp(v, 0, 1); },
    act,
    damp,
  };
}
