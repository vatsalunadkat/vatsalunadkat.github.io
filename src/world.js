import { QUALITY } from './quality.js';
import * as THREE from 'three';
import { canvasTexture, rng, lam, seg, FLAT, allOrNothing, fault } from './util.js';
import { wrapped } from './tile.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// The car never moves: the world scrolls toward +z at this speed (80 km/h).
export const SPEED = 80 / 3.6;
export const ROAD_X = -1.75; // the road's centre, in car space (the car keeps the right lane)
export const ROAD_W = 7;
export const GRAVEL = 0.8;

export const HORIZON = new THREE.Color('#d6e8f4');
const ZENITH = new THREE.Color('#3f86d4');
const MID = new THREE.Color('#82b6e6');

const DASH_PERIOD = 12; // metres: one 3 m dash and a 9 m gap
const ROAD_TILE = 48; // metres of road in one texture: four dash periods. At 80 km/h it comes round every 2.2 s, so it holds nothing that stands out (no patch, no trench), only cracks and wear
const GRAIN = 2; // metres in one tile of the fine asphalt grit
const GRAVEL_TILE = 6; // metres of shoulder in one texture
const TONE_TILE = 131; // metres in one tile of the slow light-and-dark of the asphalt: 131 and 48 share no factor, so the two come round together only every 6288 m
const ROAD_BEHIND = 680;
const ROAD_AHEAD = 680;
const SKY_R = 1150;
const WALL_X = 312; // the far forest wall, from the road's centre
const WALL_PERIOD = 60;
const PATCH_TILE = 47; // metres in one tile of the floor's patches: it shares no factor with the moss's 9 m, so the two seldom meet
export const EDGE_TILE = 12; // metres of ragged verge in one texture
// The verge, from the road's centre: it starts over the gravel and ends out on the moss.
export const EDGE_IN = ROAD_W / 2 + GRAVEL - 0.45;
export const EDGE_OUT = ROAD_W / 2 + GRAVEL + 1.35;

// Fog by straight-line distance from the eye, not depth along the view axis, so the edges
// of a wide view are as hazy as its middle. The distance is taken per fragment from an
// interpolated view-space position: a length interpolated across a large triangle (the road,
// the moss) would be far too big near the eye.
export function patchRadialFog() {
  const C = THREE.ShaderChunk;
  const edits = [
    ['fog_pars_vertex', 'varying float vFogDepth;', 'varying float vFogDepth;\n\tvarying vec3 vFogPos;'],
    ['fog_vertex', 'vFogDepth = - mvPosition.z;', 'vFogDepth = - mvPosition.z;\n\tvFogPos = mvPosition.xyz;'],
    ['fog_pars_fragment', 'varying float vFogDepth;', 'varying float vFogDepth;\n\tvarying vec3 vFogPos;'],
    ['fog_fragment', 'smoothstep( fogNear, fogFar, vFogDepth )', 'smoothstep( fogNear, fogFar, length( vFogPos ) )'],
  ];
  if (!edits.every(([k, find]) => C[k].split(find).length === 2)) return false;
  for (const [k, find, put] of edits) C[k] = C[k].replace(find, put);
  return true;
}

// Fade shadows out over the outer 20 % of the shadow box, so there is no line
// where shadows stop and no shadow pops in as trees scroll into the box.
export function patchShadowFade() {
  const find = 'return mix( 1.0, shadow, shadowIntensity );';
  const src = THREE.ShaderChunk.shadowmap_pars_fragment;
  if (!src.includes(find)) return false;
  THREE.ShaderChunk.shadowmap_pars_fragment = src.split(find).join(
    'vec2 ppEdge = abs( shadowCoord.xy - 0.5 ) * 2.0;\n' +
    'float ppFade = 1.0 - smoothstep( 0.8, 1.0, max( ppEdge.x, ppEdge.y ) );\n' +
    'return mix( 1.0, shadow, shadowIntensity * ppFade );'
  );
  return true;
}

// The road, the ground, the sky, the light, the hills and the far tree line of one scene (src/scenes/): the day's colours
// are the ones above, and another scene's definition says what is different about its own.
export function buildWorld(scene, def = {}) {
  return allOrNothing(scene, () => layWorld(scene, def));
}

