// The illustrated cover of the top book ("Projects"), drawn once on a canvas in the sticker style of the pages that open from the car:
// flat fills, 2 px ink outlines (here scaled up), no gradients. The title is not drawn here: the gold plaque of people.js lies over the
// far end of it, so the strip this leaves plain (the top 280 px) is where that plaque reads. Nothing in the art is gold, so the plaque stays
// the only gold on the cover.
import { canvasTexture } from './util.js';

const INK = '#2a2238';
const PINK = '#f7d6e4'; // the plate and the rules under it
const ROSE = '#c4668f'; // the spine bands and the stamped frame: they run under the gold plaque, where a skin-coloured line would read as her finger
const COVER_W = 600; // px; the height follows the board it is laid on, so a circle stays a circle

function fillOutline(g, fill, lw = 8) {
  g.fillStyle = fill;
  g.fill();
  g.lineWidth = lw;
  g.strokeStyle = INK;
  g.lineJoin = 'round';
  g.stroke();
}

// Eight pastel wedges round a white hub: the ERICK keyboard's dial.
function dial(g, cx, cy, r) {
  const fills = ['#ffefb8', '#d3ebff', '#ffdce3', '#d6f2dd'];
  for (let i = 0; i < 8; i++) {
    const a0 = -Math.PI / 2 - Math.PI / 8 + (i * Math.PI) / 4;
    g.beginPath();
    g.moveTo(cx, cy);
    g.arc(cx, cy, r, a0, a0 + Math.PI / 4);
    g.closePath();
    fillOutline(g, fills[i % 4], 6);
  }
  g.beginPath();
  g.arc(cx, cy, r * 0.28, 0, Math.PI * 2);
  fillOutline(g, '#ffffff', 6);
}

// A red rally car from the side (the Rally Pioneers game), its middle at cx, its wheels' ground at cy.
function car(g, cx, cy, s) {
  g.save();
  g.translate(cx, cy);
  g.scale(s, s);
  g.beginPath();
  g.roundRect(-110, -62, 220, 42, 14);
  fillOutline(g, '#e84a5f', 7);
  g.beginPath();
  g.moveTo(-64, -62); g.lineTo(-34, -102); g.lineTo(42, -102); g.lineTo(76, -62); g.closePath();
  fillOutline(g, '#e84a5f', 7);
  g.beginPath();
  g.moveTo(-50, -66); g.lineTo(-30, -94); g.lineTo(0, -94); g.lineTo(0, -66); g.closePath();
  fillOutline(g, '#d3ebff', 5);
  g.beginPath();
  g.moveTo(10, -66); g.lineTo(10, -94); g.lineTo(38, -94); g.lineTo(60, -66); g.closePath();
  fillOutline(g, '#d3ebff', 5);
  g.beginPath();
  g.roundRect(-116, -84, 46, 10, 4);
  fillOutline(g, INK, 4);
  for (const x of [-66, 62]) {
    g.beginPath();
    g.arc(x, -18, 24, 0, Math.PI * 2);
    fillOutline(g, INK, 5);
    g.beginPath();
    g.arc(x, -18, 8, 0, Math.PI * 2);
    fillOutline(g, '#ffffff', 4);
  }
  g.restore();
}

// A small graph of notes, white and pastel dots tied by ink lines: the archives vault (no gold: the plaque stays the only gold on the cover).
function graph(g, cx, cy) {
  const dots = [[0, 0, 15, '#ffffff'], [-46, -22, 10, '#d3ebff'], [40, -34, 11, '#ffdce3'], [-30, 40, 9, '#d6f2dd'], [48, 30, 10, '#ffefb8'], [4, 62, 8, '#d3ebff'], [-62, 14, 7, '#ffdce3'], [70, -2, 7, '#d6f2dd']];
  const ties = [[0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [1, 6], [2, 7], [4, 7], [3, 6]];
  g.lineWidth = 6;
  g.strokeStyle = INK;
  g.lineCap = 'round';
  for (const [i, j] of ties) {
    g.beginPath();
    g.moveTo(cx + dots[i][0], cy + dots[i][1]);
    g.lineTo(cx + dots[j][0], cy + dots[j][1]);
    g.stroke();
  }
  for (const [x, y, r, f] of dots) {
    g.beginPath();
    g.arc(cx + x, cy + y, r, 0, Math.PI * 2);
    fillOutline(g, f, 5);
  }
}

// A fridge with its two doors and a freezer drawer, standing on cy: Frigg.
function fridge(g, cx, cy) {
  g.beginPath();
  g.roundRect(cx - 40, cy - 124, 80, 124, 16);
  fillOutline(g, '#d3ebff', 6);
  g.lineWidth = 5;
  g.strokeStyle = INK;
  g.beginPath();
  g.moveTo(cx - 40, cy - 40); g.lineTo(cx + 40, cy - 40);
  g.moveTo(cx, cy - 120); g.lineTo(cx, cy - 44);
  g.stroke();
  for (const x of [cx - 11, cx + 11]) {
    g.beginPath();
    g.roundRect(x - 3, cy - 98, 6, 28, 3);
    fillOutline(g, '#ffffff', 3);
  }
  g.beginPath();
  g.roundRect(cx - 14, cy - 26, 28, 7, 3.5);
  fillOutline(g, '#ffffff', 3);
}

function star(g, x, y, s) {
  g.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4, r = i % 2 ? s * 0.38 : s;
    g.lineTo(x + r * Math.sin(a), y - r * Math.cos(a));
  }
  g.closePath();
  fillOutline(g, '#ffffff', 5);
}

// `aspect` is the board's width over its depth (m), so one canvas pixel covers the same length across and along.
export function projectsCover(colour, dark, aspect) {
  return canvasTexture(COVER_W, Math.round(COVER_W / aspect), (g, w, h) => {
    g.fillStyle = colour;
    g.fillRect(0, 0, w, h);
    // the spine side: a darker board with two bands
    g.fillStyle = dark;
    g.fillRect(0, 0, 64, h);
    g.fillStyle = INK;
    g.fillRect(62, 0, 6, h);
    for (const y of [70, h - 96]) {
      g.fillStyle = ROSE;
      g.fillRect(0, y, 62, 26);
      g.fillStyle = INK;
      g.fillRect(0, y - 3, 62, 4);
      g.fillRect(0, y + 25, 62, 4);
    }
    // a thin stamped frame
    g.strokeStyle = ROSE;
    g.lineWidth = 6;
    g.beginPath();
    g.roundRect(96, 28, w - 96 - 34, h - 56, 26);
    g.stroke();
    // the plate with the four projects: the ERICK dial, the archives graph, Frigg's fridge and the rally car
    g.beginPath();
    g.roundRect(112, 320, w - 112 - 50, 410, 34);
    fillOutline(g, PINK, 9);
    dial(g, 214, 410, 52);
    graph(g, 446, 406);
    fridge(g, 178, 668);
    car(g, 346, 668, 0.82);
    star(g, 500, 600, 18);
    star(g, 330, 520, 16);
    // lines under it, on the near part of the cover, where her hands lie (they also cover most of the plate)
    g.fillStyle = PINK;
    for (const y of [800, 850, 900]) g.fillRect(150, y, w - 150 - 92, 10);
  });
}
