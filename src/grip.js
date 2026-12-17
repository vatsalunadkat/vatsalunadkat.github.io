// Where a hand is over the picture on the top cover. Plain numbers, no three.js, so a test can pin the edge exactly (tests/grip.mjs).

export const ART_MARGIN = 0.006; // the picture stops this far in from the cover's edge all round (people.js coverArt: w - 0.012, d - 0.012)

// Is a point, in the top book's own space (metres, its middle at 0), above the picture? `size` is the book's [width, thickness, depth]. A
// point 2 mm under the cover's top face counts, and so does one hovering far above it: either way the picture is hidden from her eyes.
export function overArt([x, y, z], [w, h, d]) {
  return y > h / 2 - 0.002 && Math.abs(x) < w / 2 - ART_MARGIN && Math.abs(z) < d / 2 - ART_MARGIN;
}