function layWorld(scene, def) {
  const rand = rng(7);
  const paint = { road: drawRoad, grain: drawGrain, tone: drawTone, gravel: drawGravel, moss: drawMoss, patches: drawPatches, edge: drawEdge, ...def.paint };
  const horizon = def.fog ? new THREE.Color(def.fog.color) : HORIZON;
  const fogBefore = scene.fog;
  scene.fog = fogBefore ?? new THREE.Fog(horizon, 90, 560);
  scene.fog.color.copy(horizon);
  scene.fog.near = def.fog?.near ?? 90;
  scene.fog.far = def.fog?.far ?? 560;
  scene.background = horizon;
  // Everything of this world hangs on one group, so that it can be taken out whole.
  const root = new THREE.Group();
  root.name = 'world';
  scene.add(root);

  const sky = def.sky ? def.sky(SKY_R) : gradientSky(horizon);
  sky.renderOrder = -10;
  root.add(sky);

  // The sun (or the moon): high in front and to the left; the only shadow caster.
  const key = { color: '#fff4e2', intensity: 2.6, elevation: 55, azimuth: 35, disc: { radius: 26, color: '#fffbe9' }, ...def.sun };
  const sun = new THREE.DirectionalLight(key.color, key.intensity);
  const el = THREE.MathUtils.degToRad(key.elevation);
  const az = THREE.MathUtils.degToRad(key.azimuth); // to the left of straight ahead
  const sunDir = new THREE.Vector3(-Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
  // The shadow box is centred 45 m ahead, so the road you look at and the cabin share it.
  sun.target.position.set(0, 0, -45);
  sun.position.copy(sun.target.position).addScaledVector(sunDir, 150);
  sun.castShadow = true;
  sun.shadow.mapSize.set(Math.min(QUALITY.shadowMap, key.shadowMap ?? Infinity), Math.min(QUALITY.shadowMap, key.shadowMap ?? Infinity));
  sun.shadow.radius = 2;
  const s = sun.shadow.camera;
  s.left = -55; s.right = 55; s.top = 70; s.bottom = -70; s.near = 10; s.far = 330;
  s.layers.enable(1); // her head and hair cast shadows though her eyes do not draw them
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.025;
  root.add(sun, sun.target);
  const fill = { sky: '#cfe4ff', ground: '#55613a', intensity: 1.35, ...def.hemi };
  const hemi = new THREE.HemisphereLight(fill.sky, fill.ground, fill.intensity);
  root.add(hemi);

  // A visible disc in the sky: along the light's direction, unless it says where else it stands.
  const bearing = (elevation, azimuth) => {
    const [e, a] = [THREE.MathUtils.degToRad(elevation), THREE.MathUtils.degToRad(azimuth)];
    return new THREE.Vector3(-Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e));
  };
  const discDir = key.disc?.elevation === undefined ? sunDir : bearing(key.disc.elevation, key.disc.azimuth);
  if (key.disc) {
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(key.disc.radius, 24),
      new THREE.MeshBasicMaterial({ color: key.disc.color, map: key.disc.map?.() ?? null, transparent: !!key.disc.map, fog: false, depthWrite: false })
    );
    disc.position.copy(discDir).multiplyScalar(SKY_R - 40);
    disc.lookAt(0, 0, 0);
    disc.renderOrder = -9;
    root.add(disc);
  }

  // The road: one long plane whose texture scrolls. Two more textures are laid over it in the shader, both
  // as a lightening and darkening of the colour: a fine one of grit, which is also the bump map so the stones
  // catch the light, and a very long, soft one of older and newer stretches, so the road does not seem to repeat.
  const roadTex = canvasTexture(512, 4096, paint.road(rand), { repeat: [1, (ROAD_BEHIND + ROAD_AHEAD) / ROAD_TILE] });
  const grain = canvasTexture(512, 512, paint.grain(rand), { repeat: [ROAD_W / GRAIN, (ROAD_BEHIND + ROAD_AHEAD) / GRAIN] });
  grain.colorSpace = THREE.NoColorSpace; // height data, not colour
  const tone = canvasTexture(128, 2048, paint.tone(rand), { repeat: [1, (ROAD_BEHIND + ROAD_AHEAD) / TONE_TILE] });
  tone.colorSpace = THREE.NoColorSpace;
  tone.wrapS = THREE.ClampToEdgeWrapping;
  const roadMat = new THREE.MeshLambertMaterial({ map: roadTex, bumpMap: grain, bumpScale: 1.2, depthWrite: false });
  roadMat.onBeforeCompile = (shader) => {
    shader.uniforms.toneMap = { value: tone };
    shader.uniforms.toneTransform = { value: tone.matrix };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat3 toneTransform;\nvarying vec2 vToneUv;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n\tvToneUv = ( toneTransform * vec3( uv, 1 ) ).xy;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D toneMap;\nvarying vec2 vToneUv;')
      .replace(
        '#include <map_fragment>',
        '#include <map_fragment>\n\tdiffuseColor.rgb *= ( 0.62 + 0.76 * texture2D( bumpMap, vBumpMapUv ).x ) * ( 0.84 + 0.32 * texture2D( toneMap, vToneUv ).x );'
      );
  };
  const road = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_W, ROAD_BEHIND + ROAD_AHEAD), roadMat);
  road.renderOrder = -1;
  road.rotation.x = -Math.PI / 2;
  road.position.set(ROAD_X, 0, (ROAD_BEHIND - ROAD_AHEAD) / 2);
  road.receiveShadow = true;
  root.add(road);

  // The shoulders: gravel on the road side, moss and grass creeping in from the outer side. The left one shows
  // the same picture turned about (a clone shares the canvas), so the grass is on its outer edge too.
  const gravelTex = canvasTexture(256, 1920, paint.gravel(rand), { repeat: [1, (ROAD_BEHIND + ROAD_AHEAD) / GRAVEL_TILE] });
  gravelTex.wrapS = THREE.ClampToEdgeWrapping;
  const gravelTexL = gravelTex.clone();
  gravelTexL.repeat.x = -1;
  gravelTexL.offset.x = 1;
  gravelTexL.needsUpdate = true;
  const gravelMats = { '-1': new THREE.MeshLambertMaterial({ map: gravelTexL, depthWrite: false }), 1: new THREE.MeshLambertMaterial({ map: gravelTex, depthWrite: false }) };
  for (const side of [-1, 1]) {
    const g = new THREE.Mesh(new THREE.PlaneGeometry(GRAVEL, ROAD_BEHIND + ROAD_AHEAD), gravelMats[side]);
    g.rotation.x = -Math.PI / 2;
    g.position.set(ROAD_X + side * (ROAD_W / 2 + GRAVEL / 2), -0.012, road.position.z);
    g.receiveShadow = true;
    g.renderOrder = -2;
    root.add(g);
  }

  // A see-through texture, stored premultiplied: with straight alpha its clear texels are black, and the mipmaps would
  // average that black into its colour, darker the further off. `colourOf` takes the colour back out in the shader.
  const seeThrough = (tex) => Object.assign(tex, { premultiplyAlpha: true, colorSpace: THREE.NoColorSpace });
  const colourOf = (t) => `sRGBTransferEOTF( vec4( ${t}.rgb / max( ${t}.a, 1e-4 ), ${t}.a ) )`;
  // The moss: a big plane under everything.
  const GROUND = 2600;
  const mossTex = canvasTexture(1024, 1024, paint.moss(rand), { repeat: [GROUND / 9, GROUND / 9] });
  // Its patches and verge draw from seeds of their own, so that the sky and hills built after them stay as they were.
  // Over the moss's fine grain, patches many metres across: brown needle litter, dark bilberry, fresh moss, dry
  // grass. Its own tile, scrolled by itself, laid on in the shader.
  const patchTex = seeThrough(canvasTexture(1024, 1024, paint.patches(rng(71)), { repeat: [GROUND / PATCH_TILE, GROUND / PATCH_TILE] }));
  const groundMat = new THREE.MeshLambertMaterial({ map: mossTex, depthWrite: false });
  groundMat.onBeforeCompile = (shader) => {
    shader.uniforms.patchMap = { value: patchTex };
    shader.uniforms.patchTransform = { value: patchTex.matrix };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat3 patchTransform;\nvarying vec2 vPatchUv;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n\tvPatchUv = ( patchTransform * vec3( uv, 1 ) ).xy;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D patchMap;\nvarying vec2 vPatchUv;')
      .replace(
        '#include <map_fragment>',
        // A patch takes the moss's own light and dark, so the needles and leaves drawn there still show in it.
        `#include <map_fragment>\n\tvec4 patchAt = texture2D( patchMap, vPatchUv );\n\tpatchAt = ${colourOf('patchAt')};\n\tfloat grain = clamp( dot( diffuseColor.rgb, vec3( 0.3, 0.6, 0.1 ) ) / 0.14, 0.45, 1.8 );\n\tdiffuseColor.rgb = mix( diffuseColor.rgb, patchAt.rgb * grain, patchAt.a );`
      );
  };
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(GROUND, GROUND), groundMat);
  ground.renderOrder = -3;
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(ROAD_X, -0.03, 0);
  ground.receiveShadow = true;
  root.add(ground);

  // The verge: where the forest floor meets the gravel, tongues of moss, grass and needle litter reach over it, so
  // that no straight line parts the two. A clear strip laid over both, the left one turned about.
  let edgeTex = null;
  if (paint.edge) {
  edgeTex = seeThrough(canvasTexture(256, 1536, paint.edge(rng(73)), { repeat: [1, (ROAD_BEHIND + ROAD_AHEAD) / EDGE_TILE] }));
    edgeTex.wrapS = THREE.ClampToEdgeWrapping;
    // Both sides in one mesh; the left strip is the right one mirrored.
    const strips = [-1, 1].map((side) => {
      const g = new THREE.PlaneGeometry(EDGE_OUT - EDGE_IN, ROAD_BEHIND + ROAD_AHEAD).translate(side * (EDGE_IN + EDGE_OUT) / 2, 0, 0);
      if (side < 0) for (let i = 0; i < g.attributes.uv.count; i++) g.attributes.uv.setX(i, 1 - g.attributes.uv.getX(i));
      return g;
    });
    const verge = new THREE.Mesh(mergeGeometries(strips), new THREE.MeshLambertMaterial({ map: edgeTex, transparent: true, depthWrite: false }));
    verge.name = 'verge';
    verge.material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `vec4 edgeAt = texture2D( map, vMapUv );\n\tdiffuseColor *= ${colourOf('edgeAt')};`);
    };
    verge.rotation.x = -Math.PI / 2;
    verge.position.set(ROAD_X, -0.008, road.position.z);
    verge.receiveShadow = true;
    verge.renderOrder = -1;
    root.add(verge);
  }

  // Far hills on a ring, coloured as if seen through the haze.
  const hills = new THREE.Group();
  const hillCol = new THREE.Color(def.hills ?? '#7f9f93');
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + rand() * 0.3;
    const r = 750 + rand() * 300;
    const g = new THREE.SphereGeometry(1, seg(10), seg(5), 0, Math.PI * 2, 0, Math.PI / 2); // a half dome on the ground
    const col = hillCol.clone().lerp(horizon, 0.25 + rand() * 0.3);
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: col, flatShading: FLAT, fog: false }));
    m.scale.set(120 + rand() * 150, 35 + rand() * 50, 90 + rand() * 90);
    m.position.set(Math.sin(a) * r, 0, Math.cos(a) * r);
    m.rotation.y = rand() * Math.PI;
    hills.add(m);
  }
  if (def.hills !== null) root.add(hills); // a scene may bring its own

  // A few white clouds, drifting slowly.
  const clouds = new THREE.Group();
  const cloudMat = new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: '#b8c8d8', flatShading: FLAT, fog: false });
  for (let i = 0; i < (def.clouds ?? 9); i++) {
    const cl = new THREE.Group();
    const n = 5 + Math.floor(rand() * 4);
    for (let j = 0; j < n; j++) {
      const b = new THREE.Mesh(new THREE.IcosahedronGeometry(1, seg(1, 3)), cloudMat);
      const sz = 18 + rand() * 22;
      b.scale.set(sz * 1.4, sz * 0.55, sz);
      b.position.set((j - n / 2) * 20 + rand() * 14, rand() * 9, rand() * 22 - 11);
      cl.add(b);
    }
    const a = rand() * Math.PI * 2;
    const r = 600 + rand() * 400;
    cl.position.set(Math.sin(a) * r, 170 + rand() * 160, Math.cos(a) * r);
    cl.lookAt(0, cl.position.y, 0);
    clouds.add(cl);
  }
  root.add(clouds);

  // The far forest wall: a jagged dark tree line along both sides, where the planted
  // trees stop. Its teeth repeat every WALL_PERIOD metres, so it scrolls by a modulo.
  const wallShape = new THREE.Shape();
  const len = ROAD_BEHIND + ROAD_AHEAD + WALL_PERIOD * 2;
  wallShape.moveTo(0, -1);
  const teeth = [];
  for (let u = 0; u < WALL_PERIOD; ) {
    const w = 2.5 + rand() * 3.5;
    teeth.push([u, w, 15 + rand() * 11]);
    u += w;
  }
  const scaleT = WALL_PERIOD / teeth.reduce((n, t) => n + t[1], 0);
  for (let base = 0; base < len; base += WALL_PERIOD) {
    for (const [u, w, h] of teeth) {
      wallShape.lineTo(base + u * scaleT, 11);
      if (def.round) wallShape.quadraticCurveTo(base + (u + w / 2) * scaleT, h * 0.9, base + (u + w) * scaleT, 11);
      else wallShape.lineTo(base + (u + w / 2) * scaleT, h);
    }
  }
  wallShape.lineTo(len, 11);
  wallShape.lineTo(len, -1);
  wallShape.closePath();
  const wallGeo = new THREE.ShapeGeometry(wallShape);
  const wallMat = new THREE.MeshLambertMaterial({ color: def.wall ?? '#2c4a30', side: THREE.DoubleSide });
  const wall = new THREE.Group();
  for (const side of [-1, 1]) {
    const m = new THREE.Mesh(wallGeo, wallMat);
    // Shape x runs along -z from the back end; shape y is height.
    m.rotation.y = Math.PI / 2;
    m.position.set(ROAD_X + side * WALL_X, 0, ROAD_BEHIND + WALL_PERIOD);
    wall.add(m);
  }
  if (def.wall !== null) root.add(wall); // open country has none
  let wallOffset = 0;
  // What only this scene has: the road's banks, its marker sticks, its stars.
  const extras = def.extras?.({ root, sunDir: discDir, radius: SKY_R }) ?? null;

  // Scroll everything by `metres`; textures keep their offsets modulo 1 so they never lose precision.
  function scroll(metres, dt) {
    roadTex.offset.y = (roadTex.offset.y + metres / ROAD_TILE) % 1;
    grain.offset.y = (grain.offset.y + metres / GRAIN) % 1;
    tone.offset.y = (tone.offset.y + metres / TONE_TILE) % 1;
    tone.updateMatrix();
    gravelTex.offset.y = (gravelTex.offset.y + metres / GRAVEL_TILE) % 1;
    gravelTexL.offset.y = gravelTex.offset.y;
    // The moss repeats every 9 m along -z: its UV v runs along world -z after the plane's turn.
    mossTex.offset.y = (mossTex.offset.y + metres / 9) % 1;
    patchTex.offset.y = (patchTex.offset.y + metres / PATCH_TILE) % 1;
    patchTex.updateMatrix();
    if (edgeTex) edgeTex.offset.y = (edgeTex.offset.y + metres / EDGE_TILE) % 1;
    extras?.scroll(metres, dt);
    clouds.rotation.y += dt * 0.0012;
    wallOffset = (wallOffset + metres) % WALL_PERIOD;
    wall.position.z = wallOffset;
  }

  // Takes this world out of the scene and gives back what it held on the graphics card.
  function dispose() {
    const materials = new Set();
    const textures = new Set([grain, tone, patchTex, edgeTex, gravelTexL]);
    root.traverse((o) => {
      o.geometry?.dispose();
      for (const m of [o.material ?? []].flat()) materials.add(m);
      if (o.isInstancedMesh) o.dispose();
    });
    for (const m of materials) {
      for (const k of ['map', 'bumpMap', 'emissiveMap']) textures.add(m[k]);
      m.dispose();
    }
    for (const t of textures) t?.dispose();
    sun.shadow.dispose();
    root.removeFromParent();
  }

  // For the parts of a scene that take the car's lamps (src/scenes/dress.js).
  const surfaces = [roadMat, gravelMats[1], gravelMats[-1], groundMat, ...(extras?.lit ?? [])];

  fault('world');
  return { sun, shadowMost: key.shadowMap ?? Infinity, hemi, sky, scroll, dispose, surfaces, extras, wallOffset: () => wallOffset, textureOffsets: () => [roadTex.offset.y, grain.offset.y, tone.offset.y, gravelTex.offset.y, gravelTexL.offset.y, mossTex.offset.y, patchTex.offset.y, edgeTex?.offset.y ?? 0] };
}

