import * as THREE from 'three';
import { clamp, deg, easeInOut } from './util.js';
import { HIT_LAYER } from './interior.js';
import { MIRROR_LAYER } from './mirror.js';
import { LINKS } from './links.js';
import { COARSE } from './quality.js';

const YAW_MAX = deg(90);
const PITCH_MIN = deg(-50);
const PITCH_MAX = deg(70);
const RAD_PER_PX = 0.0022;
const RELOCK_WAIT = 1500; // ms: Chrome refuses a re-lock this soon after Esc
const OPEN_WAIT = 4000; // ms: how long a link that is waiting for the pointer to be let go (Safari) is kept
// Safari gives the page no user gesture for the mouse events of a locked pointer (WebKit's EventHandler returns from its locked branch before
// it makes one), so a tab opened from one is blocked as a pop-up. Chrome counts them. navigator.userActivation cannot tell the two apart for
// certain (it stays true for some seconds after any click, gesture or not), so Safari is known by name, and any other browser by its report.
const SAFARI = /^((?!chrome|chromium|crios|fxios|edg|android).)*safari/i.test(navigator.userAgent);
const noGesture = () => !!document.pointerLockElement && (SAFARI || (!!navigator.userActivation && !navigator.userActivation.isActive));
const REACH = 1.2;
const HOVER = new THREE.Color('#5a3d00');
const PRESS = 0.18; // s: an arcade button sinks and comes back
const PRESS_DEPTH = 0.0045; // m
// The view's own movements (to a close shot, from one tab's shot to the next, and back). Each is eased at both ends and takes this long, in seconds; with
// reduced motion on it is the same eased path taken more slowly, in and out, so that no moment of it is as fast.
const SWING_IN = 0.7;
const SWING_BACK = 0.6;
const SWING_CALM = 1.0;
const NONE = { yaw: 0, pitch: 0, fov: 0 };
// A phone held upright: a lens 70 degrees high is under 36 wide there, a view through a slot. It is widened until it is 50
// across, but no more than 88 high.
const ACROSS = deg(50);
const TALL_MOST = 88;
// Held upright, she starts looking a little lower: the book of projects in her lap is in the first view, with the road still above it.
const START = -4;
const START_UPRIGHT = -19;
const SLOP = 24; // px: a tap this near the middle of a ring is a tap on it
const NEAR = [14, 28]; // px: how far round a tap that hit nothing is searched for something
// The most of a movement that one frame may cover: after a slow frame it takes longer instead of jumping ahead.
const SWING_STEP = 0.05;

