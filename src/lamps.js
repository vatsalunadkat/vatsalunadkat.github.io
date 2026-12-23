// The light of the car's own lamps, worked out in the materials that need it and nowhere else: the headlights and tail
// lights in the forest's (world) materials, and a few small cabin lamps in the car's. Three's own lights would be added to
// every material of the page, mirrors and all, and each one costs a change of every shader; these cost only where they are.
// A material takes them by `lit` (and gives them back by the function it returns). Positions are in world space, so the same
// numbers hold in the view and in every mirror.
import * as THREE from 'three';

export const HEAD_Y = 0.475; // m: the headlamps in the nose (tools/model-car.py)
export const HEAD_Z = -1.97;
export const TAIL_Y = 0.77;
export const TAIL_Z = 2.46;
export const TAIL_REACH = 3; // m behind the lamps: where the red they throw has all gone
export const LAMPS = 4; // cabin lamps

const vec = (n) => Array.from({ length: n }, () => new THREE.Vector3());

// One set of uniforms, shared by every material that takes the lamps.
export const uniforms = {
  lampCar: { value: new THREE.Vector3() }, // where the car stands
  lampTurn: { value: new THREE.Vector2(0, 1) }, // the sine and cosine of its heading
  lampPitch: { value: 0 },
  lampBeam: { value: new THREE.Color(0, 0, 0) }, // the headlights' colour and strength
  lampTail: { value: new THREE.Color(0, 0, 0) },
  lampAt: { value: vec(LAMPS) }, // the cabin lamps: where (world), which way they point, how far they reach
  lampDir: { value: vec(LAMPS) },
  lampColour: { value: vec(LAMPS) },
  lampRange: { value: Array(LAMPS).fill(1) },
  lampCone: { value: Array(LAMPS).fill(-1) }, // the cosine of each lamp's half angle (-1: all round)
  lampSnow: { value: 0 }, // how much snow lies on the car
  lampTrees: { value: 1 }, // how much more of the headlights the forest catches
  streetAt: { value: new THREE.Vector4(0, 6, 36, 0) }, // the street lamps: x and height of their heads, metres apart, z of one of them
  streetColour: { value: new THREE.Color(0, 0, 0) },
  wetRan: { value: 0 }, // metres driven, round WET_ROUND: the puddles stay where they are on the road
};

// The car has moved: its place, heading and nose-up pitch.
export function place(x, z, heading, pitch) {
  uniforms.lampCar.value.set(x, 0, z);
  uniforms.lampTurn.value.set(Math.sin(heading), Math.cos(heading));
  uniforms.lampPitch.value = pitch;
}

// A point in the car's own frame (+x right, -z forward), from the world's.
export const CAR_FRAME = /* glsl */ `
uniform vec3 lampCar;
uniform vec2 lampTurn;
uniform float lampPitch;
vec3 inCar(vec3 p) {
  vec3 d = p - lampCar;
  return vec3(lampTurn.y * d.x + lampTurn.x * d.z, d.y, lampTurn.y * d.z - lampTurn.x * d.x);
}`;

// The dipped beam at a point in the car's frame: x how much light falls there (0 to 1), y how much of it is the faint
// spill above the cut-off, which catches trunks and falling snow. The beam ends a little under the lamps' height and, on
// the right (the verge, in right-hand traffic), kicks up.
export const BEAM = /* glsl */ `
float beamAt(vec3 q) {
  float f = ${HEAD_Z.toFixed(2)} - q.z; // metres ahead of the lamps
  if (f <= 0.0 || f > 130.0) return 0.0;
  float h = q.y - ${HEAD_Y.toFixed(3)} - f * lampPitch;
  float cut = -0.006 * f + smoothstep(0.4, 3.0, q.x) * f * 0.022;
  float under = 1.0 - smoothstep(cut - 0.08 - f * 0.012, cut + 0.12 + f * 0.022, h);
  float spill = 0.2 * exp(-max(h, 0.0) / 1.7) / (1.0 + f * 0.04);
  float wide = (abs(q.x) - 0.45) / (1.5 + f * 0.2);
  float spread = exp(-max(wide, 0.0) * max(wide, 0.0));
  float reach = smoothstep(0.2, 3.5, f) / (1.0 + (f * f * f) / (52.0 * 52.0 * 52.0));
  return spread * reach * max(under, spill);
}
float tailAt(vec3 q) {
  // A small soft pool under the bumper and behind it, fading out with no edge: nothing of it ${TAIL_REACH.toFixed(0)} m behind
  // the lamps, nor out on the bank beside the road.
  float back = q.z - ${TAIL_Z.toFixed(2)};
  if (back < -0.7 || back > ${TAIL_REACH.toFixed(2)}) return 0.0;
  float far_ = length(vec2(max(abs(q.x) - 0.4, 0.0) / 1.25, max(back, 0.0) / ${TAIL_REACH.toFixed(2)}));
  return smoothstep(-0.7, 0.0, back) * (1.0 - smoothstep(0.0, 1.0, far_)) * (1.0 - smoothstep(0.9, 1.9, abs(q.y - ${TAIL_Y.toFixed(2)})));
}`;