// The day's sky dome: a vertex-colour gradient from the zenith down to the haze at the horizon.
function gradientSky(horizon) {
  const skyGeo = new THREE.SphereGeometry(SKY_R, 40, 20);
  const pos = skyGeo.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const h = pos.getY(i) / SKY_R;
    if (h < 0.02) c.copy(horizon);
    else if (h < 0.25) c.copy(horizon).lerp(MID, (h - 0.02) / 0.23);
    else c.copy(MID).lerp(ZENITH, Math.min(1, (h - 0.25) / 0.6));
    cols.set([c.r, c.g, c.b], i * 3);
  }
  skyGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return new THREE.Mesh(
    skyGeo,
    new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false })
  );
}

// ---- Canvas drawings --------------------------------------------------------

function speckle(ctx, w, h, n, colors, rand, size = 2) {
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = colors[Math.floor(rand() * colors.length)];
    const s = size * (0.5 + rand());
    ctx.fillRect(rand() * w, rand() * h, s, s);
  }
}

// A crack: a line that mostly keeps its heading and now and then branches. Returns its polylines.
function wander(rand, x, y, heading, steps, step, bend, branches, out = []) {
  const pts = [[x, y]];
  let a = heading;
  for (let i = 0; i < steps; i++) {
    a += (rand() - 0.5) * bend;
    x += Math.cos(a) * step;
    y += Math.sin(a) * step;
    pts.push([x, y]);
    if (branches > 0 && rand() < 0.05) {
      wander(rand, x, y, a + (rand() < 0.5 ? -1 : 1) * (0.5 + rand() * 0.7), Math.ceil(steps * 0.4), step, bend, branches - 1, out);
    }
  }
  out.push(pts);
  return out;
}

