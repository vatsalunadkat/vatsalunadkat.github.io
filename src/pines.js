import * as THREE from 'three';
import { rng, lam, seg, SMOOTH } from './util.js';
import { colourFaces, blob, hashOf, finish } from './foliage.js';
import { PLANTS, plant } from './undergrowth.js';
import { ROAD_X, ROAD_W, GRAVEL } from './world.js';

// Swedish (Scots) pines: tall straight trunks, gray-brown low and orange-brown high, bare
// in their lower half, with full crowns of lumpy dark-green clumps in layers.

const BARK_LOW = new THREE.Color('#6e5d50');
const BARK_HIGH = new THREE.Color('#bf6d3c');
const NEEDLES = [new THREE.Color('#2e5530'), new THREE.Color('#3a6534'), new THREE.Color('#284a2b'), new THREE.Color('#41703a')];
const NEW_GROWTH = new THREE.Color('#6f9a47');

// A clump of needles: darker underneath, lighter on top, with a few sprigs of new growth.
function needles(c, up, r) {
  c.copy(NEEDLES[Math.floor(r() * NEEDLES.length)]);
  c.multiplyScalar((0.8 + 0.2 * (up + 1) / 2) * (0.9 + r() * 0.2));
  if (up > 0.2 && r() < 0.35) c.lerp(NEW_GROWTH, 0.25 + 0.35 * r());
}

// A trunk of `rings` bands round `sides` columns. The bark is in plates: each plate has its own
// tone, and every other column is a furrow. The lean and kink come after the colouring, so the
// plates are found where the trunk was built.
function trunk(h, r0, r1, rand, rings) {
  const sides = seg(8, 2);
  const bands = seg(rings, 2.4);
  const g = colourFaces(new THREE.CylinderGeometry(r1, r0, h, sides, bands, true).translate(0, h / 2, 0), (v, c, r) => {
    const t = THREE.MathUtils.clamp((v.y / h - 0.12) / 0.55, 0, 1);
    const column = Math.floor((Math.atan2(v.z, v.x) / (2 * Math.PI) + 0.5) * sides);
    const band = Math.floor((v.y / h) * bands);
    const plate = rng(hashOf(`${column},${band}`))();
    c.copy(BARK_LOW).lerp(BARK_HIGH, t).multiplyScalar((column % 2 ? 0.8 : 1) * (0.84 + plate * 0.3) * (0.97 + r() * 0.06));
  }, rand);
  // A slight lean and kink, so trunks are not perfectly straight poles.
  const p = g.attributes.position;
  const kx = (rand() - 0.5) * 0.25;
  const kz = (rand() - 0.5) * 0.25;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) / h;
    p.setX(i, p.getX(i) + kx * y * y * 2);
    p.setZ(i, p.getZ(i) + kz * y * y * 2);
  }
  return g;
}

export function stub(x, y, z, len, rand) {
  const g = new THREE.CylinderGeometry(0, 0.05, len, seg(4, 2), 1, true); // a point at the tip, so the open end shows no hole
  g.translate(0, len / 2, 0);
  g.rotateZ(-1.1 - rand() * 0.4);
  g.rotateY(rand() * Math.PI * 2);
  g.translate(x, y, z);
  return colourFaces(g, (v, c) => c.copy(BARK_HIGH).multiplyScalar(0.8), rand);
}

// Each branch goes round the trunk by the golden angle from the one below, so every side gets its share.
const GOLDEN = 2.399963;