// The street lamps stand evenly spaced, so the one nearest to a point is found by a modulo and is the only one worked out:
// each one's light has gone half way to the next, and their number costs nothing.
export const STREET = /* glsl */ `
uniform vec4 streetAt;
uniform vec3 streetColour;
vec3 streetTo(vec3 p) {
  return vec3(streetAt.x - p.x, streetAt.y - p.y, -(mod(p.z - streetAt.w + streetAt.z * 0.5, streetAt.z) - streetAt.z * 0.5));
}
// How much of the lamp's light falls at \`to\` from it: most right under it, none level with it or above.
float streetFall(vec3 to) {
  float r = length(to);
  return smoothstep(0.0, 0.45, to.y / r) * (1.0 - smoothstep(0.24, 0.5, abs(to.z) / streetAt.z)) / (1.0 + dot(to, to) * 0.016);
}
vec3 streetLight(vec3 p, vec3 n) {
  if (abs(p.x - streetAt.x) > 24.0) return vec3(0.0);
  vec3 to = streetTo(p);
  return streetColour * streetFall(to) * (0.12 + 0.88 * max(dot(n, normalize(to)), 0.0)) * (1.0 - smoothstep(14.0, 24.0, abs(to.x)));
}`;

// What a wet road mirrors: the street lamps and the car's tail lights, each drawn out toward the eye into a long streak. The
// rougher the water's face, the longer and fainter; in the puddles it lies still.
export const WET_ROUND = 512; // m: the puddles come round after this many
const WET = /* glsl */ `
uniform float wetRan;
float wetHash(vec2 p) { p.y = mod(p.y, ${(WET_ROUND / 2).toFixed(1)}); return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float wetNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(wetHash(i), wetHash(i + vec2(1.0, 0.0)), f.x), mix(wetHash(i + vec2(0.0, 1.0)), wetHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float glint(vec3 to, vec3 eye, vec2 jog, float rough, float drawn) { // drawn: how many times longer than the water alone makes it
  vec3 h = normalize(to) + eye;
  vec2 s = h.xz / h.y + jog;
  s.y /= drawn;
  return exp(-dot(s, s) / (rough * rough)) * smoothstep(0.0, 0.2, to.y);
}
vec3 wetShine(vec3 p) {
  vec3 eye = cameraPosition - p;
  float away = length(eye);
  eye /= away;
  if (eye.y <= 0.002) return vec3(0.0);
  vec2 at = vec2(p.x, p.z - wetRan);
  float pool = smoothstep(0.52, 0.74, wetNoise(at * vec2(0.9, 0.5)) * 0.7 + wetNoise(at * vec2(2.4, 1.5)) * 0.3);
  vec2 jog = (vec2(wetNoise(at * 9.0), wetNoise(at * 9.0 + 31.0)) - 0.5) * mix(0.05, 0.008, pool) / (1.0 + away * 0.06);
  float rough = mix(0.075, 0.03, pool);
  float grazing = 1.0 - eye.y;
  float face = 0.03 + 0.97 * grazing * grazing * grazing * grazing * grazing;
  vec3 sum = vec3(0.16, 0.21, 0.3) * 0.16 * mix(0.35, 1.0, pool); // the sky
  // The lamp the eye would see mirrored here, were the road glass, and the one to each side of it.
  float hit = p.z - eye.z / eye.y * streetAt.y;
  float k = floor((hit - streetAt.w) / streetAt.z + 0.5);
  for (int i = -1; i <= 1; i++) {
    vec3 to = vec3(streetAt.x - p.x, streetAt.y, streetAt.w + (k + float(i)) * streetAt.z - p.z);
    sum += streetColour * 1.5 * glint(to, eye, jog, rough, 1.0) * mix(0.55, 1.5, pool) * exp(-length(to) / 130.0);
  }
  if (p.z > lampCar.z + 1.5) {
    for (int i = -1; i <= 1; i += 2) {
      vec3 to = lampCar + vec3(0.56 * float(i) - ${TAIL_Z.toFixed(2)} * lampTurn.x, ${TAIL_Y.toFixed(2)}, ${TAIL_Z.toFixed(2)}) - p;
      // Seen from close above, the still water would mirror them below the picture's edge: rough asphalt draws them out up to the bumper.
      sum += vec3(8.0, 0.2, 0.08) * glint(to, eye, jog, rough * 1.5, 7.0) * mix(0.6, 1.3, pool);
    }
  }
  return sum * face;
}`;

