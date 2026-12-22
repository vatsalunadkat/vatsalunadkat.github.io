// Run:  node tests/cv.mjs      (no browser; needs `uv`, which fetches pymupdf the first time, as tests/cvtool.mjs does)
//
// The CV reader's data and its zoom steps (src/cv.data.js, src/cv.js). The repository carries the owner's real CV, which he approved for the site on 2026-12-19
// without his e-mail address and phone number (its source is docs/cv/main.tex); the guard below fails if either reaches the public files.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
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

// His real CV is public. The owner's yes was for a copy without his e-mail address and phone number, so neither may be anywhere a visitor or a reader of the repository can
// find it: the data and the text of each page, the PDF (its text, its Info dictionary and XMP, every dictionary in it, also those packed into compressed object streams,
// and the address of every link), and the public source docs/cv/main.tex. A PDF made by LaTeX is compressed, so a search of its raw bytes sees none of that: tests/cvpdf.py
// reads it with pymupdf. No CI step runs these node tests (the owner ruled on 2026-12-15 that tests stay local), so run this before a pull request that touches the CV.
const EMAIL = /[a-z0-9._%+-]+@[a-z0-9-]+\.[a-z]{2,}/i;
const MAIL_OR_TEL = /mailto:|tel:|gmail/i;
// A phone number: nine digits or more in a run, one or two spaces, dots, dashes or brackets allowed between them, with or without a plus (070-123 45 67, 98765 43210, +46 70 123 45 67, 08-123 456 78).
const PHONE = /(?<![\w.])\+?\d(?:[ ().-]{0,2}\d){8,}(?![\w])/;
const LOCAL_PATH = /\/Users\/|\/home\/|\b[A-Za-z]:\\/; // the machine that built the PDF
ok(['070-123 45 67', '98765 43210', '+46 70 123 45 67', '08-123 456 78', '0701234567', '(070) 123 45 67'].every((n) => PHONE.test(n)), 'the phone pattern finds the usual ways to write a number');
ok(!PHONE.test('Sept 2024 -- Aug 2025, 15,000+ users, 95% quality, 13 Jan 2023, Nov 2020 -- June 2021'), 'and not dates, years or counts');

const run = spawnSync('uv', ['run', '--quiet', '--with', 'pymupdf', 'python', '-I', 'tests/cvpdf.py', `src/${CV.file}`], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
ok(run.status === 0, `tests/cvpdf.py reads the PDF (needs uv): ${run.error ? run.error.message : ''} ${(run.stderr ?? '').slice(0, 200)}`);
const info = JSON.parse(run.stdout);
const tex = await readFile('docs/cv/main.tex', 'utf8');
const readable = {
  'the page text in src/cv.data.js': CV.pages.map((p) => p.text).join('\n'),
  'the text of the PDF': info.pages.join('\n'),
  'the PDF metadata': Object.entries(info.metadata).filter(([k]) => !/date/i.test(k)).map(([k, v]) => `${k}: ${v}`).join('\n'),
  'the addresses of the PDF links': info.links.map((l) => `${l.uri} ${l.file}`).join('\n'),
  // Every text string written in any object of the PDF (decoded; a date left out): a custom key, an annotation's own text, anything a name or a number could hide in. The raw
  // objects are not scanned for a phone number, since their rectangles and widths are digits too.
  'the text strings inside the PDF': info.strings.join('\n'),
  'the outline and annotations of the PDF': [...info.outline, ...info.annotations].join('\n'),
  'the XMP of the PDF': info.xmp.replace(/\d{4}-\d\d-\d\d[T ][\d:.+Z-]*/g, ''), // its timestamps are digits too
  'docs/cv/main.tex': tex,
};
const everything = { ...readable, 'the data in src/cv.data.js': JSON.stringify(CV), 'every object in the PDF': info.objects.join('\n') };
for (const [where, s] of Object.entries(everything)) {
  ok(!EMAIL.test(s) && !MAIL_OR_TEL.test(s), `no e-mail address, mail link or tel link in ${where}`);
  ok(!LOCAL_PATH.test(s), `no path of the machine that built it in ${where}`);
}
for (const [where, s] of Object.entries(readable)) ok(!PHONE.test(s), `no phone number in ${where}`);
// The dates the owner confirmed on 2026-12-21: Mindstix from June 2021 (the same in the source, the PDF's text and the reader's text), Syneos "Lead Software Engineer", one page.
for (const where of ['the page text in src/cv.data.js', 'the text of the PDF']) {
  const text = readable[where].replace(/\s+/g, ' ');
  ok(/June 2021 \u2013 Aug 2022 Mindstix/.test(text) && !/July 2021/.test(text), `${where} says Mindstix ran from June 2021 to Aug 2022, never July 2021`);
  ok(/Lead Software Engineer Sept 2024 \u2013 Aug 2025/.test(text), `${where} says Lead Software Engineer, Sept 2024 to Aug 2025`);
}
ok(tex.includes('{June 2021 -- Aug 2022}') && !tex.includes('July 2021'), 'docs/cv/main.tex has Mindstix from June 2021');
ok(CV.pages.length === 1 && info.pages.length === 1, `the CV is one page: ${CV.pages.length} in the data, ${info.pages.length} in the PDF`);
ok(!info.metadata.author && info.embedded.length === 0, `the PDF names no author and carries no embedded file: ${JSON.stringify(info.metadata)}`);
// The links of the PDF itself (not only the boxes the tool copied into the data): his LinkedIn and GitHub, and nothing else.
const LINKS = /^https:\/\/www\.(linkedin\.com\/in|github\.com)\/vatsalunadkat$/;
ok(info.links.length === 2 && info.links.every((l) => l.kind === 2 && LINKS.test(l.uri)), `the PDF's own links are his LinkedIn and GitHub: ${JSON.stringify(info.links)}`);
const uris = CV.pages.flatMap((p) => p.links.map((l) => l.uri));
ok(uris.length === 2 && uris.every((u) => LINKS.test(u)), `the link boxes in the data are those two: ${uris}`);
ok(!/placeholder/i.test(CV.pages.map((p) => p.text).join(' ')), 'it does not say it is the placeholder');
ok(!JSON.stringify(CV).includes('\u2014'), 'no em dash in the text');

// The text a phone shows is the whole CV: every word of the page, as often as the page has it, and a date only beside a line that can show one.
const wordsOf = (t) => t.replaceAll('\u2022', ' ').split(/\s+/).filter(Boolean).sort().join(' ');
for (const [i, p] of CV.pages.entries()) {
  ok(wordsOf(p.blocks.map((b) => b.slice(1).join(' ')).join(' ')) === wordsOf(p.text), `page ${i + 1}: the blocks hold every word of the page`);
  ok(p.blocks.every((b) => b.length === 2 || (b.length === 3 && b[0] !== 'li')), `page ${i + 1}: every block has a shape the reader draws`);
}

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