// The two cameras, the looking state machine and everything the player can click.
// ready(): whether the scene is up; before that, and after a failed build, the keys and the mouse do nothing.
// driver: { hits, face, faceYou }, the person who looks at you when you click him; the About page opens from him (attach(screens)).
// books: { hits, lift, spot, mark }, the pile in her lap; the shelf of projects opens from it (attach(screens, shelf)).
// The paper folder on the dash (interior.cvHit) opens the CV reader (attach(screens, shelf, cv)).
export function buildLook({ canvas, body, scene, interior, car, ui, driver, books, ready = () => true, onScene }) {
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
    mode: 'fp', looking: 'idle', yaw: 0, pitch: deg(COARSE && eyes.aspect < 1 ? START_UPRIGHT : START), moved: false,
    win: 0, winTarget: 0, visorT: 0, visorTarget: 0, gloveT: 0, gloveTarget: 0, hovered: null,
    lockBlockedUntil: 0, pending: false, fps: false, waiting: null, noStartUntil: 0,
    touch: COARSE, // the last press was a finger's: no hover, no pointer capture
    screen: null, swing: 1, settle: 1, off: NONE, returning: false, before: null, swingFrom: null, frame: null, refocus: false, // the page that is open, and the camera swing to and from it
  };
  let screens = null;
  const pages = {}; // the pages that open from the car, by name: 'about', 'projects' and 'cv'
  const FOV = eyes.fov;
  const baseFov = () => (COARSE && eyes.aspect < 1 ? clamp(2 * Math.atan(Math.tan(ACROSS / 2) / eyes.aspect) * 180 / Math.PI, FOV, TALL_MOST) : FOV);
  const calm = matchMedia('(prefers-reduced-motion: reduce)'); // with reduced motion on, the view still moves to his face, more slowly (SWING_CALM)
  const FOV_PAGE = 48; // the close shot while his page is open
  const FOV_BOOKS = 58; // and while the books are up
  const FOV_CV = 64; // and while the CV is open (wide enough to show the whole folder in the gap beside the reader)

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
    const card = s.mode === 'fp' && s.looking === 'idle' && !s.screen && !s.waiting; // no card while a link waits for the click that opens it
    ui.card.hidden = !card;
    ui.dot.hidden = !(s.mode === 'fp' && s.looking === 'locked');
    ui.dot.classList.toggle('on', s.looking === 'locked' && !!s.hovered);
    ui.cam.textContent = s.mode === 'fp' ? 'Behind the car' : 'Passenger seat';
    const link = linkOf(s.hovered);
    const talk = s.hovered === 'driver';
    const read = s.hovered === 'books' || s.hovered === 'cv';
    const wait = s.waiting?.link;
    const knob = s.hovered === 'scene';
    ui.tip.hidden = !wait && !knob && s.hovered !== 'switch' && !link && !talk && !read;
    ui.tipText.textContent = wait ? `Click to open ${wait.label}` : link ? `Open ${link.label}` : talk ? 'Talk to him' : s.hovered === 'cv' ? 'Read his CV' : read ? 'Open the projects' : knob ? 'Change the scene' : 'Change camera';
    ui.tipKey.textContent = knob ? 'N' : 'C';
    ui.tipKey.hidden = !!wait || !!link || talk || read;
    if (!ui.tip.hidden) placeTip();
    canvas.style.cursor = s.mode === 'fp' && s.looking === 'drag' && s.hovered ? 'pointer' : '';
  }

  function blockRelock() {
    s.lockBlockedUntil = performance.now() + RELOCK_WAIT;
    ui.go.disabled = true;
    setTimeout(() => { ui.go.disabled = false; giveBack(); }, RELOCK_WAIT);
  }

  function fallBack() {
    if (!s.pending) return;
    s.pending = false;
    s.looking = 'drag';
    refresh();
  }

  // Starting to look: always from inside a click handler, as the artifact frame requires.
  function start() {
    s.refocus = false;
    if (s.touch) { // a finger has no pointer to capture: it looks by dragging
      s.pending = false;
      s.looking = 'drag';
      refresh();
      return;
    }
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
    if (s.screen || s.returning) return; // his page is open, or the view is still coming back from it
    s.moved = true;
    s.yaw = clamp(s.yaw + dx * RAD_PER_PX, -YAW_MAX, YAW_MAX);
    s.pitch = clamp(s.pitch - dy * RAD_PER_PX, PITCH_MIN, PITCH_MAX);
  }

  // Which pointer is in use: a finger (or a pen), or a mouse.
  const seenPointer = (e) => {
    const touch = e.pointerType !== 'mouse';
    if (touch === s.touch) return;
    s.touch = touch;
    refresh();
  };
  document.addEventListener('pointerdown', seenPointer, true);
  canvas.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') seenPointer(e); });

  // ---- Mouse. (A finger is handled in src/touch.js, which cancels its pointerdown so that no mouse events are made from it.)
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
    openPending();
    if (drag && drag.moved < 5 && s.mode === 'fp') act();
    drag = null;
  });
  canvas.addEventListener('click', () => {
    if (s.touch) return;
    openPending();
    if (ready() && s.mode === 'fp' && s.looking === 'idle' && performance.now() >= s.noStartUntil) start();
  });
  ui.go.addEventListener('click', () => { if (ready()) start(); });
  ui.cam.addEventListener('click', () => { if (ready()) setMode(s.mode === 'fp' ? 'chase' : 'fp'); });

  // ---- Keys.
  window.addEventListener('keydown', (e) => {
    if (!ready() || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (s.screen) {
      // Once his page is up it takes its own keys; Esc before that (the view is still swinging round) backs out of it.
      if (e.code !== 'Escape' || pages[s.screen].isOpen()) return;
      closePage();
    }
    if (e.code === 'KeyC') setMode(s.mode === 'fp' ? 'chase' : 'fp');
    else if (e.code === 'KeyN') onScene?.();
    else if (e.code === 'KeyF') { s.fps = !s.fps; ui.fps.hidden = !s.fps; }
    else if (e.code === 'Escape' && s.looking === 'drag') { s.looking = 'idle'; drag = null; refresh(); }
    giveBack();
  });

  // Esc closed his page and the start card is up: the keyboard goes back to its button, as soon as the button can have it
  // (it waits out the browser's re-lock pause, see blockRelock).
  function giveBack() {
    if (!s.refocus || s.screen || s.looking !== 'idle' || ui.go.disabled) return;
    s.refocus = false;
    ui.go.focus();
  }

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
  const targets = [interior.crankHit, interior.visorHit, interior.gloveHit, interior.cvHit, interior.switchHit, interior.sceneHit, ...interior.arcade.hits, ...driver.hits, ...books.hits];
  const CENTRE = new THREE.Vector2(0, 0);

  // His page: he turns to you, the view closes in on his face, and the page opens from his glasses.
  const AXIS_X = new THREE.Vector3(1, 0, 0);
  const AXIS_Y = new THREE.Vector3(0, 1, 0);
  // The close shot for the page that is open: yaw, pitch and the lens.
  const frameOf = (tab = 'about') => (s.screen === 'projects' ? frameBooks() : s.screen === 'cv' ? frameFolder() : frameFace(tab));
  // The books are raised in front of her: she looks at them, low on the screen, where the shelf leaves them room. They stand a little right of the middle,
  // by the same angle in a window of any shape (so the sideways place is counted in half window heights).
  function frameBooks() {
    return frameOn(books.spot(), FOV_BOOKS, 0.28 / eyes.aspect, -0.84);
  }
  // The CV is the folder on the dash. The reader is a panel 820 px wide (or the window less 16 px) in the middle of the screen (see #cvbox in screens.css). The folder is
  // about 0.45 of the window's height wide on screen: when the gap left of the reader is that wide (a very wide window) the view puts the folder in the middle of the
  // gap, seen beside the reader (0.06 short of the gap's middle, because the view tilts down to the folder and that pulls it toward the edge); when it is not
  // (a laptop, a phone) the view is the same close-up with the folder low in the middle, under the reader, so that no sliver of it shows beside the panel.
  function frameFolder() {
    const gap = (innerWidth - Math.min(820, innerWidth - 16)) / 2;
    const beside = !screens.narrow() && gap >= 0.5 * innerHeight;
    return frameOn(interior.cvHit.position, FOV_CV, beside ? gap / innerWidth - 1 + 0.06 : 0, beside ? -0.2 : -0.54);
  }
  // tx, ty: where the spot sits on the screen, from -1 to 1 (the middle is 0; a negative ty is the lower half).
  // The eye sits ahead of the neck's pivot, so turning the head also moves it: the shot is aimed from where the eye will be once it has turned to the shot
  // (found by going round a few times), not from where it is now. So the shot depends only on the spot, the lens and the window's shape.
  function frameOn(spot, fov, tx, ty) {
    const tv = Math.tan(deg(fov) / 2);
    const eye = new THREE.Vector3();
    let yaw = 0;
    let pitch = 0;
    for (let n = 0; n < 12; n++) {
      eye.copy(eyes.position).applyAxisAngle(AXIS_X, pitch).applyAxisAngle(AXIS_Y, -yaw).add(neck.position);
      const d = eye.subVectors(spot, eye);
      yaw = clamp(Math.atan2(d.x, -d.z) - Math.atan(tx * tv * eyes.aspect), -YAW_MAX, YAW_MAX);
      pitch = clamp(Math.atan2(d.y, Math.hypot(d.x, d.z)) - Math.atan(ty * tv), PITCH_MIN, PITCH_MAX);
    }
    return { yaw, pitch, fov };
  }
  // The yaw and pitch that put his face where the page leaves room for it: left of the side sheet, above a bottom sheet, or (the wide Timeline panel across the
  // top) low and a little left of the middle, so his glasses are below the panel.
  function frameFace(tab) {
    if (COARSE) return fitFace(); // by the machine, as the sheet's shape is, and not by the last pointer
    // Over a bottom sheet (a phone) his head is what has to be in the middle, high up. driver.face lies a little to its right and above his glasses, so it is
    // aimed that much off the middle, by the same angle in a window of any shape.
    const [tx, ty] = screens.narrow() ? [0.33 / eyes.aspect, 0.7] : tab === 'timeline' ? [-0.256, -0.56] : [-0.63, 0.088];
    return frameOn(driver.face, FOV_PAGE, tx, ty);
  }
  // On a phone or a tablet the room for his face is worked out, so that the whole of it shows: above a bottom sheet, or beside
  // a side sheet (screens.room()). The box round his head is drawn through the shot, and the lens and the aim are corrected
  // until the box is in the middle of the room and no bigger than it. Never a longer lens than the shot at a desk.
  const lens = new THREE.PerspectiveCamera();
  lens.rotation.order = 'YXZ';
  function fitFace() {
    const room = screens.room();
    const head = driver.headBox(true);
    body.updateWorldMatrix(true, false);
    const corners = [];
    for (const x of [head.min.x, head.max.x]) for (const y of [head.min.y, head.max.y]) for (const z of [head.min.z, head.max.z]) corners.push(body.worldToLocal(new THREE.Vector3(x, y, z)));
    const centre = body.worldToLocal(head.getCenter(new THREE.Vector3()));
    let fov = FOV_PAGE;
    let tx = (room.left + room.right) / innerWidth - 1;
    let ty = 1 - (room.top + room.bottom) / innerHeight;
    let shot = null;
    for (let n = 0; n < 8; n++) {
      shot = frameOn(centre, fov, tx, ty);
      lens.fov = fov;
      lens.aspect = eyes.aspect;
      lens.updateProjectionMatrix();
      lens.position.copy(eyes.position).applyAxisAngle(AXIS_X, shot.pitch).applyAxisAngle(AXIS_Y, -shot.yaw).add(neck.position);
      lens.rotation.set(shot.pitch, -shot.yaw, 0);
      lens.updateMatrixWorld();
      const seen = corners.map((c) => c.clone().project(lens));
      const xs = seen.map((c) => c.x);
      const ys = seen.map((c) => c.y);
      const [left, right, low, high] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const over = Math.max(((right - left) / 2) * innerWidth / (room.right - room.left), ((high - low) / 2) * innerHeight / (room.bottom - room.top));
      tx += (room.left + room.right) / innerWidth - 1 - (left + right) / 2;
      ty += 1 - (room.top + room.bottom) / innerHeight - (low + high) / 2;
      fov = clamp(2 * Math.atan(Math.tan(deg(fov) / 2) * over) * 180 / Math.PI, FOV_PAGE, TALL_MOST);
    }
    return shot;
  }
  // Start a movement from where the view is now (also in the middle of another one) to `frame`.
  function moveTo(frame) {
    s.swingFrom = { yaw: s.yaw, pitch: s.pitch, fov: eyes.fov };
    s.frame = frame;
    s.swing = 0;
    s.off = NONE;
    s.settle = 1;
  }
  // Where the movement has got to: the eased path to the frame, plus what is left of a change of window that came on the way.
  const between = (key) => s.swingFrom[key] + (s.frame[key] - s.swingFrom[key]) * easeInOut(s.swing) + s.off[key] * (1 - easeInOut(s.settle));
  // The window changed shape while a page is open. At rest the view follows it at once, as the page itself does (so it keeps step while an edge is dragged).
  // In the middle of a movement it carries on from where it is: the movement goes on to the new shot, and the difference is eased away.
  function retarget(frame) {
    if (['yaw', 'pitch', 'fov'].every((key) => frame[key] === s.frame[key])) return; // nothing that the shot depends on has changed
    if (s.swing === 1 && s.settle === 1) {
      s.frame = frame;
      return;
    }
    const at = { yaw: between('yaw'), pitch: between('pitch'), fov: between('fov') };
    s.frame = frame;
    s.off = NONE;
    s.off = { yaw: at.yaw - between('yaw'), pitch: at.pitch - between('pitch'), fov: at.fov - between('fov') };
    s.settle = 0;
  }
  function openPage(name) {
    if (s.screen || !pages[name]) return;
    s.screen = name;
    s.refocus = false;
    // `before` is what closing gives back; asked again while still on the way back, that is where she was looking the first time.
    if (!s.returning) s.before = { yaw: s.yaw, pitch: s.pitch, fov: baseFov() };
    s.returning = false;
    moveTo(frameOf());
    if (name === 'about') driver.faceYou(true);
    else if (name === 'projects') books.lift(true);
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    tint(s.hovered, false);
    s.hovered = null;
    refresh();
  }
  // viaClick: closed with the mouse (a click is allowed to ask for the pointer again); Esc is not.
  // His page changed tab while open (the Timeline wants him lower than the About page does): swing to the new close shot from where the view is now.
  function reframe() {
    if (!s.screen || !pages[s.screen].isOpen()) return;
    moveTo(frameOf(pages[s.screen].tab?.()));
  }
  function closePage({ viaClick = false } = {}) {
    if (!s.screen) return;
    const was = s.screen;
    s.screen = null;
    s.returning = true;
    moveTo(s.before);
    s.refocus = !viaClick;
    if (was === 'about') driver.faceYou(false);
    else if (was === 'projects') books.lift(false);
    refresh();
    if (viaClick && s.looking === 'idle') start();
  }

  function act(part = s.hovered) {
    s.hovered = part;
    if (s.hovered === 'crank') s.winTarget = s.winTarget > 0.5 ? 0 : 1;
    else if (s.hovered === 'visor') s.visorTarget = s.visorTarget > 0.5 ? 0 : 1;
    else if (s.hovered === 'glovebox') s.gloveTarget = s.gloveTarget > 0.5 ? 0 : 1;
    else if (s.hovered === 'switch') setMode('chase');
    else if (s.hovered === 'scene') onScene?.();
    else if (s.hovered === 'driver') openPage('about');
    else if (s.hovered === 'books') openPage('projects');
    else if (s.hovered === 'cv') openPage('cv');
    else if (linkOf(s.hovered)) {
      const link = linkOf(s.hovered);
      if (pressed[link.id] > 0) return; // still sinking from the last click: a double click is one tab, not two
      pressed[link.id] = PRESS;
      if (noGesture()) wait(link);
      else openLink(link);
    }
    if (s.touch && s.hovered) { s.hovered = null; refresh(); } // a finger leaves nothing pointed at
  }

  function openLink(link) {
    window.open(link.url, '_blank', 'noopener,noreferrer');
  }

  // No gesture under the lock (Safari): the pointer is let go and the tab opens on the first mouse up or click after that, which has one. Until
  // then the start card stays away and the label says what to do; if no click comes in time, the link is dropped and the card is back.
  function wait(link) {
    clearTimeout(s.waiting?.timer);
    const w = { link, timer: setTimeout(() => { if (s.waiting === w) { s.waiting = null; refresh(); } }, OPEN_WAIT) };
    s.waiting = w;
    document.exitPointerLock();
    refresh();
  }
  function openPending() {
    const w = s.waiting;
    if (!w || document.pointerLockElement) return; // still locked: that mouse up has no gesture either
    clearTimeout(w.timer);
    s.waiting = null;
    s.noStartUntil = performance.now() + 400; // the click that follows this mouse up is the same press: it opens the tab, it does not also take the pointer
    openLink(w.link);
    refresh();
  }

  // What lights up for each part when she points at it.
  const glow = {
    crank: [interior.crankMats.arm, interior.crankMats.knob],
    visor: [interior.visorMats.passenger, interior.visorMats.label].filter(Boolean), // on a phone the stitched words brighten with the cloth, so they stay a step apart from it
    glovebox: [interior.gloveMats.paint, interior.gloveMats.metal, interior.gloveMats.label].filter(Boolean),
    cv: [interior.cvMats.paint],
    switch: [interior.switchMats.metal],
    scene: [interior.knobMats.paint],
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
    if (s.mode === 'fp' && !s.screen && !s.touch && (s.looking === 'locked' || s.looking === 'drag')) {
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

  // ---- What a finger can reach (src/touch.js).
  const at = new THREE.Vector2();
  const spot = new THREE.Vector3();
  function ready3d() {
    eyes.updateWorldMatrix(true, false);
    for (const t of targets) t.updateWorldMatrix(true, false);
  }
  // The part under the point (x, y) of the window, or null. ready3d() must have run.
  function under(x, y) {
    ray.setFromCamera(at.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1), eyes);
    return ray.intersectObjects(targets, false)[0]?.object.userData.part ?? null;
  }
  // Where each part's ring stands: the middle of what is pointed at. His is on his chest, so that no ring covers his face.
  const linkCap = (id) => () => interior.arcade.caps[id].getWorldPosition(spot);
  const middle = (mesh) => () => mesh.getWorldPosition(spot);
  const marks = {
    driver: middle(driver.hits[1]),
    books: () => books.mark(spot), // on the cover, just under its title
    cv: middle(interior.cvHit),
    glovebox: middle(interior.gloveHit),
    crank: middle(interior.crankHit),
    visor: middle(interior.visorHit),
    switch: middle(interior.switchHit),
    scene: middle(interior.sceneHit),
    ...Object.fromEntries(LINKS.map((l) => [`link-${l.id}`, linkCap(l.id)])),
  };
  // The parts in sight that a tap can reach now, each with the place of its ring on the screen.
  function spots() {
    if (s.mode !== 'fp' || s.screen) return [];
    ready3d();
    body.updateWorldMatrix(true, true);
    const found = [];
    for (const [part, where] of Object.entries(marks)) {
      const p = where().project(eyes);
      if (p.z > 1 || Math.abs(p.x) > 0.96 || Math.abs(p.y) > 0.96) continue;
      const x = (p.x * 0.5 + 0.5) * innerWidth;
      const y = (-p.y * 0.5 + 0.5) * innerHeight;
      if (under(x, y) === part) found.push({ part, x, y });
    }
    return found;
  }
  // What a tap at (x, y) means: the ring it is on or beside, else what is under it, else what is nearest round it.
  function partAt(x, y) {
    const near = spots().map((m) => ({ part: m.part, d: Math.hypot(m.x - x, m.y - y) })).filter((m) => m.d <= SLOP).sort((a, b) => a.d - b.d)[0];
    if (near) return near.part;
    const exact = under(x, y);
    if (exact) return exact;
    for (const r of NEAR) {
      const hits = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => under(x + r * Math.cos((k * Math.PI) / 4), y + r * Math.sin((k * Math.PI) / 4))).filter(Boolean);
      if (hits.length) return hits.sort((a, b) => hits.filter((h) => h === b).length - hits.filter((h) => h === a).length)[0];
    }
    return null;
  }

  // The close shot: from where she was looking to his face (and back), with the lens drawing in.
  function swing(dt) {
    if (!s.screen && !s.returning) return;
    const time = calm.matches ? SWING_CALM : s.screen ? SWING_IN : SWING_BACK;
    const step = Math.min(dt / time, SWING_STEP);
    s.swing = Math.min(1, s.swing + step);
    s.settle = Math.min(1, s.settle + step);
    s.yaw = between('yaw');
    s.pitch = between('pitch');
    eyes.fov = between('fov');
    eyes.updateProjectionMatrix();
    if (s.screen) {
      if (s.swing >= 0.8 && !pages[s.screen].isOpen()) pages[s.screen].open('about');
      pages[s.screen].update();
    } else if (s.swing === 1 && s.settle === 1) s.returning = false;
  }

  function update(dt) {
    swing(dt);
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
    if (s.screen || s.returning) s.before.fov = baseFov(); // a phone that was turned: closing gives back the lens for the new shape
    else {
      eyes.fov = baseFov();
      eyes.updateProjectionMatrix();
      if (COARSE && !s.moved) s.pitch = deg(eyes.aspect < 1 ? START_UPRIGHT : START); // turned before she has looked about
    }
    if (s.screen) retarget(frameOf(pages[s.screen].isOpen() ? pages[s.screen].tab?.() : undefined)); // a window that changes shape (a page still swinging in opens on About, whatever tab it was closed on) while his page is open (side sheet or bottom sheet): frame him again
  }

  refresh();
  return {
    eyes, chase, state: s, update, resize, refresh, setMode, openPage, closePage, reframe, turn, start, spots, partAt,
    attach(sc, sh, cv) { screens = sc; pages.about = sc; pages.projects = sh; pages.cv = cv; },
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
  };
}
