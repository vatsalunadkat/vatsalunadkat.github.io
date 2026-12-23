// What falls: snow, petals or rain. Every flake is one small quad whose place is worked out in the vertex shader from a
// few random numbers, the time and the metres driven, so nothing is moved by script and any number of views (the mirrors
// too) see the same fall. A layer is a box round the car that the flakes wrap round in; near its faces they fade, so none
// pops. They stream past at the road's speed, drawn out along their own movement over a short shutter. Over the car they
// are carried up and over, as the air would take them: none is ever under its roof. Behind the rear wheels a few are
// whirled up again.
import * as THREE from 'three';
import { rng } from './util.js';
import { COARSE } from './quality.js';
import { uniforms as lamps, CAR_FRAME, BEAM, HEAD_Y, STREET } from './lamps.js';

const VERT = /* glsl */ `
attribute vec4 seed;
attribute vec2 vary;
uniform float time;
uniform float travel;
uniform float speed;
uniform float shutter;
uniform float fall;
uniform float drift;
uniform float sizeBy;
uniform float loud;
uniform float opacity;
uniform vec3 lo;
uniform vec3 size3;
uniform vec3 tint;
uniform vec3 lampBeam;
uniform vec3 lampTail;
uniform float beamGlow;
uniform vec2 res;
uniform bool wake;
uniform bool petals;
uniform bool rain;
uniform float roofAt;
varying vec2 vPetal;
varying vec2 vAt;
varying vec2 vShape;
varying vec3 vColour;
varying float vAlpha;
${CAR_FRAME}
${BEAM}
${STREET}
void main() {
  float phase = seed.w * 6.2832;
  vec3 p;
  vec3 v = vec3(0.0, -fall, speed);
  float fade = 1.0;
  if (wake) {
    // Lifted off the road behind the wheels and whirled: born, spread and gone again in a second or so, in the car's frame.
    float age = fract(time * (0.55 + vary.y * 0.5) + seed.z);
    float side = seed.x < 0.5 ? -1.0 : 1.0;
    float turn = phase + age * (7.0 + vary.x * 5.0) * side;
    float out_ = 0.1 + age * (0.5 + seed.y * 0.8);
    vec3 q = vec3(side * (0.82 + age * 0.45) + cos(turn) * out_ * 0.6, 0.08 + sin(age * 3.14159) * (0.25 + vary.x * 0.75) + sin(turn) * out_ * 0.3, 2.35 + age * (4.0 + seed.y * 5.0));
    q.y = max(q.y, 0.03);
    p = lampCar + vec3(lampTurn.y * q.x - lampTurn.x * q.z, q.y, lampTurn.x * q.x + lampTurn.y * q.z);
    fade = smoothstep(0.0, 0.18, age) * (1.0 - smoothstep(0.55, 1.0, age));
    v = vec3(sin(turn) * side, cos(turn), 5.0);
  } else {
    vec3 u = vec3(seed.x, fract(seed.y - time * fall * (0.7 + vary.y * 0.6) / size3.y), fract(seed.z + travel / size3.z));
    p = lo + u * size3;
    // Each on its own way down, and all of them together in slow gusts.
    p.x += drift * (sin(time * (0.7 + vary.x) + phase) + 0.45 * sin(time * (1.9 + vary.y * 1.3) + phase * 2.3) + 0.8 * sin(time * 0.23 + p.z * 0.07));
    p.y += drift * 0.45 * sin(time * (1.1 + vary.y) + phase * 1.7);
    fade = smoothstep(0.0, 0.07, u.x) * (1.0 - smoothstep(0.93, 1.0, u.x)) * smoothstep(0.0, 0.1, u.z) * (1.0 - smoothstep(0.9, 1.0, u.z)) * (1.0 - smoothstep(0.86, 1.0, u.y)) * smoothstep(0.0, 0.015, u.y);
    // Over the car: the air carries them up its nose and over the roof.
    vec3 q = inCar(p);
    float over = (1.0 - smoothstep(1.15, 2.1, abs(q.x))) * smoothstep(-4.6, -2.3, q.z) * (1.0 - smoothstep(2.7, 4.6, q.z));
    float roof = roofAt * over;
    if (rain) fade *= 1.0 - over * (1.0 - smoothstep(roof, roof + 0.05, q.y)); // rain falls on the car and stops there
    else if (q.y < roof) p.y += roof - q.y + 0.1 * (roof - q.y) * vary.x;
  }
  vec4 now = projectionMatrix * viewMatrix * vec4(p, 1.0);
  vec4 then = projectionMatrix * viewMatrix * vec4(p - v * shutter, 1.0);
  float dist = distance(cameraPosition, p);
  // One behind the eye or well outside its view is dropped here, before anything more is worked out for it.
  if (now.w < 0.12 || any(greaterThan(abs(now.xy), vec2(now.w * 1.2)))) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec2 half_ = res * 0.5;
  vec2 a = now.xy / now.w * half_;
  vec2 b = then.w > 0.12 ? then.xy / then.w * half_ : a;
  vec2 along = a - b;
  float len = min(length(along), res.y * (rain ? 0.2 : 0.04));
  vec2 dir = len > 0.01 ? normalize(along) : vec2(0.0, 1.0);
  vec2 across = vec2(dir.y, -dir.x);
  float radius = sizeBy * (0.5 + vary.x * vary.x * 1.1) * abs(projectionMatrix[1][1]) * half_.y / now.w;
  float least = res.y * 0.0012;
  // Smaller than a pixel it would twinkle: it is drawn a pixel wide and fainter instead.
  float faint = min(1.0, radius / least);
  radius = clamp(radius, least, res.y * (rain && wake ? 0.05 : 0.011) * loud);
  // One about to brush the lens fades away; painted loud for a test it is seen wherever it is.
  float near = loud > 1.0 ? 1.0 : smoothstep(0.35, 1.6, dist);
  // A flake drawn out further than this reads as rain; across the view (a side window) it may be a little longer.
  if (!rain) len = min(len, radius * (1.0 + 1.6 * abs(dir.x)));
  vec2 corner = position.xy;
  vec2 offset = across * corner.x * radius + dir * corner.y * (radius + len * 0.5);
  gl_Position = vec4(((a - dir * len * 0.5 + offset) / half_) * now.w, now.z, now.w);
  vAt = vec2(corner.x * radius, corner.y * (radius + len * 0.5));
  vShape = vec2(radius, len * 0.5);
  if (petals) {
    // A petal turns in the plane of the screen and tumbles, so it shows its face, then its edge. Its own shape, not a streak.
    float turn = phase + time * (0.7 + vary.x * 1.8) * (seed.x < 0.5 ? -1.0 : 1.0);
    float flip = 0.28 + 0.72 * abs(cos(time * (1.6 + vary.y * 2.6) + phase * 3.0));
    float c = cos(turn), s = sin(turn);
    offset = mat2(c, s, -s, c) * vec2(corner.x * radius * flip, corner.y * radius * 1.3) + dir * corner.y * len * 0.25;
    gl_Position = vec4(((a + offset) / half_) * now.w, now.z, now.w);
    vPetal = corner;
  }
  vec3 q = inCar(p);
  float beam = beamAt(vec3(q.x * 0.7, min(q.y, ${HEAD_Y.toFixed(3)} + max(q.y - ${HEAD_Y.toFixed(3)}, 0.0) * 0.22), q.z));
  float tail = tailAt(q);
  vColour = tint + streetColour * streetFall(streetTo(p)) * 0.55 + lampBeam * beam * beamGlow + lampTail * tail * (wake ? 0.12 : 0.8);
  if (petals) {
    // Several pinks, and brighter as it turns its face to the low sun.
    vec3 own = vary.y < 0.2 ? vec3(1.0, 0.86, 0.88) : vary.y < 0.7 ? vec3(0.93, 0.47, 0.6) : vec3(0.82, 0.31, 0.47);
    vColour = own * (0.78 + 0.42 * abs(sin(time * (1.6 + vary.y * 2.6) + phase * 3.0)));
    vAlpha = opacity * fade * faint * near * (1.0 - smoothstep(40.0, 75.0, dist)) * (1.0 - 0.3 * smoothstep(res.y * 0.006, res.y * 0.012, radius));
  }
  if (rain) vAlpha = opacity * fade * near * (wake ? 1.0 : 0.35 + 0.65 * faint) * (1.0 - smoothstep(26.0, 60.0, dist));
  // A big one close by is out of focus: fainter, so it never stands as a shape of its own.
  else if (!petals) vAlpha = opacity * fade * faint * (radius / (radius + len * 0.3)) * (1.0 - 0.62 * smoothstep(res.y * 0.0035, res.y * 0.01, radius)) * near * (1.0 - smoothstep(34.0, 70.0, dist)) * (0.65 + 0.35 * min(1.0, beam * 2.0 + vary.y));
}`;

