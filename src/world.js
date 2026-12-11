import * as THREE from 'three';
import { canvasTexture, rng, lam, seg, FLAT } from './util.js';

// The car never moves: the world scrolls toward +z at this speed (80 km/h).
export const SPEED = 80 / 3.6;
export const ROAD_X = -1.75; // the road's centre, in car space (the car keeps the right lane)
export const ROAD_W = 7;
export const GRAVEL = 0.8;

export const HORIZON = new THREE.Color('#d6e8f4');
const ZENITH = new THREE.Color('#3f86d4');
const MID = new THREE.Color('#82b6e6');

const DASH_PERIOD = 12; // metres: one 3 m dash and a 9 m gap
const ROAD_BEHIND = 680;
const ROAD_AHEAD = 680;
const SKY_R = 1150;
const WALL_X = 312; // the far forest wall, from the road's centre
const WALL_PERIOD = 60;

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

export function buildWorld(scene) {
  const rand = rng(7);
  scene.fog = new THREE.Fog(HORIZON, 90, 560);
  scene.background = HORIZON;

  // Sky dome: a vertex-colour gradient from the zenith down to the haze at the horizon.
  const skyGeo = new THREE.SphereGeometry(SKY_R, 40, 20);
  const pos = skyGeo.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const h = pos.getY(i) / SKY_R;
    if (h < 0.02) c.copy(HORIZON);
    else if (h < 0.25) c.copy(HORIZON).lerp(MID, (h - 0.02) / 0.23);
    else c.copy(MID).lerp(ZENITH, Math.min(1, (h - 0.25) / 0.6));
    cols.set([c.r, c.g, c.b], i * 3);
  }
  skyGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const sky = new THREE.Mesh(
    skyGeo,
    new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false })
  );
  sky.renderOrder = -10;
  scene.add(sky);

  // The sun: high in front and to the left; the only shadow caster.
  const sun = new THREE.DirectionalLight('#fff4e2', 2.6);
  const el = THREE.MathUtils.degToRad(55);
  const az = THREE.MathUtils.degToRad(35); // to the left of straight ahead
  const sunDir = new THREE.Vector3(-Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
  // The shadow box is centred 45 m ahead, so the road you look at and the cabin share it.
  sun.target.position.set(0, 0, -45);
  sun.position.copy(sun.target.position).addScaledVector(sunDir, 150);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.radius = 2;
  const s = sun.shadow.camera;
  s.left = -55; s.right = 55; s.top = 70; s.bottom = -70; s.near = 10; s.far = 330;
  s.layers.enable(1); // her head and hair cast shadows though her eyes do not draw them
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.025;
  scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight('#cfe4ff', '#55613a', 1.35);
  scene.add(hemi);

  // A visible sun disc in the sky, along the light's direction.
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(26, 24),
    new THREE.MeshBasicMaterial({ color: '#fffbe9', fog: false, depthWrite: false })
  );
  disc.position.copy(sunDir).multiplyScalar(SKY_R - 40);
  disc.lookAt(0, 0, 0);
  disc.renderOrder = -9;
  scene.add(disc);

  // The road: one long plane whose texture scrolls.
  const roadTex = canvasTexture(512, 1024, drawRoad(rand), { repeat: [1, (ROAD_BEHIND + ROAD_AHEAD) / DASH_PERIOD] });
  const road = new THREE.Mesh(
    new THREE.PlaneGeometry(ROAD_W, ROAD_BEHIND + ROAD_AHEAD),
    new THREE.MeshLambertMaterial({ map: roadTex, depthWrite: false })
  );
  road.renderOrder = -1;
  road.rotation.x = -Math.PI / 2;
  road.position.set(ROAD_X, 0, (ROAD_BEHIND - ROAD_AHEAD) / 2);
  road.receiveShadow = true;
  scene.add(road);

  const gravelTex = canvasTexture(128, 512, drawGravel(rand), { repeat: [1, (ROAD_BEHIND + ROAD_AHEAD) / 6] });
  const gravelMat = new THREE.MeshLambertMaterial({ map: gravelTex, depthWrite: false });
  for (const side of [-1, 1]) {
    const g = new THREE.Mesh(new THREE.PlaneGeometry(GRAVEL, ROAD_BEHIND + ROAD_AHEAD), gravelMat);
    g.rotation.x = -Math.PI / 2;
    g.position.set(ROAD_X + side * (ROAD_W / 2 + GRAVEL / 2), -0.012, road.position.z);
    g.receiveShadow = true;
    g.renderOrder = -2;
    scene.add(g);
  }

  // The moss: a big plane under everything.
  const GROUND = 2600;
  const mossTex = canvasTexture(512, 512, drawMoss(rand), { repeat: [GROUND / 9, GROUND / 9] });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(GROUND, GROUND), new THREE.MeshLambertMaterial({ map: mossTex, depthWrite: false }));
  ground.renderOrder = -3;
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(ROAD_X, -0.03, 0);
  ground.receiveShadow = true;
  scene.add(ground);

  // Far hills on a ring, coloured as if seen through the haze.
  const hills = new THREE.Group();
  const hillCol = new THREE.Color('#7f9f93');
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + rand() * 0.3;
    const r = 750 + rand() * 300;
    const g = new THREE.SphereGeometry(1, seg(10), seg(5), 0, Math.PI * 2, 0, Math.PI / 2); // a half dome on the ground
    const col = hillCol.clone().lerp(HORIZON, 0.25 + rand() * 0.3);
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: col, flatShading: FLAT, fog: false }));
    m.scale.set(120 + rand() * 150, 35 + rand() * 50, 90 + rand() * 90);
    m.position.set(Math.sin(a) * r, 0, Math.cos(a) * r);
    m.rotation.y = rand() * Math.PI;
    hills.add(m);
  }
  scene.add(hills);

  // A few white clouds, drifting slowly.
  const clouds = new THREE.Group();
  const cloudMat = new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: '#b8c8d8', flatShading: FLAT, fog: false });
  for (let i = 0; i < 9; i++) {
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
  scene.add(clouds);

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
      wallShape.lineTo(base + (u + w / 2) * scaleT, h);
    }
  }
  wallShape.lineTo(len, 11);
  wallShape.lineTo(len, -1);
  wallShape.closePath();
  const wallGeo = new THREE.ShapeGeometry(wallShape);
  const wallMat = new THREE.MeshLambertMaterial({ color: '#2c4a30', side: THREE.DoubleSide });
  const wall = new THREE.Group();
  for (const side of [-1, 1]) {
    const m = new THREE.Mesh(wallGeo, wallMat);
    // Shape x runs along -z from the back end; shape y is height.
    m.rotation.y = Math.PI / 2;
    m.position.set(ROAD_X + side * WALL_X, 0, ROAD_BEHIND + WALL_PERIOD);
    wall.add(m);
  }
  scene.add(wall);
  let wallOffset = 0;

  // Scroll everything by `metres`; textures keep their offsets modulo 1 so they never lose precision.
  function scroll(metres, dt) {
    roadTex.offset.y = (roadTex.offset.y + metres / DASH_PERIOD) % 1;
    gravelTex.offset.y = (gravelTex.offset.y + metres / 6) % 1;
    // The moss repeats every 9 m along -z: its UV v runs along world -z after the plane's turn.
    mossTex.offset.y = (mossTex.offset.y + metres / 9) % 1;
    clouds.rotation.y += dt * 0.0012;
    wallOffset = (wallOffset + metres) % WALL_PERIOD;
    wall.position.z = wallOffset;
  }

  return { sun, hemi, sky, scroll, wallOffset: () => wallOffset, textureOffsets: () => [roadTex.offset.y, gravelTex.offset.y, mossTex.offset.y] };
}

