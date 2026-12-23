// Puts a scene's clothes on what stays when the scene changes (the car and its people, the forest), and takes them off
// again: what the glass and the paint reflect, the lamps, the snow and what falls. The world itself (src/world.js) is built
// and thrown away whole; the car and the forest are not rebuilt, so every trunk stands where it stood.
import * as THREE from 'three';
import { canvasTexture, rng, fault } from '../util.js';
import { lit, FOREST_VARYING, uniforms as lamps, place, HEAD_Y, HEAD_Z, TAIL_Y, TAIL_Z, takesLight } from '../lamps.js';
import { buildFalling } from '../falling.js';
import { rainOn } from './rain.js';

// ---- What glossy things reflect: a small sky-and-ground scene, and the same with a few bright strips for the paint.
function reflections(renderer, reflect) {
  const flat = (colour) => new THREE.MeshBasicMaterial({ color: colour, side: THREE.DoubleSide });
  const pm = new THREE.PMREMGenerator(renderer); // one for both: its shaders go with it
  const make = (s, blur) => {
    const target = pm.fromScene(s, blur);
    s.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
    return target;
  };
  const sky = new THREE.Scene();
  const g = new THREE.SphereGeometry(10, 32, 16);
  const pos = g.attributes.position;
  const col = [];
  const top = new THREE.Color(reflect.sky.top);
  const mid = new THREE.Color(reflect.sky.mid);
  const ground = new THREE.Color(reflect.sky.ground);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 10;
    if (y > 0) c.copy(mid).lerp(top, Math.min(1, y * 1.6));
    else c.copy(mid).lerp(ground, Math.min(1, -y * 5));
    col.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  sky.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));

  const gloss = new THREE.Scene();
  const { dome, floor, strips, panels = [] } = reflect.gloss;
  gloss.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), flat(new THREE.Color(...dome))));
  const under = new THREE.Mesh(new THREE.CircleGeometry(9.5, 32), flat(new THREE.Color(...floor)));
  under.rotation.x = -Math.PI / 2;
  under.position.y = -1.2;
  gloss.add(under);
  for (const [w, h, x, y, z, v] of [[10, 1.6, 0, 7, -2, 5], [14, 0.5, -8, 1.4, 0, 4], [14, 0.5, 8, 1.4, 0, 3], [3, 3, -4, 4, -7, 6], [8, 0.7, 0, 2.2, 8, 3]]) {
    const b = v * strips;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), flat(new THREE.Color(b, b, b)));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    gloss.add(m);
  }
  for (const [colour, w, h, x, y, z] of panels) { // broad soft colour in the paint: what stands round the road
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), flat(new THREE.Color(colour)));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    gloss.add(m);
  }
  const env = make(sky, 0.02);
  const paint = make(gloss, 0);
  pm.dispose();
  return { env: env.texture, gloss: paint.texture, dispose: () => { env.dispose(); paint.dispose(); } };
}

// ---- Snow on the forest: on what faces the sky, dark green beneath; the floor plants mostly buried under it. How much lies
// is worked out at each corner and only mixed in at each pixel: the forest is drawn over itself many times.
// A floor plant is pressed down under the snow's weight, some nearly gone and some poking well through.
const BURY = /* glsl */ `
  {
    float deep = fract(sin(dot(instanceMatrix[0].xz, vec2(91.7, 47.3))) * 4375.5);
    transformed.y = transformed.y * (0.3 + 0.55 * deep) - 0.035;
  }`;

