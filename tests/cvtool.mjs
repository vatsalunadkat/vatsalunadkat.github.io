// Run:  node tests/cvtool.mjs      (no browser; needs `uv`, which fetches pymupdf and pillow the first time)
//
// tools/cv.py, run for real in a folder of its own under the system's temp folder (nothing in the repository is touched; the folders are left to the system to clear):
//   - a run that stops (a stray file in cv/, a rotated page, a cropped page) changes nothing: no file is written, replaced or created, and the old data stays as it was;
//   - a Finder's .DS_Store is not a stray file; a page of an earlier CV is;
//   - only web and mail links of a PDF become boxes over the picture, in the place the PDF put them;
//   - the marked stand-in (--placeholder) that tests/e2e.py T22 builds a page from, to read a CV of more than one page: two pages, one link, to the site's own address, nothing of his.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };

const uv = (...args) => {
  const r = spawnSync('uv', ['run', '--with', 'pymupdf', '--with', 'pillow', 'python', '-I', ...args], { encoding: 'utf8' });
  r.stderr = `${r.stderr ?? ''}${r.error ? ` ${r.error.message}` : ''}`; // with no uv there is no stderr (null), only the error
  return r;
};
const tool = (...args) => uv('tools/cv.py', ...args);
const work = mkdtempSync(join(tmpdir(), 'pp-cvtool-'));
// Every file under a folder, with a hash of what it holds: the state a stopped run must leave as it found it.
const snapshot = (dir) => {
  const seen = {};
  const walk = (d) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else seen[p.slice(dir.length)] = createHash('sha256').update(readFileSync(p)).digest('hex');
    }
  };
  if (existsSync(dir)) walk(dir);
  return JSON.stringify(seen);
};

// The PDFs it is given: one with four links, one whose second page is rotated, one whose second page is cropped.
const made = uv('-c', `
import pymupdf, sys
out = sys.argv[1]
def pdf(n):
    d = pymupdf.open()
    for i in range(n):
        d.new_page(width=612, height=792).insert_text((72, 100), f'Page {i + 1}')
    return d
d = pdf(1)
for k, uri in enumerate(['mailto:a@b.co', 'https://example.org/x', 'tel:+10000000', 'file:///etc/hosts']):
    d[0].insert_link({'kind': pymupdf.LINK_URI, 'from': pymupdf.Rect(72, 120 + 20 * k, 212, 136 + 20 * k), 'uri': uri})
d.save(out + '/links.pdf')
d = pymupdf.open(); g = d.new_page(width=612, height=792)
bold, slant = 'hebo', 'heit'
for x, y, text, size, font in [(72, 80, 'A Name', 20, 'helv'), (72, 120, 'Work', 12, 'helv'), (72, 150, 'An Engineer', 10, bold), (450, 150, '2020', 10, slant), (520, 150, '2024', 10, slant),
        (72, 164, 'A Firm', 10, slant), (72, 190, 'A plain line that', 10, 'helv'), (72, 202, 'goes on below', 10, 'helv')]:
    g.insert_text((x, y), text, fontsize=size, fontname=font)
g.insert_htmlbox(pymupdf.Rect(72, 220, 300, 240), '<span style="font-size:10px">\u2022 A bullet</span>')
g.insert_htmlbox(pymupdf.Rect(450, 220, 560, 240), '<span style="font-size:10px">in 2023</span>')
d.save(out + '/blocks.pdf')
d = pdf(2); d[1].set_rotation(90); d.save(out + '/rotated.pdf')
d = pdf(2); d[1].set_cropbox(pymupdf.Rect(0, 0, 500, 700)); d.save(out + '/cropped.pdf')
`, work);
ok(made.status === 0 && existsSync(join(work, 'cropped.pdf')), `the test PDFs are made: ${made.stderr}`);

// A first run puts the files in a folder; a second, stopped run must leave that folder exactly as it was (the old pictures and data are marked by writing over them).
const src = join(work, 'a', 'src');
let r = tool('--placeholder', src);
ok(r.status === 0 && existsSync(join(src, 'cv.data.js')), `a first run writes the files: ${r.stderr}`);
// What the stand-in is: marked as one, two pages (so that the page counter has something to count), and one link on the first page, to the site's own address and in the place
// the tool was told (72, 198 to 212, 214 pt of a 612 by 792 pt page), so that the link boxes are drawn and tested; nothing of his, no address, no mail or LinkedIn or GitHub link.
const standData = readFileSync(join(src, 'cv.data.js'), 'utf8');
const stand = JSON.parse(standData.slice(standData.indexOf('{'), standData.lastIndexOf('}') + 1));
const SITE_URL = 'https://vatsalunadkat.github.io/';
const near = (a, b) => Math.abs(a - b) < 0.0006;
ok(stand.placeholder === true && stand.pages.length === 2 && /placeholder/i.test(stand.pages[0].text), 'the stand-in says it is one and has two pages');
const [lk] = stand.pages[0].links;
ok(stand.pages[0].links.length === 1 && stand.pages[1].links.length === 0 && lk.uri === SITE_URL, 'it has one link, to the site, on page 1');
ok(near(lk.x, 72 / 612) && near(lk.y, 198 / 792) && near(lk.w, 140 / 612) && near(lk.h, 16 / 792), `the link box is where the link was placed: ${lk.x}, ${lk.y}, ${lk.w}, ${lk.h}`);
const standPdf = readFileSync(join(src, 'cv', 'vatsal-unadkat-cv.pdf')).toString('latin1');
const uris = [...standPdf.matchAll(/\/URI\s*\(([^)]*)\)/g)].map((m) => m[1]);
ok(uris.length === 1 && uris[0] === SITE_URL, `the PDF's one link is the site's own address: ${uris}`);
ok(!/[a-z0-9._%+-]+@[a-z0-9-]+\.[a-z]{2,}/i.test(standData + standPdf) && !/mailto:|linkedin|github\.com|gmail/i.test(standData + standPdf), 'the stand-in has no address and no link to anything of his');
writeFileSync(join(src, 'cv', 'page-1.webp'), 'old picture');
writeFileSync(join(src, 'cv.data.js'), 'old data');

