import { ABOUT, TIMELINE, ABOUT_APPROVED, SITE, agentPrompt } from './content.js';

// The pages that open from the car: "About" and "Timeline", on one sheet that his glasses seem to project.
// This file builds the sheet's content from src/content.js, runs its tabs, its focus and its light beam; src/look.js decides when it opens.

const NS = 'http://www.w3.org/2000/svg';
const PPY = 48; // px per year on the road
const ROAD_MIN = 480; // px: the least width of the timeline that still holds a card on each side of the road
const NARROW = matchMedia('(max-width:899px), (max-aspect-ratio:5/4)'); // the same query as the CSS: a bottom sheet, no beam

function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...kids);
  return e;
}
function svg(tag, attrs = {}, ...kids) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...kids);
  return e;
}

// `back`: the button that asked; the fallback borrows focus for a moment and gives it back.
async function copyText(text, back) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch { /* an old or insecure page: fall back to the selection */ }
  const t = h('textarea', { 'aria-hidden': 'true', tabindex: '-1', style: 'position:fixed;opacity:0;left:0;top:0' });
  t.value = text;
  document.body.append(t);
  t.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { /* refused */ }
  t.remove();
  back?.focus();
  return ok;
}

// The prompt as the box shows it: a line may also break after a "/" or a "." (an empty <wbr> there, so the address splits at its own joints, not in
// the middle of a word); the text itself, and so what Copy puts on the clipboard, is unchanged.
function breakable(text) {
  return text.split(/(?<=[/.])(?=\S)/).flatMap((part, i) => (i ? [document.createElement('wbr'), part] : [part]));
}

// The About page: who, what, a copy-paste prompt for the visitor's own assistant.
function fillAbout(pane) {
  const left = h('div', { class: 'col' });
  left.append(
    h('h1', { id: 'ab-name' }, ABOUT.name),
    h('p', { class: 'sub' }, ABOUT.role),
    h('p', {}, ABOUT.intro),
    h('h2', {}, 'At a glance'),
    h('ul', {}, ...ABOUT.glance.map((t) => h('li', {}, t))),
    h('h2', {}, 'Outside work'),
    h('p', {}, ABOUT.outside),
  );
  const right = h('div', { class: 'col' });
  if (ABOUT_APPROVED) {
    right.append(h('div', { class: 'card2' },
      h('h2', {}, 'Read it as a file'),
      h('p', { class: 'help' }, 'The same facts, written for people and for AI assistants.'),
      h('a', { class: 'btn plain', id: 'ab-file', href: `${SITE}/about.md`, target: '_blank', rel: 'noopener noreferrer' }, 'about.md ↗'),
    ));
  }
  const prompt = agentPrompt();
  const say = h('p', { class: 'say', id: 'ab-say', role: 'status', 'aria-live': 'polite' });
  const copy = h('button', { class: 'key', id: 'ab-copy', type: 'button' }, 'Copy the prompt');
  let timer = 0;
  copy.addEventListener('click', async () => {
    const ok = await copyText(prompt, copy);
    say.textContent = ok ? 'Copied. Paste it into your assistant.' : 'Could not copy. Select the text above and copy it.';
    clearTimeout(timer);
    timer = setTimeout(() => { say.textContent = ''; }, 4000);
  });
  right.append(h('div', { class: 'card2' },
    h('h2', {}, 'Ask an AI about me'),
    h('p', { class: 'help' }, 'Paste this into your own AI assistant:'),
    h('pre', { class: 'code', id: 'ab-prompt', tabindex: '0', 'aria-label': 'The prompt' }, ...breakable(prompt)),
    copy,
    say,
  ));
  pane.append(left, right);
}

// A small top-down car, pointing up the road: the end of 2026 is where it stands. Its colours are in screens.css.
function car(x, y) {
  const r = (a, b, w, hh, rx, cls) => svg('rect', { x: a, y: b, width: w, height: hh, rx, class: cls });
  return svg('g', { transform: `translate(${x},${y}) scale(1.15)`, class: 'car' },
    r(-19, -24, 6, 14, 2, 'wheel'), r(13, -24, 6, 14, 2, 'wheel'), r(-19, 10, 6, 14, 2, 'wheel'), r(13, 10, 6, 14, 2, 'wheel'),
    r(-15, -32, 30, 64, 11, 'paint'),
    r(-11, -17, 22, 10, 3, 'glass'), r(-11, -5, 22, 13, 3, 'roof'), r(-11, 12, 22, 8, 3, 'glass'),
    r(-12, -33, 7, 4, 1, 'lamp'), r(5, -33, 7, 4, 1, 'lamp'),
  );
}