// The road tile: ROAD_W metres across and ROAD_TILE along, 512 x 4096 px. The fine grit is not here:
// it comes from drawGrain, a second texture laid over this one in the shader.
export function drawRoad(rand, cracked = 1) { // `cracked`: how strongly the cracks and their seals are drawn
  return (ctx, w, h) => {
    const pxm = w / ROAD_W; // pixels to the metre across
    const pym = h / ROAD_TILE; // and along
    // A shape that repeats only along the road, reaching r either way: fn gets the offset of each copy.
    const tiled = (y, r, fn) => wrapped(rand, w, h, w / 2, y, r, (x, yy) => fn(yy - y), false);
    const stroke = (pts, dy = 0) => {
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y + dy) : ctx.moveTo(x, y + dy)));
      ctx.stroke();
    };
    const reach = (paths) => {
      const ys = paths.flat().map((p) => p[1]);
      const lo = Math.min(...ys);
      const hi = Math.max(...ys);
      return [(lo + hi) / 2, (hi - lo) / 2 + 8];
    };
    // A slow wobble along the road: a few sines whose lengths divide the tile, so it repeats.
    const waves = [2, 5, 11, 23].map((n) => [n, rand() * 6.283, 0.5 / Math.sqrt(n)]);
    const wobble = (y) => waves.reduce((s, [n, p, a]) => s + a * Math.sin((n * y * 6.283) / h + p), 0) / 0.83; // about -1 to 1

    ctx.fillStyle = '#5c5e61';
    ctx.fillRect(0, 0, w, h);

    // Broad soft patches of lighter and darker mix: asphalt is never quite even.
    for (let i = 0; i < 900; i++) {
      const x = rand() * w;
      const y = rand() * h;
      const r = 14 + rand() * 80;
      const light = rand() < 0.45;
      const [c0, c1] = light ? ['rgba(172,172,166,0.07)', 'rgba(172,172,166,0)'] : ['rgba(16,18,20,0.09)', 'rgba(16,18,20,0)'];
      tiled(y, r, (dy) => {
        const g = ctx.createRadialGradient(x, y + dy, 0, x, y + dy, r);
        g.addColorStop(0, c0);
        g.addColorStop(1, c1);
        ctx.fillStyle = g;
        ctx.fillRect(x - r, y + dy - r, 2 * r, 2 * r);
      });
    }

    // Where one day's paving ended and the next began: a seam across the road, and a slightly different mix beyond it.
    const seams = [0.045, 0.18, 0.345, 0.5, 0.655, 0.83].map((f) => f * h);
    seams.forEach((y0, i) => {
      const y1 = i + 1 < seams.length ? seams[i + 1] : seams[0] + h;
      const tint = rand() < 0.5 ? `rgba(255,255,255,${0.012 + rand() * 0.03})` : `rgba(0,0,0,${0.02 + rand() * 0.05})`;
      tiled((y0 + y1) / 2, (y1 - y0) / 2, (dy) => {
        ctx.fillStyle = tint;
        ctx.fillRect(0, y0 + dy, w, y1 - y0);
      });
    });
    for (const y of seams) {
      for (let x = 0; x < w; x += 6) {
        const yy = y + (rand() - 0.5) * 2.4;
        const t = 1.6 + rand() * 2.2;
        ctx.fillStyle = 'rgba(12,13,15,0.62)';
        ctx.fillRect(x, yy, 6.5, t);
        ctx.fillStyle = 'rgba(150,150,146,0.10)';
        ctx.fillRect(x, yy + t, 6.5, 2);
      }
    }

    // The tyre tracks: darker where the rubber and oil settle, a little paler between them where the stones show.
    for (const lane of [1.75, 5.25]) {
      for (let y = 0; y < h; y += 8) {
        const k = (wobble(y) + 1) / 2;
        for (const off of [-0.75, 0.75]) {
          const cx = (lane + off + wobble(y + 400) * 0.05) * pxm;
          const half = 0.44 * pxm;
          const g = ctx.createLinearGradient(cx - half, 0, cx + half, 0);
          g.addColorStop(0, 'rgba(12,13,15,0)');
          g.addColorStop(0.5, `rgba(12,13,15,${0.07 + 0.13 * k})`);
          g.addColorStop(1, 'rgba(12,13,15,0)');
          ctx.fillStyle = g;
          ctx.fillRect(cx - half, y, 2 * half, 8);
        }
        const g = ctx.createLinearGradient((lane - 0.4) * pxm, 0, (lane + 0.4) * pxm, 0);
        g.addColorStop(0, 'rgba(190,190,184,0)');
        g.addColorStop(0.5, `rgba(190,190,184,${0.02 + 0.05 * (1 - k)})`);
        g.addColorStop(1, 'rgba(190,190,184,0)');
        ctx.fillStyle = g;
        ctx.fillRect((lane - 0.4) * pxm, y, 0.8 * pxm, 8);
      }
      // Oil dripped down the middle of the lane.
      for (let i = 0; i < 22; i++) {
        const x = (lane + (rand() - 0.5) * 0.5) * pxm;
        const y = rand() * h;
        const rx = 1.5 + rand() * 3.5;
        const ry = 6 + rand() * 20;
        const a = 0.12 + rand() * 0.14;
        const rot = (rand() - 0.5) * 0.25;
        tiled(y, ry + 2, (dy) => {
          for (const s of [1, 0.72, 0.45]) {
            ctx.fillStyle = `rgba(8,8,10,${a * 0.5})`;
            ctx.beginPath();
            ctx.ellipse(x, y + dy, rx * s, ry * s, rot, 0, 6.283);
            ctx.fill();
          }
        });
      }
    }

    // Cracks: along the road, across it, and webs of them where the wheels run.
    ctx.globalAlpha = cracked;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const draw = (paths, core, halo, width, sheen = false) => {
      const [y, r] = reach(paths);
      tiled(y, r, (dy) => {
        ctx.strokeStyle = halo;
        ctx.lineWidth = width * 2.6;
        for (const p of paths) stroke(p, dy);
        ctx.strokeStyle = core;
        ctx.lineWidth = width;
        for (const p of paths) stroke(p, dy);
        if (sheen) {
          ctx.strokeStyle = 'rgba(126,128,134,0.13)';
          ctx.lineWidth = Math.max(0.8, width * 0.22);
          ctx.save();
          ctx.translate(-width * 0.18, 0);
          for (const p of paths) stroke(p, dy);
          ctx.restore();
        }
      });
    };
    const hairline = 'rgba(12,12,14,0.62)';
    const hairHalo = 'rgba(14,15,17,0.11)';
    for (let i = 0; i < 10; i++) {
      draw(wander(rand, (0.5 + rand() * 6) * pxm, rand() * h, 1.5708 + (rand() - 0.5) * 0.3, 25 + Math.floor(rand() * 50), 14, 0.55, 1), hairline, hairHalo, 0.8 + rand() * 0.8);
    }
    for (let i = 0; i < 7; i++) {
      draw(wander(rand, rand() * 5 * pxm, rand() * h, (rand() - 0.5) * 0.3, Math.round(((1.5 + rand() * 4) * pxm) / 12), 12, 0.7, 1), hairline, hairHalo, 0.8 + rand() * 0.8);
    }
    for (let i = 0; i < 4; i++) { // alligator cracking in the wheel tracks: a net of small cells, thinning out at the edge
      const cx = [1, 2.5, 4.5, 6][Math.floor(rand() * 4)] * pxm;
      const cy = rand() * h;
      const rx = (0.22 + rand() * 0.18) * pxm;
      const ry = (0.5 + rand() * 0.35) * pym;
      const cw = 0.11 * pxm;
      const ch = 0.11 * pym;
      const nodes = new Map();
      for (let gx = -Math.ceil(rx / cw); gx <= Math.ceil(rx / cw); gx++) {
        for (let gy = -Math.ceil(ry / ch); gy <= Math.ceil(ry / ch); gy++) {
          const x = cx + gx * cw + (rand() - 0.5) * cw * 0.75;
          const y = cy + gy * ch + (rand() - 0.5) * ch * 0.75;
          const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
          if (d < 0.8 + rand() * 0.45) nodes.set(`${gx},${gy}`, [x, y]);
        }
      }
      const paths = [];
      for (const [key, a] of nodes) {
        const [gx, gy] = key.split(',').map(Number);
        for (const [dx, dy] of [[1, 0], [0, 1], [1, rand() < 0.5 ? 1 : -1]]) {
          const b = nodes.get(`${gx + dx},${gy + dy}`);
          if (b && rand() < 0.88) paths.push([a, [(a[0] + b[0]) / 2 + (rand() - 0.5) * 3, (a[1] + b[1]) / 2 + (rand() - 0.5) * 3], b]);
        }
      }
      if (paths.length) draw(paths, hairline, hairHalo, 0.9);
    }
    // Sealed cracks: a narrow band of tar with a faded edge and a faint sheen, running with the road or across a lane.
    const tar = 'rgba(20,20,22,0.78)';
    const tarHalo = 'rgba(36,36,38,0.20)';
    for (let i = 0; i < 3; i++) {
      draw(wander(rand, (0.6 + rand() * 5.8) * pxm, rand() * h, 1.5708 + (rand() - 0.5) * 0.4, 60 + Math.floor(rand() * 80), 12, 0.2, 0), tar, tarHalo, 2.4 + rand() * 1.1, true);
    }
    for (let i = 0; i < 3; i++) {
      draw(wander(rand, rand() * 1.5 * pxm, rand() * h, (rand() - 0.5) * 0.3, Math.round(((3 + rand() * 3) * pxm) / 12), 12, 0.3, 0), tar, tarHalo, 2.4 + rand() * 1.1, true);
    }

    ctx.globalAlpha = 1;

    // The paint: two edge lines and a dashed middle, worn through in places.
    const paint = '#e3e1d6';
    const stripes = [];
    // Each piece of a stripe also carries where its run begins and ends (an edge line has none: it goes round the tile).
    const stripe = (xm, y0, y1, round = false) => {
      const x = xm * pxm;
      const wide = 0.14 * pxm;
      for (let y = y0; y < y1; y += 12) {
        stripes.push([x - wide / 2 + (rand() - 0.5) * 1.4, y, wide + (rand() - 0.5) * 1.2, Math.min(13, y1 - y), round ? -Infinity : y0, round ? Infinity : y1]);
      }
    };
    stripe(0.24, 0, h, true);
    stripe(ROAD_W - 0.24, 0, h, true);
    for (let k = 0; k < ROAD_TILE / DASH_PERIOD; k++) stripe(ROAD_W / 2, k * DASH_PERIOD * pym, k * DASH_PERIOD * pym + 3 * pym);
    ctx.fillStyle = paint;
    for (const [x, y, sw, sh] of stripes) {
      for (const dy of [-h, 0, h]) if (y + dy + sh > 0 && y + dy < h) ctx.fillRect(x, y + dy, sw, sh);
    }
    for (const [x, y, sw, sh] of stripes) { // chips and scuffs: the asphalt shows through
      const chips = Math.round((sw * sh) / 60);
      for (let i = 0; i < chips; i++) {
        const s = 1 + rand() * 2.8;
        const a = 0.5 + rand() * 0.45;
        const cx = x + rand() * sw;
        const cy = y + rand() * sh;
        const grey = 84 + Math.floor(rand() * 20);
        ctx.fillStyle = `rgba(${grey},${grey + 2},${grey + 4},${a})`;
        const tall = s * (0.7 + rand() * 1.4);
        for (const dy of [-h, 0, h]) if (cy + dy > -4 && cy + dy < h + 4) ctx.fillRect(cx, cy + dy, s, tall);
      }
    }
    for (let i = 0; i < 70; i++) { // a worn stretch of a stripe, never past the end of its dash
      const [x, y, sw, , lo, hi] = stripes[Math.floor(rand() * stripes.length)];
      const from = Math.max(lo, y + (rand() - 0.5) * 12);
      const len = Math.min(14 + rand() * 90, hi - from);
      const worn = `rgba(92,94,97,${0.25 + rand() * 0.3})`;
      if (len < 4) continue;
      ctx.fillStyle = worn;
      for (const o of [-h, 0, h]) ctx.fillRect(x - 1, from + o, sw + 2, len);
    }

    // Forest litter: pine needles and a few twigs lie on the asphalt, thickest near the edges.
    for (let i = 0; i < 2600; i++) {
      const t = rand();
      const near = rand() * rand() * 1.6; // metres in from an edge
      const xm = t < 0.6 ? (rand() < 0.5 ? near : ROAD_W - near) : rand() * ROAD_W;
      const x = xm * pxm;
      const y = rand() * h;
      const len = 3 + rand() * (rand() < 0.04 ? 22 : 7);
      const a = rand() * 3.1416;
      const v = [[96, 74, 48], [118, 92, 58], [84, 70, 52], [132, 108, 70]][Math.floor(rand() * 4)];
      const colour = `rgba(${v[0]},${v[1]},${v[2]},${0.35 + rand() * 0.4})`;
      tiled(y, len + 2, (dy) => {
        ctx.strokeStyle = colour;
        ctx.lineWidth = len > 12 ? 1.5 : 0.9;
        ctx.beginPath();
        ctx.moveTo(x, y + dy);
        ctx.lineTo(x + Math.cos(a) * len, y + dy + Math.sin(a) * len);
        ctx.stroke();
      });
    }

    // The edges crumble into the verge: grit, pebbles and a few bites out of the asphalt.
    for (const side of [0, 1]) {
      const reachPx = 0.34 * pxm;
      const g = ctx.createLinearGradient(side ? w : 0, 0, side ? w - reachPx : reachPx, 0);
      g.addColorStop(0, 'rgba(126,120,106,0.62)');
      g.addColorStop(1, 'rgba(126,120,106,0)');
      ctx.fillStyle = g;
      ctx.fillRect(side ? w - reachPx : 0, 0, reachPx, h);
      for (let i = 0; i < 300; i++) {
        const y = rand() * h;
        const r = 1.5 + rand() * 9 * rand();
        const cx = (side ? w : 0) + (side ? -1 : 1) * rand() * 0.18 * pxm * rand();
        const v = 105 + Math.floor(rand() * 70);
        const a = 0.55 + rand() * 0.4;
        const sq = 0.6 + rand() * 0.5;
        tiled(y, r, (dy) => {
          ctx.fillStyle = `rgba(${v},${v - 6},${v - 18},${a})`;
          ctx.beginPath();
          ctx.ellipse(cx, y + dy, r, r * sq, 0, 0, 6.283);
          ctx.fill();
        });
      }
    }
  };
}

