// Run:  node tests/drive.mjs      (no browser)
//
// The driving model of src/drive.js: speed, heading, place in the lane and the steering wheel come from
// one small model, so they must agree with each other and stay where a driver keeps a car. The browser
// test (tests/e2e.py, T7) checks the same things on the running page.
import assert from 'node:assert/strict';
import { buildDrive, WHEELBASE, RATIO } from '../src/drive.js';

const CRUISE = 80 / 3.6;
const LANE = -0.1;
const deg = (r) => (r * 180) / Math.PI;
let checks = 0;
const test = (name, fn) => { fn(); checks++; console.log(`ok   ${name}`); };

// Drive for `seconds` in steps of `dt` (a function gives each step's length), keeping every state.
function run(seconds, dt = 1 / 60) {
  const drive = buildDrive(CRUISE, LANE);
  const rows = [];
  let t = 0;
  while (t < seconds) {
    const h = typeof dt === 'function' ? dt() : dt;
    t += h;
    drive.update(t, h);
    rows.push({ t, h, ...drive.state });
  }
  return rows;
}
const range = (rows, key) => [Math.min(...rows.map((r) => r[key])), Math.max(...rows.map((r) => r[key]))];
const rms = (rows, key) => Math.sqrt(rows.reduce((s, r) => s + r[key] ** 2, 0) / rows.length);
// A fixed pseudo-random series of frame lengths, from 4 ms to 100 ms: a stuttering browser.
const stutter = () => { let a = 7; return () => { a = (a * 1103515245 + 12345) % 2147483648; return 0.004 + (a / 2147483648) * 0.096; }; };

const ten = run(600);

test('it keeps to its lane: never more than 0.35 m from the middle, never angled past 2 degrees', () => {
  const [lo, hi] = range(ten, 'x');
  assert.ok(lo > LANE - 0.35 && hi < LANE + 0.35, `x ${lo.toFixed(3)}..${hi.toFixed(3)}`);
  const [a, b] = range(ten, 'psi');
  assert.ok(Math.abs(deg(a)) < 2 && Math.abs(deg(b)) < 2, `heading ${deg(a).toFixed(2)}..${deg(b).toFixed(2)}`);
});

test('it wanders: at least 0.2 m across, and the wheel moves through at least 4 degrees', () => {
  const [lo, hi] = range(ten, 'x');
  assert.ok(hi - lo > 0.2, `x spread ${(hi - lo).toFixed(3)}`);
  const [a, b] = range(ten, 'sw');
  assert.ok(deg(b - a) > 4, `wheel spread ${deg(b - a).toFixed(2)}`);
});

test('the wheel is small moves: within 8 degrees, about 1 to 3 degrees rms', () => {
  const [a, b] = range(ten, 'sw');
  assert.ok(Math.abs(deg(a)) < 8 && Math.abs(deg(b)) < 8, `wheel ${deg(a).toFixed(2)}..${deg(b).toFixed(2)}`);
  const r = deg(rms(ten, 'sw'));
  assert.ok(r > 0.6 && r < 3, `rms ${r.toFixed(2)}`);
});

test('the speed stays within 4 km/h of 80, and it does change', () => {
  const [lo, hi] = range(ten, 'v');
  assert.ok(lo * 3.6 > 76 && hi * 3.6 < 84, `speed ${(lo * 3.6).toFixed(2)}..${(hi * 3.6).toFixed(2)}`);
  assert.ok((hi - lo) * 3.6 > 2, 'the speed is steady');
});

test('the accelerations are a car\'s, under 1 m/s2 along and across', () => {
  assert.ok(Math.max(...ten.map((r) => Math.abs(r.ax))) < 1, 'along');
  assert.ok(Math.max(...ten.map((r) => Math.abs(r.ay))) < 1, 'across');
});

test('the heading turns the way the wheel turns, at the rate a bicycle model gives', () => {
  for (const r of ten.slice(1)) {
    const want = (r.v / WHEELBASE) * (r.sw / RATIO);
    assert.ok(Math.abs(r.rate - want) < 1e-12, 'yaw rate');
  }
  // And the heading really is that rate added up: compare a frame to the one before it.
  for (let i = 1; i < ten.length; i++) {
    const d = ten[i].psi - ten[i - 1].psi;
    assert.ok(Math.abs(d - ten[i].rate * ten[i].h) < 1e-12, `heading step at ${ten[i].t.toFixed(2)} s`);
  }
});

test('the car drifts the way it points: sideways speed is v sin(heading)', () => {
  for (let i = 1; i < ten.length; i++) {
    const dx = ten[i].x - ten[i - 1].x;
    assert.ok(Math.abs(dx - ten[i].v * Math.sin(ten[i].psi) * ten[i].h) < 1e-9, `drift at ${ten[i].t.toFixed(2)} s`);
  }
});

test('the body leans out of a right turn and the nose lifts under power', () => {
  const corr = (a, b) => {
    const n = ten.length;
    const ma = ten.reduce((s, r) => s + r[a], 0) / n;
    const mb = ten.reduce((s, r) => s + r[b], 0) / n;
    let ab = 0; let aa = 0; let bb = 0;
    for (const r of ten) { ab += (r[a] - ma) * (r[b] - mb); aa += (r[a] - ma) ** 2; bb += (r[b] - mb) ** 2; }
    return ab / Math.sqrt(aa * bb);
  };
  assert.ok(corr('roll', 'ay') > 0.8, `roll against sideways acceleration ${corr('roll', 'ay').toFixed(2)}`);
  assert.ok(corr('pitch', 'ax') > 0.8, `pitch against acceleration ${corr('pitch', 'ax').toFixed(2)}`);
  assert.ok(deg(Math.max(...ten.map((r) => Math.abs(r.roll)))) < 1, 'roll under 1 degree');
  assert.ok(deg(Math.max(...ten.map((r) => Math.abs(r.pitch)))) < 1, 'pitch under 1 degree');
});

test('the same drive comes out the same: it is a function of time and the steps taken', () => {
  const a = run(60);
  const b = run(60);
  assert.deepEqual(a.map((r) => [r.x, r.psi, r.sw]), b.map((r) => [r.x, r.psi, r.sw]));
});

test('a stuttering frame rate keeps the same lane, wheel and speed', () => {
  for (const [name, dt] of [['30 fps', 1 / 30], ['144 fps', 1 / 144], ['stutter', stutter()], ['10 fps', 0.1]]) {
    const rows = run(300, dt);
    const [lo, hi] = range(rows, 'x');
    assert.ok(lo > LANE - 0.35 && hi < LANE + 0.35, `${name}: x ${lo.toFixed(3)}..${hi.toFixed(3)}`);
    const [a, b] = range(rows, 'sw');
    assert.ok(Math.abs(deg(a)) < 8 && Math.abs(deg(b)) < 8, `${name}: wheel ${deg(a).toFixed(2)}..${deg(b).toFixed(2)}`);
    const [vl, vh] = range(rows, 'v');
    assert.ok(vl * 3.6 > 76 && vh * 3.6 < 84, `${name}: speed`);
  }
});

test('it never leaves the road across half an hour', () => {
  const rows = run(1800, 1 / 20);
  const [lo, hi] = range(rows, 'x');
  assert.ok(lo > LANE - 0.4 && hi < LANE + 0.4, `x ${lo.toFixed(3)}..${hi.toFixed(3)}`);
});

console.log(`${checks} checks passed`);
