// The fallback for a machine too slow for the page: when the frame rate stays low, one step down at a time (FALLBACK in
// src/quality.js says which), and never back up, so that nothing jumps between two levels. Nothing here draws or reads a
// clock: the loop (src/main.js) hands it the time of each frame and, when asked, what one frame took to draw.
import { FALLBACK } from './quality.js';

const SLOW_RATE = 1000 / 45; // ms between frames, on average: shown fewer than 45 a second
// What one frame takes to draw and finish. Over 17 ms it misses every other refresh of a 60 Hz screen. A browser that only
// shows 30 a second (a battery saver) leaves a quick machine under this, so it is not taken for a slow one.
const SLOW_COST = 17; // ms
const SETTLE = 2000; // ms after the start, a return or a step before anything is judged: shaders compile, buffers fill
const WINDOW = 3000; // ms of frames the rate is taken over
const PATIENCE = 8000; // ms of slow frames before the first step, so that a passing stall costs nothing
const SOONER = 5000; // ms before a later step, on a machine already found slow
const PROBES = 5; // frames timed before a step, spread over that time
const REST = 10000; // ms before timing again, once frames turned out to be quick to draw
const AWAY = 10000; // ms between two frames that no drawing explains: the page was not being shown

export function createJudge() {
  let last = null;
  let settled = 0;
  let quiet = 0;
  let gaps = [];
  let span = 0;
  let since = null; // when the slow spell being judged began
  let costs = []; // what the frames timed in it took
  let next = 0; // when the next one is due
  let timed = false; // the frame before this one was timed, so that drawing explains however long this one took to come
  let found = false; // a step has been taken
  let rested = false; // timed in this slow spell, and found quick to draw
  function forget() {
    since = null;
    costs = [];
    next = 0;
  }
  function reset() {
    last = null;
    gaps = [];
    span = 0;
    quiet = 0;
    rested = false;
    forget();
  }
  return {
    reset,
    // A frame was shown at `now`. True: time this one and say what it took.
    tick(now) {
      if (last !== null && now - last > AWAY && !timed) reset();
      timed = false;
      if (last === null) {
        last = now;
        settled = now + SETTLE;
        return false;
      }
      const gap = now - last;
      last = now;
      if (now < settled) return false;
      gaps.push(gap);
      span += gap;
      while (gaps.length > PROBES && span - gaps[0] >= WINDOW) span -= gaps.shift();
      if (span < WINDOW || gaps.length < PROBES) return false;
      // The average: with the middle gap, a screen that shows a frame or two late in every five would pass for quick.
      if (span / gaps.length <= SLOW_RATE) {
        forget(); // what was timed belongs to a spell that is over
        rested = false;
        return false;
      }
      if (now < quiet) return false;
      // The spell began at the first slow frame still in the window. After a rest it is counted afresh, or a passing stall
      // on a slow-to-show machine would be timed in five frames in a row.
      since ??= rested ? now : now - gaps.slice(gaps.findIndex((g) => g > SLOW_RATE)).reduce((a, b) => a + b, 0);
      return now >= next;
    },
    // What the frame asked for took (ms). True: take one step down.
    cost(now, ms) {
      timed = true;
      if (since === null) return false;
      const patience = found ? SOONER : PATIENCE;
      costs.push(ms);
      if (costs.length > PROBES) costs.shift();
      const left = PROBES - costs.length;
      next = now + (left > 0 ? Math.max(0, since + patience - now) / left : patience / PROBES);
      if (left > 0) return false;
      if (costs.slice().sort((a, b) => a - b)[PROBES >> 1] <= SLOW_COST) {
        forget();
        quiet = now + REST;
        rested = true;
        return false;
      }
      // Slow to draw at both ends of the time they are spread over, not only in the middle: a stall covers one end at most.
      if (costs[0] <= SLOW_COST || ms <= SLOW_COST || now - since < patience) return false;
      found = true;
      reset();
      return true;
    },
  };
}

// The next step down from `now` (what is drawn: ao, mirrorTurns, pixelRatio, forest, shadowMap): the first in FALLBACK that
// still changes something. With a look forced by ?style= only the sharpness is given up. Null when there is nothing left.
export function nextStep(now, forced = false) {
  for (const { name, ...want } of FALLBACK) {
    const set = Object.fromEntries(Object.entries(want).filter(([key, value]) => {
      if (forced && key !== 'pixelRatio') return false;
      if (key === 'pixelRatio' || key === 'shadowMap') return value < now[key];
      return value !== now[key];
    }));
    if (Object.keys(set).length) return { name, set };
  }
  return null;
}
