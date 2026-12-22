// The bright summer day, the first scene. Its road, ground, sky, sun and hills are the ones src/world.js draws when a
// scene says nothing else, so all that stands here is what another scene would change: what glass, chrome and paint reflect.
export const DAY = {
  id: 'day',
  world: {},
  reflect: {
    sky: { top: '#8fc0ec', mid: '#e2eef6', ground: '#5a5c52' }, // for the glass and the chrome
    gloss: { dome: [0.25, 0.36, 0.55], floor: [0.05, 0.05, 0.045], strips: 1 }, // for the paint; `strips`: how bright its highlights are
  },
  night: null, // no lamps are lit
  snow: null, // nothing lies on anything
  falling: null,
};
