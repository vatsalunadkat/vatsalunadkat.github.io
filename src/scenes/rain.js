// Rain on the car: drops on its glass, and the wipers sweeping the windscreen clear of them.
import * as THREE from 'three';
import { WIPERS } from '../car.js';
import { uniforms as lamps, STREET } from '../lamps.js';

const ROUND = 1.5; // s: one sweep up and back
const CALM_ROUND = 5; // with reduced motion asked for

// The wipers' turn (radians up from rest) at a point `at` (0 to 1) of their round.
export const turnAt = (at) => WIPERS.sweep * (0.5 - 0.5 * Math.cos(at * Math.PI * 2));

const VERT = 'varying vec3 vPane;\nvarying vec3 vWorld;\nvoid main() {\n  vPane = position;\n  vWorld = (modelMatrix * vec4(position, 1.0)).xyz;\n  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);\n}';

const FRAG = /* glsl */ `
varying vec3 vPane;
varying vec3 vWorld;
uniform float time;
uniform float round_;
uniform int kind; // 0 the windscreen, 1 a door window, 2 the roof or the rear window
${STREET}
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

// How long ago (0 to 1 of a round) a wiper last passed here; 1 where none reaches.
float since(vec2 at) {
  float least = 1.0;
  for (int i = 0; i < 2; i++) {
    vec2 d = at - vec2(i == 0 ? ${WIPERS.at[0].toFixed(2)} : ${WIPERS.at[1].toFixed(2)}, ${((0.965 - 0.935) * WIPERS.slope).toFixed(4)});
    float r = length(d);
    float turn = (atan(d.y, -d.x) - ${WIPERS.rest.toFixed(3)}) / ${WIPERS.sweep.toFixed(3)};
    if (r < ${(WIPERS.long * 0.28).toFixed(3)} || r > ${(WIPERS.long * 1.08).toFixed(3)} || turn < 0.0 || turn > 1.0) continue;
    float up = acos(1.0 - 2.0 * turn) / 6.2832;
    float now = fract(time / round_);
    least = min(least, min(fract(now - up), fract(now + up)));
  }
  return least;
}

// One size of drop, a grid of \`cell\` metres with at most one in each: xy the way its face leans, z how much of it is here.
vec3 drops(vec2 at, float cell, float many, float clear, float salt) {
  vec2 g = at / cell, i = floor(g);
  float own = hash(i + salt), late = hash(i + salt + 17.0);
  if (own > many || clear < min(0.12 + late * 1.25, 0.99)) return vec3(0.0);
  vec2 d = fract(g) - 0.5 - (vec2(hash(i + salt + 5.0), hash(i + salt + 9.0)) - 0.5) * 0.5;
  float r = 0.1 + 0.14 * hash(i + salt + 3.0);
  float k = length(d) / r;
  return k < 1.0 ? vec3(d / r, 1.0 - smoothstep(0.75, 1.0, k)) : vec3(0.0);
}
void main() {
  vec2 at;
  float clear = 1.0;
  if (kind == 0) {
    at = vec2(vPane.x, (vPane.y - 0.935) * ${WIPERS.slope.toFixed(2)});
    clear = since(at);
  } else if (kind == 1) { // blown back along the door as they run down
    at = vec2(vPane.z, vPane.y * 1.2);
    float lane = floor(at.y / 0.022);
    at.x -= time * (0.05 + 0.16 * hash(vec2(lane, 3.0)));
  } else at = vPane.xz;
  vec3 a = drops(at, 0.021, kind == 0 ? 0.3 : 0.42, clear, 0.0);
  vec3 b = drops(at + 0.37, 0.0095, 0.36, clear, 40.0);
  vec3 it = a.z > 0.0 ? a : b;
  if (it.z <= 0.01) discard;
  // A drop is a small lens: the dark ground above, the light of the sky and the lamps at its lower edge.
  vec3 to = streetTo(vWorld);
  float low = smoothstep(-0.2, 0.95, kind == 2 ? it.x : -it.y);
  vec3 c = vec3(0.05, 0.065, 0.09) + low * (vec3(0.1, 0.13, 0.18) + streetColour * streetFall(to) * 0.5);
  gl_FragColor = vec4(c, it.z * (0.22 + 0.4 * low));
  #include <colorspace_fragment>
}`;

export function rainOn(car) {
  const calm = !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const round = calm ? CALM_ROUND : ROUND;
  const time = { value: 0 };
  const made = [];
  for (const [name, kind] of [['windscreen', 0], ['glassL', 1], ['glassR', 1], ['roofGlass', 2], ['rearWindow', 2]]) {
    const pane = car.root.getObjectByName(name);
    const material = new THREE.ShaderMaterial({
      uniforms: { time, round_: { value: round }, kind: { value: kind }, streetAt: lamps.streetAt, streetColour: lamps.streetColour },
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
      side: name === 'rearWindow' ? THREE.FrontSide : THREE.DoubleSide,
    });
    const skin = new THREE.Mesh(pane.geometry, material);
    skin.name = `drops-${name}`;
    skin.renderOrder = pane.renderOrder + 0.5;
    skin.userData.band = 'fx';
    pane.parent.add(skin);
    made.push(skin);
  }
  // The driver's window, down in every other scene, is up in the rain.
  car.sideGlass[-1].visible = true;
  return {
    update(t) {
      time.value = t % (round * 400);
      car.wipe(turnAt((t / round) % 1));
    },
    off() {
      for (const m of made) { m.removeFromParent(); m.material.dispose(); }
      car.sideGlass[-1].visible = false;
      car.wipe(0);
    },
  };
}