const FRAG = /* glsl */ `
varying vec2 vAt;
varying vec2 vShape;
varying vec3 vColour;
varying float vAlpha;
varying vec2 vPetal;
uniform bool petals;
void main() {
  if (petals) {
    // Narrow at the stem, broad and notched at the tip, a shade deeper toward the stem.
    vec2 q = vPetal;
    float wide = sqrt(max(0.0, 1.0 - q.y * q.y)) * (0.66 + 0.34 * smoothstep(-1.0, 0.5, q.y));
    float edge = min(wide - abs(q.x), 0.8 + abs(q.x) * 0.55 - q.y);
    float a = vAlpha * smoothstep(0.0, max(fwidth(edge), 0.02) * 1.4, edge);
    if (a < 0.02) discard;
    gl_FragColor = vec4(vColour * mix(vec3(0.82, 0.62, 0.7), vec3(1.0), smoothstep(-1.0, 0.3, q.y)), a);
    #include <colorspace_fragment>
    return;
  }
  // Soft all the way out, ends and sides alike: a flake has no outline, drawn out or not.
  vec2 at = vec2(vAt.x / vShape.x, vAt.y / (vShape.x + vShape.y));
  float k = max(0.0, 1.0 - dot(at, at));
  float a = vAlpha * k * sqrt(k);
  if (a < 0.004) discard;
  gl_FragColor = vec4(vColour, a);
  #include <colorspace_fragment>
}`;