// Fine asphalt, tiling every GRAIN metres: grit, pale chips of stone and dark pits. It is the height map of
// the bump and it also lightens or darkens the colour a little, so a stone is both raised and paler.
function drawGrain(rand) {
  return (ctx, w, h) => {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, w, h);
    const at = (x, y, r, draw) => wrapped(rand, w, h, x, y, r, draw);
    for (let i = 0; i < 60000; i++) {
      const v = 70 + Math.floor(rand() * 120);
      const s = 1 + rand() * 1.6;
      const x = rand() * w;
      const y = rand() * h;
      at(x, y, s, (px, py) => {
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(px, py, s, s);
      });
    }
    for (let i = 0; i < 4200; i++) { // stones: a pale top with a shadow on one side
      const x = rand() * w;
      const y = rand() * h;
      const r = 1.6 + rand() * 2.8;
      const v = 165 + Math.floor(rand() * 65);
      const squash = 0.75 + rand() * 0.25;
      const turn = rand() * 3;
      at(x, y, r + 2, (px, py) => {
        ctx.fillStyle = 'rgba(24,24,24,0.55)';
        ctx.beginPath();
        ctx.ellipse(px + 1.1, py + 1.3, r, r * squash, turn, 0, 6.283);
        ctx.fill();
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.beginPath();
        ctx.ellipse(px, py, r, r * squash, turn, 0, 6.283);
        ctx.fill();
      });
    }
    for (let i = 0; i < 4000; i++) { // pits
      const x = rand() * w;
      const y = rand() * h;
      const r = 0.8 + rand() * 1.1;
      const v = 28 + Math.floor(rand() * 34);
      at(x, y, r, (px, py) => {
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, 6.283);
        ctx.fill();
      });
    }
  };
}