// The Timeline page: study on the left of the road, work on the right, the car at the end of 2026.
function fillTimeline(pane) {
  const y = (t) => (TIMELINE.to - t) * PPY;
  const H = Math.round(y(TIMELINE.from)) + 24;
  const grid = h('div', { class: 'tl-grid', style: `height:${H}px` });
  const links = svg('svg', { class: 'tl-links', 'aria-hidden': 'true', focusable: 'false' });

  const bushes = [];
  // Bushes run on well past the road's drawn length: a grid that grows (cards that wrap) is clipped to its own height.
  for (let ty = 40; ty < H + 700; ty += 78) for (const x of [13, 147]) bushes.push(svg('circle', { class: 'bush', cx: x, cy: ty + 10, r: 8 }));
  const road = svg('svg', { class: 'road', width: 160, height: H, 'aria-hidden': 'true', focusable: 'false' },
    svg('rect', { class: 'grass', x: 20, y: 0, width: 16, height: H }),
    svg('rect', { class: 'grass', x: 124, y: 0, width: 16, height: H }),
    svg('rect', { class: 'asphalt', x: 36, y: 0, width: 88, height: H }),
    svg('line', { class: 'lane', x1: 44, y1: 0, x2: 44, y2: H }),
    svg('line', { class: 'lane', x1: 116, y1: 0, x2: 116, y2: H }),
    svg('line', { class: 'centre', x1: 80, y1: 0, x2: 80, y2: H }),
    ...bushes,
    car(80, y(TIMELINE.now)),
  );
  grid.append(road);
  for (let v = Math.ceil(TIMELINE.from); v <= Math.floor(TIMELINE.now); v++) grid.append(h('span', { class: 'yr', style: `top:${y(v)}px` }, String(v)));

  const cards = [];
  // Newest first, study and work mixed: on a narrow screen (a plain list) that is the one timeline, and it is the reading order everywhere.
  for (const s of [...TIMELINE.stops].sort((p, q) => q.from - p.from)) {
    const to = s.to ?? TIMELINE.now;
    const solidTo = Math.min(to, TIMELINE.now);
    const bar = h('i', { class: `bar ${s.kind}${s.approx ? ' future' : ''}`, style: `top:${y(solidTo)}px;height:${y(s.from) - y(solidTo)}px` });
    grid.append(bar);
    if (to > TIMELINE.now) grid.append(h('i', { class: `bar ${s.kind} future`, style: `top:${y(to)}px;height:${y(TIMELINE.now) - y(to)}px` }));
    const el = h('div', { class: `stop ${s.kind}` }, h('b', {}, s.name), h('span', {}, s.line), h('span', {}, s.dates));
    if (s.chip) el.append(h('span', { class: 'tag' }, s.chip));
    grid.append(el);
    cards.push({ el, s, top: y(to), bottom: y(s.from) });
  }
  grid.append(links);
  pane.append(h('div', { class: 'tl' },
    h('div', { class: 'labels' }, h('span', { class: 'chip study' }, 'Study'), h('span', { class: 'chip now', id: 'tl-now' }, 'Now: end of 2026'), h('span', { class: 'chip work' }, 'Work')),
    grid,
  ));

  // Stand every card beside its bar, and push it down only as far as the card above needs; then tie it to its bar.
  function layout() {
    if (!grid.clientWidth) return; // not shown
    const narrow = grid.clientWidth < ROAD_MIN; // too little room for a card, the road and a card: a plain list
    grid.toggleAttribute('data-narrow', narrow);
    links.replaceChildren();
    if (narrow) { grid.style.height = ''; return; }
    const cx = grid.clientWidth / 2;
    let low = H;
    for (const kind of ['study', 'work']) {
      let floor = 0;
      for (const c of cards.filter((k) => k.s.kind === kind).sort((a, b) => a.top - b.top)) {
        const top = Math.max(floor, (c.top + c.bottom) / 2 - c.el.offsetHeight / 2);
        c.el.style.top = `${top}px`;
        floor = top + c.el.offsetHeight + 10;
        low = Math.max(low, floor);
        const study = kind === 'study';
        const cy = top + c.el.offsetHeight / 2;
        const barY = Math.min(Math.max(cy, c.top), c.bottom);
        const edge = cx + (study ? -94 : 94);
        const barX = cx + (study ? -84 : 84);
        links.append(svg('path', { d: `M${edge} ${cy}H${barX}${barY === cy ? '' : `V${barY}`}` }));
      }
    }
    grid.style.height = `${low}px`;
    // The shapes that run the road's length grow with the grid (set as attributes, so no browser has to support CSS sizes on SVG shapes).
    road.setAttribute('height', low);
    for (const e of road.querySelectorAll('.grass, .asphalt')) e.setAttribute('height', low);
    for (const e of road.querySelectorAll('.lane, .centre')) e.setAttribute('y2', low);
  }
  new ResizeObserver(layout).observe(grid);
  return { layout };
}

