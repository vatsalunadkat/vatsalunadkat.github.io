// Run:  node tests/cv.mjs      (no browser)
//
// The CV reader's data and its zoom steps (src/cv.data.js, src/cv.js). The repository carries the owner's real CV, which he approved for the site on 2026-12-19
// without his e-mail address and phone number (its source is docs/cv/main.tex); the guard below fails if either reaches the public files.
import assert from 'node:assert/strict';
import { readFile, readdir, stat } from 'node:fs/promises';
const { CV } = await import('../src/cv.data.js');
const { ZOOMS, zoomStep, zoomLabel, linkOk, linkBox, linkName, pageAt } = await import('../src/cv.js');
let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };

// The flag: his real CV is what is shipped (the marked stand-in tools/cv.py --placeholder makes is for the tool's tests only); the browser suite (T21) follows the data by itself.
ok(CV.placeholder === false, 'the repository carries his real CV, not the stand-in (CV.placeholder is false)');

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
// Only what the data names ships: a file left in src/cv by an earlier CV (a page of a longer one) would be copied to the public site by a build that copies the folder.
const referenced = [CV.file, ...CV.pages.map((p) => p.src)].sort();
const inCv = (await readdir('src/cv')).filter((f) => f !== '.DS_Store'); // a Finder's file is no part of it (git ignores it, the build does not copy it)
ok(JSON.stringify(inCv.map((f) => `cv/${f}`).sort()) === JSON.stringify(referenced), `src/cv holds exactly the files the data names: ${inCv.join(', ')}`);
const built = await readdir('dist/cv').catch(() => null); // after a build
if (built) ok(JSON.stringify(built.map((f) => `cv/${f}`).sort()) === JSON.stringify(referenced), `the build copies exactly the files the data names: ${built.join(', ')}`);
const pdf = await readFile(`src/${CV.file}`);
ok(pdf.subarray(0, 5).toString() === '%PDF-', 'the download is a PDF');

// While it is the placeholder it says so, and holds no address, no number and nothing of the real CV.
if (CV.placeholder) {
  const raw = pdf.toString('latin1');
  const all = JSON.stringify(CV) + raw;
  // One link, to the site's own address, so that the reader's link boxes are drawn (and tested) with the placeholder; nothing of his.
  const SITE_URL = 'https://vatsalunadkat.github.io/';
  const uris = [...raw.matchAll(/\/URI\s*\(([^)]*)\)/g)].map((m) => m[1]);
  ok(uris.length === 1 && uris[0] === SITE_URL, `the PDF's one link is the site's own address: ${uris}`);
  ok(!/[a-z0-9._%+-]+@[a-z0-9-]+\.[a-z]{2,}/i.test(all) && !/mailto:|linkedin|github\.com|gmail/i.test(all), 'the placeholder has no address and no link to anything of his');
  // The box the tool wrote is where the tool was told to put the link: tools/cv.py places it at (72, 198) to (212, 214) pt of a 612 by 792 pt page.
  const [lk] = CV.pages[0].links;
  const near = (a, b) => Math.abs(a - b) < 0.0006;
  ok(CV.pages[0].links.length === 1 && CV.pages.slice(1).every((p) => p.links.length === 0) && lk.uri === SITE_URL, 'the data has that one link, on page 1');
  ok(near(lk.x, 72 / 612) && near(lk.y, 198 / 792) && near(lk.w, 140 / 612) && near(lk.h, 16 / 792), `the link box is where the link was placed: ${lk.x}, ${lk.y}, ${lk.w}, ${lk.h}`);
  ok(/placeholder/i.test(CV.pages[0].text), 'the placeholder says it is one');
} else {
  // His real CV is public: the owner's yes was for a copy without his e-mail address and phone number, so neither may be anywhere in the data, the text or the PDF,
  // and the only links are the two he lists (LinkedIn and GitHub).
  const all = JSON.stringify(CV) + pdf.toString('latin1');
  ok(!/[a-z0-9._%+-]+@[a-z0-9-]+\.[a-z]{2,}/i.test(all) && !/mailto:|gmail/i.test(all), 'the CV carries no e-mail address and no mail link');
  ok(!/\+\d[\d ()-]{7,}|\b\d{3}[ -]\d{3}[ -]\d{3,}|\btel:/i.test(all), 'the CV carries no phone number');
  const uris = CV.pages.flatMap((p) => p.links.map((l) => l.uri));
  ok(uris.length === 2 && uris.every((u) => /^https:\/\/www\.(linkedin\.com\/in|github\.com)\/vatsalunadkat$/.test(u)), `its links are his LinkedIn and GitHub: ${uris}`);
  ok(!/placeholder/i.test(CV.pages.map((p) => p.text).join(' ')), 'it does not say it is the placeholder');
  const tex = await readFile('docs/cv/main.tex', 'utf8');
  ok(!/[a-z0-9._%+-]+@[a-z0-9-]+\.[a-z]{2,}/i.test(tex) && !/mailto:|gmail/i.test(tex), 'docs/cv/main.tex, the public source, carries no e-mail address either');
}
ok(!JSON.stringify(CV).includes('\u2014'), 'no em dash in the text');

// The zoom: fit the width, then in steps; the buttons stop at both ends; the label says what it is.
ok(ZOOMS[0] === 1 && ZOOMS.every((z, i) => i === 0 || z > ZOOMS[i - 1]), `the steps start at fit width and grow: ${ZOOMS}`);
ok(zoomLabel(1) === 'Fit width' && zoomLabel(1.5) === '150%' && zoomLabel(1.25) === '125%', 'the label: Fit width, then the percentage');
ok(zoomStep(0, -1) === 0, 'minus stops at fit width');
ok(zoomStep(ZOOMS.length - 1, 1) === ZOOMS.length - 1, 'plus stops at the largest');
ok(zoomStep(0, 1) === 1 && zoomStep(2, -1) === 1, 'a step moves one place');

// Which page is on screen: the last page whose top is at or above the middle of the reader (tops measured from the reader's top edge).
ok(pageAt([0, 1000, 2000], 300) === 1 && pageAt([0, 1000, 2000], 1000) === 2 && pageAt([0, 1000, 2000], 1999) === 2 && pageAt([0, 1000, 2000], 5000) === 3, 'the page on screen is the last one whose top is above the middle');
ok(pageAt([-950, 50, 1050], 300) === 2 && pageAt([-1700, -700, 300], 300) === 3 && pageAt([200, 1200], 100) === 1, 'tops above the reader count too, and a first page that starts lower is still page 1');

// The link helpers: where a box sits, what it is called, and which schemes are allowed.
ok(linkBox({ x: 0.1, y: 0.25, w: 0.5, h: 0.02 }) === 'left:10.00%;top:25.00%;width:50.00%;height:2.00%', `the box: ${linkBox({ x: 0.1, y: 0.25, w: 0.5, h: 0.02 })}`);
ok(linkName({ uri: 'https://www.example.com/in/someone/' }) === 'example.com/in/someone' && linkName({ uri: 'mailto:a@b.co' }) === 'Email', 'a link is named by its address without the scheme, a mail link Email');
ok(linkOk({ uri: 'https://a.b' }) && linkOk({ uri: 'mailto:a@b.co' }) && !linkOk({ uri: 'javascript:alert(1)' }) && !linkOk({ uri: 'data:text/html,x' }) && !linkOk({ uri: 'file:///etc/hosts' }), 'only web and mail links are drawn');

console.log(`${checks} checks passed`);
