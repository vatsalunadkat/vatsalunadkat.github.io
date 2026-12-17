// Run:  node tests/projects.mjs      (no browser)
//
// The books on the shelf (src/projects.js): the four the owner chose, in his order; every picture is a real file; the two private
// projects (archives and Frigg) carry no link and say so; and nothing in any book names a private repository or a person.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
const { PROJECTS } = await import('../src/projects.js');
let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };

ok(PROJECTS.map((p) => p.id).join() === 'erick,archives,frigg,rally', `the books, in order: ${PROJECTS.map((p) => p.id)}`);
ok(PROJECTS.map((p) => p.title).join() === 'ERICK,archives,Frigg,Rally Pioneers', `the titles: ${PROJECTS.map((p) => p.title)}`);
ok(new Set(PROJECTS.map((p) => p.colour)).size === PROJECTS.length, 'each book has its own cover colour');

for (const p of PROJECTS) {
  ok(typeof p.art === 'string' && p.art.startsWith('<svg') && p.art.includes('</svg>'), `${p.id}: the cover is a drawing`);
  ok(p.readme[0].t === 'h1' && p.readme.some((b) => b.t === 'p') && p.readme.at(-1).t === 'chips' && p.readme.at(-1).items.length > 0, `${p.id}: a README with a title, text and what it is built with`);
  ok(p.images.length > 0, `${p.id}: at least one picture`);
  for (const im of p.images) {
    ok(existsSync(new URL(`../src/${im.src}`, import.meta.url)), `${p.id}: ${im.src} is a file`);
    ok(im.alt.length > 20 && im.caption.length > 0 && im.w > 0 && im.h > 0, `${p.id}: ${im.src} has alt text, a caption and a size`);
  }
  ok(Array.isArray(p.links) && p.links.every((l) => /^https:\/\//.test(l.url) && l.label), `${p.id}: every link is https and named`);
}

// The private ones: no link, and a line that says why; the public ones keep their links, the first of which is the one to follow.
for (const id of ['archives', 'frigg']) {
  const p = PROJECTS.find((b) => b.id === id);
  ok(p.links.length === 0 && typeof p.note === 'string' && p.note.length > 20, `${id} is private: no link, and a note`);
}
for (const id of ['erick', 'rally']) {
  const p = PROJECTS.find((b) => b.id === id);
  ok(p.links.length >= 2 && p.links.filter((l) => l.key).length === 1 && p.links[0].key, `${id}: links, with the first one the key`);
}

// Nothing that must stay private reaches the page. This guard names no secret itself (this repository is public): links must be on a short list of public
// ones, no address of a person, no word from a small list of kinds of detail (health, the home network), and no word from tests/private-words.txt, an untracked
// file of names and private repository names that lives only on the owner's machine (see .gitignore); without that file only the first three run, and it says so.
const PUBLIC_URLS = new Set([
  'https://vatsalunadkat.github.io/ERICKeyboard/', 'https://play.google.com/store/apps/details?id=com.vatoo.erick', 'https://github.com/vatsalunadkat/ERICKeyboard',
  'https://youtu.be/rrk0dRZUqbY', 'https://github.com/vatsalunadkat/RallyPioneersRacing/releases', 'https://github.com/vatsalunadkat/RallyPioneersRacing',
]);
const KINDS = /\b(health|garmin|medical|diagnos\w*|salary|passport|wireguard|vpn|tailscale|ssh|password|token)\b/i;
const EMAIL = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
// The private list: no file is fine (a public checkout does not have it); any other read error, or a file with no words in it, stops the test,
// so the check can never switch itself off without saying why.
function loadWords(readList) {
  let text;
  try { text = readList(); } catch (err) { if (err.code === 'ENOENT') return null; throw err; }
  const words = text.split('\n').map((w) => w.trim()).filter((w) => w && !w.startsWith('#'));
  if (!words.length) throw new Error('tests/private-words.txt is there but holds no words');
  return words;
}
const local = loadWords(() => readFileSync(new URL('./private-words.txt', import.meta.url), 'utf8'));
function leaks(text) {
  const out = [];
  for (const u of text.match(/https?:\/\/[^\s"'<>)\\]+/g) || []) if (!PUBLIC_URLS.has(u)) out.push(`a link that is not on the public list: ${u}`);
  if (EMAIL.test(text)) out.push('an email address');
  if (text.includes('\u2014')) out.push('an em dash');
  const kind = KINDS.exec(text);
  if (kind) out.push(`a kind of detail that stays off the page: ${kind[0]}`);
  for (const w of local || []) if (text.toLowerCase().includes(w.toLowerCase())) out.push('a word from the private list');
  return out;
}
// The guard catches what it is for (a known-bad sample must fail), and passes plain text.
ok(leaks('Code: https://github.com/someone/some-repo').length === 1, 'a link to any other repository is caught');
ok(leaks('Write to someone@example.com').length === 1, 'an email address is caught');
ok(leaks('Reached over a VPN at home').length === 1, 'a home-network detail is caught');
ok(leaks('A plain sentence. https://youtu.be/rrk0dRZUqbY').length === 0, 'a public link and plain text pass');
const readFails = (code) => () => { throw Object.assign(new Error(code), { code }); };
ok(loadWords(readFails('ENOENT')) === null, 'no list file: skipped');
for (const code of ['EISDIR', 'EACCES']) assert.throws(() => loadWords(readFails(code)), (e) => { checks++; return e.code === code; }, `a list that cannot be read (${code}) stops the test`);
assert.throws(() => loadWords(() => '# only a comment\n\n  \n'), /holds no words/); checks++;
ok(loadWords(() => '# comment\nAlpha\n beta \n').join() === 'Alpha,beta', 'the list reads one word per line and skips comments');
if (local) ok(leaks(`about ${local[0]}`).length === 1, 'a word from the private list is caught');
else console.log('note: tests/private-words.txt not found, so the private-word check was skipped');
const all = JSON.stringify(PROJECTS);
ok(leaks(all).length === 0, `nothing private on the shelf: ${leaks(all)}`);
// Words that depend on where a page sits go wrong on a phone (the pages stack there).
const prose = JSON.stringify(PROJECTS.map((p) => [p.readme, p.note, p.images.map((im) => im.caption)])); // a picture's alt text may say where things are in the picture
ok(!/\bon the (left|right)\b/i.test(prose), 'no README, note or caption says "on the left" or "on the right"');
// Claims pinned to what the projects really say.
ok(!/every change|every tap/i.test(all), 'Frigg undoes a tap for a few seconds; it does not undo every change');
ok(!/JSON Object Editor|json_gui/.test(all), 'the JSON Object Editor is not on the shelf any more');
ok(!existsSync(new URL('../src/img/joe-app.webp', import.meta.url)), "its picture is gone from src/img");

// Every file in src/img belongs to a book (nothing is shipped that no book shows).
import { readdirSync } from 'node:fs';
const used = new Set(PROJECTS.flatMap((p) => p.images.map((im) => im.src.replace('img/', ''))));
const files = readdirSync(new URL('../src/img/', import.meta.url));
ok(files.every((f) => used.has(f)), `unused pictures: ${files.filter((f) => !used.has(f))}`);

console.log(`${checks} checks passed`);
