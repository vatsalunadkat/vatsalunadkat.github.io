// The painted surfaces of the owner's pictures: mottled charcoal with grain, scratches and
// scuffs, woven seats and straps, brushed metal. Every map is grey: each part's own colour
// tints it, scaled by 1 / PLAIN so that a plain spot keeps that colour and a scratch comes
// out several times lighter.
import * as THREE from 'three';
import { canvasTexture } from './util.js';

const linear = (v) => ((v / 255 + 0.055) / 1.055) ** 2.4;
const TONE = 137;
const METAL_TONE = 212;
export const PLAIN = linear(TONE);
export const METAL_PLAIN = linear(METAL_TONE);

// Smooth noise that tiles, for a picture of w x h pixels: random values on a grid of `cells` across, blended between. What a pixel takes from its column is
// worked out once, and what it takes from its row once a row: a picture asks for a million pixels, row by row.
function noise(rand, cells, w, h) {
  const v = Float32Array.from({ length: cells * cells }, () => rand() - 0.5);
  const ease = (t) => t * t * (3 - 2 * t);
  const cell = (at, size) => {
    const g = (at / size) * cells;
    const from = Math.floor(g) % cells;
    return [from, (from + 1) % cells, ease(g % 1)];
  };
  const columns = Array.from({ length: w }, (_, x) => cell(x, w));
  const left = Int32Array.from(columns, (c) => c[0]);
  const right = Int32Array.from(columns, (c) => c[1]);
  const across = Float64Array.from(columns, (c) => c[2]);
  let row = -1;
  let above = 0;
  let below = 0;
  let down = 0;
  return (x, y) => { // a pixel's column and row
    if (y !== row) {
      const [y0, y1, fy] = cell(y, h);
      above = y0 * cells;
      below = y1 * cells;
      down = fy;
      row = y;
    }
    const x0 = left[x];
    const x1 = right[x];
    const fx = across[x];
    const top = v[above + x0] * (1 - fx) + v[above + x1] * fx;
    const bottom = v[below + x0] * (1 - fx) + v[below + x1] * fx;
    return top * (1 - down) + bottom * down;
  };
}

// A grey per pixel.
function paintPixels(g, w, h, value) {
  const img = g.createImageData(w, h);
  const { data } = img;
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i += 4) {
      data[i] = data[i + 1] = data[i + 2] = value(x, y);
      data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
}

const grey = (v, a) => `rgba(${v | 0},${v | 0},${v | 0},${a})`;

// Draw again across each edge, so that the tile has no seam.
function wrapped(g, w, h, x, y, reach, draw) {
  for (const dx of [-w, 0, w]) {
    for (const dy of [-h, 0, h]) {
      if (x + dx + reach < 0 || x + dx - reach > w || y + dy + reach < 0 || y + dy - reach > h) continue;
      draw(x + dx, y + dy);
    }
  }
}

// Thin strokes, mostly short, a few long: light where the paint is worn through.
function scratches(g, w, h, rand, { count, length, tone, alpha, width = [0.7, 1.7] }) {
  for (let i = 0; i < count; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const len = length[0] + rand() ** 3 * (length[1] - length[0]);
    const a = rand() * Math.PI * 2;
    const bend = (rand() - 0.5) * len * 0.15;
    g.strokeStyle = grey(tone[0] + rand() * (tone[1] - tone[0]), alpha[0] + rand() * (alpha[1] - alpha[0]));
    g.lineWidth = width[0] + rand() * (width[1] - width[0]);
    const [ex, ey] = [Math.cos(a) * len, Math.sin(a) * len];
    wrapped(g, w, h, x, y, len, (px, py) => {
      g.beginPath();
      g.moveTo(px, py);
      g.quadraticCurveTo(px + ex / 2 - (Math.sin(a) * bend), py + ey / 2 + Math.cos(a) * bend, px + ex, py + ey);
      g.stroke();
    });
  }
}

