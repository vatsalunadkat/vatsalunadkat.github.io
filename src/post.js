import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { QUALITY } from './quality.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

// The screen effects of the non-default looks. Low poly draws straight to the screen and
// has none; the others draw the scene into a buffer, filter it, then tone-map to the screen.

const VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// A pass that runs one fragment shader over the scene's colour (and depth, for outlines).
class FilterPass extends Pass {
  constructor(fragmentShader, uniforms) {
    super();
    this.material = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, texel: { value: new THREE.Vector2() }, ...uniforms },
      vertexShader: VERT,
      fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.material);
  }
  setSize(w, h) {
    this.material.uniforms.texel.value.set(1 / w, 1 / h);
  }
  render(renderer, writeBuffer, readBuffer) {
    this.material.uniforms.tDiffuse.value = readBuffer.texture;
    this.material.uniforms.tDepth.value = readBuffer.depthTexture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }
}

const FAINT = 0.2; // the strength of the outline on needles and floor plants, of 1
// Cartoon outlines from the depth buffer. The reciprocal of the view distance changes
// linearly across any flat surface on screen, so its second difference is zero inside a
// face and large at silhouettes and creases; lines fade out with distance into the haze.
const OUTLINE = /* glsl */ `
#include <packing>
uniform sampler2D tDiffuse;
uniform sampler2D tDepth;
uniform vec2 texel;
uniform float cameraNear;
uniform float cameraFar;
uniform float width;
uniform float faint;
varying vec2 vUv;
float inv(vec2 uv) {
  return -1.0 / perspectiveDepthToViewZ(texture2D(tDepth, uv).x, cameraNear, cameraFar);
}
void main() {
  vec4 col = texture2D(tDiffuse, vUv);
  vec2 dx = vec2(texel.x * width, 0.0);
  vec2 dy = vec2(0.0, texel.y * width);
  float c = inv(vUv);
  float l = inv(vUv - dx), r = inv(vUv + dx), d = inv(vUv - dy), u = inv(vUv + dy);
  float lap = abs(l + r - 2.0 * c) + abs(d + u - 2.0 * c);
  float edge = smoothstep(0.015, 0.05, lap / max(c, 1e-6));
  edge *= 1.0 - smoothstep(60.0, 260.0, 1.0 / max(c, 1e-6));
  // Needles and floor plants leave alpha 0 (pines.js), and their line is faint. A line belongs to the nearest surface
  // it runs along, so the car keeps its own in front of them.
  float mark = col.a, near = c;
  if (l > near) { near = l; mark = texture2D(tDiffuse, vUv - dx).a; }
  if (r > near) { near = r; mark = texture2D(tDiffuse, vUv + dx).a; }
  if (d > near) { near = d; mark = texture2D(tDiffuse, vUv - dy).a; }
  if (u > near) { near = u; mark = texture2D(tDiffuse, vUv + dy).a; }
  edge *= mix(faint, 1.0, mark);
  gl_FragColor = vec4(mix(col.rgb, vec3(0.02, 0.025, 0.03), edge * 0.92), 1.0);
}`;

// Oil paint: a Kuwahara filter (each pixel takes the mean of whichever of its four
// neighbouring squares varies least, which flattens detail into strokes but keeps edges),
// a little more colour, and the grain of the canvas.
const PAINT = /* glsl */ `
uniform sampler2D tDiffuse;
uniform vec2 texel;
varying vec2 vUv;
const int R = 6;
const float STEP = 2.0; // samples every other pixel, so the strokes are about 12 pixels across
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec4 here = texture2D(tDiffuse, vUv);
  // The words for her are left as they are printed (src/interior.js marks them).
  if (here.a < 0.5) { gl_FragColor = vec4(here.rgb, 1.0); return; }
  vec3 mean[4];
  vec3 sq[4];
  for (int k = 0; k < 4; k++) { mean[k] = vec3(0.0); sq[k] = vec3(0.0); }
  for (int j = -R; j <= R; j++) {
    for (int i = -R; i <= R; i++) {
      vec3 c = texture2D(tDiffuse, vUv + vec2(float(i), float(j)) * texel * STEP).rgb;
      if (i <= 0 && j <= 0) { mean[0] += c; sq[0] += c * c; }
      if (i >= 0 && j <= 0) { mean[1] += c; sq[1] += c * c; }
      if (i <= 0 && j >= 0) { mean[2] += c; sq[2] += c * c; }
      if (i >= 0 && j >= 0) { mean[3] += c; sq[3] += c * c; }
    }
  }
  float n = float((R + 1) * (R + 1));
  vec3 best = vec3(0.0);
  float bestVar = 1e9;
  for (int k = 0; k < 4; k++) {
    vec3 m = mean[k] / n;
    vec3 v = abs(sq[k] / n - m * m);
    float s = v.r + v.g + v.b;
    if (s < bestVar) { bestVar = s; best = m; }
  }
  float l = dot(best, vec3(0.2126, 0.7152, 0.0722));
  best = mix(vec3(l), best, 1.3);
  vec2 px = vUv / texel;
  float weave = 0.5 + 0.25 * (sin(px.x * 0.9) + sin(px.y * 0.9));
  float grain = hash(floor(px / 2.0));
  best *= 0.93 + 0.07 * weave + 0.06 * (grain - 0.5);
  gl_FragColor = vec4(best, 1.0);
}`;

