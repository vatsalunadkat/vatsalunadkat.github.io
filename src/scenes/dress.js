// Puts a scene's clothes on what stays when the scene changes (the car and its people, the forest), and takes them off
// again: what the glass and the paint reflect, the lamps, the snow and what falls. The world itself (src/world.js) is built
// and thrown away whole; the car and the forest are not rebuilt, so every trunk stands where it stood.
import * as THREE from 'three';
import { canvasTexture } from '../util.js';
import { lit, uniforms as lamps, place, HEAD_Y, HEAD_Z, TAIL_Y, TAIL_Z } from '../lamps.js';
import { buildFalling } from '../falling.js';

// ---- What glossy things reflect: a small sky-and-ground scene, and the same with a few bright strips for the paint.
function reflections(renderer, reflect) {
  const flat = (colour) => new THREE.MeshBasicMaterial({ color: colour, side: THREE.DoubleSide });
  const make = (s, blur) => {
    const pm = new THREE.PMREMGenerator(renderer);
    const target = pm.fromScene(s, blur);
    pm.dispose();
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
  const { dome, floor, strips } = reflect.gloss;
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
  const env = make(sky, 0.02);
  const paint = make(gloss, 0);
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

function snowy(material, colour, plant) {
  const own = ['onBeforeCompile', 'customProgramCacheKey'].map((k) => [k, Object.hasOwn(material, k) ? material[k] : undefined]);
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  const snowColour = { value: new THREE.Color(colour) };
  const [from, to] = plant ? ['0.5', '0.95'] : ['0.28', '0.78'];
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.uniforms.snowColour = snowColour;
    // (The snow goes by the corner's own normal, so it lies on a pad's upper side whichever side is seen.)
    shader.vertexShader = `varying float vSnow;\n${shader.vertexShader}`.replace('#include <project_vertex>', `${plant ? BURY : ''}
  {
    vec3 up3 = normal;
    #ifdef USE_INSTANCING
      up3 = mat3(instanceMatrix) * up3;
    #endif
    vec3 p = position;
    float lie = sin(p.x * 3.1 + p.y * 1.7) * sin(p.z * 2.7 - p.y * 2.3) * 0.7 + sin((p.x - p.z) * 5.3) * 0.3;
    vSnow = smoothstep(${from}, ${to}, normalize(up3).y + lie * 0.45);
  }
#include <project_vertex>`);
    shader.fragmentShader = `uniform vec3 snowColour;\nvarying float vSnow;\n${shader.fragmentShader}`.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  diffuseColor.rgb = mix(diffuseColor.rgb * 0.7, snowColour, vSnow);`);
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
  const tone = new THREE.Color(colour);
  const ROWS = [0, 0.18, 0.4, 0.68, 1.15];
  const at = [];
  const paint = [];
  for (const { a, b } of outline) {
    const [from, to] = [mitre(a), mitre(b)];
    const steps = Math.ceil(a.distanceTo(b) / 0.012) || 1;
    const column = (i) => {
      const u = i / steps;
      const edge = a.clone().lerp(b, u);
      const into = from.clone().lerp(to, u);
      const reach = width * (0.5 + 0.5 * noise(edge, 0.11) + 0.5 * noise(edge, 0.9));
      return ROWS.map((r, k) => {
        const v = edge.clone().addScaledVector(into, r * reach);
        const thick = k === ROWS.length - 1 ? 0 : (1 - r) ** 2 * (r <= 1 ? 1 : 0);
        return { v, alpha: thick * (0.3 + 0.7 * noise(v, 3.1)) };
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

export function buildDresser({ renderer, scene }) {
  let car = null;
  let interior = null; // both given by wear(), once they are built
  let worn = null; // the reflections in use
  // Everything drawn with three's lit materials under the car, once each. (The mirrors' glass and the lenses of the
  // lamps themselves are not: they take no light.)
  const cabinMaterials = () => {
    const found = new Set();
    car.root.traverse((o) => {
      for (const m of [o.material ?? []].flat()) if (m.isMeshStandardMaterial || m.isMeshLambertMaterial) found.add(m);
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
  function dress(def, world, forest) {
    const undo = [];
    const night = def.night;
    let planted = [];
    const plant = (f) => {
      planted = [];
      if (def.snow) planted.push(snowy(f.materials.tree, def.snow.colour, false), snowy(f.materials.plant, def.snow.colour, true));
      if (night) planted.push(lit(f.materials.tree, 'far'), lit(f.materials.plant, 'far'));
    };
    plant(forest);

    const local = []; // the cabin lamps in the body's own frame
    if (night) {
      for (const m of world.surfaces) undo.push(lit(m));
      const lining = car.lamps.lining;
      undo.push(lit(lining, 'cabin', !!def.snow, night.lining));
      for (const m of cabinMaterials()) if (m !== lining) undo.push(lit(m, 'cabin', !!def.snow));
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
      shine(car.lamps.head, '#ffe4ad', 2.2);
      shine(car.lamps.tail, '#ff1a0c', 1.5);
      shine(interior.lamps.needle, night.needle, 1.2);
      const dial = interior.lamps.dial;
      const was = dial.emissiveIntensity;
      dial.emissiveIntensity = night.dials;
      undo.push(() => { dial.emissiveIntensity = was; });

      const map = canvasTexture(64, 64, (g) => {
        const fade = g.createRadialGradient(32, 32, 0, 32, 32, 32);
        fade.addColorStop(0, 'rgba(255,255,255,1)');
        fade.addColorStop(0.25, 'rgba(255,255,255,0.35)');
        fade.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = fade;
        g.fillRect(0, 0, 64, 64);
      });
      if (def.snow) {
        for (const [name, width] of [['windscreen', 0.042], ['glassR', 0.028], ['roofGlass', 0.032]]) undo.push(frost(car.root.getObjectByName(name), width, def.snow.frost));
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

    const falling = def.falling ? buildFalling(scene, def.falling) : null;
    if (falling) {
      undo.push(() => {
        for (const m of falling.meshes) { m.removeFromParent(); m.geometry.dispose(); m.material.dispose(); }
      });
    }

    const at = new THREE.Vector3();
    return {
      falling,
      // Once a frame, after the car has moved and the matrices are up to date.
      frame(time, metres, heading) {
        falling?.update(time, metres);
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
      // For a new forest's materials, before they are first compiled.
      off() {
        for (const u of planted.reverse()) u();
        for (const u of undo.reverse()) u();
      },
    };
  }

  return { reflectIn, dress, wear: (builtCar, builtInterior) => { car = builtCar; interior = builtInterior; } };
}
