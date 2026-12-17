// Run:  node tests/grip.mjs      (no browser)
//
// Is a point of a hand "over the picture" on the top cover? The picture covers the whole cover but for a 6 mm margin all round, so the test
// is the picture's own rectangle in the book's space, not a smaller box round the middle: a thumb lying on the outer 9 mm of the picture, or on
// the title plaque near the far end, counts. (T18 reads the passenger's hands with this.)
import assert from 'node:assert/strict';
const { overArt, artSize } = await import('../src/grip.js');
let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };

const TOP = [0.15, 0.024, 0.27]; // the top book of the pile: width, thickness, depth (people.js BOOKS)
const top = TOP[1] / 2;

// The picture's size is one definition, shared with the plane people.js draws (coverArt): 6 mm in from the cover's edge all round, and
// overArt measures exactly that rectangle: a point 0.5 mm inside any edge is over it, 0.5 mm outside is not.
const [aw, ad] = artSize(TOP[0], TOP[2]);
ok(Math.abs(aw - 0.138) < 1e-9 && Math.abs(ad - 0.258) < 1e-9, `the picture is ${aw} x ${ad} on a 0.15 x 0.27 cover`);
for (const [x, z] of [[aw / 2, 0], [-aw / 2, 0], [0, ad / 2], [0, -ad / 2]]) {
  const [ux, uz] = [Math.sign(x) * 0.0005, Math.sign(z) * 0.0005];
  ok(overArt([x - ux, top + 0.005, z - uz], TOP), `0.5 mm inside the edge at (${x}, ${z})`);
  ok(!overArt([x + ux, top + 0.005, z + uz], TOP), `0.5 mm outside the edge at (${x}, ${z})`);
}

// Above the picture: the middle, the outer 9 mm that a 6 cm box misses, the far end where the plaque is, the near end.
ok(overArt([0, top + 0.01, 0], TOP), 'the middle of the cover');
ok(overArt([0.065, top + 0.005, 0], TOP), 'a thumb 6.5 cm out from the middle, on the outer part of the picture');
ok(overArt([-0.068, top + 0.005, 0], TOP), 'the same on the left edge');
ok(overArt([0, top + 0.005, -0.12], TOP), 'on the title plaque near the far end');
ok(overArt([0, top + 0.005, 0.12], TOP), 'at the near end of the picture');

// Not over it: beside the pile, in the cover's own 6 mm margin, below the cover's top, far above it is still over (a hand hovering counts).
ok(!overArt([0.072, top + 0.005, 0], TOP), 'in the margin at the side');
ok(!overArt([0.09, top + 0.005, 0], TOP), 'beside the pile');
ok(!overArt([0, top + 0.005, -0.134 - 0.03], TOP), 'beyond the far end');
ok(!overArt([0, top + 0.005, 0.134 + 0.01], TOP), 'beyond the near end');
ok(!overArt([0, top - 0.004, 0], TOP), 'inside the book, 4 mm under the cover');
ok(overArt([0, top + 0.08, 0], TOP), 'a hand hovering above the picture still hides it');

console.log(`grip: ${checks} checks passed`);
