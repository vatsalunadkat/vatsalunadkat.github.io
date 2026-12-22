// What this machine is asked to draw: one profile for each kind of machine, chosen once at load. The values of `desktop`
// are what the page has always drawn. `?style=` still forces a look (src/util.js). A test or a measurement may set
// window.__ppQuality before the page's script runs, to override single values.
const media = (query) => !!globalThis.matchMedia?.(query).matches; // no page in the node tests
// A phone or a tablet: its main pointer is a finger. A laptop with a touch screen is not one.
export const COARSE = media('(pointer: coarse)');

export const PROFILES = {
  desktop: { style: 'smooth', pixelRatio: 1.5, shadowMap: 4096, mirrorScale: 1, ao: true, forest: 'full' },
  // Measured at 390x844 (device scale 3, so 1.5 drawn) on the mini, time for a frame: the desktop values 7.0 to 8.8 ms; without
  // the ambient occlusion 5.1 to 6.7. The full forest also draws 8.3 million triangles ahead there. The middle forest keeps
  // needle tufts on the pines near the road and draws about 2.8 million ahead (3.1 at most along the road), 1.5 to 2.0 to the
  // sides and up: 2.0 to 4.4 ms (the plain one 1.9 to 3.3). The smaller shadow map and mirrors save memory, not time.
  phone: { style: 'smooth', pixelRatio: 1.5, shadowMap: 2048, mirrorScale: 0.75, ao: false, forest: 'middle' },
};

export const QUALITY = { ...PROFILES[COARSE ? 'phone' : 'desktop'], ...globalThis.__ppQuality };
