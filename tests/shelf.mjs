// Run:  node tests/shelf.mjs      (no browser)
//
// Which book stands left of, in, or right of the middle one. slotOf() is the one place that decides. With three books every
// book is one of the three places; with more (the shelf has four), the others stay out of sight at +-2, so the shelf still reads as three.
import assert from 'node:assert/strict';
const { slotOf } = await import('../src/shelf.js');
let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };

// Three books, every middle: exactly the three places, the right neighbour on the right, the left one on the left (the rule the shelf started with).
for (let cur = 0; cur < 3; cur++) {
  const r = [0, 1, 2].map((i) => slotOf(i, cur, 3));
  ok([...r].sort().join() === '-1,0,1', `three books, middle ${cur}: ${r}`);
  ok(r.every((v, i) => v === ((i - cur + 1 + 6) % 3) - 1), `three books, middle ${cur} differs from the first rule: ${r}`);
}

// More books: one in the middle, one on each side, the rest out of sight; the neighbours are the next and the previous book, round the end.
for (const n of [4, 5, 6, 9]) {
  for (let cur = 0; cur < n; cur++) {
    const r = Array.from({ length: n }, (_, i) => slotOf(i, cur, n));
    ok(r.filter((v) => v === 0).length === 1 && r[cur] === 0, `${n} books, middle ${cur}: ${r}`);
    ok(r[(cur + 1) % n] === 1 && r[(cur + n - 1) % n] === -1, `${n} books, middle ${cur}: the neighbours are ${r}`);
    ok(r.filter((v) => Math.abs(v) === 1).length === 2 && r.every((v) => Math.abs(v) <= 2), `${n} books, middle ${cur}: ${r}`);
  }
}

// Fewer: two books have a middle and a side, one book has only a middle.
ok(slotOf(0, 0, 2) === 0 && Math.abs(slotOf(1, 0, 2)) === 1, 'two books');
ok(slotOf(0, 0, 1) === 0, 'one book');

console.log(`${checks} checks passed`);
