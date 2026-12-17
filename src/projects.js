// The books on the shelf: four of his projects. ERICK and Rally Pioneers are public: every word of their README here is shortened from
// the project's own README (the repository named in `links`), and the pictures come from those repositories and from the app's
// store page. archives and Frigg are private repositories, so they carry no link, only a note, and their text is written from the
// owner's own notes on them, high level (no names, no secrets); their pictures are the vault's graph with the note titles cropped out
// and Frigg's own screenshots with demo data. Each cover is a small drawing of the project. src/shelf.js builds the shelf and the
// open book from this file.

const INK = '#2a2238';
// The covers are printed art, like the cover of a real book: they keep their own colours in the light and in the dark.
const svg = (inner) => `<svg viewBox="0 0 280 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">${inner}</svg>`;
const mono = 'JetBrains Mono,ui-monospace,Menlo,monospace';

// ERICK: eighteen rays of light, the five letters as tiles, and the two dials that type them.
function erickArt() {
  let rays = '';
  for (let k = 0; k < 18; k++) {
    const a = (k * 20 * Math.PI) / 180;
    const b = ((k * 20 + 10) * Math.PI) / 180;
    const pt = (t) => `${(140 + 320 * Math.cos(t)).toFixed(0)},${(150 + 320 * Math.sin(t)).toFixed(0)}`;
    rays += `<path d="M140,150 L${pt(a)} L${pt(b)} Z" fill="#a9ece3"/>`;
  }
  const tiles = ['E', 'R', 'I', 'C', 'K'].map((c, i) => {
    const turn = [-6, 4, -3, 5, -4][i];
    return `<g transform="translate(${24 + 46 * i},26) rotate(${turn} 18 18)"><rect width="36" height="36" rx="9" fill="#ffc93d" stroke="${INK}" stroke-width="2.5"/><text x="18" y="26" text-anchor="middle" font-family="Nunito,sans-serif" font-weight="800" font-size="22" fill="${INK}">${c}</text></g>`;
  }).join('');
  const shades = ['#ffefb8', '#d3ebff', '#ffdce3', '#d6f2dd'];
  const dial = (cx, letters) => {
    const R = 54;
    let d = '';
    for (let k = 0; k < 8; k++) {
      const a0 = ((-112.5 + 45 * k) * Math.PI) / 180;
      const a1 = ((-67.5 + 45 * k) * Math.PI) / 180;
      const am = (a0 + a1) / 2;
      const p = (t, r) => `${(cx + r * Math.cos(t)).toFixed(1)},${(160 + r * Math.sin(t)).toFixed(1)}`;
      d += `<path d="M${cx},160 L${p(a0, R)} A${R},${R} 0 0 1 ${p(a1, R)} Z" fill="${shades[k % 4]}" stroke="${INK}" stroke-width="2"/>`;
      d += `<text x="${(cx + 31 * Math.cos(am)).toFixed(1)}" y="${(160 + 31 * Math.sin(am)).toFixed(1)}" text-anchor="middle" dominant-baseline="central" font-family="Nunito,sans-serif" font-weight="800" font-size="13" fill="${INK}">${letters[k]}</text>`;
    }
    return `${d}<circle cx="${cx}" cy="160" r="13.5" fill="#ffc93d" stroke="${INK}" stroke-width="2.5"/>`;
  };
  return svg(`<rect width="280" height="300" fill="#8fe0d6"/>${rays}${tiles}<rect x="22" y="98" width="236" height="124" rx="48" fill="#1f5c62" stroke="${INK}" stroke-width="3"/>${dial(81, 'ABCDEFGH')}${dial(199, 'IJKLMNOP')}`
    + `<rect x="118" y="244" width="44" height="12" rx="6" fill="#fff" stroke="${INK}" stroke-width="2.5"/>`
    + `<path d="M30 270 l4 -9 l4 9 l9 4 l-9 4 l-4 9 l-4 -9 l-9 -4 z" fill="#ffefb8" stroke="${INK}" stroke-width="2"/>`
    + `<path d="M240 258 l3 -7 l3 7 l7 3 l-7 3 l-3 7 l-3 -7 l-7 -3 z" fill="#ffefb8" stroke="${INK}" stroke-width="2"/>`);
}

