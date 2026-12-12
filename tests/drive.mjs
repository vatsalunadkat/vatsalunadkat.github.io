// Run:  node tests/drive.mjs      (no browser)
//
// The driving model of src/drive.js: speed, heading, place in the lane and the steering wheel come from
// one small model, so they must agree with each other and stay where a driver keeps a car. The browser
// test (tests/e2e.py, T7) checks the same things on the running page.
import assert from 'node:assert/strict';
import { buildDrive } from '../src/drive.js';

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
// Pearson's r of two series, and the slope of the line through the origin that best fits them.
const correlation = (a, b) => {
  const n = a.length;
  const ma = a.reduce((s, x) => s + x, 0) / n;
  const mb = b.reduce((s, x) => s + x, 0) / n;
  let ab = 0; let aa = 0; let bb = 0;
  for (let i = 0; i < n; i++) { ab += (a[i] - ma) * (b[i] - mb); aa += (a[i] - ma) ** 2; bb += (b[i] - mb) ** 2; }
  return ab / Math.sqrt(aa * bb);
};
const through = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0) / a.reduce((s, x) => s + x * x, 0);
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

// The next two tests use no constant and no formula of src/drive.js: only what a driver could see, the wheel,
// the heading and the place in the lane, against the figures of a small car (a wheelbase near 2.5 m, a steering
// ratio near 20:1). A wrong sign, or a wrong size, in the model cannot pass them. The third is a law between the
// numbers it publishes: a car going round a bend is pulled sideways by its speed times the rate it turns.
test('the car turns the way the wheel turns: a right turn of the wheel turns it right, 0.40 to 0.50 degrees a second per degree at 80 km/h', () => {
  const wheel = [];
  const turn = [];
  for (let i = 1; i < ten.length; i++) {
    wheel.push(deg((ten[i].sw + ten[i - 1].sw) / 2));
    turn.push(deg(ten[i].psi - ten[i - 1].psi) / ten[i].h);
  }
  const k = through(wheel, turn);
  assert.ok(k > 0.4 && k < 0.5, `${k.toFixed(3)} degrees a second per degree of wheel`);
  assert.ok(correlation(wheel, turn) > 0.99, `r ${correlation(wheel, turn).toFixed(4)}`);
});

test('the car goes where it points: to the right when it points right, 20 to 24.5 m/s for each radian at 80 km/h', () => {
  const heading = [];
  const side = [];
  for (let i = 1; i < ten.length; i++) {
    heading.push((ten[i].psi + ten[i - 1].psi) / 2);
    side.push((ten[i].x - ten[i - 1].x) / ten[i].h);
  }
  const k = through(heading, side);
  assert.ok(k > 20 && k < 24.5, `${k.toFixed(2)} m/s per radian`);
  assert.ok(correlation(heading, side) > 0.99, `r ${correlation(heading, side).toFixed(4)}`);
});

test('the sideways acceleration is the speed times how fast the heading turns, and it is what leans the body', () => {
  for (let i = 1; i < ten.length; i++) {
    const turning = (ten[i].psi - ten[i - 1].psi) / ten[i].h;
    assert.ok(Math.abs(ten[i].ay - ten[i].v * turning) < 1e-6, `acceleration at ${ten[i].t.toFixed(2)} s`);
  }
});

test('the body leans out of a right turn and the nose lifts under power', () => {
  const corr = (a, b) => correlation(ten.map((r) => r[a]), ten.map((r) => r[b]));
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
