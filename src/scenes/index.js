// The scenes, in the order the dash knob goes round them (their ids and page colours: src/themes.js).
import { DAY } from './day.js';
import { WINTER } from './winter.js';

export const SCENES = Object.fromEntries([DAY, WINTER].map((s) => [s.id, s]));
export const NAMES = Object.keys(SCENES);
export const after = (id) => NAMES[(NAMES.indexOf(id) + 1) % NAMES.length];