function snowy(material, snow, plant) {
  const own = ['onBeforeCompile', 'customProgramCacheKey'].map((k) => [k, Object.hasOwn(material, k) ? material[k] : undefined]);
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  const worn = {
    snowColour: { value: new THREE.Color(snow.colour) }, snowShade: { value: snow.shade }, snowKeep: { value: snow.keep },
    snowDry: { value: new THREE.Color(snow.dry) },
  };
  const [from, to] = plant ? ['0.5', '0.95'] : ['0.28', '0.78'];
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, worn);
    // (The snow goes by the corner's own normal, so it lies on a pad's upper side whichever side is seen.)
    shader.vertexShader = `${FOREST_VARYING}${shader.vertexShader}`.replace('#include <project_vertex>', `${plant ? BURY : ''}
  {
    vec3 up3 = normal;
    #ifdef USE_INSTANCING
      up3 = mat3(instanceMatrix) * up3;
    #endif
    vec3 p = position;
    float lie = sin(p.x * 3.1 + p.y * 1.7) * sin(p.z * 2.7 - p.y * 2.3) * 0.7 + sin((p.x - p.z) * 5.3) * 0.3;
    vForest.x = smoothstep(${from}, ${to}, normalize(up3).y + lie * 0.45);${plant ? '\n    vForest.x = max(vForest.x, 0.85 * smoothstep(0.17, 0.3, p.y + lie * 0.05));' : ''}
  }
#include <project_vertex>`);
    // What is not under snow loses its summer green: needles go dark and grey, the plants dry to straw.
    const bare = plant
      ? 'snowDry * (0.25 + 1.6 * dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1)))'
      : 'mix(vec3(dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1))), diffuseColor.rgb, snowKeep) * snowShade';
    shader.fragmentShader = `uniform vec3 snowColour;\nuniform vec3 snowDry;\nuniform float snowShade;\nuniform float snowKeep;\n${FOREST_VARYING}${shader.fragmentShader}`.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  diffuseColor.rgb = mix(${bare}, snowColour, vForest.x);`);
  };
  material.customProgramCacheKey = () => `${key}|snow-${plant}`;
  material.needsUpdate = true;
  return () => {
    for (const [k, v] of own) {
      if (v === undefined) delete material[k];
      else material[k] = v;
    }
    material.needsUpdate = true;
  };
}

// ---- The glow round a lit lamp.
const glowMap = () => canvasTexture(64, 64, (g) => {
  const fade = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  fade.addColorStop(0, 'rgba(255,255,255,1)');
  fade.addColorStop(0.25, 'rgba(255,255,255,0.35)');
  fade.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = fade;
  g.fillRect(0, 0, 64, 64);
});

function halo(colour, size, x, y, z, map) {
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, color: colour, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  sprite.scale.setScalar(size);
  sprite.position.set(x, y, z);
  sprite.userData = { live: true, band: 'fx' };
  return sprite;
}

// ---- Frost creeping in from the edges of a pane.
// A band along the pane's outline, inside it, with each corner's own whiteness: nothing further than `width` or so from
// the edge, so the middle of the view stays clear. Frost has no pattern worth a texture: the corners carry it.
function frost(pane, width, colour) {
  const p = pane.geometry.attributes.position;
  const index = pane.geometry.index;
  const count = index ? index.count : p.count;
  const corner = (i) => new THREE.Vector3().fromBufferAttribute(p, index ? index.getX(i) : i);
  // The pane's outline: the sides only one triangle has, each with the way into the pane from it.
  const key = (v) => `${v.x.toFixed(4)},${v.y.toFixed(4)},${v.z.toFixed(4)}`;
  const sides = new Map();
  for (let i = 0; i < count; i += 3) {
    const t = [corner(i), corner(i + 1), corner(i + 2)];
    for (let k = 0; k < 3; k++) {
      const [a, b, c] = [t[k], t[(k + 1) % 3], t[(k + 2) % 3]];
      const name = [key(a), key(b)].sort().join(' ');
      const along = b.clone().sub(a).normalize();
      const into = c.clone().sub(a);
      into.addScaledVector(along, -into.dot(along)).normalize();
      sides.set(name, sides.has(name) ? null : { a, b, into });
    }
  }
  const outline = [...sides.values()].filter(Boolean);
  // At each corner of the outline, one way in for both its sides, so that their bands meet without overlapping.
  const corners = new Map();
  for (const { a, b, into } of outline) {
    for (const v of [a, b]) {
      if (!corners.has(key(v))) corners.set(key(v), []);
      corners.get(key(v)).push(into);
    }
  }
  const mitre = (v) => {
    const ways = corners.get(key(v));
    const mean = ways.reduce((sum, w) => sum.add(w), new THREE.Vector3()).normalize();
    return mean.divideScalar(Math.max(mean.dot(ways[0]), 0.4));
  };
  const noise = (v, f) => {
    const n = Math.sin(v.x * 127.1 * f + v.y * 311.7 * f + v.z * 74.7 * f) * 43758.5453;
    return n - Math.floor(n);
  };
  // Where it takes hold: in the pane's sharp corners and along its lower edges, not all round.
  const sharp = outline.flatMap(({ a, b }) => [a, b]).filter((v) => {
    const ways = corners.get(key(v));
    return ways.length > 1 && ways[0].angleTo(ways[1]) > 0.6;
  });
  const ys = outline.flatMap(({ a, b }) => [a.y, b.y]);
  const [low, high] = [Math.min(...ys), Math.max(...ys)];
  const holds = (v) => {
    const low_ = 1 - THREE.MathUtils.smoothstep((v.y - low) / Math.max(high - low, 1e-3), 0.06, 0.3);
    const near = sharp.reduce((most, c) => Math.max(most, 1 - THREE.MathUtils.smoothstep(c.distanceTo(v), 0.02, 0.17)), 0);
    return Math.max(0.75 * low_, near);
  };
  const tone = new THREE.Color(colour);
  const ROWS = [0, 0.18, 0.4, 0.68, 1.15];
  const at = [];
  const paint = [];
  for (const { a, b } of outline) {
    const [from, to] = [mitre(a), mitre(b)];
    const steps = Math.ceil(a.distanceTo(b) / 0.006) || 1;
    const column = (i) => {
      const u = i / steps;
      const edge = a.clone().lerp(b, u);
      const into = from.clone().lerp(to, u);
      const hold = holds(edge);
      // Crystals: here and there one reaches well past the rest.
      const reach = width * (0.45 + 0.55 * noise(edge, 0.11) + 1.3 * noise(edge, 0.9) ** 4) * (0.35 + 0.65 * hold);
      return ROWS.map((r, k) => {
        const v = edge.clone().addScaledVector(into, r * reach);
        const thick = k === ROWS.length - 1 ? 0 : (1 - r) ** 2 * (r <= 1 ? 1 : 0);
        return { v, alpha: thick * hold * (0.15 + 0.75 * noise(v, 3.1)) };
      });
    };
    let last = column(0);
    for (let i = 1; i <= steps; i++) {
      const next = column(i);
      for (let k = 0; k < ROWS.length - 1; k++) {
        for (const c of [last[k], next[k], next[k + 1], last[k], next[k + 1], last[k + 1]]) {
          at.push(c.v.x, c.v.y, c.v.z);
          paint.push(tone.r, tone.g, tone.b, c.alpha);
        }
      }
      last = next;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(paint, 4));
  const skin = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  skin.name = `frost-${pane.name}`;
  skin.renderOrder = pane.renderOrder + 0.5;
  pane.parent.add(skin);
  return () => {
    skin.removeFromParent();
    geometry.dispose();
    skin.material.dispose();
  };
}

// ---- Petals come to rest on the car: on the bonnet, in the gutter at the foot of the windscreen where the wiper lies, and
// a few on the tail. They are strewn over the upward faces of the body's own triangles there, so they lie on its shape.
// Only its outer skin is read, the paint and the black trim: the whole car is six times as many triangles, some of them in the cabin.
// [z from, z to, |x| to, how many] in the body's frame.
const STREWN = [[-1.95, -1.05, 0.68, 46], [-1.05, -0.56, 0.62, 40], [1.75, 2.4, 0.66, 18]];

const ON_BLADE = 6;

// The faces a petal may lie on, for each of STREWN.
export function restingFaces(car) {
  car.root.updateMatrixWorld(true);
  const toBody = car.body.matrixWorld.clone().invert();
  const faces = STREWN.map(() => []);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), m = new THREE.Matrix4();
  car.body.traverse((o) => {
    if (!o.isMesh || !car.skin.includes(o.material)) return;
    const p = o.geometry.attributes.position, index = o.geometry.index;
    m.multiplyMatrices(toBody, o.matrixWorld);
    for (let i = 0, count = index ? index.count : p.count; i < count; i += 3) {
      for (const [v, k] of [[a, 0], [b, 1], [c, 2]]) v.fromBufferAttribute(p, index ? index.getX(i + k) : i + k).applyMatrix4(m);
      const x = (a.x + b.x + c.x) / 3, y = (a.y + b.y + c.y) / 3, z = (a.z + b.z + c.z) / 3;
      if (y < 0.62 || y > 1.1) continue;
      const zone = STREWN.findIndex(([z0, z1, half]) => z > z0 && z < z1 && Math.abs(x) < half);
      if (zone < 0) continue;
      n.subVectors(b, a).cross(c.clone().sub(a));
      const area = n.length() / 2;
      if (area < 1e-6 || n.y / (area * 2) < 0.8) continue;
      faces[zone].push({ a: a.clone(), b: b.clone(), c: c.clone(), n: n.clone().normalize(), area });
    }
  });
  return faces;
}

function litter(car) {
  const faces = restingFaces(car);
  const b = new THREE.Vector3(), c = new THREE.Vector3();
  const rand = rng(511);
  const shape = new THREE.Shape();
  shape.moveTo(0, -1);
  shape.bezierCurveTo(0.9, -0.5, 0.85, 0.7, 0.3, 1);
  shape.lineTo(0, 0.72);
  shape.lineTo(-0.3, 1);
  shape.bezierCurveTo(-0.85, 0.7, -0.9, -0.5, 0, -1);
  const geometry = new THREE.ShapeGeometry(shape, 4);
  const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, emissive: '#3a222a' });
  const mesh = new THREE.InstancedMesh(geometry, material, STREWN.reduce((sum, s) => sum + s[3], car.blades.length * ON_BLADE));
  const dummy = new THREE.Object3D();
  const out = new THREE.Vector3(0, 0, 1);
  const tint = new THREE.Color();
  let at = 0;
  STREWN.forEach(([, , , many], zone) => {
    const total = faces[zone].reduce((sum, f) => sum + f.area, 0);
    for (let i = 0; i < many && total > 0; i++) {
      let r = rand() * total;
      const f = faces[zone].find((face) => (r -= face.area) <= 0) ?? faces[zone][0];
      let u = rand(), v = rand();
      if (u + v > 1) [u, v] = [1 - u, 1 - v];
      dummy.position.copy(f.a).addScaledVector(b.subVectors(f.b, f.a), u).addScaledVector(c.subVectors(f.c, f.a), v).addScaledVector(f.n, 0.006);
      dummy.quaternion.setFromUnitVectors(out, f.n);
      dummy.rotateZ(rand() * 6.2832);
      dummy.rotateX((rand() - 0.5) * 0.35);
      dummy.scale.setScalar(0.013 + rand() * 0.006);
      dummy.updateMatrix();
      mesh.setMatrixAt(at, dummy.matrix);
      mesh.setColorAt(at, tint.set(['#f9d3df', '#f0aac2', '#fff0f3'][Math.floor(rand() * 3)]));
      at++;
    }
  });
  // And a few caught along the wiper blades, which she does see from her seat.
  for (const [from, to] of car.blades) {
    for (let i = 0; i < ON_BLADE; i++) {
      dummy.position.lerpVectors(from, to, (i + 0.2 + rand() * 0.6) / ON_BLADE);
      dummy.position.y += 0.009;
      dummy.position.z += (rand() - 0.5) * 0.012;
      dummy.rotation.set(-Math.PI / 2 + 0.45 + rand() * 0.5, (rand() - 0.5) * 0.7, rand() * 6.2832);
      dummy.scale.setScalar(0.009 + rand() * 0.005);
      dummy.updateMatrix();
      mesh.setMatrixAt(at, dummy.matrix);
      mesh.setColorAt(at, tint.set(['#f9d3df', '#f0aac2', '#fff0f3'][Math.floor(rand() * 3)]));
      at++;
    }
  }
  mesh.count = at;
  mesh.name = 'litter';
  mesh.receiveShadow = true;
  mesh.userData = { live: true };
  car.body.add(mesh);
  return () => {
    mesh.removeFromParent();
    mesh.dispose();
    geometry.dispose();
    material.dispose();
  };
}

export function buildDresser({ renderer, scene }) {
  let car = null;
  let interior = null; // both given by wear(), once they are built
  let worn = null; // the reflections in use
  // Everything drawn with three's lit materials under the car, once each. (The mirrors' glass and the lenses of the
  // lamps themselves are not: they take no light.)
  const cabinMaterials = () => {
    const found = new Set();
    car.root.traverse((o) => {
      for (const m of [o.material ?? []].flat()) if (takesLight(m)) found.add(m);
    });
    return [...found];
  };

  // Every material that reflects the old surroundings takes the new ones.
  function reflectIn(def) {
    const old = worn;
    worn = reflections(renderer, def.reflect);
    if (old) {
      const swap = new Map([[old.env, worn.env], [old.gloss, worn.gloss]]);
      scene.traverse((o) => {
        for (const m of [o.material ?? []].flat()) if (swap.has(m.envMap)) m.envMap = swap.get(m.envMap);
      });
      old.dispose();
    }
    return worn;
  }

  // Dresses the car for `def`, with `world` built for it and `forest` standing. What it returns updates the scene each frame.
  // Puts scene `def` on what is built. Its off() takes all of it away again, once: called again it finds nothing to do.
  // A dressing that throws half way is taken off before the error goes on.
  function dress(def, world, forest) {
    const undo = [];
    const planted = []; // what the forest wears, apart: another forest may take its place
    const off = () => {
      while (planted.length) planted.pop()();
      while (undo.length) undo.pop()();
    };
    try {
      return { ...put(def, world, forest, undo, planted), off };
    } catch (error) {
      off();
      throw error;
    }
  }
  function put(def, world, forest, undo, planted) {
    const night = def.night;
    const street = def.street ? 'lamps' : '';
    const plant = (f) => {
      planted.length = 0; // the old forest's materials were thrown away with it
      f.thin(def.snow?.floor ?? 1);
      planted.push(() => f.thin(1));
      if (def.snow) planted.push(snowy(f.materials.tree, def.snow, false), snowy(f.materials.plant, def.snow, true));
      if (night) planted.push(...[f.materials.tree, f.materials.plant].map((m) => lit(m, 'far', false, 1, street)));
    };
    plant(forest);

    if (def.coat) { // how this light takes the car's red
      const m = car.parts.paint;
      const was = [m.color.clone(), m.envMapIntensity];
      m.color.set(def.coat.colour);
      m.envMapIntensity = def.coat.gloss;
      undo.push(() => { m.color.copy(was[0]); m.envMapIntensity = was[1]; });
    }

    const local = []; // the cabin lamps in the body's own frame
    if (night) {
      if (street) {
        const { x, high, gap, colour, strength } = def.street;
        lamps.streetAt.value.set(x, high, gap, 0);
        lamps.streetColour.value.set(colour).multiplyScalar(strength);
        undo.push(() => lamps.streetColour.value.setRGB(0, 0, 0));
      }
      world.surfaces.forEach((m, i) => undo.push(lit(m, 'world', false, 1, street && i === 0 ? 'wet' : street))); // (the first is the road)
      const lining = car.lamps.lining;
      undo.push(lit(lining, 'cabin', !!def.snow, night.lining, street));
      for (const m of cabinMaterials()) if (m !== lining) undo.push(lit(m, 'cabin', !!def.snow, 1, street));
      lamps.lampBeam.value.setRGB(...night.beam.slice(0, 3)).multiplyScalar(night.beam[3]);
      lamps.lampTail.value.setRGB(...night.tail.slice(0, 3)).multiplyScalar(night.tail[3]);
      night.cabin.forEach(([at, towards, range, colour, strength, angle], i) => {
        local.push({ at: new THREE.Vector3(...at), towards: new THREE.Vector3(...towards).normalize() });
        lamps.lampRange.value[i] = range;
        lamps.lampColour.value[i].set(...colour).multiplyScalar(strength);
        lamps.lampCone.value[i] = angle >= 180 ? -1 : Math.cos(THREE.MathUtils.degToRad(angle));
      });
      lamps.lampSnow.value = def.snow ? 1 : 0;

      // The lamps themselves, the dials and the needles.
      const shine = (m, colour, intensity = 1) => {
        const was = [m.emissive.clone(), m.emissiveIntensity];
        m.emissive.set(colour);
        m.emissiveIntensity = intensity;
        undo.push(() => { m.emissive.copy(was[0]); m.emissiveIntensity = was[1]; });
      };
      // The fine drawn edges take no light, so they are turned down by hand.
      const lines = new Set();
      car.root.traverse((o) => { if (o.isLine || o.isLineSegments) lines.add(o.material); });
      for (const m of lines) {
        const was = m.color.clone();
        m.color.multiplyScalar(0.22);
        undo.push(() => m.color.copy(was));
      }
      // The mirrors show a dark road behind: what they show is lifted a little.
      scene.traverse((o) => {
        const m = o.material;
        if (!o.isMesh || !m.isMeshBasicMaterial || !m.map?.isRenderTargetTexture) return;
        const was = m.color.clone();
        m.color.multiplyScalar(night.mirrors);
        undo.push(() => m.color.copy(was));
      });
      lamps.lampTrees.value = night.trees;
      shine(car.lamps.head, '#ffe4ad', 2.2);
      shine(car.lamps.tail, '#ff1a0c', 1.5);
      shine(interior.lamps.needle, night.needle, 1.2);
      const dial = interior.lamps.dial;
      const was = dial.emissiveIntensity;
      dial.emissiveIntensity = night.dials;
      undo.push(() => { dial.emissiveIntensity = was; });

      const map = glowMap();
      if (def.snow) {
        for (const [name, width] of [['windscreen', 0.03], ['glassR', 0.024], ['roofGlass', 0.022]]) undo.push(frost(car.root.getObjectByName(name), width, def.snow.frost));
      }
      const halos = [
        ...[-0.51, 0.51].map((x) => halo('#ffd99a', 0.62, x, HEAD_Y, HEAD_Z - 0.08, map)),
        ...[-0.65, -0.47, 0.47, 0.65].map((x) => halo('#c01408', 0.3, x, TAIL_Y, TAIL_Z + 0.06, map)),
      ];
      car.body.add(...halos);
      undo.push(() => {
        for (const h of halos) { h.removeFromParent(); h.material.dispose(); }
        map.dispose();
      });
    }

    // The lamps left on in the morning: lit glass and a little glow, and no light thrown.
    const dawn = def.dawn;
    if (dawn) {
      for (const [m, [colour, strength]] of [[car.lamps.head, dawn.head], [car.lamps.tail, dawn.tail]]) {
        const was = [m.emissive.clone(), m.emissiveIntensity];
        m.emissive.set(colour);
        m.emissiveIntensity = strength;
        undo.push(() => { m.emissive.copy(was[0]); m.emissiveIntensity = was[1]; });
      }
      const map = glowMap();
      const halos = [
        ...[-0.51, 0.51].map((x) => halo(dawn.head[0], 0.62 * dawn.halo, x, HEAD_Y, HEAD_Z - 0.08, map)),
        ...[-0.65, -0.47, 0.47, 0.65].map((x) => halo(dawn.tail[0], 0.3 * dawn.halo, x, TAIL_Y, TAIL_Z + 0.06, map)),
      ];
      car.body.add(...halos);
      undo.push(() => {
        for (const h of halos) { h.removeFromParent(); h.material.dispose(); }
        map.dispose();
      });
    }
    if (def.litter) undo.push(litter(car));

    const falling = def.falling ? buildFalling(scene, def.falling) : null;
    if (falling) {
      undo.push(() => {
        for (const m of falling.meshes) { m.removeFromParent(); m.geometry.dispose(); m.material.dispose(); }
      });
    }

    const glass = def.falling?.rain ? rainOn(car) : null;
    if (glass) undo.push(glass.off);

    fault('dress');
    const at = new THREE.Vector3();
    return {
      falling,
      // Once a frame, after the car has moved and the matrices are up to date.
      frame(time, metres, heading) {
        falling?.update(time, metres);
        glass?.update(time);
        if (!night && !falling) return;
        place(car.root.position.x, car.root.position.z, heading, car.body.rotation.x);
        local.forEach((l, i) => {
          lamps.lampAt.value[i].copy(l.at).applyMatrix4(car.body.matrixWorld);
          lamps.lampDir.value[i].copy(l.towards).transformDirection(car.body.matrixWorld);
        });
      },
      // Another forest has taken the old one's place (src/main.js): its materials are new, and take the same. The old
      // ones were thrown away with it.
      replanted: plant,
    };
  }

  return { reflectIn, dress, wear: (builtCar, builtInterior) => { car = builtCar; interior = builtInterior; } };
}