mkdirSync(join(src, 'cv'), { recursive: true });
writeFileSync(join(src, 'cv', '.DS_Store'), 'finder');
r = tool('--placeholder', src);
ok(r.status === 0, `a .DS_Store is not a stray file: ${r.stderr}`);
ok(readFileSync(join(src, 'cv', '.DS_Store'), 'utf8') === 'finder', 'and the tool leaves it where it is');
writeFileSync(join(src, 'cv', 'page-1.webp'), 'old picture');
writeFileSync(join(src, 'cv.data.js'), 'old data');

writeFileSync(join(src, 'cv', 'page-9.webp'), 'a page of an earlier, longer CV');
let before = snapshot(src);
r = tool('--placeholder', src);
ok(r.status !== 0 && /page-9\.webp/.test(r.stderr), `a stray page stops it and is named: ${r.status} ${r.stderr.slice(0, 160)}`);
ok(snapshot(src) === before, 'and the stopped run wrote, replaced and created nothing (the old picture, PDF and data are as they were)');

// A rotated or a cropped page stops it too, before the first page is written, and in a folder that is not there yet it does not even make the folder.
for (const name of ['rotated', 'cropped']) {
  const into = join(work, name, 'src');
  mkdirSync(join(into, 'cv'), { recursive: true });
  writeFileSync(join(into, 'cv', 'page-1.webp'), 'old picture');
  writeFileSync(join(into, 'cv.data.js'), 'old data');
  before = snapshot(into);
  r = tool(join(work, `${name}.pdf`), into);
  ok(r.status !== 0 && /page 2 is rotated or cropped/.test(r.stderr), `a ${name} page stops it and is named: ${r.status} ${r.stderr.slice(0, 160)}`);
  ok(snapshot(into) === before, `and the stopped run (${name}) changed nothing`);
  const fresh = join(work, `${name}-fresh`);
  r = tool(join(work, `${name}.pdf`), fresh);
  ok(r.status !== 0 && !existsSync(fresh), `and into a folder that is not there yet it creates nothing (${name})`);
}

// Links: the mail and web ones become boxes where the PDF put them, the others are left out and said so.
const into = join(work, 'links', 'src');
r = tool(join(work, 'links.pdf'), into);
ok(r.status === 0, `a PDF with links is made into files: ${r.stderr}`);
const text = readFileSync(join(into, 'cv.data.js'), 'utf8');
const data = JSON.parse(text.slice(text.indexOf('export const CV = ') + 'export const CV = '.length, text.lastIndexOf(';')));
ok(JSON.stringify(data.pages[0].links.map((l) => l.uri)) === JSON.stringify(['mailto:a@b.co', 'https://example.org/x']), `only the mail and the web link are kept: ${data.pages[0].links.map((l) => l.uri)}`);
const [mail, web] = data.pages[0].links;
ok(Math.abs(mail.x - 72 / 612) < 5e-4 && Math.abs(mail.y - 120 / 792) < 5e-4 && Math.abs(mail.w - 140 / 612) < 5e-4 && Math.abs(mail.h - 16 / 792) < 5e-4, `a box is where the PDF put it: ${JSON.stringify(mail)}`);
ok(Math.abs(web.y - 140 / 792) < 5e-4, `and the next one is 20 pt lower: ${web.y}`);
ok(/left out a link .*tel:/.test(r.stderr), `a link of another kind of address is left out and said on stderr: ${r.stderr.trim().slice(0, 200)}`); // (a file: link is read as a launch link, and is never kept)
ok(data.placeholder === false && data.pages[0].text.includes('Page 1'), 'a real PDF is not marked as the placeholder, and its text is there');

// The blocks a phone sets the CV from: the kinds by size and weight, a date beside its title, a line that goes on, and every word of the page in them once,
// also where the page has something the reader has no place for (two things at the right of a line, a date beside a bullet).
const cut = join(work, 'blocks', 'src');
r = tool(join(work, 'blocks.pdf'), cut);
ok(r.status === 0, `a PDF is cut into blocks: ${r.stderr}`);
const cutText = readFileSync(join(cut, 'cv.data.js'), 'utf8');
const [page] = JSON.parse(cutText.slice(cutText.indexOf('export const CV = ') + 'export const CV = '.length, cutText.lastIndexOf(';'))).pages;
ok(JSON.stringify(page.blocks) === JSON.stringify([['h1', 'A Name'], ['h2', 'Work'], ['title', 'An Engineer', '2020 2024'], ['sub', 'A Firm'], ['p', 'A plain line that goes on below'], ['li', 'A bullet in 2023']]), `the blocks: ${JSON.stringify(page.blocks)}`);

console.log(`${checks} checks passed`);
