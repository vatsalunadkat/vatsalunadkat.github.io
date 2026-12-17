// Run:  node tests/cv.mjs      (no browser)
//
// The CV reader's data and its zoom steps (src/cv.data.js, src/cv.js). Until the owner has approved his real CV, the repository carries a marked placeholder
// (tools/cv.py --placeholder) and nothing of the real CV: the real files go in with one commit made after his yes.
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
const { CV } = await import('../src/cv.data.js');
const { ZOOMS, zoomStep, zoomLabel } = await import('../src/cv.js');
let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };

// The flag: the placeholder is what is shipped. When the owner has read his CV as it will show and approved it, make the real files with tools/cv.py (its header
// says how), and change this one line to false; the browser suite (T21) follows the data by itself.
ok(CV.placeholder === true, 'the repository carries the placeholder until the owner approves his CV (CV.placeholder is true)');

// The data is whole: a file, a name, and a picture and some text for every page.
ok(typeof CV.file === 'string' && CV.file.endsWith('.pdf') && CV.name === CV.file.split('/').pop(), `the file and its name: ${CV.file}, ${CV.name}`);
ok(Array.isArray(CV.pages) && CV.pages.length >= 1, 'at least one page');
for (const [i, p] of CV.pages.entries()) {
  ok(/^cv\/page-\d+\.webp$/.test(p.src) && p.src === `cv/page-${i + 1}.webp`, `page ${i + 1} is cv/page-${i + 1}.webp: ${p.src}`);
  ok(p.w > 600 && p.h > p.w, `page ${i + 1} is a portrait picture: ${p.w} by ${p.h}`);
  ok(typeof p.text === 'string' && p.text.length > 20, `page ${i + 1} carries its text for screen readers`);
  ok((await stat(`src/${p.src}`)).size > 1000, `the picture of page ${i + 1} is a file in src/cv`);
}
const pdf = await readFile(`src/${CV.file}`);
ok(pdf.subarray(0, 5).toString() === '%PDF-', 'the download is a PDF');

// While it is the placeholder it says so, and holds no address, no number and nothing of the real CV.
if (CV.placeholder) {
  const all = JSON.stringify(CV) + pdf.toString('latin1');
  ok(!/[a-z0-9._%+-]+@[a-z0-9-]+\.[a-z]{2,}/i.test(all) && !/mailto:|https?:|\/URI|linkedin|github|gmail/i.test(all), 'the placeholder has no address and no link');
  ok(/placeholder/i.test(CV.pages[0].text), 'the placeholder says it is one');
}
ok(!JSON.stringify(CV).includes('—'), 'no em dash in the text');

// The zoom: fit the width, then in steps; the buttons stop at both ends; the label says what it is.
ok(ZOOMS[0] === 1 && ZOOMS.every((z, i) => i === 0 || z > ZOOMS[i - 1]), `the steps start at fit width and grow: ${ZOOMS}`);
ok(zoomLabel(1) === 'Fit width' && zoomLabel(1.5) === '150%' && zoomLabel(1.25) === '125%', 'the label: Fit width, then the percentage');
ok(zoomStep(0, -1) === 0, 'minus stops at fit width');
ok(zoomStep(ZOOMS.length - 1, 1) === ZOOMS.length - 1, 'plus stops at the largest');
ok(zoomStep(0, 1) === 1 && zoomStep(2, -1) === 1, 'a step moves one place');

console.log(`${checks} checks passed`);