// A very long, very soft picture of where the asphalt is darker or paler: older and newer stretches and the
// worn paths of the wheels. 128 x 2048 px for ROAD_W by TONE_TILE metres; mid grey leaves the colour as it is.
function drawTone(rand) {
  return (ctx, w, h) => {
    const pxm = w / ROAD_W;
    const pym = h / TONE_TILE;
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, w, h);
    const blob = (x, y, rx, ry, c0, c1) => { // a soft ellipse, drawn again a tile over where it reaches past an end
      for (const dy of [-h, 0, h]) {
        if (y + dy + ry < 0 || y + dy - ry > h) continue;
        ctx.save();
        ctx.translate(x, y + dy);
        ctx.scale(rx, ry);
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
        g.addColorStop(0, c0);
        g.addColorStop(1, c1);
        ctx.fillStyle = g;
        ctx.fillRect(-1, -1, 2, 2);
        ctx.restore();
      }
    };
    const pale = ['rgba(255,255,255,0.2)', 'rgba(255,255,255,0)'];
    const dark = ['rgba(0,0,0,0.22)', 'rgba(0,0,0,0)'];
    for (let i = 0; i < 110; i++) { // older and newer stretches
      const [c0, c1] = rand() < 0.5 ? pale : dark;
      blob(rand() * w, rand() * h, (0.5 + rand() * 2.5) * pxm, (5 + rand() * 30) * pym, c0, c1);
    }
    for (const lane of [1.75, 5.25]) { // the wheel paths, darker where oil settles and paler where they are scoured
      for (const off of [-0.75, 0.75]) {
        for (let i = 0; i < 9; i++) {
          const [c0, c1] = rand() < 0.6 ? ['rgba(0,0,0,0.26)', 'rgba(0,0,0,0)'] : ['rgba(255,255,255,0.14)', 'rgba(255,255,255,0)'];
          blob((lane + off + (rand() - 0.5) * 0.2) * pxm, rand() * h, 0.35 * pxm, (8 + rand() * 30) * pym, c0, c1);
        }
      }
    }
  };
}

