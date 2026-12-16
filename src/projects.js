// The books on the shelf: three of his projects from GitHub. Every word of a README here is shortened from the project's own
// README (the repository named in `links`), the pictures come from those repositories and from the app's store page, and each
// cover is a small drawing of the project. src/shelf.js builds the shelf and the open book from this file.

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

// JSON Object Editor: a pair of curly braces round a small tree of one object.
function jsonArt() {
  const brace = 'M52 24 C28 24 36 70 36 104 C36 128 24 150 12 150 C24 150 36 172 36 196 C36 230 28 276 52 276';
  const braces = (t = '') => `<g transform="${t}"><path d="${brace}" fill="none" stroke="${INK}" stroke-width="17" stroke-linecap="round"/><path d="${brace}" fill="none" stroke="#ffc93d" stroke-width="9" stroke-linecap="round"/></g>`;
  const cell = (x, y, w, fill, text, size = 12) => `<rect x="${x}" y="${y}" width="${w}" height="30" rx="9" fill="${fill}" stroke="${INK}" stroke-width="2.5"/><text x="${x + w / 2}" y="${y + 20}" text-anchor="middle" font-family="${mono}" font-weight="700" font-size="${size}" fill="${INK}">${text}</text>`;
  return svg(`<rect width="280" height="300" fill="#f7d6e4"/><path d="M0 60 H280 M0 120 H280 M0 180 H280 M0 240 H280 M60 0 V300 M120 0 V300 M180 0 V300 M240 0 V300" stroke="#eeb6cd" stroke-width="2"/>`
    + `${braces('translate(12,0)')}${braces('translate(268,0) scale(-1,1)')}<g transform="translate(14 15) scale(.9)">`
    + `<rect x="104" y="40" width="72" height="28" rx="10" fill="#fff" stroke="${INK}" stroke-width="2.5"/><text x="140" y="59" text-anchor="middle" font-family="${mono}" font-weight="700" font-size="13" fill="${INK}">root</text>`
    + `<path d="M140 68 V92 M140 92 H80 M140 92 H200 M80 130 V158 M80 188 V216" stroke="${INK}" stroke-width="2.5" fill="none"/>`
    + `${cell(64, 100, 62, '#d3ebff', 'name')}${cell(134, 100, 82, '#d6f2dd', '"Rally"')}${cell(64, 158, 62, '#ffe1cc', 'tags')}${cell(134, 158, 82, '#ffefb8', '[ 3 ]')}${cell(64, 216, 62, '#ffdce3', 'id')}${cell(134, 216, 82, '#d3ebff', '42')}`
    + `<rect x="222" y="206" width="5" height="22" fill="${INK}"/></g>`);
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
    id: 'joe',
    title: 'JSON Object Editor',
    tagline: 'Edit big JSON files, one object at a time',
    colour: '#7a2f52',
    spine: '#5a2040',
    art: jsonArt(),
    readme: [
      { t: 'h1', text: 'JSON Object Editor (Joe)' },
      { t: 'sub', text: 'A web-based JSON editor for files that hold arrays of objects' },
      { t: 'h2', text: 'About the project' },
      { t: 'p', text: 'Joe is for editing JSON files with large arrays of similar objects: configs, database exports, API responses. Instead of hundreds of nested entries, it shows one object at a time, with form-based editing.' },
      { t: 'p', text: 'It runs in the browser with nothing to install, and your files stay on your machine. A desktop version in Python is there too.' },
      { t: 'h2', text: 'Key features' },
      { t: 'ul', items: [
        'Object-by-object navigation with Previous and Next, and an "Object X of Y" count.',
        'Arrays of plain values appear as editable tags: click to add, hover to delete.',
        'Syntax colours, indentation guides for nested objects, and collapsible sections.',
        'A live preview pane that stays in sync with the form as you edit.',
        'Dark and light themes, and keyboard shortcuts: Ctrl+S to save, the arrow keys to move.',
      ] },
      { t: 'h2', text: 'Built with' },
      { t: 'chips', items: ['JavaScript', 'HTML5', 'Python', 'CustomTkinter', 'MIT licence'] },
    ],
    images: [
      { src: 'img/joe-app.webp', alt: 'Joe, the JSON Object Editor, in the browser: a form for one object on the left and the live JSON preview on the right', caption: 'The web app: the form for one object, and the live preview.', w: 1100, h: 688 },
    ],
    links: [
      { label: 'Launch the web app', url: 'https://vatsalunadkat.github.io/json_gui/', key: true },
      { label: 'Code on GitHub', url: 'https://github.com/vatsalunadkat/json_gui' },
    ],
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
        'A tutorial and achievements. Finish first in the Desert to unlock the Forest.',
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