// Rally Pioneers: a red rally car on a forest road, a sun over the mountains.
function rallyArt() {
  const trees = [[-6, 214, 28, 96], [34, 218, 25, 80], [74, 212, 30, 104], [120, 218, 24, 84], [160, 212, 29, 98], [206, 218, 26, 82], [246, 212, 28, 100]]
    .map(([x, y, w, h], i) => `<path d="M${x},${y} l${w},${-h} l${w},${h} z" fill="${i % 2 ? '#1f5a3a' : '#2f7f46'}" stroke="${INK}" stroke-width="2"/>`).join('');
  return svg(`<rect width="280" height="300" fill="#ffd27a"/><circle cx="206" cy="74" r="40" fill="#ff7a45" stroke="${INK}" stroke-width="3"/>`
    + `<path d="M0 170 l50 -52 l40 36 l52 -66 l60 70 l78 -50 V230 H0 Z" fill="#c78a4a" stroke="${INK}" stroke-width="2.5"/>${trees}`
    + `<rect x="0" y="246" width="280" height="54" fill="#675e75" stroke="${INK}" stroke-width="3"/><path d="M0 272 H280" stroke="#ffefb8" stroke-width="4" stroke-dasharray="22 16"/>`
    + `<path d="M14 214 h34 M4 230 h28 M30 198 h26" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`
    + `<g stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"><circle cx="44" cy="248" r="15" fill="#fff"/><circle cx="26" cy="240" r="11" fill="#fff"/><circle cx="56" cy="232" r="9" fill="#fff"/>`
    + `<rect x="62" y="214" width="156" height="30" rx="9" fill="#e84a5f"/><path d="M94 214 L114 188 H176 L198 214 Z" fill="#e84a5f"/><path d="M104 212 L119 193 H144 V212 Z M150 193 H172 L186 212 H150 Z" fill="#d3ebff"/>`
    + `<rect x="58" y="198" width="38" height="7" rx="3" fill="${INK}"/><rect x="68" y="204" width="5" height="12" fill="${INK}"/><rect x="208" y="222" width="14" height="9" rx="3" fill="#ffc93d"/>`
    + `<circle cx="132" cy="228" r="9" fill="#fff"/><circle cx="94" cy="246" r="17" fill="${INK}"/><circle cx="192" cy="246" r="17" fill="${INK}"/><circle cx="94" cy="246" r="6" fill="#ffc93d"/><circle cx="192" cy="246" r="6" fill="#ffc93d"/></g>`
    + `<text x="132" y="232" text-anchor="middle" font-family="Nunito,sans-serif" font-weight="800" font-size="12" fill="${INK}">7</text>`);
}

