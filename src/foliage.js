import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng, FLAT, SMOOTH } from './util.js';

// What the pines and the undergrowth are made of: lumpy clumps and flat leaves, coloured face by face.

// A key for a point, so corners that meet get the same random values.
export const keyAt = (x, y, z) => `${Math.round(x * 1e3)},${Math.round(y * 1e3)},${Math.round(z * 1e3)}`;
export function hashOf(key) {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return h >>> 0;
}

// Colour a geometry by fn(point, colour, rand). Flat-shaded: one colour per triangle, from its
// centroid. Smooth-shaded: one colour per corner, with randoms seeded by the corner's position,
// so corners that meet share a colour and the mesh can be welded for smooth normals.
export function colourFaces(geo, fn, rand) {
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

// A lumpy clump: each point of a sphere moves in or out by its own amount, and the sphere is
// stretched to rx, ry, rz and put at x, y, z. The amount is keyed by the point, because each
// triangle carries its own copy of its corners, and corners that moved apart left cracks and
// loose shards. `paint(colour, up, rand, point)` colours a face; `up` runs from -1 at the
// clump's underside to 1 at its top.
export function blob(x, y, z, rx, ry, rz, rand, detail, paint) {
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
  return colourFaces(g, (v, c, r) => paint(c, THREE.MathUtils.clamp((v.y - y) / ry, -1, 1), r, v), rand);
}

// Parts joined into one geometry with its normals: flat facets, or in the smooth look corners welded so
// that their normals average across the faces. Every part must be coloured, and none carries normals of
// its own, since a part's own normals are those of the sphere it was cut from.
export function finish(parts) {
  let g = mergeGeometries(parts.map((p) => {
    p.deleteAttribute('uv');
    p.deleteAttribute('normal');
    return p;
  }));
  if (!FLAT) g = mergeVertices(g, 1e-3);
  g.computeVertexNormals();
  return g;
}