// A crown: whorls of branches from `base` (a share of the height) up to the leader, each whorl an
// outer clump on its branch and an inner one by the trunk. The branches reach far low down and
// little near the top. Clumps are `size` across; `detail` is how finely each is cut.
function crown(parts, rand, { h, base, whorls, spread, size, detail = 0, limbs = true, inner = true, leader = 0.3 }) {
  // The inner clumps are hidden in the crown from most sides, so only every other whorl has one.
  for (let w = 0, k = 0; w < whorls; w++) {
    const t = whorls === 1 ? 0 : w / (whorls - 1);
    const y0 = h * (base + t * (1 - base) * 0.93);
    for (const near of inner && w % 2 === 0 ? [false, true] : [false]) {
      const a = k++ * GOLDEN + (rand() - 0.5) * 0.5;
      const reach = spread * (1 - t * 0.5) * (near ? 0.2 + rand() * 0.2 : 0.55 + rand() * 0.45);
      const y = y0 + (rand() - 0.5) * 0.5 - (near ? 0 : reach * 0.06);
      const sz = size * (1 - t * 0.4) * (0.8 + rand() * 0.4) * (near ? 1.1 : 1);
      parts.push(blob(Math.cos(a) * reach, y, Math.sin(a) * reach, sz * 1.25, sz * 0.62, sz * 1.15, rand, detail, needles));
      if (limbs && !near) {
        // A short branch from the trunk out to the clump.
        const b = new THREE.CylinderGeometry(0.03, 0.06, reach, seg(4, 2), 1, true);
        b.translate(0, reach / 2, 0);
        b.rotateZ(-Math.PI / 2 + 0.25);
        b.rotateY(-a);
        b.translate(0, y - 0.3, 0);
        parts.push(colourFaces(b, (v, c) => c.copy(BARK_HIGH).multiplyScalar(0.85), rand));
      }
    }
  }
  parts.push(blob(0, h + leader, 0, 0.9 * size / 1.5, 0.7 * size / 1.5, 0.9 * size / 1.5, rand, detail, needles)); // the leader
}

// The kinds, as built close to the road. `rings` is how many bands of bark the trunk has; `stubs` the dead
// branch stubs on its bare part.
const NEAR = {
  tall: { h: 21, base: 0.54, whorls: 9, spread: 3.0, size: 1.55, trunk: [0.24, 0.07], rings: 8, stubs: 8 },
  mid: { h: 14, base: 0.46, whorls: 7, spread: 2.2, size: 1.35, trunk: [0.17, 0.05], rings: 6, stubs: 6 },
  young: { h: 4.2, base: 0.22, whorls: 5, spread: 0.95, size: 0.95, trunk: [0.09, 0.03], rings: 4, stubs: 0, leader: -0.2 },
};
// The kinds far from the road, where a few big clumps will do.
const FAR = {
  tall: { h: 21, base: 0.56, whorls: 4, spread: 1.7, size: 2.4, inner: false },
  mid: { h: 14, base: 0.47, whorls: 4, spread: 1.4, size: 2.0, inner: false },
  young: { h: 4.2, base: 0.24, whorls: 3, spread: 0.7, size: 1.1, inner: false, leader: -0.2 },
};

// One pine geometry. `kind`: 'tall' (old pine), 'mid', 'young'.
// `far` builds a cheap version (fewer sides and clumps) for trees deep in the forest.
export function pine(kind, seed, far = false) {
  const rand = rng(seed);
  const parts = [];
  if (far) {
    const k = FAR[kind];
    const g = new THREE.CylinderGeometry(k.h * 0.004, k.h * 0.012, k.h, seg(5, 2.4), seg(1, 4));
    g.translate(0, k.h / 2, 0);
    parts.push(colourFaces(g, (v, c) => c.copy(BARK_LOW).lerp(BARK_HIGH, THREE.MathUtils.clamp(v.y / k.h, 0, 1)), rand));
    crown(parts, rand, { ...k, detail: SMOOTH ? -1 : 0, limbs: false });
  } else {
    const k = NEAR[kind];
    parts.push(trunk(k.h, k.trunk[0], k.trunk[1], rand, k.rings));
    // Dead branch stubs on the bare trunk.
    for (let i = 0; i < k.stubs; i++) parts.push(stub(0, k.h * (0.25 + rand() * (k.base - 0.25)), 0, 0.5 + rand() * 0.7, rand));
    crown(parts, rand, { ...k, detail: SMOOTH ? -1 : 0, limbs: kind !== 'young' });
  }
  return finish(parts);
}

// ---- The endless forest: chunks that jump ahead once they fall behind --------

const CHUNK = 60;
const BEHIND = 660;
const AHEAD = 660;
const COUNT = (BEHIND + AHEAD) / CHUNK; // 22 chunks
const NEAR_BAND = 30; // metres from the gravel: these trees have the full shape and cast shadows (one falls about 15 m)
const FAR_EDGE = 300;
// The undergrowth grows within REACH metres of the gravel, in patches: CLUMPS a side to a chunk, each of
// one kind with a stray of another. A plant shrinks to nothing between PLANT_FADE[0] and PLANT_FADE[1] metres
// from the eye (a few pixels across by then), so none appears or vanishes; a chunk whose nearest plant is
// past the end of the fade is not drawn at all, which PLANT_RANGE (the distance of its centre) lets happen.
const REACH = 22;
const CLUMPS = 26;
const PLANT_ROOM = 160; // instances of one kind in a chunk, at most
export const PLANT_FADE = [110, 180];
export const PLANT_RANGE = 220;