const WORLD = /* glsl */ `
uniform vec3 lampBeam;
uniform vec3 lampTail;
${CAR_FRAME}
${BEAM}
vec3 lampLight(vec3 p, vec3 n) {
  vec3 q = inCar(p);
  vec3 nq = vec3(lampTurn.y * n.x + lampTurn.x * n.z, n.y, lampTurn.y * n.z - lampTurn.x * n.x);
  vec3 sum = vec3(0.0);
  float b = beamAt(q);
  if (b > 0.0) {
    // The road is lit at a grazing angle: snow scatters it all the same, so an upward face takes most of it.
    float face = max(dot(nq, normalize(vec3(0.0, ${HEAD_Y.toFixed(3)}, ${HEAD_Z.toFixed(2)}) - q)), 0.0);
    sum += lampBeam * b * max(face, 0.62 * max(nq.y, 0.0) + 0.06);
  }
  float t = tailAt(q);
  if (t > 0.0) sum += lampTail * t * max(dot(nq, normalize(vec3(0.0, ${TAIL_Y.toFixed(2)}, ${TAIL_Z.toFixed(2)}) - q)), 0.15);
  return sum;
}`;

// Most of the forest is out of the lamps' reach, and pays for no more than this.
const REACHED = 'if (distance(vLampAt.xz, lampCar.xz - vec2(0.0, 40.0)) < 75.0)';

// The street lamp's light on the car: all of it outside; inside, what comes in through the windscreen, the roof window and the
// door windows, so that it sweeps over the dash and the laps as each lamp goes by.
const THROUGH = /* glsl */ `
float within(float v, float lo, float hi) { return smoothstep(lo - 0.02, lo + 0.05, v) * (1.0 - smoothstep(hi - 0.05, hi + 0.02, v)); }
float throughGlass(vec3 q, vec3 d) {
  float open = 0.0;
  if (d.y > 0.01) { // the roof window
    vec3 a = q + d * max((1.33 - q.y) / d.y, 0.0);
    open = within(a.x, -0.42, 0.42) * within(a.z, 0.34, 0.72);
  }
  float lean = d.z - 1.3 * d.y; // the windscreen's own plane
  float t = (-0.42 + (q.y - 0.94) * 1.3 - q.z) / lean;
  if (lean < 0.0 && t > 0.0) {
    vec3 a = q + d * t;
    float half_ = 0.84 - (a.y - 0.94) * 0.95;
    open += within(a.y, 0.95, 1.33) * within(a.x, -half_, half_);
  }
  float s = d.x > 0.0 ? 1.0 : -1.0; // the door window on the lamp's side, which leans in toward the roof
  t = (0.83 - (q.y - 0.915) * 0.72 - q.x * s) / (d.x * s + d.y * 0.72 + 1e-4);
  if (t > 0.0) {
    vec3 a = q + d * t;
    open += within(a.y, 0.92, 1.28) * within(a.z, 0.06, 0.72);
  }
  return min(open, 1.0);
}
vec3 streetIn(vec3 p, vec3 n) {
  vec3 to = streetTo(p);
  float fall = streetFall(to);
  if (fall < 0.004) return vec3(0.0);
  vec3 l = normalize(to);
  vec3 q = inCar(p);
  float face = max(dot(n, l), 0.0);
  if (abs(q.x) > 0.86 || q.y > 1.352 || q.z < -0.6 || q.z > 1.6) return streetColour * fall * (0.06 + 0.5 * face + 0.9 * pow(max(dot(n, normalize(l + normalize(cameraPosition - p))), 0.0), 70.0));
  if (face <= 0.0) return vec3(0.0);
  return streetColour * fall * 0.75 * face * throughGlass(q, vec3(lampTurn.y * l.x + lampTurn.x * l.z, l.y, lampTurn.y * l.z - lampTurn.x * l.x));
}`;

