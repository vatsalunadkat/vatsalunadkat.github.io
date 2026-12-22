// The car model as the page unpacks it (src/pack.js), against the hash of each part's positions and normals as they were before they were packed: not a corner
// may move. A new model from tools/model-car.py brings new hashes.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { PARTS } from '../src/car-model.js';
import { unpack } from '../src/pack.js';

const HASH = {
  chrome: '6da940156fc167f2',
  glassL: 'ed9e2e7f1172feab',
  glassR: '1d2f93074bb2d36e',
  lamp: '420ae540a5629f8a',
  paint: '029a834503da61a8',
  plate: 'd9ca7399c9b75ab5',
  rearWindow: '88e5e140c2816737',
  roofGlass: '3689a9a7eba0269c',
  seam: 'cd9f06c48732acdd',
  tail: '3d753f1ff89d690a',
  trim: 'b4650c373f89d0f4',
  windscreen: '231fb10b26e7dec3',
};

assert.deepEqual(Object.keys(PARTS).sort(), Object.keys(HASH).sort());
for (const [name, part] of Object.entries(PARTS)) {
  const { positions, normals } = unpack(part);
  assert.equal(positions.length, part[0] * 3, `${name}: corners`);
  assert.equal(normals.length, part[0] * 3, `${name}: normals`);
  assert.equal(createHash('sha256').update(positions).update(normals).digest('hex').slice(0, 16), HASH[name], name);
}
console.log(`ok   ${Object.keys(PARTS).length} parts unpack to the same corners`);
