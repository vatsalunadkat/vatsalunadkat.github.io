// How the car is driven: its speed, heading, place in the lane and the steering wheel, from one small model.
//
// The world scrolls past a car that never leaves the origin, so driving is only what we show: the speed the
// road scrolls at, the car's heading and sideways place, and the wheel. They all come from one bicycle model,
// so they agree with each other: the wheel turns, the heading follows it, the car drifts across its lane,
// and the driver turns the wheel back. Nothing here is scripted by position, only by time.
//
// Angles are radians (+ is to the right, clockwise from above), speeds m/s, distances metres.

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
// A sum of sines, [amplitude, period in s, phase]: with periods that do not divide each other it never repeats.
const sines = (t, parts) => parts.reduce((sum, [a, period, phase]) => sum + a * Math.sin((TAU * t) / period + phase), 0);
const slope = (t, parts) => parts.reduce((sum, [a, period, phase]) => sum + ((a * TAU) / period) * Math.cos((TAU * t) / period + phase), 0);

export const WHEELBASE = 2.45; // m
export const RATIO = 20; // wheel angle per road-wheel angle: an unassisted rack of 1980s, three and a half turns lock to lock

// Where he aims, as metres from the middle of his lane: a slow wander.
const WANDER = [[0.2, 9.1, 0.4], [0.14, 13.7, 2.2], [0.08, 5.3, 4.1]];
// The speed about the cruise (m/s): a throttle is never held perfectly.
const THROTTLE = [[1.6 / 3.6, 17.3, 0.7], [1.1 / 3.6, 7.9, 2.1], [0.4 / 3.6, 3.3, 4.0]];
// His hands' own small moves on the wheel (rad).
const HANDS = [[2.2 * DEG, 2.9, 0.3], [1.6 * DEG, 1.9, 1.9], [1.2 * DEG, 1.3, 3.3], [0.6 * DEG, 0.9, 5.0]];
// Those moves come in bursts: between 0.3 and 1 of their size.
const busy = (t) => 0.3 + 0.7 * (0.5 + 0.5 * Math.sin((TAU * t) / 14.3 + 1.1)) * (0.5 + 0.5 * Math.sin((TAU * t) / 9.7 + 2.6));

const PREVIEW = 5; // s he takes to bring the car back onto his line
const MAX_HEADING = 1.5 * DEG; // the most he angles the car to do it
const REACT = 1.2; // s the heading takes to follow what he asks of it
const ROLL = 0.7 * DEG; // body roll per m/s2 sideways: leaning out of the turn
const PITCH = 0.5 * DEG; // body pitch per m/s2 along: nose up under power
const SUSPENSION = 0.25; // s the body takes to settle

// `cruise` is the speed in m/s, `lane` the car's place when the road is straight and he is steady (m, + is right).
export function buildDrive(cruise, lane = -0.1) {
  const s = {
    x: lane + sines(0, WANDER), // sideways place, metres from the origin
    psi: 0, // heading against the road
    rate: 0, // yaw rate
    sw: 0, // the steering wheel's angle
    v: cruise,
    ax: 0, // along and sideways acceleration, m/s2
    ay: 0,
    roll: 0, // body lean: + lifts the right side
    pitch: 0, // + lifts the nose
  };

  function step(t, h) {
    const v = cruise + sines(t, THROTTLE);
    const ax = slope(t, THROTTLE);
    // He looks ahead and asks for the heading that brings the car back onto his line in a few seconds.
    const off = s.x - (lane + sines(t, WANDER));
    const want = clamp(-off / (PREVIEW * v), -MAX_HEADING, MAX_HEADING);
    const asked = (want - s.psi) / REACT;
    const sw = (asked * WHEELBASE * RATIO) / v + busy(t) * sines(t, HANDS);
    // The car's answer: its heading turns at v / wheelbase times the road wheels' angle.
    const rate = (v / WHEELBASE) * (sw / RATIO);
    s.psi += rate * h;
    s.x += v * Math.sin(s.psi) * h;
    const k = 1 - Math.exp(-h / SUSPENSION);
    s.roll += (ROLL * v * rate - s.roll) * k;
    s.pitch += (PITCH * ax - s.pitch) * k;
    Object.assign(s, { v, ax, ay: v * rate, rate, sw });
  }

  // Many short steps keep a slow frame from upsetting it.
  function update(t, dt) {
    const n = Math.max(1, Math.ceil(dt * 60));
    for (let i = 1; i <= n; i++) step(t - dt + (i * dt) / n, dt / n);
  }

  return { state: s, update };
}
