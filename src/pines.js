import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng, lam, seg, FLAT, SMOOTH } from './util.js';
import { ROAD_X, ROAD_W, GRAVEL } from './world.js';

// Swedish (Scots) pines: tall straight trunks, gray-brown low and orange-brown high,
// bare most of the way up, with lumpy dark-green crowns.

const BARK_LOW = new THREE.Color('#6e5d50');
const BARK_HIGH = new THREE.Color('#bf6d3c');
const NEEDLES = [new THREE.Color('#2e5530'), new THREE.Color('#3a6534'), new THREE.Color('#284a2b')];

// A key for a point, so corners that meet get the same random values.
const keyAt = (x, y, z) => `${Math.round(x * 1e3)},${Math.round(y * 1e3)},${Math.round(z * 1e3)}`;
function hashOf(key) {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return h >>> 0;
}

// Colour a geometry by fn(point, colour, rand). Flat-shaded: one colour per triangle, from its
// centroid. Smooth-shaded: one colour per corner, with randoms seeded by the corner's position,
// so corners that meet share a colour and the mesh can be welded for smooth normals.
function colourFaces(geo, fn, rand) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  const p = g.attributes.position;
  const cols = new Float32Array(p.count * 3);
  const v = new THREE.Vector3();
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i += 3) {
    if (FLAT) {
      v.set(0, 0, 0);
      for (let j = 0; j < 3; j++) v.x += p.getX(i + j) / 3, v.y += p.getY(i + j) / 3, v.z += p.getZ(i + j) / 3;
      fn(v, c, rand);
      for (let j = 0; j < 3; j++) cols.set([c.r, c.g, c.b], (i + j) * 3);
    } else {
      for (let j = 0; j < 3; j++) {
        v.fromBufferAttribute(p, i + j);
        fn(v, c, rng(hashOf(keyAt(v.x, v.y, v.z))));
        cols.set([c.r, c.g, c.b], (i + j) * 3);
      }
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return g;
}

function trunk(h, r0, r1, rand) {
  const g = new THREE.CylinderGeometry(r1, r0, h, seg(7, 16 / 7), seg(5, 2.4));
  g.translate(0, h / 2, 0);
  // A slight lean and kink, so trunks are not perfectly straight poles.
  const p = g.attributes.position;
  const kx = (rand() - 0.5) * 0.25;
  const kz = (rand() - 0.5) * 0.25;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) / h;
    p.setX(i, p.getX(i) + kx * y * y * 2);
    p.setZ(i, p.getZ(i) + kz * y * y * 2);
  }
  return colourFaces(g, (v, c, r) => {
    const t = THREE.MathUtils.clamp((v.y / h - 0.12) / 0.55, 0, 1);
    c.copy(BARK_LOW).lerp(BARK_HIGH, t).multiplyScalar(0.92 + r() * 0.16);
  }, rand);
}

function stub(x, y, z, len, rand) {
  const g = new THREE.CylinderGeometry(0.025, 0.05, len, seg(4, 2), 1);
  g.translate(0, len / 2, 0);
  g.rotateZ(-1.1 - rand() * 0.4);
  g.rotateY(rand() * Math.PI * 2);
  g.translate(x, y, z);
  return colourFaces(g, (v, c) => c.copy(BARK_HIGH).multiplyScalar(0.8), rand);
}

// A lumpy clump of needles: each point of the sphere moves in or out by its own amount.
// The amount is keyed by the point, because each triangle carries its own copy of its
// corners, and corners that moved apart left cracks and loose shards.
function blob(x, y, z, rx, ry, rz, rand, detail = 0) {
  const g = new THREE.IcosahedronGeometry(1, SMOOTH ? detail + 3 : detail);
  const p = g.attributes.position;
  const ks = new Map();
  const ph = [rand() * 6.3, rand() * 6.3, rand() * 6.3];
  for (let i = 0; i < p.count; i++) {
    const px = p.getX(i), py = p.getY(i), pz = p.getZ(i);
    const key = keyAt(px, py, pz);
    if (!ks.has(key)) {
      // Smooth: broad lumps plus a fine tuft, since many points each jittering alone look spiky.
      const lump = (Math.sin(3.1 * px + ph[0]) + Math.sin(2.7 * py + ph[1]) + Math.sin(3.7 * pz + ph[2])) / 3;
      ks.set(key, SMOOTH ? 1 + lump * 0.22 + (rand() - 0.5) * 0.08 : 0.85 + rand() * 0.3);
    }
    const k = ks.get(key);
    p.setXYZ(i, px * k, py * k, pz * k);
  }
  g.scale(rx, ry, rz);
  g.translate(x, y, z);
  return colourFaces(g, (v, c, r) => {
    const base = NEEDLES[Math.floor(r() * NEEDLES.length)];
    // Underside a bit darker than the sunlit top.
    const shade = v.y < y ? 0.78 : 1.0;
    c.copy(base).multiplyScalar(shade * (0.9 + r() * 0.2));
  }, rand);
}

