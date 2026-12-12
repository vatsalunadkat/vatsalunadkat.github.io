// Drawing on a canvas tile that repeats, as the road and its shoulders do.

// A shape drawn at (x, y) with reach r is drawn again a tile over where it reaches past an edge,
// so a tile repeats with no seam. `across` is false for a tile that only repeats along its length.
// Every copy starts from the same place in the random stream, so a shape that draws random numbers
// is the same shape in each copy, and what is drawn after it does not depend on how many copies it had.
export function wrapped(rand, w, h, x, y, r, draw, across = true) {
  const start = rand.state();
  let end = start;
  for (const dx of across ? [-w, 0, w] : [0]) {
    for (const dy of [-h, 0, h]) {
      if (x + dx + r > 0 && x + dx - r < w && y + dy + r > 0 && y + dy - r < h) {
        rand.seek(start);
        draw(x + dx, y + dy);
        end = rand.state();
      }
    }
  }
  rand.seek(end);
}