const CABIN = /* glsl */ `
uniform vec3 lampAt[${LAMPS}];
uniform vec3 lampDir[${LAMPS}];
uniform vec3 lampColour[${LAMPS}];
uniform float lampRange[${LAMPS}];
uniform float lampCone[${LAMPS}];
${CAR_FRAME}
vec3 lampLight(vec3 p, vec3 n) {
  vec3 q = inCar(p);
  // Only inside the body: nothing of these shows on the paint outside.
  if (abs(q.x) > 0.86 || q.y > 1.352 || q.z < -0.6 || q.z > 1.6) return vec3(0.0);
  vec3 sum = vec3(0.0);
  for (int i = 0; i < ${LAMPS}; i++) {
    vec3 to = lampAt[i] - p;
    float far2 = dot(to, to);
    float fall = 1.0 - far2 / (lampRange[i] * lampRange[i]);
    // What a lamp does not reach, or a face turned from it, costs no more than this.
    if (fall <= 0.0) continue;
    vec3 l = to * inversesqrt(max(far2, 1e-8));
    float face = dot(n, l) * 0.8 + 0.2;
    if (face <= 0.0) continue;
    float cone = lampCone[i] < -0.99 ? 1.0 : smoothstep(lampCone[i], lampCone[i] + 0.2, dot(-l, lampDir[i]));
    sum += lampColour[i] * (fall * fall * cone * min(face, 1.0));
  }
  return sum;
}`;

// Snow lying on the car, on its upward faces outside: along the foot of the windscreen, on the tail behind the louvres and
// thinly on the roof, in patches.
const DUST = /* glsl */ `
uniform float lampSnow;
float lampHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float lampNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(lampHash(i), lampHash(i + vec2(1.0, 0.0)), f.x), mix(lampHash(i + vec2(0.0, 1.0)), lampHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float dustAt(vec3 q, float up) {
  // Nowhere else has any: most of the cabin's pixels are done here, before the noise is worked out.
  if (q.y < 0.78 || (q.y < 1.33 && q.z > -0.55 && q.z < 1.7)) return 0.0;
  float n = lampNoise(q.xz * 5.0) * 0.7 + lampNoise(q.xz * 19.0) * 0.3;
  // The tail behind the louvres, the foot of the windscreen, and a thinner fall on the roof.
  float tail = smoothstep(-0.015, 0.015, q.z - 1.9 - (n - 0.5) * 0.3);
  float cowl = (1.0 - smoothstep(-0.63, -0.57, q.z)) * smoothstep(-0.015, 0.015, q.z + 0.82 - (n - 0.5) * 0.24);
  float roof = smoothstep(1.335, 1.345, q.y) * smoothstep(0.55, 0.6, n);
  float where = max(tail, max(cowl, roof));
  if (where <= 0.0) return 0.0;
  return lampSnow * where * smoothstep(0.86, 0.93, up + (n - 0.5) * 0.06);
}`;

// The forest hands its two night values, the snow lying (x) and the lamps' light (y), from corner to pixel in one varying:
// every varying costs, the forest being drawn over itself many times.
export const FOREST_VARYING = '#ifndef PP_FOREST\n#define PP_FOREST\nvarying vec2 vForest;\n#endif\n';

// Whether a material takes light, and so the lamps: every kind but those drawn as they are painted.
export const takesLight = (m) => !(m.isMeshBasicMaterial || m.isShaderMaterial || m.isLineBasicMaterial || m.isPointsMaterial || m.isSpriteMaterial
  || m.isShadowMaterial || m.isMeshDepthMaterial || m.isMeshDistanceMaterial || m.isMeshNormalMaterial || m.isMeshMatcapMaterial);