// ---- Canvas drawings --------------------------------------------------------

function speckle(ctx, w, h, n, colors, rand, size = 2) {
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = colors[Math.floor(rand() * colors.length)];
    const s = size * (0.5 + rand());
    ctx.fillRect(rand() * w, rand() * h, s, s);
  }
}

function drawRoad(rand) {
  return (ctx, w, h) => {
    // 512 px = 7 m across, 1024 px = 12 m along (one dash period).
    const pxm = w / ROAD_W;
    ctx.fillStyle = '#5b5e62';
    ctx.fillRect(0, 0, w, h);
    speckle(ctx, w, h, 9000, ['#4f5256', '#666a6e', '#56595d', '#707377'], rand, 2.2);
    // Tyre-worn darker bands in each lane.
    ctx.fillStyle = 'rgba(40,42,45,0.10)';
    for (const x of [1.05, 2.45, 4.55, 5.95]) ctx.fillRect(x * pxm - 22, 0, 44, h);
    const line = (x, y0, y1) => {
      ctx.fillStyle = '#f1f1ec';
      ctx.fillRect(x * pxm - 0.06 * pxm, y0, 0.12 * pxm, y1 - y0);
    };
    line(0.2, 0, h); // edge lines
    line(ROAD_W - 0.2, 0, h);
    line(ROAD_W / 2, 0, (h * 3) / 12); // the 3 m dash
    // Wear on the paint.
    speckle(ctx, w, h, 900, ['rgba(91,94,98,0.7)'], rand, 2.5);
  };
}

function drawGravel(rand) {
  return (ctx, w, h) => {
    ctx.fillStyle = '#9a9184';
    ctx.fillRect(0, 0, w, h);
    speckle(ctx, w, h, 5000, ['#857c70', '#b1a898', '#7a7266', '#c2baa9'], rand, 2.5);
  };
}

function drawMoss(rand) {
  return (ctx, w, h) => {
    ctx.fillStyle = '#5f7a39';
    ctx.fillRect(0, 0, w, h);
    const blobs = ['#6f8a42', '#526d31', '#7d9148', '#8a8a4a', '#4b6430', '#6b7f3e'];
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = blobs[Math.floor(rand() * blobs.length)];
      ctx.globalAlpha = 0.35 + rand() * 0.4;
      const x = rand() * w;
      const y = rand() * h;
      const r = 4 + rand() * 18;
      const ry = r * (0.6 + rand() * 0.4);
      const rot = rand() * 3;
      // Draw wrapped so the tile repeats without seams.
      for (const dx of [-w, 0, w]) for (const dy of [-h, 0, h]) {
        ctx.beginPath();
        ctx.ellipse(x + dx, y + dy, r, ry, rot, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    // Pine needles and twigs.
    speckle(ctx, w, h, 2500, ['#8a6a3e', '#a07a48', '#3f5227'], rand, 1.6);
  };
}