export function buildForest(scene) {
  const mat = lam('#ffffff', { vertexColors: true });
  const kinds = ['tall', 'mid', 'young'];
  // Two shapes of each kind, so neighbours do not look cloned.
  const geos = { near: kinds.map((k, i) => [pine(k, 101 + i), pine(k, 211 + i)]), far: kinds.map((k, i) => [pine(k, 301 + i, true), pine(k, 401 + i, true)]) };
  const edge = ROAD_W / 2 + GRAVEL; // from the road's centre to the moss
  // The undergrowth takes a third material: its leaves are seen from both sides, and each plant shrinks to its own
  // base with its distance from the eye (the instance's origin, in view space, so in each mirror too).
  const plantMat = lam('#ffffff', { vertexColors: true, side: THREE.DoubleSide }).clone();
  plantMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      transformed *= 1.0 - smoothstep(${PLANT_FADE[0].toFixed(1)}, ${PLANT_FADE[1].toFixed(1)}, length((modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz));`);
  };
  const plantGeos = PLANTS.map((k, i) => plant(k, 501 + i));
  // How far each shape reaches from its own origin along the ground.
  const reach = plantGeos.map((g) => {
    const p = g.attributes.position;
    let r = 0;
    for (let i = 0; i < p.count; i++) r = Math.max(r, Math.hypot(p.getX(i), p.getZ(i)));
    return r;
  });
  const shade = new THREE.Color(); // the brightness of one plant

  const chunks = [];
  for (let i = 0; i < COUNT; i++) {
    const group = new THREE.Group();
    group.position.z = BEHIND - i * CHUNK;
    const meshes = [];
    // Both sides of the road share one InstancedMesh per band, kind and shape.
    for (const band of ['near', 'far']) {
      geos[band].forEach((pair, ki) =>
        pair.forEach((geo) => {
          const m = new THREE.InstancedMesh(geo, mat, band === 'near' ? 180 : 320);
          m.castShadow = band === 'near';
          m.receiveShadow = band === 'near';
          m.userData = { band, kind: kinds[ki] };
          m.count = 0;
          group.add(m);
          meshes.push(m);
        })
      );
    }
    // One InstancedMesh a kind of plant. They take no part in the shadows they could cast: they are low.
    const plants = plantGeos.map((geo, ki) => {
      const m = new THREE.InstancedMesh(geo, plantMat, PLANT_ROOM);
      m.receiveShadow = true;
      m.userData = { band: 'floor', kind: PLANTS[ki] };
      m.count = 0;
      group.add(m);
      return m;
    });
    const chunk = { group, meshes, plants, index: i };
    place(chunk);
    scene.add(group);
    chunks.push(chunk);
  }

  // Plant one chunk's trees from its index: same index, same trees.
  function place(chunk) {
    const rand = rng(1000 + chunk.index * 7919);
    const dummy = new THREE.Object3D();
    for (const m of chunk.meshes) m.count = 0;
    for (const side of [-1, 1]) {
      // A jittered grid that thins out with distance from the road.
      let d = 4 + rand() * 2;
      while (d < FAR_EDGE) {
        const spacing = d < 40 ? 5.5 : d < 100 ? 7.5 : 10.5;
        for (let z = rand() * spacing; z < CHUNK; z += spacing * (0.75 + rand() * 0.5)) {
          if (rand() < 0.12) continue; // small clearings
          const x = ROAD_X + side * (edge + d + (rand() - 0.5) * spacing * 0.8);
          const band = d < NEAR_BAND ? 'near' : 'far';
          const r = rand();
          const kind = r < 0.55 ? 'tall' : r < 0.85 ? 'mid' : 'young';
          const variant = rand() < 0.5 ? 0 : 1;
          const m = chunk.meshes.find(
            (mm, idx) => mm.userData.band === band && mm.userData.kind === kind && idx % 2 === variant
          );
          if (!m || m.count >= m.instanceMatrix.count) continue;
          const s = 0.75 + rand() * 0.5;
          dummy.position.set(x, 0, -z);
          dummy.rotation.set(0, rand() * Math.PI * 2, 0);
          dummy.scale.set(s * (0.9 + rand() * 0.2), s, s * (0.9 + rand() * 0.2));
          dummy.updateMatrix();
          m.setMatrixAt(m.count++, dummy.matrix);
        }
        d += spacing * (0.8 + rand() * 0.4);
      }
    }
    for (const m of chunk.meshes) {
      m.instanceMatrix.needsUpdate = true;
      m.computeBoundingSphere();
    }
    undergrow(chunk);
  }

  // Plant one chunk's undergrowth. It has a random stream of its own, so that the trees stand where they
  // stood before there was any undergrowth.
  function undergrow(chunk) {
    const rand = rng(9000 + chunk.index * 6151);
    const dummy = new THREE.Object3D();
    for (const m of chunk.plants) m.count = 0;
    const put = (ki, side, d, z) => {
      const m = chunk.plants[ki];
      if (m.count >= PLANT_ROOM) return;
      const s = 0.75 + rand() * 0.6;
      const sx = s * (0.85 + rand() * 0.3), sz = s * (0.85 + rand() * 0.3);
      // It stands clear of the gravel: turned any way, no part of it comes within 10 cm of the moss's edge.
      const clear = Math.max(d, reach[ki] * Math.max(sx, sz) + 0.1);
      dummy.position.set(ROAD_X + side * (edge + clear), -0.01, -z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(sx, s * (0.85 + rand() * 0.3), sz);
      dummy.updateMatrix();
      m.setMatrixAt(m.count, dummy.matrix);
      m.setColorAt(m.count, shade.setScalar(0.82 + rand() * 0.36));
      m.count++;
    };
    const spread = () => (rand() + rand() + rand() - 1.5) * 2; // about -2 to 2, most near 0
    for (const side of [-1, 1]) {
      for (let k = 0; k < CLUMPS; k++) {
        const cz = rand() * CHUNK;
        const cd = 0.5 + (REACH - 0.5) * rand() ** 1.5; // more of it near the road, where the light is
        const r = rand();
        const kind = r < 0.45 ? 0 : r < 0.8 ? 1 : 2;
        const n = kind === 2 ? 2 + Math.floor(rand() * 2) : 3 + Math.floor(rand() * 3);
        for (let j = 0; j <= n; j++) {
          const ki = j === n ? (kind + 1 + Math.floor(rand() * 2)) % 3 : kind; // the last is a stray
          const d = THREE.MathUtils.clamp(cd + spread() * 1.4, 0.5, REACH);
          const z = (((cz + spread() * 1.8) % CHUNK) + CHUNK) % CHUNK;
          put(ki, side, d, z);
        }
      }
    }
    for (const m of chunk.plants) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.computeBoundingSphere();
    }
  }

  // The last jumps: where the chunk left from and where it landed, as the nearest
  // distance of each from the car. Both must be past full fog.
  const jumps = [];
  // Only the chunks within PLANT_RANGE of the car show their undergrowth.
  const grade = (ch) => {
    const on = Math.abs(ch.group.position.z - CHUNK / 2) < PLANT_RANGE;
    for (const m of ch.plants) m.visible = on;
  };
  chunks.forEach(grade);
  function scroll(metres) {
    for (const ch of chunks) {
      ch.group.position.z += metres;
      // Once the chunk's front edge is more than BEHIND metres back, it jumps to the far end.
      while (ch.group.position.z - CHUNK > BEHIND) {
        const left = ch.group.position.z - CHUNK;
        ch.group.position.z -= COUNT * CHUNK;
        ch.index += COUNT;
        place(ch);
        jumps.push({ left: Math.round(left), landed: Math.round(-ch.group.position.z) });
        if (jumps.length > 10) jumps.shift();
      }
      grade(ch);
    }
  }

  function bounds() {
    const zs = chunks.map((c) => c.group.position.z);
    return { jumps: jumps.slice(), min: Math.min(...zs) - CHUNK, max: Math.max(...zs), count: chunks.length, trees: chunks.reduce((n, c) => n + c.meshes.reduce((k, m) => k + m.count, 0), 0), plants: chunks.reduce((n, c) => n + c.plants.reduce((k, m) => k + m.count, 0), 0) };
  }

  return { scroll, bounds };
}