// One pine geometry. `kind`: 'tall' (old pine), 'mid', 'young'.
// `far` builds a cheap version (fewer sides and clumps) for trees deep in the forest.
function pine(kind, seed, far = false) {
  const rand = rng(seed);
  const parts = [];
  if (far) {
    const h = kind === 'tall' ? 21 : kind === 'mid' ? 14 : 4.2;
    const base = kind === 'young' ? 0.25 : kind === 'tall' ? 0.66 : 0.52;
    const g = new THREE.CylinderGeometry(h * 0.004, h * 0.012, h, seg(5, 2.4), seg(1, 4));
    g.translate(0, h / 2, 0);
    parts.push(colourFaces(g, (v, c) => c.copy(BARK_LOW).lerp(BARK_HIGH, THREE.MathUtils.clamp(v.y / h, 0, 1)), rand));
    const n = kind === 'young' ? 2 : 3;
    const sz = kind === 'tall' ? 2.1 : kind === 'mid' ? 1.7 : 1.0;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const a = rand() * Math.PI * 2;
      const y = h * (base + (t + 0.3) * (1 - base) * 0.8);
      parts.push(blob(Math.cos(a) * sz * 0.5, y, Math.sin(a) * sz * 0.5, sz * 1.3 * (1 - t * 0.3), sz * 0.7, sz * 1.2 * (1 - t * 0.3), rand, SMOOTH ? -1 : 0));
    }
  } else if (kind === 'young') {
    const h = 4.2;
    parts.push(trunk(h, 0.09, 0.03, rand));
    // Young Scots pines: low, bushy and irregular, a loose rounded crown of clumps.
    const n = 7;
    for (let j = 0; j < n; j++) {
      const t = j / (n - 1);
      const y = 1.1 + t * 2.7 + (rand() - 0.5) * 0.4;
      const a = rand() * Math.PI * 2;
      const r = (0.25 + rand() * 0.55) * (1 - t * 0.55);
      const sz = (0.75 + rand() * 0.35) * (1 - t * 0.4);
      parts.push(blob(Math.cos(a) * r, y, Math.sin(a) * r, sz * 1.2, sz * 0.7, sz * 1.1, rand, 1));
    }
  } else {
    const tall = kind === 'tall';
    const h = tall ? 21 : 14;
    const crownBase = tall ? 0.66 : 0.52;
    parts.push(trunk(h, tall ? 0.24 : 0.17, tall ? 0.07 : 0.05, rand));
    // Dead branch stubs on the bare trunk.
    for (let i = 0; i < (tall ? 7 : 5); i++) {
      parts.push(stub(0, h * (0.25 + rand() * (crownBase - 0.25)), 0, 0.5 + rand() * 0.7, rand));
    }
    // The crown: several flattened clumps around and above the top of the trunk.
    const n = tall ? 7 : 5;
    const spread = tall ? 2.6 : 1.9;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const y = h * (crownBase + t * (1 - crownBase)) + (rand() - 0.5) * 0.6;
      const a = rand() * Math.PI * 2;
      const r = spread * (0.35 + rand() * 0.65) * (1 - t * 0.45);
      const sz = (tall ? 1.7 : 1.3) * (0.8 + rand() * 0.45) * (1 - t * 0.35);
      parts.push(blob(Math.cos(a) * r, y, Math.sin(a) * r, sz * 1.25, sz * 0.62, sz * 1.15, rand));
      // Short branches from the trunk to each clump.
      const b = new THREE.CylinderGeometry(0.03, 0.06, r, seg(4, 2), 1);
      b.translate(0, r / 2, 0);
      b.rotateZ(-Math.PI / 2 + 0.25);
      b.rotateY(-a);
      b.translate(0, y - 0.3, 0);
      parts.push(colourFaces(b, (v, c) => c.copy(BARK_HIGH).multiplyScalar(0.85), rand));
    }
    parts.push(blob(0, h + 0.3, 0, 0.9, 0.7, 0.9, rand));
  }
  let g = mergeGeometries(parts.map((p) => {
    if (p.attributes.uv) p.deleteAttribute('uv');
    if (!FLAT) p.deleteAttribute('normal');
    return p;
  }));
  // Smooth shading needs the corners welded, so their normals average across faces.
  if (!FLAT) g = mergeVertices(g, 1e-3);
  g.computeVertexNormals();
  return g;
}

// ---- The endless forest: chunks that jump ahead once they fall behind --------

const CHUNK = 60;
const BEHIND = 660;
const AHEAD = 660;
const COUNT = (BEHIND + AHEAD) / CHUNK; // 22 chunks
const NEAR_BAND = 40; // metres from the gravel: these trees cast shadows
const FAR_EDGE = 300;

export function buildForest(scene) {
  const mat = lam('#ffffff', { vertexColors: true });
  const kinds = ['tall', 'mid', 'young'];
  // Two shapes of each kind, so neighbours do not look cloned.
  const geos = { near: kinds.map((k, i) => [pine(k, 101 + i), pine(k, 211 + i)]), far: kinds.map((k, i) => [pine(k, 301 + i, true), pine(k, 401 + i, true)]) };
  const edge = ROAD_W / 2 + GRAVEL; // from the road's centre to the moss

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
    const chunk = { group, meshes, index: i };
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
  }

  // The last jumps: where the chunk left from and where it landed, as the nearest
  // distance of each from the car. Both must be past full fog.
  const jumps = [];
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
    }
  }

  function bounds() {
    const zs = chunks.map((c) => c.group.position.z);
    return { jumps: jumps.slice(), min: Math.min(...zs) - CHUNK, max: Math.max(...zs), count: chunks.length, trees: chunks.reduce((n, c) => n + c.meshes.reduce((k, m) => k + m.count, 0), 0) };
  }

  return { scroll, bounds };
}
