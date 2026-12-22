// The illustrated cover of the top book ("Projects"), drawn once on a canvas: a drive into the evening sun, in flat shapes like a printed poster. The title
// is not drawn here: people.js lays the gold lettering over the plain sky at the far end (down to SKY). Her hands lie on the two sides from about 400 px
// down, so what the picture is about, the sun, the road and the red car, stands in the middle, and only pines stand where her fingers are. Nothing here is
// gold or skin-coloured beside her hands: the lettering stays the only gold, and her fingers stand out.
import * as THREE from 'three';
import { canvasTexture, rng } from './util.js';

export const COVER_W = 600; // px; the height follows the board it is laid on, so a circle stays a circle
export const HINGE = 46; // px: the strip along the spine where the board bends
const MID = 322; // px across: the middle of what she leaves in sight, right of the board's own middle by half the hinge
const SKY = 300; // px down: the sky is plain to here, for the title
const HORIZON = 560;
const NIGHT = '#2c1430';
const FAR = '#7a2b4e';
const NEAR = '#451a3c';

function shape(g, fill, points) {
  g.fillStyle = fill;
  g.beginPath();
  for (const [x, y] of points) g.lineTo(x, y);
  g.closePath();
  g.fill();
}

function disc(g, fill, x, y, r) {
  g.fillStyle = fill;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
}

// A pine as a stack of three skirts, its foot at (x, y), `t` px tall.
function pine(g, fill, x, y, t) {
  for (const [top, foot, half] of [[0, 0.46, 0.17], [0.24, 0.72, 0.24], [0.48, 1, 0.31]]) {
    shape(g, fill, [[x, y - t + top * t], [x + half * t, y - t + foot * t], [x - half * t, y - t + foot * t]]);
  }
}

// The red coupe from behind, its wheels' ground at y, `s` times 100 px across.
function coupe(g, x, y, s) {
  g.save();
  g.translate(x, y);
  g.scale(s, s);
  const block = (fill, left, top, w, h, r) => {
    g.fillStyle = fill;
    g.beginPath();
    g.roundRect(left, top, w, h, r);
    g.fill();
  };
  g.fillStyle = 'rgba(20,8,24,0.55)'; // its shadow on the road
  g.beginPath();
  g.ellipse(0, 0, 60, 8, 0, 0, Math.PI * 2);
  g.fill();
  for (const side of [-1, 1]) block('#170c1a', side * 36 - 10, -22, 20, 24, 4);
  shape(g, '#c22f45', [[-34, -44], [-25, -70], [25, -70], [34, -44]]);
  shape(g, '#ffd2a8', [[-27, -46], [-20, -65], [20, -65], [27, -46]]); // the evening in the rear window
  block('#e84a5f', -50, -48, 100, 34, 9);
  block('#ff7a7f', -46, -48, 92, 5, 2.5); // light along the tail
  block('#2b1024', -44, -36, 88, 12, 5);
  for (const side of [-1, 1]) block('#ffb09c', side * 32 - 9, -34, 18, 8, 3);
  block('#fff1dc', -11, -34, 22, 8, 1.5);
  block('#8f2036', -46, -19, 92, 6, 3);
  g.restore();
}

// `aspect` is the board's width over its depth (m), so one canvas pixel covers the same length across and along.
export function projectsCover(colour, dark, aspect) {
  const rand = rng(19);
  const cover = canvasTexture(COVER_W, Math.round(COVER_W / aspect), (g, w, h) => {
    // The sky: the book's own colour behind the title, warmer in bands down to the sun.
    g.fillStyle = colour;
    g.fillRect(0, 0, w, h);
    for (const [y, band] of [[SKY + 20, '#94344f'], [SKY + 84, '#b9434f'], [SKY + 146, '#dc5f4e'], [SKY + 202, '#f08a5c']]) {
      g.fillStyle = band;
      g.fillRect(0, y, w, h - y);
    }
    for (let i = 0; i < 26; i++) disc(g, 'rgba(255,226,214,0.75)', HINGE + 20 + rand() * (w - HINGE - 40), (i % 2 ? 34 : 262) + rand() * 40, 1.3 + rand() * 1.5);
    disc(g, '#f7a56d', MID, 462, 132);
    disc(g, '#ffe9c9', MID, 462, 104);
    // The hills, the farther ones paler, and the ground.
    shape(g, FAR, [[0, 500], [90, 452], [190, 520], [262, 500], [MID, 540], [400, 496], [470, 520], [545, 448], [w, 486], [w, h], [0, h]]);
    shape(g, NEAR, [[0, 560], [120, 530], [250, HORIZON], [400, HORIZON], [510, 528], [w, 552], [w, h], [0, h]]);
    // The road, from under her thumbs up to the sun.
    shape(g, '#5d3a5c', [[MID - 9, HORIZON - 2], [MID + 9, HORIZON - 2], [MID + 250, h], [MID - 250, h]]);
    for (const side of [-1, 1]) shape(g, '#f3d9d2', [[MID + side * 7, HORIZON], [MID + side * 8.5, HORIZON], [MID + side * 236, h], [MID + side * 222, h]]);
    for (let near = 0.02; near < 1; near = near * 1.5 + 0.02) {
      const [y0, y1] = [near, near * 1.22 + 0.006].map((k) => HORIZON + k * (h - HORIZON));
      shape(g, '#f3d9d2', [[MID - 0.4 - near * 6, y0], [MID + 0.4 + near * 6, y0], [MID + 0.5 + near * 7.4, y1], [MID - 0.5 - near * 7.4, y1]]);
    }
    // The pines on both sides, the near ones taller and darker.
    for (const side of [-1, 1]) {
      for (let i = 0; i < 9; i++) pine(g, '#5a2145', MID + side * (52 + i * 31 + rand() * 12), 572 + i * 4, 62 + i * 9 + rand() * 26);
      for (let i = 0; i < 7; i++) pine(g, NIGHT, MID + side * (128 + i * 34 + rand() * 14), 640 + i * 52, 150 + i * 30 + rand() * 40);
    }
    coupe(g, MID + 2, 712, 1.6);
    // The hinge along the spine: a darker strip and the crease beside it.
    g.fillStyle = dark;
    g.fillRect(0, 0, HINGE - 6, h);
    g.fillStyle = 'rgba(20,8,24,0.45)';
    g.fillRect(HINGE - 6, 0, 6, h);
    g.fillStyle = 'rgba(255,226,214,0.16)';
    g.fillRect(HINGE, 0, 3, h);
  });
  cover.wrapS = cover.wrapT = THREE.ClampToEdgeWrapping; // or the road at the near edge shows as a fringe along the far one
  return cover;
}