// Give `material` the lamps of `kind` ('world' or 'cabin'; `dust` lays snow on it too). Returns the function that takes
// them away again; a material that is thrown away with its scene needs no such thing. `street`: the street lamps too ('lamps'),
// and for the road what its wet face mirrors ('wet').
export function lit(material, kind = 'world', dust = false, shade = 1, street = '') {
  const own = ['onBeforeCompile', 'customProgramCacheKey'].map((k) => [k, Object.hasOwn(material, k) ? material[k] : undefined]);
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey(); // the key of the shader as it was, taken before it is wrapped
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    if (kind === 'far') { // the forest: worked out at its corners, since it is drawn over itself many times
      shader.vertexShader = `${FOREST_VARYING}uniform float lampTrees;\n${WORLD}\n${street ? STREET : ''}\n${shader.vertexShader}`.replace('#include <project_vertex>', `#include <project_vertex>
  {
    vec4 at = vec4(transformed, 1.0);
    #ifdef USE_INSTANCING
      at = instanceMatrix * at;
    #endif
    vec3 p = (modelMatrix * at).xyz;
    vForest.y = 0.0;
    // Only what is ahead of the car and near the road, or close behind it: the rest of the forest is out of reach.
    vec3 off = p - lampCar;
    if (off.z < 8.0 && off.z > -45.0 && abs(off.x) < 13.0) {
      vec3 n = normal;
      #ifdef USE_INSTANCING
        n = mat3(instanceMatrix) * n;
      #endif
      // Fading out toward where it is no longer worked out, so that no tree changes all at once.
      vForest.y = dot(lampLight(p, normalize(n)), lampBeam) / max(dot(lampBeam, lampBeam), 1e-4) * lampTrees * smoothstep(-45.0, -32.0, off.z) * (1.0 - smoothstep(9.0, 13.0, abs(off.x)));
    }${street ? `
    if (abs(p.x - streetAt.x) < 24.0) {
      vec3 up = normal;
      #ifdef USE_INSTANCING
        up = mat3(instanceMatrix) * up;
      #endif
      vForest.y += streetLight(p, normalize(up)).r / max(lampBeam.r, 1e-4);
    }` : ''}
  }`);
      shader.fragmentShader = `uniform vec3 lampBeam;\n${FOREST_VARYING}${shader.fragmentShader}`.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
  reflectedLight.directDiffuse += diffuseColor.rgb * lampBeam * vForest.y;`);
      return;
    }
    shader.vertexShader = `varying vec3 vLampAt;\n${shader.vertexShader}`.replace('#include <project_vertex>', `#include <project_vertex>
  {
    vec4 lampWorld = vec4(transformed, 1.0);
    #ifdef USE_INSTANCING
      lampWorld = instanceMatrix * lampWorld;
    #endif
    vLampAt = (modelMatrix * lampWorld).xyz;
  }`);
    let frag = `varying vec3 vLampAt;\n${kind === 'world' ? WORLD : CABIN}\n${street ? STREET : ''}\n${street && kind === 'cabin' ? THROUGH : ''}\n${street === 'wet' ? WET : ''}\n${dust ? DUST : ''}\n${shader.fragmentShader}`;
    frag = frag.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
  ${kind === 'world' ? `{
    float red = tailAt(inCar(vLampAt)) * step(0.001, lampTail.r);
    reflectedLight.directDiffuse *= 1.0 - 0.3 * red;
    reflectedLight.indirectDiffuse *= 1.0 - 0.3 * red;
  }
  ${REACHED}` : ''}
  reflectedLight.directDiffuse += diffuseColor.rgb * lampLight(vLampAt, normalize((vec4(normal, 0.0) * viewMatrix).xyz));${street ? `
  reflectedLight.directDiffuse += diffuseColor.rgb * ${kind === 'world' ? 'streetLight' : 'streetIn'}(vLampAt, normalize((vec4(normal, 0.0) * viewMatrix).xyz));` : ''}${street === 'wet' ? `
  reflectedLight.directDiffuse += wetShine(vLampAt);` : ''}`);
    if (dust) {
      frag = frag.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  {
    float dusted = dustAt(inCar(vLampAt), inverseTransformDirection(normal, viewMatrix).y);
    if (dusted > 0.0) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.6, 0.66, 0.78) * (0.9 + 0.2 * lampNoise(inCar(vLampAt).xz * 90.0)), dusted);
    totalEmissiveRadiance *= 1.0 - dusted;
    lampMatt = dusted;
  }`);
      // Snow gives no shine: none of the paint's reflections or highlights through it.
      frag = `float lampMatt = 0.0;\n${frag}`.replace('#include <opaque_fragment>', 'outgoingLight = mix(outgoingLight, reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance, lampMatt);\n#include <opaque_fragment>');
    }
    // A shell that glows of itself by day (the cabin's lining) keeps only this much of it.
    if (shade !== 1) frag = frag.replace('#include <lights_fragment_begin>', `totalEmissiveRadiance *= ${shade.toFixed(3)};\n#include <lights_fragment_begin>`);
    shader.fragmentShader = frag;
  };
  material.customProgramCacheKey = () => `${key}|lamps-${kind}${dust ? '-dust' : ''}-${shade}${street}`;
  material.needsUpdate = true;
  return () => {
    for (const [k, v] of own) {
      if (v === undefined) delete material[k];
      else material[k] = v;
    }
    material.needsUpdate = true;
  };
}
