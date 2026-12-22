// The scenes, as much of them as the page needs before its script runs: the ids, in the order the dash knob goes round them,
// the colour of the page behind the scene while it is built or changed, and the colour in the middle of the veil drawn over a
// change. build.mjs writes this into the head of the page, so a night scene never starts on a bright ground.
export const THEMES = [
  { id: 'day', page: '#cfe3f2', mid: '#e8f2fa' },
  { id: 'winter', page: '#0c1530', mid: '#2a3a66', dark: true },
  { id: 'sakura', page: '#f0d5d2', mid: '#fae9e4' },
  { id: 'moor', page: '#0d1219', mid: '#2a3442', dark: true },
];

// Which scene a visit shows: the address's ?scene= if it names one, else one at random. Nothing is stored.
// (Its source is written into the page: it may use nothing but its arguments and the browser's own.)
export function pickScene(ids) {
  const asked = new URLSearchParams(location.search).get('scene');
  return ids.includes(asked) ? asked : ids[Math.floor(Math.random() * ids.length)];
}
