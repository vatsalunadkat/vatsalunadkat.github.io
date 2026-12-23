import * as THREE from 'three';
// The shader patches go first, before any material can compile.
import { patchShadowFade, patchRadialFog, buildWorld, SPEED } from './world.js';
import { buildForest, PINES } from './pines.js';
import { drawnTriangles } from './foliage.js';
import { buildCar } from './car.js';
import { buildDrive } from './drive.js';
import { buildInterior } from './interior.js';
import { buildDriver, buildPassenger } from './people.js';
import { buildLook } from './look.js';
import { buildCv } from './cv.js';
import { buildScreens } from './screens.js';
import { buildShelf } from './shelf.js';
import { LINKS } from './links.js';
import { bakeStatic, STYLE, FORCED, setForest, faults } from './util.js';
import { createJudge, nextStep } from './fallback.js';
import { buildPost } from './post.js';
import { buildLoader, paint } from './loader.js';
import { QUALITY, COARSE } from './quality.js';
import { buildTouch } from './touch.js';
import { SCENES, NAMES, after } from './scenes/index.js';
import { buildDresser } from './scenes/dress.js';
import { uniforms as lampUniforms } from './lamps.js';
import { pickScene } from './themes.js';

const VEIL_IN = 420; // ms: the veil's own fade (src/index.html), and a little
const patches = { shadowFade: patchShadowFade(), radialFog: patchRadialFog() };

const $ = (id) => document.getElementById(id);
const ui = { card: $('card'), dot: $('dot'), go: $('go'), cam: $('cam'), fps: $('fps'), tip: $('tip'), tipText: $('tip-text'), tipKey: $('tip-key'), text: $('card-p'), hint: $('card-hint') };
const canvas = $('c');
const loading = buildLoader(ui);
if (COARSE) { // no mouse, no Esc and no C key to name
  ui.text.textContent = 'Drag to look around, then tap the rings you find. Vatsal is driving, on your left.';
  ui.hint.textContent = 'The button in the corner takes you behind the car.';
}

// The card is drawn first, then the heavy work starts: a build that is one long task would keep the page blank until it
// was done. pp:build and pp:ready mark the two ends in the browser's performance timeline.
async function main() {
  await paint();
  performance.mark('pp:build');
  let renderer = null;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  } catch {
    renderer = null;
  }
  if (!renderer || !renderer.capabilities.isWebGL2) {
    loading.fail('This page needs WebGL, and this browser has it turned off.', { reload: false });
    return;
  }
  await run(renderer);
  performance.mark('pp:ready');
}
main().catch((err) => {
  console.error(err);
  loading.fail('The scene could not be built. Reload the page to try again.');
});