// archives: a graph of notes, a few big ones in the middle and a ring of small ones, each tied to the next, like the vault in Obsidian.
function archivesArt() {
  const nodes = [[140, 150, 17, '#ffffff'], [84, 104, 11, '#d3ebff'], [200, 98, 12, '#ffdce3'], [58, 178, 10, '#d6f2dd'], [214, 188, 11, '#ffefb8'], [118, 218, 10, '#d3ebff'], [170, 62, 8, '#d6f2dd'], [30, 120, 7, '#ffdce3'], [250, 140, 7, '#d3ebff'], [232, 236, 7, '#ffefb8'], [60, 250, 7, '#d6f2dd'], [150, 268, 7, '#ffdce3'], [38, 56, 6, '#ffefb8'], [246, 46, 6, '#d6f2dd']];
  const ties = [[0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [1, 6], [2, 6], [1, 7], [2, 8], [4, 8], [4, 9], [3, 10], [5, 11], [5, 10], [9, 11], [1, 12], [2, 13], [3, 7]];
  const lines = ties.map(([i, j]) => `<path d="M${nodes[i][0]},${nodes[i][1]} L${nodes[j][0]},${nodes[j][1]}" stroke="#8f93e0" stroke-width="3" fill="none"/>`).join('');
  const dots = nodes.map(([x, y, r, f]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${f}" stroke="${INK}" stroke-width="2.5"/>`).join('');
  // the big middle note: a small page with a heading and three lines
  const page = `<g transform="translate(118 122)"><rect width="44" height="56" rx="6" fill="#fffdf6" stroke="${INK}" stroke-width="2.5"/><path d="M8 14 h20" stroke="#4b4f9e" stroke-width="4" stroke-linecap="round"/><path d="M8 26 h28 M8 35 h24 M8 44 h28" stroke="${INK}" stroke-width="2.5" stroke-linecap="round"/></g>`;
  return svg(`<rect width="280" height="300" fill="#2b2d5b"/>${lines}${dots}${page}`);
}

// Frigg: the kitchen, drawn: a fridge with a note on it, a shelf of jars, and a pot on the hob. The cover crops the sides of the drawing
// (it fills a tall box), so everything that matters stays between x 50 and 230.
function friggArt() {
  const jars = ['#e84a5f', '#8a5a33', '#c4504d', '#f0b429'].map((c, i) => `<rect x="${150 + 20 * i}" y="96" width="14" height="22" rx="4" fill="${c}" stroke="${INK}" stroke-width="2.5"/><rect x="${151 + 20 * i}" y="90" width="12" height="8" rx="2" fill="#e8c9a0" stroke="${INK}" stroke-width="2"/>`).join('');
  return svg(`<rect width="280" height="300" fill="#fff4e0"/><rect x="0" y="176" width="280" height="70" fill="#ffefb8"/><path d="M0 176 H280" stroke="${INK}" stroke-width="2.5"/>`
    + `<rect x="144" y="118" width="84" height="8" rx="3" fill="#c78a4a" stroke="${INK}" stroke-width="2.5"/>${jars}`
    + `<rect x="54" y="50" width="82" height="200" rx="20" fill="#d3ebff" stroke="${INK}" stroke-width="3.5"/><path d="M54 186 H136" stroke="${INK}" stroke-width="3"/><path d="M95 54 V182" stroke="${INK}" stroke-width="3"/>`
    + `<rect x="86" y="104" width="6" height="40" rx="3" fill="#fff" stroke="${INK}" stroke-width="2"/><rect x="98" y="104" width="6" height="40" rx="3" fill="#fff" stroke="${INK}" stroke-width="2"/><rect x="82" y="206" width="26" height="8" rx="4" fill="#fff" stroke="${INK}" stroke-width="2"/>`
    + `<g transform="rotate(-5 70 98)"><rect x="60" y="70" width="30" height="40" rx="3" fill="#fffdf6" stroke="${INK}" stroke-width="2"/><path d="M65 86 h20 M65 94 h16 M65 102 h18" stroke="${INK}" stroke-width="2" stroke-linecap="round"/><circle cx="75" cy="70" r="5" fill="#ff9a6b" stroke="${INK}" stroke-width="2"/></g>`
    + `<rect x="0" y="246" width="280" height="54" fill="#e6c79c" stroke="${INK}" stroke-width="3"/>`
    + `<g stroke="${INK}" stroke-width="3" stroke-linejoin="round"><rect x="152" y="198" width="68" height="44" rx="12" fill="#ff9a6b"/><rect x="146" y="188" width="80" height="14" rx="6" fill="#ffb892"/><path d="M220 214 h12 M152 214 h-12" fill="none"/><path d="M178 186 h16" stroke-linecap="round"/></g>`
    + `<text x="140" y="280" text-anchor="middle" font-family="Nunito,sans-serif" font-weight="800" font-size="18" fill="${INK}">frigg</text>`);
}

// Blocks of a README: h1, sub (the line under the title), h2, p, ul (items), chips (small labels).
export const PROJECTS = [
  {
    id: 'erick',
    title: 'ERICK',
    tagline: 'An accessibility-first keyboard for Android and iOS',
    colour: '#2d8084',
    spine: '#1f5c62',
    art: erickArt(),
    readme: [
      { t: 'h1', text: 'ERICK' },
      { t: 'sub', text: 'Ergonomic Radial Inclusive Controller Keyboard, v2.2.0' },
      { t: 'h2', text: 'About the project' },
      { t: 'p', text: 'ERICK is an accessibility-first keyboard. Instead of asking the user to hit rows of small keys, it uses two large directional controls. Moving the left and right controls together creates a character "chord".' },
      { t: 'p', text: 'The same system works with on-screen touch controls or with physical gaming controllers such as DualShock, Xbox, and 8BitDo pads.' },
      { t: 'h2', text: 'Why it matters' },
      { t: 'ul', items: [
        'Large touch targets help people with limited dexterity, and reduce mistakes on small screens.',
        'Controller support helps users who cannot rely on touch, and suits couches and TVs.',
        'Everything runs fully offline: no internet permission, and no typing data collected.',
      ] },
      { t: 'h2', text: 'Key use cases' },
      { t: 'ul', items: [
        'Accessible typing for people with motor disabilities or repetitive strain injuries.',
        'Controller-based typing on consoles, smart TVs, and set-top boxes.',
        'A privacy-preserving alternative to data-collecting keyboards.',
      ] },
      { t: 'h2', text: 'Built with' },
      { t: 'chips', items: ['Android', 'iOS', 'Kotlin', 'Swift', 'Kotlin Multiplatform', 'SwiftUI'] },
    ],
    images: [
      { src: 'img/erick-feature.webp', alt: 'ERICK feature graphic: a wheel of five coloured parts with the letters e, r, i, c and k, and notes on the keyboard\'s features', caption: 'The feature graphic from the Google Play page.', w: 1024, h: 500 },
      { src: 'img/erick-sixdial.webp', alt: 'A phone showing the ERICK keyboard in six-dial mode', caption: 'Six-dial mode on a phone, from the v1.2 demo files.', w: 600, h: 1300, phone: true },
    ],
    links: [
      { label: 'Website', url: 'https://vatsalunadkat.github.io/ERICKeyboard/', key: true },
      { label: 'Google Play', url: 'https://play.google.com/store/apps/details?id=com.vatoo.erick' },
      { label: 'Code on GitHub', url: 'https://github.com/vatsalunadkat/ERICKeyboard' },
    ],
  },
  {
    id: 'archives',
    title: 'archives',
    tagline: 'A memory for my AI assistants, kept as plain notes',
    colour: '#4b4f9e',
    spine: '#34377a',
    art: archivesArt(),
    readme: [
      { t: 'h1', text: 'archives' },
      { t: 'sub', text: 'A personal memory for AI assistants, kept as markdown notes' },
      { t: 'h2', text: 'About the project' },
      { t: 'p', text: 'archives is the long-term memory that my AI coding assistants share. Every session starts by reading a short brief and my profile, so the assistant already knows how I work, what is going on and what was decided before.' },
      { t: 'p', text: 'It is one git repository of plain markdown files: a note for every day, living files for preferences and tools, and notes for people, projects and research. The picture shows the vault as Obsidian draws it.' },
      { t: 'h2', text: 'How it works' },
      { t: 'ul', items: [
        'Three tiers of memory: a tiny core that is always loaded, living files read when they help, and a daily note for every day.',
        'A command-line tool, mem, starts and ends the day, logs what happened, searches the notes, fetches web pages and turns recordings and documents into notes.',
        'Scheduled jobs run the rituals, such as the morning start, the calendar pull and the weekly review.',
        'Tiered autonomy: an unattended agent may write freely only in its own folder, may add to memory but not delete it, and sends anything that changes the rules to a queue I approve.',
        'Guards in git hooks stop the mistakes that matter: no secrets in the repository, no force-push, no deleting protected folders.',
      ] },
      { t: 'h2', text: 'The companion' },
      { t: 'p', text: 'The companion is a 24/7 assistant on a Raspberry Pi 5 at home. It talks over WhatsApp and keeps a morning brief, a commute watch, the weather, deadlines, shopping and to-do lists, and captures notes for the vault.' },
      { t: 'h2', text: 'Built with' },
      { t: 'chips', items: ['Markdown', 'Obsidian', 'Python', 'Git', 'launchd', 'Claude Code', 'Raspberry Pi 5', 'Hermes Agent', 'WhatsApp'] },
    ],
    images: [
      { src: 'img/archives-graph.webp', alt: 'The vault as a graph in Obsidian: a dense cluster of linked notes in the middle, ringed by many single notes', caption: 'The vault as Obsidian draws it: every dot is a note, every line a link.', w: 1100, h: 1085 },
    ],
    links: [],
    note: 'The repositories are private, so there is nothing to open here. Ask me and I will walk you through it.',
  },
  {
    id: 'frigg',
    title: 'Frigg',
    tagline: 'A kitchen and shopping app that looks like a kitchen',
    colour: '#c4513f',
    spine: '#8e382b',
    art: friggArt(),
    readme: [
      { t: 'h1', text: 'Frigg' },
      { t: 'sub', text: 'A kitchen and shopping app for a household' },
      { t: 'h2', text: 'About the project' },
      { t: 'p', text: 'Frigg is the kitchen at home, as an app. The home screen is a drawn kitchen: the fridge, the freezer, the cupboard, the spice rack, the basket and the shopping bag are things you tap to open.' },
      { t: 'p', text: 'It runs in the browser with no account and no model, and it gets better with sync and assistants when a household wants them.' },
      { t: 'h2', text: 'What it does' },
      { t: 'ul', items: [
        'Tell it you bought milk and that it usually lasts five days. A day before it runs out the kitchen says it is low, and milk is on the shopping list.',
        'Plan the week\'s dishes and see what is missing. "Lazy tonight" swaps in something from the freezer.',
        '"Today in the kitchen" shows tonight\'s meal, its next prep step and what is running low.',
        'Each tap shows an undo bar for a few seconds, and a backup file can be saved and loaded at any time.',
        'Phones share one kitchen through a small server at home, and shopping also works over WhatsApp.',
      ] },
      { t: 'h2', text: 'Built with' },
      { t: 'chips', items: ['JavaScript', 'IndexedDB', 'No build step', 'Raspberry Pi'] },
    ],
    images: [
      { src: 'img/frigg-home.webp', alt: 'Frigg on a laptop: a drawn kitchen with a blue fridge, cupboards, a shelf of jars, a pot, a basket and a shopping bag, and a panel on the right with tonight\'s dish', caption: 'The home screen on a laptop, with demo data.', w: 1100, h: 688 },
      { src: 'img/frigg-phone.webp', alt: 'Frigg on a phone: the same kitchen, narrower, with tonight\'s dish under it', caption: 'The same kitchen on a phone.', w: 600, h: 1298, phone: true },
    ],
    links: [],
    note: 'The code is private, so there is nothing to open here. Ask me and I will show it running.',
  },
  {
    id: 'rally',
    title: 'Rally Pioneers',
    tagline: 'A 3D racing game in Unity',
    colour: '#b86f26',
    spine: '#8a4f17',
    art: rallyArt(),
    readme: [
      { t: 'h1', text: 'Rally Pioneers!' },
      { t: 'sub', text: 'A 3D racing game, built with Unity over two months' },
      { t: 'h2', text: 'About the project' },
      { t: 'p', text: 'The aim was a functional and enjoyable racing game, built from scratch with progressive difficulty levels: designing and modelling the 3D assets, scripting the game mechanics in C#, and putting the parts together in Unity.' },
      { t: 'p', text: 'Made for CS 6457: Video Game Design (Summer 2024), Online Master of Science in Computer Science (OMSCS).' },
      { t: 'h2', text: 'Main features' },
      { t: 'ul', items: [
        'Two interactive 3D levels, a Desert and a Forest, and a training scene.',
        'Smart AI cars that detect and avoid obstacles.',
        'Power-ups (speed boost, shields, portals) and obstacles such as oil spills.',
        'A tutorial and achievements. Finish first in the Desert and the Forest opens.',
      ] },
      { t: 'h2', text: 'How to play' },
      { t: 'ul', items: [
        'Arrow keys drive and steer. B respawns the car, R resets the level, Esc opens the menu.',
        'The goal: two laps of the track in the shortest time possible.',
      ] },
      { t: 'h2', text: 'Built with' },
      { t: 'chips', items: ['Unity', 'C#'] },
    ],
    images: [
      { src: 'img/rally-main.webp', alt: 'The Rally Pioneers main menu', caption: 'The main screen.', w: 1100, h: 619 },
    ],
    links: [
      { label: 'Watch the trailer', url: 'https://youtu.be/rrk0dRZUqbY', key: true },
      { label: 'Download the game', url: 'https://github.com/vatsalunadkat/RallyPioneersRacing/releases' },
      { label: 'Code on GitHub', url: 'https://github.com/vatsalunadkat/RallyPioneersRacing' },
    ],
  },
];