function dots(g, w, h, rand, { count, radius, tone, alpha }) {
  for (let i = 0; i < count; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const r = radius[0] + rand() ** 2 * (radius[1] - radius[0]);
    g.fillStyle = grey(tone[0] + rand() * (tone[1] - tone[0]), alpha[0] + rand() * (alpha[1] - alpha[0]));
    wrapped(g, w, h, x, y, r, (px, py) => {
      g.beginPath();
      g.ellipse(px, py, r, r * (0.6 + rand() * 0.4), rand() * 3.14, 0, Math.PI * 2);
      g.fill();
    });
  }
}

// Soft patches, fading out: rubbed lighter or grimed darker.
function blots(g, w, h, rand, { count, radius, tone, alpha }) {
  for (let i = 0; i < count; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const r = radius[0] + rand() * (radius[1] - radius[0]);
    const v = tone[0] + rand() * (tone[1] - tone[0]);
    const a = alpha[0] + rand() * (alpha[1] - alpha[0]);
    wrapped(g, w, h, x, y, r, (px, py) => {
      const fade = g.createRadialGradient(px, py, 0, px, py, r);
      fade.addColorStop(0, grey(v, a));
      fade.addColorStop(1, grey(v, 0));
      g.fillStyle = fade;
      g.fillRect(px - r, py - r, r * 2, r * 2);
    });
  }
}

// The dash, the doors and the panels: brushed-on charcoal, worn.
function painted(rand) {
  return canvasTexture(1024, 1024, (g, w, h) => {
    const [broad, mid, small] = [noise(rand, 7, w, h), noise(rand, 26, w, h), noise(rand, 110, w, h)];
    paintPixels(g, w, h, (x, y) => {
      return TONE + broad(x, y) * 46 + mid(x, y) * 32 + small(x, y) * 40 + (rand() - 0.5) * 50;
    });
    blots(g, w, h, rand, { count: 90, radius: [14, 70], tone: [165, 205], alpha: [0.08, 0.22] });
    blots(g, w, h, rand, { count: 70, radius: [14, 80], tone: [60, 95], alpha: [0.12, 0.3] });
    scratches(g, w, h, rand, { count: 520, length: [5, 60], tone: [165, 235], alpha: [0.2, 0.75] });
    scratches(g, w, h, rand, { count: 22, length: [70, 220], tone: [175, 230], alpha: [0.18, 0.45], width: [0.6, 1.2] });
    scratches(g, w, h, rand, { count: 160, length: [8, 70], tone: [40, 80], alpha: [0.3, 0.7] });
    dots(g, w, h, rand, { count: 1500, radius: [0.5, 2], tone: [175, 245], alpha: [0.25, 0.7] });
    dots(g, w, h, rand, { count: 900, radius: [0.6, 2.4], tone: [45, 85], alpha: [0.35, 0.7] });
  });
}

// The seats: a pored hide, soft creases, little wear.
function woven(rand) {
  return canvasTexture(512, 512, (g, w, h) => {
    const [broad, mid, pore] = [noise(rand, 6, w, h), noise(rand, 28, w, h), noise(rand, 170, w, h)];
    paintPixels(g, w, h, (x, y) => {
      return TONE + broad(x, y) * 48 + mid(x, y) * 30 + pore(x, y) * 44 + (rand() - 0.5) * 30;
    });
    blots(g, w, h, rand, { count: 40, radius: [10, 50], tone: [175, 200], alpha: [0.1, 0.22] });
    scratches(g, w, h, rand, { count: 70, length: [20, 150], tone: [40, 85], alpha: [0.25, 0.55], width: [1.5, 4] });
    scratches(g, w, h, rand, { count: 80, length: [6, 60], tone: [170, 220], alpha: [0.15, 0.45], width: [0.7, 1.6] });
    dots(g, w, h, rand, { count: 700, radius: [0.5, 1.6], tone: [180, 240], alpha: [0.2, 0.55] });
  });
}

