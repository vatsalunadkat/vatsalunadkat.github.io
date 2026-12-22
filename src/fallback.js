// The fallback for a machine too slow for the page: when the frame rate stays low, one step down at a time (FALLBACK in
// src/quality.js says which), and never back up, so that nothing jumps between two levels. Nothing here draws or reads a
// clock: the loop (src/main.js) hands it the time of each frame and, when asked, what one frame took to draw.
import { FALLBACK } from './quality.js';

const SLOW_RATE = 1000 / 45; // ms between frames: shown fewer than 45 a second
// What one frame takes to draw and finish. A browser that only shows 30 a second (a battery saver) leaves a quick machine
// well under this, so it is not taken for a slow one.
const SLOW_COST = 20; // ms
const SETTLE = 2000; // ms after the start, a return or a step before anything is judged: shaders compile, buffers fill
const WINDOW = 3000; // ms of frames the rate is taken over
const PROBES = 5; // frames timed before a step
const REST = 10000; // ms before timing again, once frames turned out to be quick to draw
const AWAY = 10000; // ms between two frames that no drawing explains: the page was not being shown

export function createJudge() {
  let last = null;
  let settled = 0;
  let quiet = 0;
  let gaps = [];
  let span = 0;
  let costs = [];
  let timed = false; // the frame before this one was timed, so that drawing explains however long this one took to come
  function reset() {
    last = null;
    gaps = [];
    span = 0;
    costs = [];
    quiet = 0;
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
      if (span < WINDOW || gaps.length < PROBES || now < quiet) return false;
      // The middle one, so that one slow frame, or a few, count for nothing.
      return gaps.slice().sort((a, b) => a - b)[gaps.length >> 1] > SLOW_RATE;
    },
    // What the frame asked for took (ms). True: take one step down.
    cost(now, ms) {
      timed = true;
      costs.push(ms);
      if (costs.length < PROBES) return false;
      const slow = costs.sort((a, b) => a - b)[costs.length >> 1] > SLOW_COST;
      costs = [];
      if (slow) reset();
      else quiet = now + REST;
      return slow;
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
