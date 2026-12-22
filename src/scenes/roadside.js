// What the scenes stand along the road: parts in one flat colour each, and rows of them that come round.
import * as THREE from 'three';
import { ROAD_X, ROAD_W, GRAVEL } from '../world.js';

export const EDGE = ROAD_W / 2 + GRAVEL; // m from the road's middle to where the grass begins
export const ALONG = 660; // m each way that a row covers

// `g` in one colour, carried by its corners, so that parts of many colours make one mesh.
export function painted(g, colour) {
  const plain = g.index ? g.toNonIndexed() : g;
  const c = new THREE.Color(colour);
  plain.deleteAttribute('uv');
  plain.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: plain.attributes.position.count }, () => [c.r, c.g, c.b]).flat(), 3));
  return plain;
}
export const box = (w, h, d, x, y, z, colour) => painted(new THREE.BoxGeometry(w, h, d).translate(x, y, z), colour);

// One shape standing at each of `spots` ([side, metres off the grass's edge, z, turn, height]), coming round every `period`
// metres, so that scrolling it by a modulo shows no jump. A row starts a round early, since scrolling carries it back.
export function row(geometry, material, period, spots) {
  const n = Math.ceil((2 * ALONG) / period) + 1;
  const mesh = new THREE.InstancedMesh(geometry, material, n * spots.length);
  const dummy = new THREE.Object3D();
  let i = 0;
  for (let k = -1; k < n - 1; k++) {
    for (const [side, out, z, turn = 0, y = 0] of spots) {
      dummy.position.set(side ? ROAD_X + side * (EDGE + out) : ROAD_X, y, -ALONG + k * period + z);
      dummy.rotation.y = turn;
      dummy.updateMatrix();
      mesh.setMatrixAt(i++, dummy.matrix);
    }
  }
  mesh.frustumCulled = false;
  return { mesh, period };
}

// Keeps what the forest plants out of what a scene stands along the road. `things`: { side (0 for both), out, z, period: as in
// row(); across, along: how far it reaches each way; bare: no tree stands beside it at all, though low plants do }.
// The answer takes a plant's side, metres off the grass's edge, metres along the road from where the drive began, and the
// radius to keep clear, and gives how far out it may stand, never nearer than `least`; null where it cannot.
export const keptOut = (things) => (side, d, s, r, least, low) => {
  const meets = (t, at) => {
    if (t.side && t.side !== side) return false;
    if (t.period) {
      const off = s - ALONG + t.z;
      if (Math.abs(off - Math.round(off / t.period) * t.period) >= t.along + r) return false;
    }
    return Math.abs(at - t.out) < t.across + r;
  };
  let at = d;
  for (const t of things) {
    if ((low && t.bare) || !meets(t, at)) continue;
    if (t.bare) return null;
    const inner = t.out - t.across - r - 0.01, outer = t.out + t.across + r + 0.01;
    at = at < t.out && inner >= least ? inner : outer;
  }
  return things.some((t) => !(low && t.bare) && meets(t, at)) ? null : at;
};