// Bare metal: brushed one way, grimy in places, scratched.
function brushed(rand) {
  return canvasTexture(512, 512, (g, w, h) => {
    const [broad, mid] = [noise(rand, 6, w, h), noise(rand, 22, w, h)];
    const rows = Float32Array.from({ length: h }, () => (rand() - 0.5) * 30);
    paintPixels(g, w, h, (x, y) => METAL_TONE + rows[y] + broad(x, y) * 50 + mid(x, y) * 30 + (rand() - 0.5) * 20);
    blots(g, w, h, rand, { count: 80, radius: [10, 50], tone: [60, 110], alpha: [0.2, 0.45] });
    scratches(g, w, h, rand, { count: 190, length: [5, 80], tone: [245, 255], alpha: [0.35, 0.9] });
    scratches(g, w, h, rand, { count: 120, length: [5, 60], tone: [70, 130], alpha: [0.3, 0.75] });
    dots(g, w, h, rand, { count: 500, radius: [0.6, 2.2], tone: [50, 100], alpha: [0.35, 0.8] });
  });
}

// Harness webbing: u runs across the strap, v along it. Ribs across, a stitched line down
// either side and a darker selvedge.
function webbing(rand) {
  return canvasTexture(128, 512, (g, w, h) => {
    const worn = noise(rand, 12, w, h);
    paintPixels(g, w, h, (x, y) => {
      const rib = y % 10 < 5 ? 22 : -22;
      const twill = (x + y) % 6 < 3 ? 8 : -8;
      const edge = x < 7 || x > w - 8 ? -48 : 0;
      return TONE + rib + twill + edge + worn(x, y) * 40 + (rand() - 0.5) * 26;
    });
    for (const x of [15, w - 15]) {
      for (let y = 0; y < h; y += 16) {
        g.fillStyle = grey(232, 0.85);
        g.fillRect(x - 2, y, 4, 10);
        g.fillStyle = grey(40, 0.6);
        g.fillRect(x + 2, y, 2, 10);
      }
    }
    scratches(g, w, h, rand, { count: 26, length: [8, 50], tone: [180, 230], alpha: [0.15, 0.4] });
  });
}

// Fine scratches for the glossy frames: white but for the marks, so the red stays as it is.
function marred(rand) {
  return canvasTexture(512, 512, (g, w, h) => {
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, w, h);
    scratches(g, w, h, rand, { count: 150, length: [4, 55], tone: [90, 150], alpha: [0.35, 0.8], width: [0.7, 1.5] });
    dots(g, w, h, rand, { count: 150, radius: [0.6, 2], tone: [40, 90], alpha: [0.4, 0.8] });
  });
}

let made = null;

// All the maps, drawn once.
export function surfaces(rand) {
  if (!made) {
    made = { paint: painted(rand), cloth: woven(rand), metal: brushed(rand), webbing: webbing(rand), marred: marred(rand) };
    for (const t of Object.values(made)) t.anisotropy = 16;
  }
  return made;
}

// Metres of cabin that one tile of each map covers.
export const TILE = { paint: 0.7, cloth: 0.34, metal: 0.3, marred: 0.5 };

// Lay a map on a non-indexed geometry by position, face by face along the nearest axis, so
// the grain is the same size on every part. `shift` moves one part's patch from the next's.
export function boxUVs(g, tile, shift = [0, 0]) {
  const p = g.attributes.position;
  const uv = new Float32Array(p.count * 2);
  const t = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const n = new THREE.Vector3();
  const e = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    t.forEach((v, k) => v.fromBufferAttribute(p, i + k));
    n.subVectors(t[1], t[0]).cross(e.subVectors(t[2], t[0]));
    const [ax, ay, az] = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)];
    t.forEach((v, k) => {
      const [s, w] = ax >= ay && ax >= az ? [v.z, v.y] : ay >= az ? [v.x, v.z] : [v.x, v.y];
      uv.set([s / tile + shift[0], w / tile + shift[1]], (i + k) * 2);
    });
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}