async function run(renderer) {
  const DPR_CAP = Math.min(window.devicePixelRatio || 1, QUALITY.pixelRatio);
  let pixelRatio = DPR_CAP;
  renderer.setPixelRatio(pixelRatio);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  // The shadow map is drawn inside the first render call of a frame (a mirror's, or the view's when no mirror is drawn),
  // and info counts it there. It is timed apart, so that the view's own triangles come out the same either way.
  let shadowTris = 0;
  const drawShadows = renderer.shadowMap.render.bind(renderer.shadowMap);
  renderer.shadowMap.render = (lights, shadowScene, shadowCamera) => {
    const before = renderer.info.render.triangles;
    drawShadows(lights, shadowScene, shadowCamera);
    shadowTris += renderer.info.render.triangles - before;
  };

  const scene = new THREE.Scene();
  // render() brings the matrices up to date once a frame; three would otherwise do it again for every mirror and pass.
  scene.matrixWorldAutoUpdate = false;
  // Which scene: picked before the script ran (the head of the page), so that nothing flashed the wrong colour.
  let sceneName = globalThis.__ppScene ?? pickScene(NAMES);
  await loading.step('Painting the sky', 0);
  const dresser = buildDresser({ renderer, scene });
  const { env, gloss } = dresser.reflectIn(SCENES[sceneName]);
  await loading.step('Laying the road', 0.04);
  let world = buildWorld(scene, SCENES[sceneName].world);
  await loading.step('Planting the forest', 0.15);
  const treesOf = (name) => SCENES[name].trees ?? PINES; // what a scene's forest is planted with
  let forest = buildForest(scene, undefined, undefined, treesOf(sceneName));
  await loading.step('Building the car', 0.17);
  const car = buildCar(env, gloss);
  scene.add(car.root);
  await loading.step('Fitting the interior', 0.42);
  const interior = buildInterior(car, env);
  dresser.wear(car, interior);
  await loading.step('Seating the people', 0.55);
  const driver = buildDriver(car.body, interior);
  const passenger = buildPassenger(car.body);
  const look = buildLook({ canvas, body: car.body, scene, interior, car, ui, driver, books: passenger, ready: loading.ready, onScene: () => changeScene() });
  // Where the corner of his glasses is on the screen (px), seen from the camera in use; null when it is behind the camera.
  const glassesAt = new THREE.Vector3();
  function glassesPx() {
    const cam = look.camera();
    driver.person.glassesPoint.updateWorldMatrix(true, false);
    cam.updateMatrixWorld(true);
    driver.person.glassesPoint.getWorldPosition(glassesAt).project(cam);
    return glassesAt.z > 1 ? null : [(glassesAt.x * 0.5 + 0.5) * innerWidth, (-glassesAt.y * 0.5 + 0.5) * innerHeight];
  }
  // Where the CV folder is on the screen (px), seen from the camera in use: its middle, and the box round its hit volume (left, top, right, bottom).
  const folderAt = new THREE.Vector3();
  function folderPx() {
    const cam = look.camera();
    const { width, height, depth } = interior.cvHit.geometry.parameters;
    interior.cvHit.updateWorldMatrix(true, false);
    cam.updateMatrixWorld(true);
    const at = (x, y, z) => interior.cvHit.localToWorld(folderAt.set(x, y, z)).project(cam);
    const xs = [];
    const ys = [];
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
      const p = at((sx * width) / 2, (sy * height) / 2, (sz * depth) / 2);
      xs.push((p.x * 0.5 + 0.5) * innerWidth);
      ys.push((-p.y * 0.5 + 0.5) * innerHeight);
    }
    const mid = at(0, 0, 0);
    return { px: [(mid.x * 0.5 + 0.5) * innerWidth, (-mid.y * 0.5 + 0.5) * innerHeight].map(Math.round), box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(Math.round) };
  }
  const screens = buildScreens({ root: document.getElementById('screens'), project: glassesPx, onClose: (o) => look.closePage(o), onTab: () => look.reframe() });
  const shelf = buildShelf({ root: document.getElementById('shelf'), onClose: (o) => look.closePage(o) });
  const cv = buildCv({ root: document.getElementById('cv'), onClose: (o) => look.closePage(o) });
  look.attach(screens, shelf, cv);
  const touch = buildTouch({ canvas, look, pages: { about: screens, projects: shelf, cv }, rings: document.getElementById('spots'), ready: loading.ready });
  const baked = bakeStatic(car.body);
  let wear = dresser.dress(SCENES[sceneName], world, forest);
  interior.knob.set(NAMES.indexOf(sceneName), true);
  const post = buildPost(renderer, scene, STYLE, look.eyes, car.root);
  const drive = buildDrive(SPEED);
  // The mirrors draw into the same kind of buffer as the view: the graphics card builds every shader again for each kind.
  if (post) for (const m of [...Object.values(interior.mirrors), ...Object.values(car.doorMirrors)]) m.rt.texture.type = THREE.HalfFloatType;

  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const sharpen = () => scene.traverse((o) => {
    const m = o.material;
    for (const tex of m ? [m.map, m.bumpMap] : []) if (tex && tex.anisotropy > 1) tex.anisotropy = maxAniso;
  });
  sharpen();

  function resize() {
    renderer.setSize(innerWidth, innerHeight);
    if (post) post.setSize(innerWidth, innerHeight, pixelRatio);
    look.resize(innerWidth, innerHeight);
  }
  addEventListener('resize', resize);
  resize();

  // ---- Simulation.
  let t = 0;
  let metres = 0;
  function simulate(dt) {
    t += dt;
    drive.update(t, dt);
    const { x, psi, v, sw } = drive.state;
    const d = v * dt;
    metres += d;
    world.scroll(d, dt);
    forest.scroll(d);
    // The road runs straight along the world's z: the car's place in its lane and its heading against the road
    // are the car's own, so they move the car (and the wheels hung on it), and everything in it.
    car.root.position.x = x;
    car.root.rotation.y = -psi; // + is to the right, and a turn to the left is + about y
    car.update(t, dt, v, drive.state);
    interior.setSpeed(v * 3.6);
    driver.update(t, dt, sw);
    look.update(dt);
    passenger.update(t, dt, look.state.yaw, look.state.pitch, look.state.win);
    interior.knob.update(dt);
  }

  // ---- Drawing: the mirrors for the active camera, then the view.
  // The rear-view mirror and the two door mirrors draw whenever they face the camera and are in its view; the makeup mirror also needs its visor down.
  const mirrors = { ...interior.mirrors, doorL: car.doorMirrors.left, doorR: car.doorMirrors.right };
  const mirrorState = Object.fromEntries(Object.keys(mirrors).map((name) => [name, { facing: false, inView: false }]));
  const frustum = new THREE.Frustum();
  const pv = new THREE.Matrix4();
  const eye = new THREE.Vector3();
  // From behind the car a mirror a few pixels across (all of them are) is redrawn every third frame, each in its own turn:
  // what it shows cannot be made out, and each drawing of one is much of the forest again. From a seat every one is drawn,
  // however small the window makes it.
  const TINY = 40; // CSS px across
  const list = Object.entries(mirrors);
  const drawnAt = list.map(() => -Infinity);
  const wanted = [];
  function drawMirrors(cam) {
    wanted.length = 0;
    for (let i = 0; i < list.length; i++) {
      const [name, m] = list[i];
      const st = mirrorState[name];
      st.facing = m.faces(eye);
      st.inView = frustum.intersectsObject(m.mesh);
      const open = name !== 'makeup' || look.visorOpen() > 0.1;
      if (!open || !st.facing || !st.inView) continue;
      if (look.state.mode === 'chase' && m.renders && m.across(cam, eye, innerHeight) < TINY && (drawn + i) % 3) continue;
      wanted.push(i);
    }
    // On a slow machine (src/fallback.js) they take turns: one a frame at most, the one that has waited longest, and none
    // twice running.
    if (mirrorTurns && wanted.length) {
      const next = wanted.reduce((a, b) => (drawnAt[b] < drawnAt[a] ? b : a));
      wanted.length = 0;
      if (drawn - drawnAt[next] > 1) wanted.push(next);
    }
    for (const i of wanted) {
      list[i][1].render(renderer, scene, eye);
      drawnAt[i] = drawn;
    }
  }
  let frameCalls = 0;
  renderer.info.autoReset = false;
  function render() {
    renderer.info.reset();
    shadowTris = 0;
    renderer.shadowMap.needsUpdate = true;
    scene.updateMatrixWorld();
    wear.frame(t, metres, -car.root.rotation.y);
    const cam = debugCam || look.camera();
    cam.updateWorldMatrix(true, false);
    eye.setFromMatrixPosition(cam.matrixWorld);
    frustum.setFromProjectionMatrix(pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    drawMirrors(cam);
    const before = renderer.info.render.calls;
    const trisBefore = renderer.info.render.triangles;
    const shadowBefore = shadowTris;
    if (post) post.render(cam);
    else renderer.render(scene, cam);
    frameCalls = renderer.info.render.calls;
    viewCalls = frameCalls - before;
    viewTris = renderer.info.render.triangles - trisBefore - (shadowTris - shadowBefore); // the view alone: no mirrors, no shadow map
    drawn++;
    touch.update();
  }
  const corner = new THREE.Vector3();
  function onScreen(glass) {
    const cam = debugCam || look.camera();
    cam.updateWorldMatrix(true, false);
    glass.updateWorldMatrix(true, false);
    const box = new THREE.Box2().makeEmpty();
    glass.geometry.computeBoundingBox();
    const { min, max } = glass.geometry.boundingBox;
    for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) {
      corner.set(x, y, 0).applyMatrix4(glass.matrixWorld).project(cam);
      box.expandByPoint(new THREE.Vector2(((corner.x + 1) / 2) * innerWidth, ((1 - corner.y) / 2) * innerHeight));
    }
    return [box.min.x, box.min.y, box.max.x, box.max.y].map(Math.round);
  }
  let debugCam = null;
  let viewCalls = 0;
  let viewTris = 0;
  let drawn = 0; // frames drawn since the page opened

  // ---- Frame rate: a 2 s average and a readout on F.
  const times = [];
  let readoutAt = 0;
  function fps() {
    if (times.length < 2) return 0;
    return ((times.length - 1) * 1000) / (times[times.length - 1] - times[0]);
  }
  function measure(now) {
    times.push(now);
    while (times.length && now - times[0] > 2000) times.shift();
    if (look.state.fps && now - readoutAt > 500) {
      ui.fps.textContent = `${Math.round(fps())} fps`;
      readoutAt = now;
    }
  }

  // ---- A machine still too slow: one step down at a time (src/fallback.js). Everything here can be changed while driving.
  let mirrorTurns = false;
  let ao = !!post && STYLE === 'smooth';
  let trees = QUALITY.forest;
  let shadowMap = QUALITY.shadowMap;
  let rebuilding = false;
  let planted = null; // the newest shader when a replanted forest had been compiled, for the tests
  const newestProgram = () => Math.max(...renderer.info.programs.map((p) => p.id));
  const drawnNow = () => ({ ao, mirrorTurns, pixelRatio, forest: trees, shadowMap });
  const unplantable = {}; // a forest that could not be built counts as had, so that it is not tried over and over
  const toStep = () => nextStep({ ...drawnNow(), ...unplantable }, FORCED);
  function setPixelRatio(to) {
    pixelRatio = to;
    renderer.setPixelRatio(pixelRatio);
    resize();
  }
  function fallBack() {
    const step = rebuilding || changing ? null : toStep();
    if (!step) return null;
    const { set } = step;
    if ('ao' in set) {
      post.occlusionOff();
      ao = false;
    }
    if ('mirrorTurns' in set) mirrorTurns = true;
    if ('pixelRatio' in set) setPixelRatio(set.pixelRatio);
    if ('shadowMap' in set) {
      shadowMap = set.shadowMap;
      sizeShadows();
    }
    if ('forest' in set) replant(set.forest);
    return step.name;
  }
  function sizeShadows() {
    const { shadow } = world.sun;
    const size = Math.min(shadowMap, world.shadowMost); // a scene may ask for softer, cheaper shadows
    shadow.mapSize.set(size, size);
    shadow.map?.dispose();
    shadow.map = null; // made again at the new size by the next frame
  }
  // ---- Another scene (the knob on the dash, or N): the next one round. A veil of its own haze is drawn over the window,
  // and behind it the world is thrown away and built anew and the car and the forest change clothes; the drive, her view
  // and the place on the road go on. A second press while it changes does nothing.
  const veil = $('veil');
  let changing = false;
  let hidden = false; // the veil is over everything: nothing is drawn until the new shaders are ready
  const pause = (ms) => new Promise((done) => setTimeout(done, ms));
  const builds = []; // for the tests: each scene put up, and how thick the veil was over it then
  // Takes down what is up and puts scene `to` in its place, in one go, so that no frame finds half a scene. Also the way
  // back to the old scene when the new one cannot be built.
  function putUp(to) {
    wear.off();
    world.dispose();
    sceneName = to;
    interior.knob.set(NAMES.indexOf(to));
    globalThis.__ppPaint?.(to);
    const def = SCENES[to];
    builds.push({ scene: to, veil: Number(getComputedStyle(veil).opacity) });
    dresser.reflectIn(def);
    world = buildWorld(scene, def.world);
    world.scroll(metres, 0);
    sizeShadows();
    // A scene with other trees has the forest planted anew, its chunks standing where the old one's did.
    if (forest.species !== treesOf(to).id) {
      const next = buildForest(scene, undefined, forest.state(), treesOf(to));
      forest.dispose();
      forest = next;
    }
    wear = dresser.dress(def, world, forest);
    sharpen();
  }
  // False if the scene was not changed: asked for while one is changing, or it failed and the old one is up again.
  async function changeScene(to = after(sceneName)) {
    if (changing || !watching || !SCENES[to] || to === sceneName) return false;
    changing = true;
    const was = sceneName;
    let changed = false;
    interior.knob.set(NAMES.indexOf(to));
    globalThis.__ppPaint?.(to, true); // the veil takes the new scene's colours
    veil.classList.add('on');
    try {
      await pause(VEIL_IN);
      // A busy computer starts the veil's fade late, so the clock alone does not say that it is shut; half a second more is the most it gets.
      for (let i = 0; i < 25 && Number(getComputedStyle(veil).opacity) < 1; i++) await pause(20);
      while (rebuilding) await pause(50);
      hidden = true;
      try {
        putUp(to);
        changed = true;
      } catch (error) {
        console.error(error);
        putUp(was);
      }
      await compiled(scene);
    } catch (error) {
      console.error(error);
      location.reload(); // neither scene can be put up
    } finally {
      hidden = false;
      await pause(60); // a frame of the scene is up before the veil lifts
      veil.classList.remove('on');
      changing = false; // only now: a press before the veil has started to lift would lift it under the next scene
      judge.reset();
    }
    return changed;
  }
  // Stand-ins for the meshes that share three's own depth material in the shadow pass, one of them for those in many copies.
  const plainShadow = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshDepthMaterial({ side: THREE.BackSide }));
  const plainShadows = new THREE.InstancedMesh(plainShadow.geometry, plainShadow.material, 1);
  const noPicture = new THREE.Texture();
  // The shaders of what is in `holder`, compiled off the main thread before it is first drawn: for a buffer, as the
  // mirrors and the screen effects draw, and for the screen.
  async function compiled(holder) {
    const casting = [];
    let copies = false;
    holder.traverse((o) => {
      if (o.customDepthMaterial) casting.push([o, o.material]);
      else if (o.isInstancedMesh && o.castShadow) copies = true;
    });
    // That shared material's shader is made for the first mesh it draws, with a picture or without, and kept for the rest.
    let first = null;
    scene.traverse((o) => { if (!first && o.isMesh && o.castShadow && !o.customDepthMaterial) first = o; });
    plainShadow.material.map = first?.material.map ? noPicture : null;
    const { fog } = scene;
    const waits = [];
    try {
      renderer.setRenderTarget(interior.mirrors.rear.rt);
      waits.push(renderer.compileAsync(holder, look.camera(), scene));
      if (!post && holder === scene) {
        renderer.setRenderTarget(null);
        waits.push(renderer.compileAsync(holder, look.camera(), scene));
        renderer.setRenderTarget(interior.mirrors.rear.rt);
      }
      // The shadow pass draws with a mesh's customDepthMaterial, which compile() does not look at: so the meshes wear it
      // while it is compiled, as that pass will draw them (the other side of the leaf, no fog).
      for (const [o, material] of casting) {
        o.material = o.customDepthMaterial;
        o.material.side = material.shadowSide ?? { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide }[material.side];
      }
      // Those meshes, and the stand-ins for all the others: that pass draws nothing else, and without the fog every other material would be compiled a second time for nothing.
      scene.fog = null;
      const worn = { traverse: (visit) => [...casting.map(([o]) => o), plainShadow, ...(copies ? [plainShadows] : [])].forEach(visit), traverseVisible() {} };
      waits.push(renderer.compileAsync(worn, look.camera(), scene));
    } catch {
      // the first frame compiles what is left
    } finally {
      // Before any frame is drawn, whatever happened: what was only for compiling is put back.
      scene.fog = fog;
      for (const [o, material] of casting) o.material = material;
      renderer.setRenderTarget(null);
    }
    await Promise.allSettled(waits);
  }
  // The same for what the screen effects draw with (src/post.js).
  function compiledSteps() {
    if (!post) return null;
    const sheet = new THREE.PlaneGeometry().deleteAttribute('normal'); // as three's own full-screen sheet: a shader is made for the attributes it gets
    const group = (meshes) => new THREE.Group().add(...meshes);
    const waits = [];
    const prepare = (meshes, target, lit) => {
      if (!meshes.length) return;
      renderer.setRenderTarget(target);
      waits.push(renderer.compileAsync(group(meshes), look.camera(), lit));
    };
    prepare(post.steps().map((m) => new THREE.Mesh(sheet, m)), interior.mirrors.rear.rt);
    prepare([new THREE.Mesh(sheet, post.last())], null);
    const worn = post.normals();
    if (worn) {
      // One mesh of each kind the occlusion's own drawing of the scene has: single, in many copies, and in copies with a colour each.
      const plane = new THREE.PlaneGeometry();
      const kinds = new Map([['single', new THREE.Mesh(plane, worn)]]);
      scene.traverse((o) => {
        if (!o.isInstancedMesh || o.userData.band) return;
        const copy = new THREE.InstancedMesh(plane, worn, 1);
        if (o.instanceColor) copy.setColorAt(0, new THREE.Color());
        kinds.set(o.instanceColor ? 'coloured' : 'copies', copy);
      });
      prepare([...kinds.values()], interior.mirrors.rear.rt, scene);
    }
    renderer.setRenderTarget(null);
    return Promise.all(waits);
  }
  // The other forest is built beside the one on screen, in one go: one long frame (34 ms of building on an Apple M6, 126 ms
  // with its processor slowed four times). Its shaders are compiled while the drive goes on, and then it takes the old one's
  // place: the same trunks where they stood.
  async function replant(kind) {
    rebuilding = true;
    const was = trees;
    let next;
    try {
      trees = kind;
      setForest(kind);
      const holder = new THREE.Group();
      const at = metres;
      next = buildForest(holder, undefined, forest.state(), treesOf(sceneName));
      wear.replanted(next);
      await compiled(holder);
      planted = newestProgram();
      next.scroll(metres - at);
      forest.dispose();
      forest = next;
      for (const o of [...holder.children]) scene.add(o);
    } catch (error) {
      console.error(error); // the old forest stays
      trees = was;
      setForest(was);
      if (next && next !== forest) next.dispose();
      unplantable.forest = kind;
    } finally {
      rebuilding = false;
      judge.reset();
    }
  }
  // The judge asks for a frame to be timed: read a pixel back, which waits for the graphics card to finish, then let the
  // rest of this frame's work run, and take the time from the frame's start.
  const judge = createJudge();
  const gl = renderer.getContext();
  const pixel = new Uint8Array(4);
  const timer = new MessageChannel();
  let frameStart = 0;
  let watching = false; // not until the scene is up
  timer.port1.onmessage = () => {
    const now = performance.now();
    if (judge.cost(now, now - frameStart)) fallBack();
  };
  function watch(now) {
    if (!watching || rebuilding || changing || !judge.tick(now) || !toStep()) return;
    frameStart = now;
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    timer.port2.postMessage(0);
  }

  // ---- The loop.
  let frozen = false;
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    if (!frozen) simulate(dt);
    if (!hidden) render();
    measure(now);
    watch(now);
    pending = requestAnimationFrame(frame);
  }
  let pending = 0;
  // The first frame is drawn behind the loader, where the shaders are compiled, so that the scene is there when the
  // button turns on. The compile runs off the main thread, and the bar moves on before the frame that finishes it.
  await loading.step('Getting ready', 0.6);
  try {
    await Promise.all([compiled(scene), compiledSteps()]);
  } catch {
    // the first frame compiles what is left
  }
  await loading.step('Getting ready', 0.9);
  render();
  pending = requestAnimationFrame(frame);
  // A tab nobody is looking at draws nothing, and the time it was away is not made up for. (Only from here on: before this there
  // is no loop to stop, and starting one would leave two.)
  document.addEventListener('visibilitychange', () => {
    cancelAnimationFrame(pending);
    if (document.hidden) return;
    last = performance.now();
    times.length = 0;
    judge.reset();
    pending = requestAnimationFrame(frame);
  });

  // ---- Debug hooks for the tests.
  const shadowCoord = new THREE.Vector3();
  let shadeSheet = null;
  const r2 = (v) => Math.round(v * 100) / 100;
  const r4 = (v) => Math.round(v * 1e4) / 1e4;
  window.__pp = {
    scene: () => sceneName,
    scenes: () => NAMES.slice(),
    changeScene,
    changing: () => changing,
    lamps: lampUniforms,
    falling: () => ({ count: wear.falling?.count() ?? 0, meshes: (wear.falling?.meshes ?? []).length }),
    knob: () => interior.knob.angle(),
    // Where the knob is (body space) and where its label is on the screen (CSS px: left, top, right, bottom).
    knobAt: () => interior.sceneHit.position.toArray(),
    labelBox: () => {
      const cam = look.camera();
      car.body.updateWorldMatrix(true, true);
      cam.updateMatrixWorld(true);
      const { min, max } = interior.sceneLabel;
      const pts = [min.x, max.x].flatMap((x) => [min.y, max.y].map((y) => car.body.localToWorld(new THREE.Vector3(x, y, (min.z + max.z) / 2)).project(cam)));
      const xs = pts.map((q) => ((q.x + 1) / 2) * innerWidth), ys = pts.map((q) => ((1 - q.y) / 2) * innerHeight);
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(Math.round);
    },
    probeFalling: (o) => { wear.falling?.probe(o); render(); },
    dress: () => ({ dials: interior.lamps.dial.emissiveIntensity, head: car.lamps.head.emissive.getHexString(), tail: car.lamps.tail.emissive.getHexString(), fog: scene.fog.color.getHexString(), page: getComputedStyle(document.body).backgroundColor, theme: document.querySelector('meta[name=theme-color]')?.content ?? null, falling: wear.falling?.count() ?? 0, litter: car.body.getObjectByName('litter')?.count ?? 0, trees: forest.species, frost: ['windscreen', 'glassR', 'roofGlass'].filter((n) => scene.getObjectByName(`frost-${n}`)).length, veil: $('veil').classList.contains('on'), drops: scene.getObjectsByProperty('isMesh', true).filter((o) => o.name.startsWith('drops-')).length, wiped: car.wiped(), hisWindow: car.sideGlass[-1].visible }),
    look: (y, p) => look.look(y, p),
    mode: (m) => look.setMode(m),
    windowTo: (v) => look.windowTo(v),
    visorTo: (v) => look.visorTo(v),
    gloveTo: (v) => look.gloveTo(v),
    glow: () => look.glowHex(),
    // The instrument pod as built: each dial's sheet cell, centre x and radius, the red lamp, and where the two live needles turn.
    pod: () => ({
      gauges: interior.pod.gauges.map((g) => ({ dial: g.dial, x: r4(g.x), r: r4(g.r) })),
      lamp: (() => {
        const l = interior.pod.lamp;
        if (!l) return null;
        car.body.updateWorldMatrix(true, true);
        const p = car.body.worldToLocal(l.getWorldPosition(new THREE.Vector3()));
        let root = l, shown = true;
        for (let o = l; o; o = o.parent) { root = o; if (!o.visible) shown = false; }
        return { x: r4(p.x), y: r4(p.y), color: l.material.color.getHex(), drawn: shown && root.isScene === true };
      })(),
      needles: { speed: r4(interior.needles.speed.position.x), revs: r4(interior.needles.revs.position.x) },
    }),
    // The roof's top in car-body space over (x, z): [y, what it is] of the first solid thing met from above (null if none; the windscreen
    // is not counted, the roof window is, by its name). A thing hung under the roof stays below it, so it is never what a ray meets first.
    roofTop: (x, z) => {
      car.body.updateWorldMatrix(true, true);
      const o = car.body.localToWorld(new THREE.Vector3(x, 2.5, z));
      const d = new THREE.Vector3(0, -1, 0).transformDirection(car.body.matrixWorld);
      const hit = new THREE.Raycaster(o, d, 0, 5).intersectObject(car.body, true).find((h) => h.object.isMesh && h.object.material !== car.parts.glass);
      return hit ? [r4(car.body.worldToLocal(hit.point.clone()).y), hit.object.name] : null;
    },
    // Where a button's front face is on the screen (CSS px: left, top, right, bottom), seen by the camera in use.
    capBox: (id) => {
      const cam = debugCam || look.camera();
      car.body.updateWorldMatrix(true, true);
      cam.updateMatrixWorld(true);
      const cap = interior.arcade.caps[id];
      const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => cap.localToWorld(new THREE.Vector3(sx * 0.016, sy * 0.016, 0.00325)).project(cam));
      const xs = pts.map((q) => (q.x + 1) / 2 * innerWidth);
      const ys = pts.map((q) => (1 - q.y) / 2 * innerHeight);
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(Math.round);
    },
    // The words stitched under the passenger's sun visor, seen by the camera in use: their four corners on the screen (CSS px: top left, top right, bottom left,
    // bottom right of the text as it reads), whether the eye is on the side they face, how far down the visor is, and, in the visor's own space (m), the box the
    // words fill and the box of the visor's cloth.
    // The words on the glove box lid (at a desk), by the camera in use: their four corners on the screen (CSS px: top left, top right, bottom left, bottom right),
    // whether the eye is on the side they face, how far open the lid is, and, on the shut lid's face (m: x across, y up it, z out of it), the box they fill, the
    // lid's own and the foot of its handle.
    escWords: () => {
      const e = interior.esc;
      if (!e) return null;
      const cam = debugCam || look.camera();
      car.body.updateWorldMatrix(true, true);
      cam.updateMatrixWorld(true);
      const m = e.label;
      const { width: w, height: h } = m.geometry.parameters;
      const local = [[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([sx, sy]) => new THREE.Vector3(sx * w / 2, sy * h / 2, 0));
      const corners = local.map((p) => {
        const q = m.localToWorld(p.clone()).project(cam);
        return [Math.round((q.x + 1) / 2 * innerWidth), Math.round((1 - q.y) / 2 * innerHeight)];
      });
      const at = m.getWorldPosition(new THREE.Vector3());
      const normal = new THREE.Vector3(0, 0, 1).transformDirection(m.matrixWorld);
      const shut = local.map((p) => e.face(p.clone().applyQuaternion(m.quaternion).add(m.position).add(interior.glove.position))); // as it lies with the lid shut
      const span = (f) => [0, 1, 2].map((i) => r4(f(...shut.map((p) => p[i]))));
      return {
        corners, facing: normal.dot(cam.getWorldPosition(new THREE.Vector3()).sub(at)) > 0, open: r2(look.gloveOpen()),
        words: { min: span(Math.min), max: span(Math.max) }, lid: e.lid, handle: e.handle,
      };
    },
    visorLabel: () => {
      const cam = debugCam || look.camera();
      const m = interior.visorLabel;
      if (!m) return null;
      car.body.updateWorldMatrix(true, true);
      cam.updateMatrixWorld(true);
      const { width: w, height: h } = m.geometry.parameters;
      const local = [[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([sx, sy]) => new THREE.Vector3(sx * w / 2, sy * h / 2, 0));
      const corners = local.map((p) => {
        const q = m.localToWorld(p.clone()).project(cam);
        return [Math.round((q.x + 1) / 2 * innerWidth), Math.round((1 - q.y) / 2 * innerHeight)];
      });
      const at = m.getWorldPosition(new THREE.Vector3());
      const normal = new THREE.Vector3(0, 0, 1).transformDirection(m.matrixWorld);
      const box = (b) => ({ min: b.min.toArray().map(r4), max: b.max.toArray().map(r4) });
      m.updateMatrix();
      const slab = interior.visorSlab;
      slab.updateMatrix();
      slab.geometry.computeBoundingBox();
      return {
        corners, facing: normal.dot(cam.getWorldPosition(new THREE.Vector3()).sub(at)) > 0, open: look.visorOpen(),
        words: box(new THREE.Box3().setFromPoints(local.map((p) => p.clone().applyMatrix4(m.matrix)))),
        cloth: box(slab.geometry.boundingBox.clone().applyMatrix4(slab.matrix)),
      };
    },
    // A ray at the console's face, `dx` along it and `dy` up it from its middle, from 30 cm out along its normal straight at it: the
    // distance to the first solid thing it meets (null if none).
    consoleRay: (dx, dy) => {
      const c = interior.arcade.console;
      car.body.updateWorldMatrix(true, true);
      const n = c.normal.clone();
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(c.quaternion);
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(c.quaternion);
      const o = c.centre.clone().addScaledVector(n, 0.3).addScaledVector(right, dx).addScaledVector(up, dy);
      const wo = car.body.localToWorld(o.clone());
      const wd = n.clone().negate().transformDirection(car.body.matrixWorld);
      const hit = new THREE.Raycaster(wo, wd, 0, 2).intersectObject(car.body, true).find((h) => h.object.isMesh && h.object.material !== car.parts.glass);
      return hit ? r4(hit.distance) : null;
    },
    // The overhead console as built, in car-body space: its middle, the way its face points, its eight corners and half sizes.
    arcadeBar: () => {
      const c = interior.arcade.console;
      const a = (v) => [r4(v.x), r4(v.y), r4(v.z)];
      return { centre: a(c.centre), normal: a(c.normal), corners: c.corners.map(a), halfW: c.halfW, halfH: c.halfH };
    },
    // A sheet hung in the sun's way, 30 cm up the sun's ray from a point in car-body space (so that its shadow falls there), or taken
    // away with no point. It draws nothing; it only shades.
    shade: (x, y, z) => {
      if (!shadeSheet) {
        shadeSheet = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.004), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
        shadeSheet.castShadow = true;
        shadeSheet.frustumCulled = false;
        scene.add(shadeSheet);
      }
      shadeSheet.visible = x !== undefined;
      if (x === undefined) return;
      car.body.updateWorldMatrix(true, true);
      const toSun = world.sun.position.clone().sub(world.sun.target.position).normalize();
      shadeSheet.position.copy(car.body.localToWorld(new THREE.Vector3(x, y, z))).addScaledVector(toSun, 0.3);
      shadeSheet.lookAt(shadeSheet.position.clone().add(toSun));
      shadeSheet.updateMatrixWorld(true);
    },
    // The arcade buttons: each one's link, where its cap is in car-body space, how far it has sunk (m), its glow and what its logo is made of.
    arcade: () => {
      car.body.updateWorldMatrix(true, true);
      return LINKS.map((l) => {
        const cap = interior.arcade.caps[l.id];
        const p = car.body.worldToLocal(cap.getWorldPosition(new THREE.Vector3()));
        return { id: l.id, label: l.label, url: l.url, x: r4(p.x), y: r4(p.y), z: r4(p.z), sunk: r4(interior.arcade.restZ - cap.position.z), glow: cap.material.emissive.getHex(), logo: cap.getObjectByName(`logo:${l.id}`)?.material.type };
      });
    },
    // He turns his head to her and stays (true), or goes back to glancing about (false).
    driverLook: (on) => driver.faceYou(on),
    // Where each point of the outline of her two sunglass lenses is on the screen, and where her head is (car-body space), for the tests.
    lenses: () => {
      const cam = debugCam || look.camera();
      car.body.updateWorldMatrix(true, true);
      cam.updateMatrixWorld(true);
      const out = { head: car.body.worldToLocal(passenger.person.head.getWorldPosition(new THREE.Vector3())).toArray().map(r4) };
      for (const s of [-1, 1]) {
        out[s] = passenger.person.lensMarks[s].map((o) => {
          const q = o.getWorldPosition(new THREE.Vector3()).project(cam);
          return [(q.x + 1) / 2 * innerWidth, (1 - q.y) / 2 * innerHeight];
        });
      }
      return out;
    },
    // What each of the two wears on the eyes: dark lenses, clear glasses; and, with dark lenses, the gap between them over the nose and the width of one (mm).
    eyewear: () => Object.fromEntries([['driver', driver.person], ['passenger', passenger.person]].map(([who, p]) => {
      const out = { dark: !!p.lensMarks, clear: !!p.glassesPoint };
      if (p.lensMarks) {
        const left = p.lensMarks[-1].map((o) => o.position.x);
        const right = p.lensMarks[1].map((o) => o.position.x);
        const mm = 1000 * p.head.scale.x;
        out.gap = (Math.min(...right) - Math.max(...left)) * mm;
        out.width = (Math.max(...right) - Math.min(...right)) * mm;
      }
      return [who, out];
    })),
    pile: () => passenger.book.position.toArray().map((v) => Math.round(v * 1e4) / 1e4), // where the pile in her lap is, in car-body space (m)
    // The page that is open ('about' or null), its tab, and the driver's hit volumes (where a click lands on him).
    // The page that is open (null, 'about', 'projects' or 'cv'), whether it is up, the About tab, the lens, the open book (its id) and the one in the middle of the shelf, how far the pile is lifted (0 to 1), and the CV's zoom.
    page: () => ({
      screen: look.state.screen, shown: ({ projects: shelf, cv }[look.state.screen] ?? screens).isOpen(), tab: screens.tab(), fov: Math.round(look.eyes.fov * 10) / 10,
      book: shelf.book(), shelf: shelf.index(), zoom: cv.zoom(), lift: Math.round(passenger.lifted() * 1000) / 1000, reach: Math.round(passenger.reach() * 1e5) / 1e5,
    }),
    // The camera in use, in car-body space (so the car's own motion is not in it): where it is, which way it looks and its field of view.
    view: () => {
      const cam = look.camera();
      car.body.updateWorldMatrix(true, false);
      cam.updateWorldMatrix(true, false);
      const inv = car.body.getWorldQuaternion(new THREE.Quaternion()).invert();
      return { pos: car.body.worldToLocal(cam.getWorldPosition(new THREE.Vector3())).toArray(), dir: cam.getWorldDirection(new THREE.Vector3()).applyQuaternion(inv).toArray(), fov: cam.fov };
    },
    // One step down of the pixel ratio alone (false when it is at the lowest).
    stepDown: () => (pixelRatio > 1 ? (setPixelRatio(pixelRatio > 1.25 ? 1.25 : 1), true) : false),
    // The fallback for a slow machine: take the next step now (its name, or null when there is none), what is drawn since,
    // and its two deciders on their own, for frames with made-up times.
    fallBack,
    level: () => ({ ...drawnNow(), busy: rebuilding }),
    judge: createJudge,
    nextStep,
    work: () => ({ samples: post?.samples() ?? null, buffers: post?.buffers() ?? null, newest: newestProgram(), planted, programs: renderer.info.programs.length, ...renderer.info.memory }),
    trunks: () => forest.trunks(),
    stand: () => forest.stand(),
    coat: () => forest.coat(),
    // The materials in the car that take light and have no cabin lamps, or no dusting (the night scenes).
    unlit: () => {
      const found = new Set();
      car.root.traverse((o) => {
        for (const m of [o.material ?? []].flat()) {
          const takesLight = !(m.isMeshBasicMaterial || m.isShaderMaterial || m.isLineBasicMaterial || m.isPointsMaterial || m.isSpriteMaterial || m.isShadowMaterial);
          if (takesLight && !/lamps-(cabin|world)-dust/.test(m.customProgramCacheKey())) found.add(m);
        }
      });
      return [...found].map((m) => `${m.type} ${m.color?.getHexString()}`);
    },
    builds: () => builds,
    fail: (where, times = 1) => { faults[where] = times; },
    // The second compile of a replanting throws, as a lost context might; and whether the scene is dressed as it should be.
    failCompile: () => {
      const real = renderer.compileAsync;
      let calls = 0;
      renderer.compileAsync = (...args) => {
        if (++calls === 2) throw new Error('compile');
        return real.apply(renderer, args);
      };
    },
    dressed: () => {
      let depth = 0;
      scene.traverse((o) => { if (o.material?.isMeshDepthMaterial) depth++; });
      return { fog: !!scene.fog, depth };
    },
    // The box round his head and hair on the screen (px: left, top, right, bottom), and what a tap can reach now with the place of each ring.
    headBox: () => {
      const cam = debugCam || look.camera();
      cam.updateMatrixWorld(true);
      const { min, max } = driver.headBox();
      const xs = [];
      const ys = [];
      for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
        const q = new THREE.Vector3(x, y, z).project(cam);
        xs.push((q.x + 1) / 2 * innerWidth);
        ys.push((1 - q.y) / 2 * innerHeight);
      }
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(Math.round);
    },
    spots: () => look.spots().map((m) => ({ part: m.part, x: Math.round(m.x), y: Math.round(m.y) })),
    frames: () => drawn,
    needles: () => forest.needles(), // the triangles of needles and twigs on each kind of pine near the car
    // The box round the lettering on the cover of the top book in her lap, on the screen (px: left, top, right, bottom).
    coverTitle: () => {
      const cam = look.camera();
      cam.updateMatrixWorld(true);
      let plaque = null;
      passenger.book.traverse((o) => { if (o.name.startsWith('cover-title:')) plaque = o; });
      if (!plaque) return null;
      plaque.updateWorldMatrix(true, false);
      plaque.geometry.computeBoundingBox();
      const { min, max } = plaque.geometry.boundingBox;
      const pts = [[min.x, min.y], [max.x, min.y], [min.x, max.y], [max.x, max.y]].map(([x, y]) => new THREE.Vector3(x, y, 0).applyMatrix4(plaque.matrixWorld).project(cam));
      const xs = pts.map((q) => (q.x + 1) / 2 * innerWidth);
      const ys = pts.map((q) => (1 - q.y) / 2 * innerHeight);
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(Math.round);
    },
    words: () => interior.words, // on the passenger's sun visor
    quality: () => ({ ...QUALITY, coarse: COARSE }),
    // The box round the two rims of his glasses on the screen (px: left, top, right, bottom), seen by the camera in use.
    glassesBox: () => {
      const cam = debugCam || look.camera();
      car.body.updateWorldMatrix(true, true);
      cam.updateMatrixWorld(true);
      const pts = driver.person.rimMarks.map((o) => o.getWorldPosition(new THREE.Vector3()).project(cam));
      const xs = pts.map((q) => (q.x + 1) / 2 * innerWidth);
      const ys = pts.map((q) => (1 - q.y) / 2 * innerHeight);
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(Math.round);
    },
    // Where the corner of his glasses is on the screen (px).
    glasses: () => glassesPx()?.map(Math.round) ?? null,
    // The look direction (yaw and pitch, degrees) from her eyes to a point in car-body space, for aiming at a part.
    aimAt(x, y, z) {
      car.body.updateWorldMatrix(true, true);
      look.eyes.updateWorldMatrix(true, false);
      const d = new THREE.Vector3(x, y, z).sub(car.body.worldToLocal(look.eyes.getWorldPosition(new THREE.Vector3())));
      return [THREE.MathUtils.radToDeg(Math.atan2(d.x, -d.z)), THREE.MathUtils.radToDeg(Math.atan2(d.y, Math.hypot(d.x, d.z)))];
    },
    // The CV folder on the dash: where its hit volume is (car-body space, m) and where its middle is on the screen (px), the page and link counts and whether it is the placeholder.
    cv: () => ({ at: interior.cvHit.position.toArray().map((v) => Math.round(v * 1e4) / 1e4), ...folderPx(), pages: cv.pages, links: cv.links, placeholder: cv.placeholder }),
    // The glove box lid: how far it is open (0 to 1), where its hinge is, and the box round every drawn vertex of the lid, in car-body space (m).
    glove() {
      car.body.updateWorldMatrix(true, true);
      const lo = new THREE.Vector3(Infinity, Infinity, Infinity);
      const hi = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
      const v = new THREE.Vector3();
      interior.glove.traverse((o) => {
        if (!o.isMesh || o.layers.mask === 8) return; // the hit volume is not the lid
        const p = o.geometry.attributes.position;
        for (let n = 0; n < p.count; n++) {
          car.body.worldToLocal(v.fromBufferAttribute(p, n).applyMatrix4(o.matrixWorld));
          lo.min(v);
          hi.max(v);
        }
      });
      const m = (a) => a.toArray().map((x) => Math.round(x * 1e4) / 1e4);
      return { open: r2(look.gloveOpen()), her: passenger.seatX, hinge: m(car.body.worldToLocal(interior.glove.getWorldPosition(new THREE.Vector3()))), lid: { min: m(lo), max: m(hi) } };
    },
    freeze: (b) => { frozen = !!b; },
    step: (seconds) => { for (let n = Math.round(seconds * 60); n > 0; n--) simulate(1 / 60); render(); },
    skip: (seconds) => { const d = SPEED * seconds; metres += d; world.scroll(d, seconds); forest.scroll(d); },
    click: () => look.act(),
    fps,
    // How far the driver's shoes are from the pedal pads (m; negative is through them).
    feet: () => driver.feetGap(),
    // How far his left hand has slipped on the steering wheel's ring since he took it (m).
    grip: () => driver.gripSlip(),
    // Where his left hand sits on the wheel (degrees from the top toward his side; 90 is nine o'clock), and what she holds.
    hands: () => ({ left: driver.handAngle(), books: { ...passenger.handsOnBooks(), ...passenger.pileFit(), grip: passenger.gripFit(), title: passenger.titleView(0.28) } }),
    // Triangles in the scene's models, counting each tree once per planted copy.
    polys() {
      const out = { forest: 0, car: 0, world: 0 };
      const inCar = new Set();
      car.root.traverse((o) => inCar.add(o));
      scene.traverse((o) => {
        if (!o.isMesh || o.layers.mask === 8) return; // layer 3 alone: hit volumes
        const tris = drawnTriangles(o.geometry);
        if (o.isInstancedMesh) out.forest += tris * o.count;
        else out[inCar.has(o) ? 'car' : 'world'] += tris;
      });
      out.total = out.forest + out.car + out.world;
      return out;
    },
    style: STYLE,
    faint: (v) => post?.faint(v),
    // The forest off or on, for looking at the car without its shade.
    forest(on) {
      forest.show(on);
    },
    // The two people and her book, for looking at the empty cabin.
    people(on) {
      for (const o of [driver.person.root, passenger.person.root, passenger.book]) o.visible = on;
    },
    // A close-up camera in car-body space, for portraits; no arguments puts the player's back.
    cam(px, py, pz, tx, ty, tz, fov = 30) {
      if (px === undefined) { debugCam = null; return; }
      if (!debugCam) {
        debugCam = new THREE.PerspectiveCamera(fov, innerWidth / innerHeight, 0.01, 1200);
        debugCam.layers.enableAll();
        debugCam.layers.disable(3);
        car.body.add(debugCam);
      }
      debugCam.fov = fov;
      debugCam.aspect = innerWidth / innerHeight;
      debugCam.updateProjectionMatrix();
      debugCam.position.set(px, py, pz);
      debugCam.lookAt(car.body.localToWorld(new THREE.Vector3(tx, ty, tz)));
    },
    info() {
      const s = look.state;
      const sun = world.sun;
      sun.shadow.camera.updateMatrixWorld();
      car.body.updateWorldMatrix(true, false);
      shadowCoord.setFromMatrixPosition(car.body.matrixWorld)
        .applyMatrix4(sun.shadow.camera.matrixWorldInverse)
        .applyMatrix4(sun.shadow.camera.projectionMatrix);
      const ri = renderer.info.render;
      const b = forest.bounds();
      return {
        mode: s.mode, looking: s.looking, yaw: r2(THREE.MathUtils.radToDeg(s.yaw)), pitch: r2(THREE.MathUtils.radToDeg(s.pitch)),
        window: r2(s.win), visor: r2(look.visorOpen()), glove: r2(look.gloveOpen()), hovered: s.hovered, lit: look.lit(), card: !ui.card.hidden,
        patches, shadowCoord: [r2(Math.abs(shadowCoord.x)), r2(Math.abs(shadowCoord.y))],
        chunks: b, wallOffset: world.wallOffset(), metres: r2(metres),
        trees: b.trees, frameTriangles: ri.triangles, viewTriangles: viewTris, shadowTriangles: shadowTris, calls: viewCalls,
        wheel: r2(car.wheelAngle()), steer: r2(THREE.MathUtils.radToDeg(interior.wheel.rotation.z)),
        textureOffsets: world.textureOffsets().map((v) => Math.round(v * 1e4) / 1e4),
        // The body's bounce (mm), roll and pitch (degrees).
        body: [car.body.position.y * 1000, THREE.MathUtils.radToDeg(car.body.rotation.z), THREE.MathUtils.radToDeg(car.body.rotation.x)].map((v) => Math.round(v * 1000) / 1000),
        needle: r2(THREE.MathUtils.radToDeg(interior.needles.speed.rotation.z)),
        // The driving model: place in the lane (m), heading and wheel (degrees), speed (km/h), accelerations (m/s2).
        // The place and heading are the car's as drawn; the wheel, speed and accelerations are the model's.
        drive: {
          x: r2(car.root.position.x), heading: r2(-THREE.MathUtils.radToDeg(car.root.rotation.y)),
          wheel: r2(THREE.MathUtils.radToDeg(drive.state.sw)), kmh: r2(drive.state.v * 3.6),
          ax: r2(drive.state.ax), ay: r2(drive.state.ay),
        },
        // `hand` is how far his left hand has moved from where it was built, in mm.
        driver: {
          target: driver.state.target, visits: { ...driver.state.visits },
          hand: driver.handMoved().toArray().map((v) => Math.round(v * 1e4) / 10),
        },
        hair: r2(passenger.amp()),
        chaseOffset: look.chase.position.clone().sub(car.body.getWorldPosition(new THREE.Vector3())).toArray().map(r2),
        pixelRatio, baked, frameCalls,
        // Each mirror: how many times it has drawn, whether it faces the camera and is in its view, and where it is on the screen (CSS px: left, top, right, bottom).
        mirrors: Object.fromEntries(Object.entries(mirrors).map(([name, m]) => [name, { renders: m.renders, ...mirrorState[name], rect: onScreen(m.mesh) }])),
      };
    },
  };
  loading.finish();
  watching = true;
}
