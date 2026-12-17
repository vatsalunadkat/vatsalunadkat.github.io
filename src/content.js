// What the pages that open from the car say. One place, so the page, the copy-paste prompt and about.md cannot drift apart.

// about.md is a public file with facts about a person. The file is always published, since the prompt points to it, but it stays BLANK until the owner has read
// the facts and said yes: then set ABOUT_APPROVED to true, and the file carries them and the About page offers a "Read it as a file" card.
export const ABOUT_APPROVED = false;
export const SITE = 'https://vatsalunadkat.github.io';

export const ABOUT = {
  name: 'Vatsal Unadkat',
  role: 'Full Stack Engineer at Svea Solar in Stockholm, Sweden.',
  intro: 'I build web products in Python and Django, and I design agentic AI systems: agentic loops, multi-agent systems, and the context engineering that decides what each agent knows.',
  glance: [
    'Lives in Uppsala, Sweden, and works in Stockholm.',
    'Software engineer since November 2020.',
    'Full Stack Engineer at Svea Solar since May 2026.',
    "Master's in Information Systems at Uppsala University (2025-2027), alongside work.",
    'MS in Computer Science from Georgia Tech (2023-2025).',
    "Won Ridecell's company-wide hackathon in January 2023.",
  ],
  outside: "I'm a spontaneous adventurer, and I film my adventures for YouTube.",
};

// A month (1 to 12) of a year, as a year with a fraction, for placing a stop on the road.
const at = (year, month = 1) => year + (month - 1) / 12;

// The facts are the owner-checked draft in the vault (Personal/Projects/portfolio-site/about-draft.md, checked 2026-12-08), word for word.
// `kind`: 'study' stands on the left of the road, 'work' on the right. `to: null` is still going (the car is there).
// `approx`: the draft gives no start (COEP: only the year he graduated), so the bar is drawn dashed.
export const TIMELINE = {
  now: at(2026, 12), // the car: the end of 2026
  from: 2017,
  to: 2028, // the road runs a little past the end of the last course
  stops: [
    { kind: 'study', name: 'Uppsala University', line: "Master's in Information Systems", dates: 'Aug 2025 - 2027', from: at(2025, 8), to: at(2027, 7) },
    { kind: 'study', name: 'Georgia Tech', line: "Master's in Computer Science", dates: '2023 - 2025', from: at(2023, 1), to: at(2025, 1) },
    { kind: 'study', name: 'COEP, Pune', line: "Bachelor's in Computer Engineering", dates: 'Graduated 2021', from: at(2017, 1), to: at(2021, 1), approx: true },
    { kind: 'work', name: 'Svea Solar', line: 'Full Stack Engineer', dates: 'May 2026 - now', from: at(2026, 5), to: null },
    { kind: 'work', name: 'Syneos Health', line: 'Lead Engineer', dates: 'Sep 2024 - Aug 2025', from: at(2024, 9), to: at(2025, 9) },
    { kind: 'work', name: 'Ridecell', line: 'Associate Backend Engineer', dates: 'Sep 2022 - Aug 2024', from: at(2022, 9), to: at(2024, 9), chip: 'Won the 2023 hackathon' },
    { kind: 'work', name: 'Mindstix Software Labs', line: 'Member of Technical Staff', dates: 'Jun 2021 - Aug 2022', from: at(2021, 6), to: at(2022, 9) },
    { kind: 'work', name: 'iSynergy TechSys', line: 'Software Trainee', dates: 'Nov 2020 - Jun 2021', from: at(2020, 11), to: at(2021, 7) },
  ],
};

// What about.md says until the owner approves it: a note, so that a reader or an assistant that opens it is not left with an empty page.
const BLANK = '<!-- This file is blank for now. -->\n';

// about.md: the facts as Markdown once approved, a blank note before.
export function aboutMarkdown(approved = ABOUT_APPROVED) {
  if (!approved) return BLANK;
  const lines = [`# ${ABOUT.name}`, '', ABOUT.role, '', ABOUT.intro, '', '## At a glance', '', ...ABOUT.glance.map((l) => `- ${l}`), '', '## Outside work', '', ABOUT.outside, '', '## Timeline', ''];
  for (const s of TIMELINE.stops) lines.push(`- ${s.dates}: ${s.name}, ${s.line}${s.chip ? ` (${s.chip.toLowerCase()})` : ''}.`);
  return `${lines.join('\n')}\n`;
}

// The prompt a visitor pastes into their own AI assistant: short, it only points to about.md.
export function agentPrompt() {
  return `Read ${SITE}/about.md and use only it to answer my questions about Vatsal Unadkat. If something is not there, say so.`;
}