// The gravel shoulder, GRAVEL metres across and GRAVEL_TILE along, 256 x 1920 px (3.2 px to the centimetre).
// Its road side (x = 0) is dust and gravel; its outer side (x = w) is where the moss and the grass creep in.
export function drawGravel(rand) {
  return (ctx, w, h) => {
    const at = (x, y, r, fn) => wrapped(rand, w, h, x, y, r, fn, false); // the tile only repeats along its length
    const pick = (list) => list[Math.floor(rand() * list.length)];
    ctx.fillStyle = '#8b8377';
    ctx.fillRect(0, 0, w, h);

    // Compacted dust and looser gravel in broad patches.
    for (let i = 0; i < 170; i++) {
      const x = rand() * w;
      const y = rand() * h;
      const r = 18 + rand() * 80;
      const [c0, c1] = rand() < 0.5 ? ['rgba(196,188,170,0.17)', 'rgba(196,188,170,0)'] : ['rgba(62,57,50,0.2)', 'rgba(62,57,50,0)'];
      at(x, y, r, (px, py) => {
        const g = ctx.createRadialGradient(px, py, 0, px, py, r);
        g.addColorStop(0, c0);
        g.addColorStop(1, c1);
        ctx.fillStyle = g;
        ctx.fillRect(px - r, py - r, 2 * r, 2 * r);
      });
    }
    speckle(ctx, w, h, 16000, ['#a39b8c', '#7d766a', '#b9b1a0', '#6c665b', '#938b7d', '#c8c0ad'], rand, 1.5);

    // Pebbles: a shadow on one side, a pale glint on the other.
    const tones = ['#9a968c', '#9a968c', '#9a968c', '#7f7b72', '#7f7b72', '#b3ad9f', '#b3ad9f', '#a39578', '#8d8a82', '#d8d4c8', '#615d56', '#8d8a82', '#a99a86', '#7a7d7a', '#b08a7a'];
    const pebble = (x, y, r) => {
      const sq = 0.62 + rand() * 0.33;
      const turn = rand() * 3.1416;
      const tone = pick(tones);
      at(x, y, r + 3, (px, py) => {
        ctx.fillStyle = 'rgba(22,19,16,0.5)';
        ctx.beginPath();
        ctx.ellipse(px + 0.8 + r * 0.14, py + 1 + r * 0.16, r, r * sq, turn, 0, 6.2832);
        ctx.fill();
        ctx.fillStyle = tone;
        ctx.beginPath();
        ctx.ellipse(px, py, r, r * sq, turn, 0, 6.2832);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,250,235,0.17)';
        ctx.beginPath();
        ctx.ellipse(px - r * 0.25, py - r * 0.28, r * 0.55, r * sq * 0.5, turn, 0, 6.2832);
        ctx.fill();
      });
    };
    for (let i = 0; i < 9000; i++) pebble(rand() * w, rand() * h, 2.2 + rand() * 3.6 * rand() + rand() * 0.8);
    for (let i = 0; i < 130; i++) pebble(rand() * w, rand() * h, 7 + rand() * 5);

    // The outer edge: a mat of moss that eats into the gravel, wider in some places than in others.
    const waves = [3, 7, 17].map((n) => [n, rand() * 6.283, 0.5 / Math.sqrt(n)]);
    const reachAt = (y) => 54 + 34 * waves.reduce((sum, [n, ph, a]) => sum + a * Math.sin((n * y * 6.2832) / h + ph), 0);
    for (const [k, fill] of [[1.15, 'rgba(92,110,52,0.30)'], [0.85, 'rgba(76,98,44,0.5)'], [0.55, 'rgba(60,82,36,0.85)']]) {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(w, 0);
      for (let y = 0; y <= h; y += 3) ctx.lineTo(w - reachAt(y) * k * (0.8 + rand() * 0.4), y);
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();
    }

    // Grass and moss: blades in clumps, leaning in over the gravel.
    const greens = ['#6f8e3a', '#88a74b', '#4d6b2b', '#9db35a', '#5d7d33', '#a29c52', '#3f5b26'];
    const blade = (x, y, len, lean, wide) => {
      const a = Math.PI + lean; // toward the road
      const dx = Math.cos(a) * len;
      const dy = Math.sin(a) * len;
      const bend = (rand() - 0.5) * len * 0.5;
      const green = pick(greens);
      at(x, y, len + 3, (px, py) => {
        ctx.strokeStyle = green;
        ctx.lineWidth = wide;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.quadraticCurveTo(px + dx * 0.5 - bend * Math.sin(a), py + dy * 0.5 + bend * Math.cos(a), px + dx, py + dy);
        ctx.stroke();
      });
    };
    ctx.lineCap = 'round';
    for (let i = 0; i < 200; i++) { // a clump
      const y = rand() * h;
      const x = w - rand() * reachAt(y) * 0.9;
      const n = 5 + Math.floor(rand() * 7);
      for (let j = 0; j < n; j++) blade(x + (rand() - 0.5) * 8, y + (rand() - 0.5) * 8, 7 + rand() * 13, (rand() - 0.5) * 2.2, 1.1 + rand() * 0.9);
    }
    for (let i = 0; i < 520; i++) { // single blades further in
      const y = rand() * h;
      blade(w - rand() * reachAt(y) * 1.2, y, 5 + rand() * 9, (rand() - 0.5) * 2.6, 0.9 + rand() * 0.7);
    }

    // Pine needles and a few twigs, more of them toward the trees.
    for (let i = 0; i < 1100; i++) {
      const x = rand() < 0.65 ? w * (0.4 + rand() * 0.6) : rand() * w;
      const y = rand() * h;
      const len = 4 + rand() * 6;
      const a = rand() * 3.1416;
      const colour = `rgba(${pick(['120,92,58', '96,74,48', '138,108,70', '84,68,50'])},${0.5 + rand() * 0.35})`;
      at(x, y, len + 2, (px, py) => {
        ctx.strokeStyle = colour;
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + Math.cos(a) * len, py + Math.sin(a) * len);
        ctx.stroke();
      });
    }
    for (let i = 0; i < 34; i++) {
      const x = rand() * w;
      const y = rand() * h;
      const len = 18 + rand() * 26;
      const a = rand() * 3.1416;
      at(x, y, len + 2, (px, py) => {
        ctx.strokeStyle = 'rgba(88,68,46,0.85)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.quadraticCurveTo(px + Math.cos(a + 0.3) * len * 0.5, py + Math.sin(a + 0.3) * len * 0.5, px + Math.cos(a) * len, py + Math.sin(a) * len);
        ctx.stroke();
      });
    }
  };
}

// The forest floor, one tile of 9 m on 1024 px (about 114 px a metre): moss in soft patches, a litter of pine
// needles and twigs, lichen and bilberry leaves. Every shape is drawn again where it crosses an edge.
export function drawMoss(rand) {
  return (ctx, w, h) => {
    const at = (x, y, r, draw) => wrapped(rand, w, h, x, y, r, draw);
    const pick = (list) => list[Math.floor(rand() * list.length)];
    ctx.fillStyle = '#5a7236';
    ctx.fillRect(0, 0, w, h);
    // Patches: moss, darker hollows, and the browner ground where the needles lie thick.
    const patches = ['#6b8540', '#4b632e', '#78884a', '#7d7646', '#44592b', '#66793a', '#6f6a3e', '#5d6b34'];
    for (let i = 0; i < 380; i++) {
      ctx.fillStyle = pick(patches);
      ctx.globalAlpha = 0.3 + rand() * 0.35;
      const x = rand() * w, y = rand() * h;
      const r = 8 + rand() * 30;
      const ry = r * (0.5 + rand() * 0.5);
      const rot = rand() * 3;
      at(x, y, r, (px, py) => {
        ctx.beginPath();
        ctx.ellipse(px, py, r, ry, rot, 0, Math.PI * 2);
        ctx.fill();
      });
    }
    ctx.globalAlpha = 1;
    // Shadowed gaps between the leaves.
    for (let i = 0; i < 700; i++) {
      ctx.fillStyle = 'rgba(34,48,22,0.45)';
      const x = rand() * w, y = rand() * h, r = 1.5 + rand() * 3;
      at(x, y, r, (px, py) => {
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
      });
    }
    // Needle litter: thin short strokes in every direction.
    const litter = ['rgba(139,107,62,0.8)', 'rgba(160,124,74,0.8)', 'rgba(110,84,48,0.8)', 'rgba(176,138,82,0.75)', 'rgba(92,100,52,0.8)'];
    ctx.lineWidth = 1;
    for (let i = 0; i < 9000; i++) {
      ctx.strokeStyle = pick(litter);
      const x = rand() * w, y = rand() * h, len = 6 + rand() * 9, a = rand() * Math.PI;
      at(x, y, len, (px, py) => {
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + Math.cos(a) * len, py + Math.sin(a) * len);
        ctx.stroke();
      });
    }
    // Twigs: longer, thicker, a little bent, some with a side shoot.
    ctx.lineCap = 'round';
    for (let i = 0; i < 150; i++) {
      ctx.strokeStyle = rand() < 0.7 ? 'rgba(88,68,46,0.9)' : 'rgba(120,96,64,0.9)';
      const width = 1.3 + rand() * 1.2;
      const x = rand() * w, y = rand() * h, len = 26 + rand() * 50, a = rand() * Math.PI, bend = (rand() - 0.5) * 0.7;
      const shoot = rand() < 0.4 ? [0.3 + rand() * 0.4, (rand() < 0.5 ? -1 : 1) * (0.6 + rand() * 0.5)] : null;
      at(x, y, len + 4, (px, py) => {
        ctx.lineWidth = width; // set in each copy: the shoot below narrows it
        const mx = px + Math.cos(a + bend) * len * 0.5, my = py + Math.sin(a + bend) * len * 0.5;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.quadraticCurveTo(mx, my, px + Math.cos(a) * len, py + Math.sin(a) * len);
        ctx.stroke();
        if (shoot) {
          ctx.lineWidth = width * 0.7;
          ctx.beginPath();
          ctx.moveTo(mx, my);
          ctx.lineTo(mx + Math.cos(a + shoot[1]) * len * shoot[0], my + Math.sin(a + shoot[1]) * len * shoot[0]);
          ctx.stroke();
        }
      });
    }
    ctx.lineCap = 'butt';
    // Lichen: pale specks in small colonies.
    for (let k = 0; k < 60; k++) {
      const cx = rand() * w, cy = rand() * h;
      for (let i = 0, n = 5 + Math.floor(rand() * 8); i < n; i++) {
        ctx.fillStyle = pick(['rgba(185,199,154,0.75)', 'rgba(165,185,138,0.75)', 'rgba(205,210,170,0.7)']);
        const x = cx + (rand() - 0.5) * 30, y = cy + (rand() - 0.5) * 30, r = 1.4 + rand() * 2.4;
        at(x, y, r, (px, py) => {
          ctx.beginPath();
          ctx.arc(px, py, r, 0, Math.PI * 2);
          ctx.fill();
        });
      }
    }
    // Bilberry leaves in sprigs.
    for (let k = 0; k < 110; k++) {
      const cx = rand() * w, cy = rand() * h;
      for (let i = 0, n = 5 + Math.floor(rand() * 7); i < n; i++) {
        ctx.fillStyle = pick(['rgba(111,160,67,0.9)', 'rgba(134,180,76,0.9)', 'rgba(86,130,54,0.9)']);
        const x = cx + (rand() - 0.5) * 36, y = cy + (rand() - 0.5) * 36, r = 2.6 + rand() * 2.6, rot = rand() * 3;
        at(x, y, r, (px, py) => {
          ctx.beginPath();
          ctx.ellipse(px, py, r, r * 0.5, rot, 0, Math.PI * 2);
          ctx.fill();
        });
      }
    }
    // No cones: at this scale they read as beetles. The draws they took are still made, so that the sky and hills,
    // built after this from the same stream, stay as they were.
    for (let i = 0; i < 22 * 4; i++) rand();
  };
}

