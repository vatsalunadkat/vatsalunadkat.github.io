// Run:  node tests/tiles.mjs      (no browser)
//
// A shape on a repeating canvas tile is drawn again a tile over wherever it reaches past an edge. The
// copies must come out the same, or the tile has a seam. wrapped() makes sure of it: every copy starts
// from the same place in the random stream, so a shape that draws random numbers is the same shape in
// each copy, and the numbers drawn after it do not depend on how many copies there were.
import assert from 'node:assert/strict';

globalThis.location = { search: '' }; // util.js reads the page's address when it loads
const { rng } = await import('../src/util.js');
const { wrapped } = await import('../src/tile.js');
globalThis.document = { createElement: () => ({ getContext: () => ({}) }) }; // src/world.js is only read here, not built
const { drawMoss } = await import('../src/world.js');

const W = 100;
const H = 200;
let checks = 0;
const test = (name, fn) => { fn(); checks++; console.log(`ok   ${name}`); };

test('rng: a place noted with state() can be gone back to', () => {
  const rand = rng(5);
  rand();
  const at = rand.state();
  const first = [rand(), rand(), rand()];
  rand.seek(at);
  assert.deepEqual([rand(), rand(), rand()], first);
});

test('rng: noting and going back leave the sequence itself as it was', () => {
  const plain = rng(9);
  const noted = rng(9);
  const want = [plain(), plain(), plain(), plain()];
  const got = [noted()];
  noted.seek(noted.state());
  got.push(noted(), noted(), noted());
  assert.deepEqual(got, want);
});

test('a shape on all nine copies draws the same numbers in each', () => {
  const rand = rng(3);
  const drawn = [];
  wrapped(rand, W, H, W / 2, H / 2, W + H, (x, y) => drawn.push({ x, y, numbers: [rand(), rand(), rand()] }));
  assert.equal(drawn.length, 9);
  for (const copy of drawn) assert.deepEqual(copy.numbers, drawn[0].numbers);
  assert.equal(new Set(drawn.map((c) => `${c.x},${c.y}`)).size, 9, 'the copies are at nine different places');
});

test('a tile that repeats only along its length is copied up or down only, the same', () => {
  const rand = rng(4);
  const drawn = [];
  wrapped(rand, W, H, W / 2, 5, 12, (x, y) => drawn.push({ y, numbers: [rand(), rand()] }), false);
  assert.deepEqual(drawn.map((c) => c.y).sort((a, b) => a - b), [5, 205]);
  assert.deepEqual(drawn[1].numbers, drawn[0].numbers);
});

test('the numbers after a shape do not depend on how many copies it had', () => {
  const many = rng(7);
  wrapped(many, W, H, W / 2, H / 2, W + H, () => { many(); many(); }); // nine copies
  const one = rng(7);
  wrapped(one, W, H, W / 2, H / 2, 3, () => { one(); one(); }); // one copy
  const next = [many(), many()];
  assert.deepEqual([one(), one()], next);
});

test('a shape that is nowhere on the tile draws nothing and uses no numbers', () => {
  const rand = rng(11);
  const want = rng(11)();
  let calls = 0;
  wrapped(rand, W, H, 4 * W, 4 * H, 5, () => { calls++; rand(); });
  assert.equal(calls, 0);
  assert.equal(rand(), want);
});

test('a copy is placed a tile over, only where the shape reaches the edge', () => {
  const rand = rng(1);
  const at = [];
  wrapped(rand, W, H, 5, 5, 10, (x, y) => at.push([x, y]));
  assert.deepEqual(at.sort((a, b) => a[0] - b[0] || a[1] - b[1]), [[5, 5], [5, 205], [105, 5], [105, 205]]);
});

// A canvas context that draws nothing and writes down each line stroke: how wide it is, and where it goes from its start.
function recorder() {
  const strokes = [];
  let path = [];
  const state = {};
  const ctx = new Proxy(state, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'beginPath') return () => { path = []; };
      if (k === 'moveTo' || k === 'lineTo') return (x, y) => path.push([x, y]);
      if (k === 'quadraticCurveTo') return (cx, cy, x, y) => path.push([x, y]);
      if (k === 'stroke') return () => { if (path.length > 1) strokes.push({ w: t.lineWidth, dx: path.at(-1)[0] - path[0][0], dy: path.at(-1)[1] - path[0][1] }); };
      return () => ctx; // any other call draws nothing and can be chained
    },
    set(t, k, v) { t[k] = v; return true; },
  });
  return { ctx, strokes };
}

test('the moss tile: every copy of a stroke across an edge is as wide as the first, twig shoots too', () => {
  let copies = 0;
  for (const seed of [1, 2, 3]) {
    const { ctx, strokes } = recorder();
    drawMoss(rng(seed))(ctx, 1024, 1024);
    // The copies of one stroke leave its start the same way: group the strokes by where they go.
    const groups = new Map();
    for (const s of strokes) {
      const key = `${s.dx.toFixed(9)},${s.dy.toFixed(9)}`;
      groups.set(key, [...(groups.get(key) ?? []), s.w]);
    }
    for (const [key, widths] of groups) {
      if (widths.length > 1) copies++;
      assert.ok(widths.every((w) => w === widths[0]), `seed ${seed}: copies of the stroke ${key} are ${widths.map((w) => w.toFixed(2)).join(' and ')} wide`);
    }
  }
  assert.ok(copies > 20, `only ${copies} strokes had copies, so this proves little`);
});

console.log(`${checks} checks passed`);
