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

// The two curly braces of the JSON Object Editor, white with an ink outline.
function braces(g, cx, cy) {
  g.font = 'bold 190px Georgia, "Times New Roman", serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = 16;
  g.strokeStyle = INK;
  g.fillStyle = '#ffffff';
  g.strokeText('{ }', cx, cy);
  g.fillText('{ }', cx, cy);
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
    // the plate with the three projects
    g.beginPath();
    g.roundRect(112, 320, w - 112 - 50, 410, 34);
    fillOutline(g, PINK, 9);
    dial(g, 214, 440, 64);
    braces(g, 450, 440);
    car(g, 332, 660, 1.0);
    star(g, 160, 690, 24);
    star(g, 520, 380, 18);
    // lines under it, on the near part of the cover, where her hands lie (they also cover most of the plate)
    g.fillStyle = PINK;
    for (const y of [800, 850, 900]) g.fillRect(150, y, w - 150 - 92, 10);
  });
}
