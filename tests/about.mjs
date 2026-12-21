// Run:  node tests/about.mjs      (no browser)
//
// about.md and the prompt a visitor pastes into an assistant (src/content.js). The prompt is short and only points to about.md; about.md is published,
// but stays blank until the owner has read the facts and said yes (ABOUT_APPROVED); then it carries them, the same data the About page shows.
import assert from 'node:assert/strict';
const content = await import('../src/content.js');
const { ABOUT, SITE, agentPrompt, aboutMarkdown } = content;
let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };

// The flag: the file is blank until he says yes, so the shipped value is false. When the owner has read the facts and approved them, set ABOUT_APPROVED to true
// in src/content.js and change this one line to true: the browser suite (T17) follows the flag by itself.
ok(content.ABOUT_APPROVED === false, 'about.md stays blank until the owner approves it (ABOUT_APPROVED is false)');

// Blank: he asked for a blank file, so it is empty.
const blank = aboutMarkdown(false);
ok(aboutMarkdown() === aboutMarkdown(content.ABOUT_APPROVED), 'with no argument, about.md follows the flag');
ok(blank === '', `the blank file is empty: ${JSON.stringify(blank)}`);

// Approved: the facts, from the same data as the page.
const full = aboutMarkdown(true);
for (const f of [ABOUT.name, ABOUT.role, ABOUT.intro, ABOUT.outside, ...ABOUT.glance]) ok(full.includes(f), `the approved file carries: ${f.slice(0, 40)}`);
for (const want of ['Jun 2021 - Aug 2022: Mindstix', 'Lead Software Engineer', '2023 - 2025: Georgia Tech', 'Graduated 2021: COEP']) ok(full.includes(want), `the approved file carries: ${want}`);
for (const old of ['Jul 2021', '2016', '2017', 'Lead Engineer']) ok(!full.includes(old), `the approved file has none of the old fact: ${old}`);
ok(!full.includes('—'), 'the approved file has no em dash');
ok(!/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(full + blank), 'no email address in either file');

// The prompt: short, points to the file, carries no fact itself.
const prompt = agentPrompt();
ok(prompt.startsWith(`Read ${SITE}/about.md and `), `the prompt starts by pointing to the file: ${prompt}`);
ok(prompt.length <= 200, `the prompt is short: ${prompt.length} chars`);
ok(/If something is not there, say so\./.test(prompt), 'the prompt tells the assistant to say what is missing');
for (const f of [ABOUT.intro, ABOUT.outside, 'Georgia Tech', 'Mindstix', 'Svea']) ok(!prompt.includes(f), `the prompt carries no fact: ${f.slice(0, 30)}`);
ok(!prompt.includes('\n'), 'the prompt is one paragraph');

// (What the build writes and whether the About page offers the card are checked in the browser suite, T17, on the built page.)

console.log(`${checks} checks passed`);
