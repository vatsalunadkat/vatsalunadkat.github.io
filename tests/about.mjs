// Run:  node tests/about.mjs      (no browser)
//
// about.md and the prompt a visitor pastes into an assistant (src/content.js). The prompt is short and only points to about.md; about.md is published,
// but stays blank until the owner has read the facts and said yes (ABOUT_APPROVED); then it carries them, the same data the About page shows.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const content = await import('../src/content.js');
const { ABOUT, TIMELINE, SITE, agentPrompt, aboutMarkdown } = content;
let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };

// The flag: the file is blank until he says yes, so the shipped value must be false.
ok(content.ABOUT_APPROVED === false, 'about.md stays blank until the owner approves it (ABOUT_APPROVED is false)');

// The facts, as strings that would give away a filled-in file.
const facts = [ABOUT.name, ABOUT.role, ABOUT.intro, ABOUT.outside, ...ABOUT.glance, ...TIMELINE.stops.flatMap((s) => [s.name, s.line, s.dates])];

// Blank: nothing of the facts, and a short note of why (so a reader or an assistant is not left with an empty page).
const blank = aboutMarkdown(false);
ok(aboutMarkdown() === blank, 'with no argument, about.md follows the flag, and the flag is off');
ok(blank.trim().length > 0 && blank.trim().length < 120, `the blank file is one short note, not empty and not a page: ${blank.length} chars`);
for (const f of facts) ok(!blank.includes(f), `the blank file carries no fact: ${String(f).slice(0, 40)}`);
ok(!/Vatsal|Unadkat|Svea|Mindstix/.test(blank), 'the blank file names no one');

// Approved: the facts, from the same data as the page.
const full = aboutMarkdown(true);
for (const f of [ABOUT.name, ABOUT.role, ABOUT.intro, ABOUT.outside, ...ABOUT.glance]) ok(full.includes(f), `the approved file carries: ${f.slice(0, 40)}`);
for (const want of ['Jun 2021 - Aug 2022: Mindstix', 'Lead Engineer', 'Graduated 2021: COEP']) ok(full.includes(want), `the approved file carries: ${want}`);
for (const old of ['Jul 2021', 'Lead Software', '2017']) ok(!full.includes(old), `the approved file has none of the old fact: ${old}`);
ok(!full.includes('—'), 'the approved file has no em dash');
ok(!/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(full + blank), 'no email address in either file');

// The prompt: short, points to the file, carries no fact itself.
const prompt = agentPrompt();
ok(prompt.startsWith(`Read ${SITE}/about.md and `), `the prompt starts by pointing to the file: ${prompt}`);
ok(prompt.length <= 200, `the prompt is short: ${prompt.length} chars`);
ok(/If something is not there, say so\./.test(prompt), 'the prompt tells the assistant to say what is missing');
for (const f of [ABOUT.intro, ABOUT.outside, 'Georgia Tech', 'Mindstix', 'Svea']) ok(!prompt.includes(f), `the prompt carries no fact: ${f.slice(0, 30)}`);
ok(!prompt.includes('\n'), 'the prompt is one paragraph');

// The build writes the file whether or not it is approved, and the page offers the card only when approved.
const build = readFileSync(new URL('../build.mjs', import.meta.url), 'utf8');
ok(/writeFile\('dist\/about\.md', aboutMarkdown\(\)\)/.test(build) && !/rm\('dist\/about\.md'/.test(build), 'build.mjs always writes dist/about.md');
const screens = readFileSync(new URL('../src/screens.js', import.meta.url), 'utf8');
ok(/if \(ABOUT_APPROVED\) \{/.test(screens), 'the About page shows the "Read it as a file" card only when approved');

console.log(`${checks} checks passed`);