// root: #screens; project(): the glasses' corner on the screen, [x, y], or null; onClose({ viaClick })
export function buildScreens({ root, project, onClose }) {
  const sheet = root.querySelector('#about');
  const poly = root.querySelector('#beam polygon');
  const tabs = [...root.querySelectorAll('[role=tab]')];
  const panes = { about: root.querySelector('#pane-about'), timeline: root.querySelector('#pane-timeline') };
  fillAbout(panes.about);
  const timeline = fillTimeline(panes.timeline);
  let shown = false;

  function select(name, focus = false) {
    for (const t of tabs) {
      const on = t.id === `tab-${name}`;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      if (on && focus) t.focus();
    }
    for (const [k, p] of Object.entries(panes)) p.hidden = k !== name;
    if (name === 'timeline') timeline.layout();
  }
  tabs.forEach((t) => t.addEventListener('click', () => select(t.id.replace('tab-', ''), true)));

  function focusable() {
    return [...sheet.querySelectorAll('button, a[href], [tabindex]')].filter((e) => e.tabIndex >= 0 && !e.closest('[hidden]') && !e.disabled);
  }
  function key(e) {
    if (!shown) return;
    if (e.code === 'Escape') { e.preventDefault(); close(false); return; }
    if (e.code === 'Tab') {
      const f = focusable();
      if (!f.length) return;
      const i = f.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); f.at(-1).focus(); }
      else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
      else if (i < 0) { e.preventDefault(); f[0].focus(); }
      return;
    }
    if (document.activeElement?.getAttribute('role') === 'tab' && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.code)) {
      e.preventDefault();
      const i = tabs.indexOf(document.activeElement);
      const j = e.code === 'Home' ? 0 : e.code === 'End' ? tabs.length - 1 : (i + (e.code === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
      select(tabs[j].id.replace('tab-', ''), true);
    }
  }
  document.addEventListener('keydown', key, true);
  root.querySelector('#ab-close').addEventListener('click', () => close(true));
  root.querySelector('.scrim').addEventListener('click', () => close(true));

  function open(tab = 'about') {
    shown = true;
    root.hidden = false;
    document.body.classList.add('screen-open');
    select(tab, true);
    update();
  }
  function close(viaClick = false) {
    if (!shown) return;
    shown = false;
    root.hidden = true;
    document.body.classList.remove('screen-open');
    onClose({ viaClick });
  }
  // The beam: from the lens corner to the sheet's left edge. A bottom sheet has none.
  function update() {
    if (!shown) return;
    const p = project();
    if (!p || NARROW.matches) { poly.setAttribute('points', ''); return; }
    const r = sheet.getBoundingClientRect();
    poly.setAttribute('points', `${p[0].toFixed(1)},${p[1].toFixed(1)} ${r.left.toFixed(1)},${(r.top + 10).toFixed(1)} ${r.left.toFixed(1)},${(r.bottom - 10).toFixed(1)}`);
  }
  return { open, close, update, isOpen: () => shown, narrow: () => NARROW.matches, tab: () => tabs.find((t) => t.tabIndex === 0)?.id.replace('tab-', '') };
}
