// Run:  node tests/cv.mjs      (no browser)
//
// The CV reader's data and its zoom steps (src/cv.data.js, src/cv.js). Until the owner has approved his real CV, the repository carries a marked placeholder
// (tools/cv.py --placeholder) and nothing of the real CV: the real files go in with one commit made after his yes.
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
const { CV } = await import('../src/cv.data.js');
const { ZOOMS, zoomStep, zoomLabel, linkOk, linkBox, linkName } = await import('../src/cv.js');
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
// The links of the PDF come as boxes over the picture: fractions of the page, and web or mail links only.
for (const [i, p] of CV.pages.entries()) {
  ok(Array.isArray(p.links), `page ${i + 1} lists its links (it may be none)`);
  for (const l of p.links) ok([l.x, l.y, l.w, l.h].every((v) => v >= 0 && v <= 1) && l.x + l.w <= 1.001 && l.y + l.h <= 1.001 && l.w > 0 && l.h > 0 && linkOk(l), `a link box lies on page ${i + 1}: ${l.uri.slice(0, 30)}`);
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

// The link helpers: where a box sits, what it is called, and which schemes are allowed.
ok(linkBox({ x: 0.1, y: 0.25, w: 0.5, h: 0.02 }) === 'left:10.00%;top:25.00%;width:50.00%;height:2.00%', `the box: ${linkBox({ x: 0.1, y: 0.25, w: 0.5, h: 0.02 })}`);
ok(linkName({ uri: 'https://www.example.com/in/someone/' }) === 'example.com/in/someone' && linkName({ uri: 'mailto:a@b.co' }) === 'Email', 'a link is named by its address without the scheme, a mail link Email');
ok(linkOk({ uri: 'https://a.b' }) && linkOk({ uri: 'mailto:a@b.co' }) && !linkOk({ uri: 'javascript:alert(1)' }) && !linkOk({ uri: 'data:text/html,x' }) && !linkOk({ uri: 'file:///etc/hosts' }), 'only web and mail links are drawn');

console.log(`${checks} checks passed`);