// The occlusion is for the creases of the cabin and the contact under the car, so it is worked out only in a box round
// the car: a shade 12 cm wide is nothing on the forest, and drawing the forest a second time for it was the dearest
// thing in the frame. The forest is left out of the occlusion's own drawing of the scene, and with nothing outside the
// box shaded, no shade can show through a tree that stands in front. The two go together.
export function shadeOnlyTheCar(ao, scene, car) {
  const rest = new THREE.Box3().setFromObject(car).expandByScalar(0.4); // the margin covers his steering
  const home = car.position.x;
  const box = new THREE.Box3();
  const shift = new THREE.Vector3();
  const shade = ao.render.bind(ao);
  ao.setSceneClipBox(rest); // from the start: its shader is another one with a box, and is compiled before the first frame
  ao.render = (...args) => {
    ao.setSceneClipBox(box.copy(rest).translate(shift.set(car.position.x - home, 0, 0)));
    const trees = []; // asked for at every frame: a full mesh is made again (pines.js)
    scene.traverse((o) => { if (o.userData.band) trees.push(o); });
    const shown = trees.map((o) => o.visible);
    for (const o of trees) o.visible = false;
    shade(...args);
    trees.forEach((o, i) => { o.visible = shown[i]; });
  };
}

export function buildPost(renderer, scene, style, camera, car) {
  if (style === 'low' || (style === 'smooth' && !QUALITY.ao)) return null; // drawn straight to the screen
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  if (style === 'toon') target.depthTexture = new THREE.DepthTexture(1, 1);
  const composer = new EffectComposer(renderer, target);
  const scenePass = new RenderPass(scene, camera);
  composer.addPass(scenePass);
  let ao = null;
  let outline = null;
  let paint = null;
  if (style === 'smooth') {
    ao = new GTAOPass(scene, camera, 1, 1);
    // A small radius: inside the cabin a large one shades whole panels instead of their creases.
    ao.updateGtaoMaterial({ radius: 0.12, distanceExponent: 1.5, thickness: 0.5, scale: 1, samples: 16 });
    ao.blendIntensity = 0.5;
    shadeOnlyTheCar(ao, scene, car);
    composer.addPass(ao);
    // The occlusion writes one sheet over the whole picture, which has no edge inside it to smooth: smoothing that buffer
    // too cost 1 to 3 ms a frame for the same pixels. The scene's own buffer (the composer's second) keeps its smoothing.
    composer.renderTarget1.samples = 0;
  } else if (style === 'toon') {
    outline = new FilterPass(OUTLINE, { cameraNear: { value: 0.05 }, cameraFar: { value: 1200 }, width: { value: 3 }, faint: { value: FAINT } });
    composer.addPass(outline);
  } else if (style === 'paint') {
    paint = new FilterPass(PAINT, {});
    composer.addPass(paint);
  }
  const output = new OutputPass();
  // The pass writes its shader at its first draw, for the renderer's colours. It is drawn once on nothing here, so that the shader can be compiled before that.
  const { outputColorSpace, toneMapping, toneMappingExposure } = renderer;
  output.renderToScreen = true;
  output.render({ outputColorSpace, toneMapping, toneMappingExposure, setRenderTarget() {}, render() {} }, null, target);
  composer.addPass(output);
  let lone = false; // only the buffer the scene is drawn into is in use

  return {
    // For a machine too slow for it (src/fallback.js): the scene goes on through the same buffers, with no occlusion over it.
    occlusionOff() {
      if (!ao) return;
      composer.removePass(ao);
      ao.dispose();
      ao.gtaoMaterial.dispose(); // the two that dispose() leaves
      ao.blendMaterial.dispose();
      ao = null;
      // The composer swaps its two buffers after each pass that asks to: with the occlusion gone that would be once a frame,
      // and every other frame would draw the scene into the buffer that does not smooth.
      output.needsSwap = false;
      // Nothing writes the other buffer now: it is kept at one pixel, since the composer still holds it.
      lone = true;
      composer.renderTarget1.setSize(1, 1);
    },
    // What the effects draw with, to be compiled before the first frame (src/main.js): the full-screen steps into a buffer, the
    // last one onto the screen, and the material the car wears for the occlusion.
    steps: () => [...(ao ? [ao.gtaoMaterial, ao.pdMaterial, ao.copyMaterial, ao.blendMaterial] : []), ...[outline, paint].flatMap((f) => (f ? [f.material] : []))],
    last: () => output.material,
    normals: () => ao?.normalMaterial ?? null,
    samples: () => [composer.renderTarget2.samples, composer.renderTarget1.samples],
    buffers: () => [composer.renderTarget2, composer.renderTarget1].map((t) => [t.width, t.height]),
    render(camera) {
      scenePass.camera = camera;
      if (ao) ao.camera = camera;
      if (outline) {
        outline.material.uniforms.cameraNear.value = camera.near;
        outline.material.uniforms.cameraFar.value = camera.far;
      }
      composer.render();
    },
    // How strong the toon outline is on needles and floor plants (1 as on everything else): for a test to set, and to put back with no value.
    faint(v = FAINT) {
      if (outline) outline.material.uniforms.faint.value = v;
    },
    setSize(w, h, pixelRatio) {
      composer.setPixelRatio(pixelRatio);
      composer.setSize(w, h);
      if (lone) composer.renderTarget1.setSize(1, 1);
    },
  };
}
