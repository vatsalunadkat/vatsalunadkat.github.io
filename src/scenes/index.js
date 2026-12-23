// The scenes, in the order the dash knob goes round them (their ids and page colours: src/themes.js).
import { DAY } from './day.js';
import { WINTER } from './winter.js';
import { SAKURA } from './sakura.js';
import { MOOR } from './moor.js';

export const SCENES = Object.fromEntries([DAY, WINTER, SAKURA, MOOR].map((s) => [s.id, s]));
export const NAMES = Object.keys(SCENES);
export const after = (id) => NAMES[(NAMES.indexOf(id) + 1) % NAMES.length];