// The floor's patches, one tile of PATCH_TILE metres on 1024 px (about 22 px a metre), clear between them. Each patch is
// a crowd of soft spots, so its outline is ragged and never a circle.
export function drawPatches(rand) {
  return (ctx, w, h) => {
    const patch = (n, size, rgb, alpha) => {
      for (let i = 0; i < n; i++) {
        const cx = rand() * w, cy = rand() * h;
        const r = size * (0.6 + rand() * 0.9);
        for (let j = 0; j < 26; j++) {
          const a = rand() * Math.PI * 2;
          const d = r * Math.sqrt(rand());
          const s = r * (0.16 + rand() * 0.3);
          wrapped(rand, w, h, cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.8, s, (x, y) => {
            const g = ctx.createRadialGradient(x, y, 0, x, y, s);
            g.addColorStop(0, `rgba(${rgb},${alpha})`);
            g.addColorStop(0.6, `rgba(${rgb},${alpha * 0.85})`);
            g.addColorStop(1, `rgba(${rgb},0)`);
            ctx.fillStyle = g;
            ctx.fillRect(x - s, y - s, 2 * s, 2 * s);
          });
        }
      }
    };
    patch(34, 76, '150,108,66', 0.9); // needle litter, rusty brown
    patch(20, 56, '128,100,70', 0.8); // older litter, grayer
    patch(20, 62, '58,92,38', 0.85); // bilberry
    patch(18, 48, '132,152,52', 0.85); // fresh moss
    patch(14, 36, '170,164,92', 0.75); // dry grass
    patch(10, 24, '150,162,104', 0.45); // lichen
    patch(30, 22, '52,56,32', 0.55); // damp, shaded hollows
  };
}

// The verge, EDGE_OUT - EDGE_IN metres across and EDGE_TILE along, 256 x 1536 px. x = 0 is over the gravel.
export function drawEdge(rand) {
  return (ctx, w, h) => {
    const pxm = w / (EDGE_OUT - EDGE_IN);
    const at = (x, y, r, fn) => wrapped(rand, w, h, x, y, r, fn, false);
    const pick = (list) => list[Math.floor(rand() * list.length)];
    const waves = [2, 5, 11, 23].map((n) => [n, rand() * 6.283, 0.8 / Math.sqrt(n)]);
    // Where the growth stops, px from the inner edge: in and out along the road.
    const lip = (y) => (0.5 + 0.3 * waves.reduce((sum, [n, ph, a]) => sum + a * Math.sin((n * y * 6.2832) / h + ph), 0)) * pxm;
    const spot = (x, y, r, fill) => at(x, y, r, (px, py) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.ellipse(px, py, r, r * 0.7, 0, 0, Math.PI * 2);
      ctx.fill();
    });
    // Cushions of moss and drifts of needles, thick at the lip and thinning out into the forest floor.
    for (let i = 0; i < 2600; i++) {
      const y = rand() * h;
      const out = rand() ** 1.6;
      const x = lip(y) + out * (w - 14 - lip(y)) + (rand() - 0.5) * 16;
      const r = 3 + rand() * 9 * (1 - out * 0.6);
      const rgb = pick(['88,112,48', '74,98,40', '104,128,52', '122,94,58', '138,108,68', '92,112,50']);
      spot(x, y, r, `rgba(${rgb},${(0.95 - out * 0.75) * (0.7 + rand() * 0.3)})`);
    }
    // Strays out on the gravel: tufts of moss and loose needles.
    for (let i = 0; i < 700; i++) {
      const y = rand() * h;
      const x = 6 + lip(y) * (0.35 + rand() * 0.7);
      spot(x, y, 1 + rand() * 3, `rgba(${pick(['82,104,44', '110,88,56', '96,120,48'])},${0.55 + rand() * 0.4})`);
    }
    // Blades of grass leaning out over the lip.
    ctx.lineCap = 'round';
    for (let i = 0; i < 330; i++) {
      const y = rand() * h;
      const x = lip(y) + rand() * 34;
      for (let j = 0, n = 3 + Math.floor(rand() * 6); j < n; j++) {
        const len = 8 + rand() * 18;
        const a = Math.PI + (rand() - 0.5) * 2.6;
        const green = pick(['#6f8e3a', '#8ca84c', '#4d6b2b', '#a7b262', '#b3a768']);
        const bx = x + (rand() - 0.5) * 8, by = y + (rand() - 0.5) * 8;
        at(bx, by, len + 3, (px, py) => {
          ctx.strokeStyle = green;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.quadraticCurveTo(px + Math.cos(a) * len * 0.6, py + Math.sin(a) * len * 0.3, px + Math.cos(a) * len, py + Math.sin(a) * len);
          ctx.stroke();
        });
      }
    }
  };
}