const PHONE = 0.7; // the share of it on a phone, whose screen holds fewer
const QUAD = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0]);

// One layer. `box`: [x0, x1, y0, y1, z0, z1] in the world, round the car; `size`: a flake's radius (m).
function layer({ count, box, size, opacity, wake = false }, set, seedNo) {
  const rand = rng(seedNo);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(QUAD.slice(), 3));
  const seed = new Float32Array(count * 4);
  const vary = new Float32Array(count * 2);
  for (let i = 0; i < seed.length; i++) seed[i] = rand();
  for (let i = 0; i < vary.length; i++) vary[i] = rand();
  g.setAttribute('seed', new THREE.InstancedBufferAttribute(seed, 4));
  g.setAttribute('vary', new THREE.InstancedBufferAttribute(vary, 2));
  g.instanceCount = count;
  const lo = wake ? new THREE.Vector3() : new THREE.Vector3(box[0], box[2], box[4]);
  const size3 = wake ? new THREE.Vector3(1, 1, 1) : new THREE.Vector3(box[1] - box[0], box[3] - box[2], box[5] - box[4]);
  const own = {
    time: { value: 0 }, travel: { value: 0 }, speed: { value: set.speed }, shutter: { value: set.shutter }, fall: { value: set.fall },
    drift: { value: set.drift }, sizeBy: { value: size }, opacity: { value: opacity }, lo: { value: lo }, size3: { value: size3 },
    tint: { value: new THREE.Color(set.tint) }, beamGlow: { value: set.beamGlow }, res: { value: new THREE.Vector2(1, 1) }, wake: { value: wake }, petals: { value: !!set.petals }, rain: { value: !!set.rain }, roofAt: { value: 1.66 }, loud: { value: 1 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms: { ...own, lampCar: lamps.lampCar, lampTurn: lamps.lampTurn, lampPitch: lamps.lampPitch, lampBeam: lamps.lampBeam, lampTail: lamps.lampTail, streetAt: lamps.streetAt, streetColour: lamps.streetColour },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(g, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 4; // before the glass, so that what is seen through a window is tinted by it
  mesh.userData.band = 'fx'; // left out of the occlusion's drawing of the scene (src/post.js)
  mesh.name = 'falling';
  mesh.onBeforeRender = (renderer) => {
    const target = renderer.getRenderTarget();
    if (target) own.res.value.set(target.width, target.height);
    else renderer.getDrawingBufferSize(own.res.value);
    material.uniformsNeedUpdate = true;
  };
  return { mesh, own, z: size3.z };
}

// `set`: { speed (the road's, m/s), fall (m/s), drift (m), shutter (s), tint, beamGlow, layers, wake }. With reduced
// motion asked for, half as much falls, straight down and with nothing whirled; a flake has no streak then, while rain, which is nothing but its streak, keeps an upright one.
export function buildFalling(parent, set) {
  const calm = !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const s = calm ? { ...set, drift: 0, ...(set.rain ? { speed: 0 } : { shutter: 0 }) } : set;
  const list = [...s.layers, ...(calm || !s.wake ? [] : [{ ...s.wake, wake: true }])];
  const layers = list.map((l, i) => layer({ ...l, count: Math.round(l.count * (calm ? 0.5 : 1) * (COARSE ? PHONE : 1)) }, s, 4100 + i));
  for (const l of layers) parent.add(l.mesh);
  let travel = 0;
  return {
    count: () => layers.reduce((n, l) => n + l.mesh.geometry.instanceCount, 0),
    meshes: layers.map((l) => l.mesh),
    // For the tests: the flakes hidden, all but the wheels' spray hidden, painted loud and big so that one anywhere is seen, or let through the roof.
    probe({ show = true, spray = false, colour, grow = 1, roof = 1.66 }) {
      layers.forEach((l, i) => {
        l.mesh.visible = show && (!spray || !!list[i].wake);
        l.own.tint.value.set(colour ?? set.tint);
        l.own.petals.value = !!set.petals && !colour; // painted loud, a petal is marked as a flake is, where it flies
        l.own.sizeBy.value = list[i].size * grow;
        l.own.loud.value = colour ? grow : 1; // a loud one is also drawn larger than one ever is, and right up to the lens
        l.own.opacity.value = colour ? 4 : list[i].opacity;
        l.own.roofAt.value = roof;
      });
    },
    update(time, metres) {
      travel = metres;
      for (const l of layers) {
        l.own.time.value = time;
        l.own.travel.value = travel % l.z;
      }
    },
  };
}
