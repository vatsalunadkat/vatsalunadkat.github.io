import { ABOUT, TIMELINE, ABOUT_APPROVED, SITE, agentPrompt } from './content.js';
import { COARSE } from './quality.js';

// The pages that open from the car: "About" and "Timeline", on one sheet that his glasses seem to project.
// This file builds the sheet's content from src/content.js, runs its tabs, its focus and its light beam; src/look.js decides when it opens.

const NS = 'http://www.w3.org/2000/svg';
const TL_PPY = 150; // px per year on the road, at the least: a sheet too narrow for that scrolls sideways
const TL_GUT = 36; // px left of the first year, for the side labels
const SIGN_W = 190; // px: a sign's width (a chip needs 16 more)
const NARROW = matchMedia('(max-width:899px), (max-aspect-ratio:5/4)'); // the same query as the CSS: a bottom sheet, no beam
const SHORT = matchMedia('(pointer:coarse) and (max-height:520px) and (min-aspect-ratio:5/4)'); // a phone on its side: a side sheet, no beam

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

// A small top-down car, drawn pointing up; `deg` turns it (90: along the road to the right). The end of 2026 is where it stands. Its colours are in screens.css.
function car(x, y, scale = 1.15, deg = 0) {
  const r = (a, b, w, hh, rx, cls) => svg('rect', { x: a, y: b, width: w, height: hh, rx, class: cls });
  return svg('g', { transform: `translate(${x},${y}) rotate(${deg}) scale(${scale})`, class: 'car' },
    r(-19, -24, 6, 14, 2, 'wheel'), r(13, -24, 6, 14, 2, 'wheel'), r(-19, 10, 6, 14, 2, 'wheel'), r(13, 10, 6, 14, 2, 'wheel'),
    r(-15, -32, 30, 64, 11, 'paint'),
    r(-11, -17, 22, 10, 3, 'glass'), r(-11, -5, 22, 13, 3, 'roof'), r(-11, 12, 22, 8, 3, 'glass'),
    r(-12, -33, 7, 4, 1, 'lamp'), r(5, -33, 7, 4, 1, 'lamp'),
  );
}

// The Timeline page: a road on its side, years along it. Work stands above the road on signs, study below it, the car at the end of 2026 and the
// finish line where his course ends. Wide enough, the whole road shows; on a narrow sheet it scrolls sideways, starting on what he is doing now.
function fillTimeline(pane) {
  const stops = [...TIMELINE.stops].sort((p, q) => q.from - p.from); // newest first, study and work mixed: the reading order
  const now = TIMELINE.now;
  const el = (cls, tag = 'i', attrs = {}) => h(tag, { class: cls, ...attrs });
  const parts = {
    sideWork: el('side', 'span'), sideStudy: el('side', 'span'),
    up: el('verge'), down: el('verge'), asph: el('asph'), edgeA: el('edge'), edgeB: el('edge'), centre: el('centre'),
  };
  parts.sideWork.textContent = 'Work experience';
  parts.sideStudy.textContent = 'Education';
  const years = [];
  for (let v = TIMELINE.from; v < TIMELINE.to; v++) years.push(h('span', { class: 'yr' }, String(v)));
  const squares = [];
  for (let row = 0; row < 8; row++) for (let col = 0; col < 2; col++) if ((row + col) % 2 === 0) squares.push(svg('rect', { x: col * 8, y: row * 8, width: 8, height: 8 }));
  const finish = svg('svg', { class: 'finish', width: 16, height: 64, 'aria-hidden': 'true', focusable: 'false' }, svg('rect', { width: 16, height: 64, class: 'flag' }), ...squares);
  const cone = svg('polygon', { class: 'cone' });
  const carG = car(0, 0, 0.75, 90);
  const drive = svg('svg', { class: 'drive', 'aria-hidden': 'true', focusable: 'false' }, cone, carG);
  const nowPill = h('span', { class: 'roadtxt', id: 'tl-now' }, 'Now: end of 2026');

  // One sign, one post and one bar (two for a course that runs past now) for every stop.
  const items = stops.map((s, i) => {
    const sign = h('div', { class: `sign ${s.kind}`, 'data-i': String(i) }, h('span', { class: 'd' }, s.dates), h('b', {}, s.name), h('span', { class: 'r' }, s.line));
    if (s.chip) sign.append(h('span', { class: 'chip' }, s.chip));
    const to = s.to ?? now;
    if (s.from <= now && to >= now) sign.dataset.now = ''; // what he is doing now
    const bars = [h('i', { class: `bar ${s.kind}`, 'data-i': String(i), style: `background:${s.color}` })];
    if (to > now) bars.push(h('i', { class: `bar ${s.kind} dash`, 'data-i': String(i), style: `background:${s.color}` }));
    return { s, i, sign, post: h('i', { class: 'post' }), bars, to };
  });

  const chart = h('div', { class: 'chart' },
    ...Object.values(parts), ...years, finish, ...items.flatMap((c) => [...c.bars, c.post]), ...items.map((c) => c.sign), drive, nowPill);
  const scroll = h('div', { class: 'tl-scroll', role: 'region', 'aria-label': 'Timeline of work and study, scrolls sideways', tabindex: '0' }, chart);
  const hint = h('p', { class: 'tl-hint', id: 'tl-hint', hidden: '' }, 'Drag sideways to see the earlier years');
  const box = h('div', { class: 'tl' }, scroll, hint);
  pane.append(box);
  // The hint says "drag": a mouse drag scrolls the road, as a finger already does.
  let drag = null;
  const drop = () => { drag = null; scroll.classList.remove('drag'); };
  scroll.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || scroll.scrollWidth <= scroll.clientWidth) return;
    // The scrollbar's own strip is left to the browser (it fires pointerdown here, and a drag would fight the thumb): the classic bar below the content, or the overlay bar drawn over the bottom edge.
    if (e.clientY - scroll.getBoundingClientRect().top >= scroll.offsetHeight - Math.max(14, scroll.offsetHeight - scroll.clientHeight)) return;
    drag = { x: e.clientX, left: scroll.scrollLeft };
    scroll.setPointerCapture(e.pointerId);
    scroll.classList.add('drag');
  });
  scroll.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (!(e.buttons & 1)) drop(); // the release was lost (the sheet closed mid-drag): do not follow the mouse
    else scroll.scrollLeft = drag.left - (e.clientX - drag.x);
  });
  scroll.addEventListener('pointerup', drop);
  scroll.addEventListener('pointercancel', drop);

  let started = false;
  const put = (e, left, top, w, hh) => {
    e.style.left = `${left}px`; e.style.top = `${top}px`;
    if (w !== undefined) e.style.width = `${w}px`;
    if (hh !== undefined) e.style.height = `${hh}px`;
  };

  // Stand every part by the sheet's width. A sign stands over (work) or under (study) the start of its bar, on a post; a sign that would run into the next
  // one goes one level further from the road, and the earlier stop goes further, so no post runs through a sign.
  function layout() {
    const avail = scroll.clientWidth;
    if (!avail) return; // not shown
    const span = TIMELINE.to - TIMELINE.from;
    // A phone or a tablet with no room for the whole road gets the stops as a list, newest first: nothing to scroll sideways.
    const list = COARSE && TL_GUT + span * TL_PPY + 8 > box.clientWidth;
    box.classList.toggle('list', list);
    if (list) {
      for (const e of [chart, ...items.map((c) => c.sign)]) e.removeAttribute('style');
      hint.hidden = true;
      scroll.removeAttribute('data-scrolls');
      return;
    }
    const ppy = Math.max(TL_PPY, Math.floor((avail - TL_GUT - 8) / span));
    const x = (t) => TL_GUT + (Math.max(t, TIMELINE.from) - TIMELINE.from) * ppy;
    const W = TL_GUT + span * ppy;
    const stack = {};
    for (const kind of ['work', 'study']) {
      const row = items.filter((c) => c.s.kind === kind).map((c) => ({ c, a: x(c.s.from) })).sort((p, q) => p.a - q.a);
      row.forEach((r, k) => {
        const room = row[k + 1] ? row[k + 1].a - r.a - 8 : Infinity;
        r.w = r.c.s.chip ? SIGN_W + 16 : SIGN_W;
        if (room >= 150 && room < r.w) r.w = room; // squeeze a sign to fit before the next one, if it still holds its words
        r.c.sign.style.width = `${r.w}px`;
        r.h = r.c.sign.offsetHeight;
      });
      for (let k = row.length - 1; k >= 0; k--) {
        row[k].level = 0;
        for (const d of row.slice(k + 1)) if (d.a < row[k].a + row[k].w + 7.5) row[k].level = Math.max(row[k].level, d.level + 1);
      }
      const high = Math.max(0, ...row.map((r) => r.level));
      const heights = Array.from({ length: high + 1 }, (_, L) => Math.max(0, ...row.filter((r) => r.level === L).map((r) => r.h)));
      const reach = (L) => 60 + heights.slice(0, L).reduce((t, v) => t + v + 12, 0); // from the road's centre line to the sign's near edge
      stack[kind] = { row, reach, extent: reach(high) + heights[high] };
    }
    const A = stack.work.extent + 8; // the road's centre line
    const H = Math.ceil(A + stack.study.extent + 8);
    chart.style.width = `${W}px`;
    chart.style.height = `${H}px`;
    put(parts.sideWork, 0, 0, undefined, A - 40);
    put(parts.sideStudy, 0, A + 40, undefined, H - A - 40);
    put(parts.up, TL_GUT - 8, A - 50, W - TL_GUT + 8, 18);
    put(parts.down, TL_GUT - 8, A + 32, W - TL_GUT + 8, 18);
    put(parts.asph, TL_GUT - 8, A - 32, W - TL_GUT + 8, 64);
    put(parts.edgeA, TL_GUT - 8, A - 27, W - TL_GUT + 8);
    put(parts.edgeB, TL_GUT - 8, A + 25, W - TL_GUT + 8);
    put(parts.centre, TL_GUT - 8, A - 2, W - TL_GUT + 8);
    years.forEach((yr, k) => put(yr, x(TIMELINE.from + k), A - 15));
    const end = Math.max(...items.map((c) => c.to));
    put(finish, x(end) - 8, A - 32);
    const nx = x(now);
    put(drive, nx - 80, A + 16 - 30, 160, 60);
    carG.setAttribute('transform', `translate(80,30) rotate(90) scale(0.75)`);
    cone.setAttribute('points', '108,21 148,13 148,47 108,39'); // the headlights, ahead of the car
    put(nowPill, nx - 36 - nowPill.offsetWidth, A + 5);
    for (const kind of ['work', 'study']) {
      const up = kind === 'work';
      for (const r of stack[kind].row) {
        const near = stack[kind].reach(r.level);
        const c = r.c;
        const barTop = up ? A - 46 : A + 36;
        c.bars.forEach((b, n) => {
          const from = n === 0 ? c.s.from : now;
          const to = n === 0 ? Math.min(c.to, now) : c.to;
          put(b, x(from), barTop, x(to) - x(from));
        });
        put(c.post, r.a + 12, up ? A - near : A + 46, undefined, up ? near - 46 : near - 46);
        put(c.sign, r.a, up ? A - near - r.h : A + near, r.w);
      }
    }
    const overflows = scroll.scrollWidth > scroll.clientWidth + 1;
    hint.hidden = !overflows;
    scroll.toggleAttribute('data-scrolls', overflows);
    if (!overflows) started = false; // it fits (a wide panel): if the window gets narrow later, it opens on what he is doing now then
    else if (!started) { // a narrow sheet opens on what he is doing now: the stops that run past the car, the car and the finish line
      const first = Math.min(...items.filter((c) => c.sign.hasAttribute('data-now')).map((c) => x(c.s.from)));
      scroll.scrollLeft = Number.isFinite(first) ? Math.max(0, first - 12) : scroll.scrollWidth;
      started = true;
    }
  }
  new ResizeObserver(layout).observe(scroll);
  return { layout };
}

// root: #screens; project(): the glasses' corner on the screen, [x, y], or null; onClose({ viaClick }); onTab(): the tab was changed by the visitor
export function buildScreens({ root, project, onClose, onTab }) {
  const sheet = root.querySelector('#about');
  const poly = root.querySelector('#beam polygon');
  const tabs = [...root.querySelectorAll('[role=tab]')];
  const panes = { about: root.querySelector('#pane-about'), timeline: root.querySelector('#pane-timeline') };
  fillAbout(panes.about);
  const timeline = fillTimeline(panes.timeline);
  let shown = false;

  function select(name, focus = false, byUser = false) {
    for (const t of tabs) {
      const on = t.id === `tab-${name}`;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      if (on && focus) t.focus();
    }
    for (const [k, p] of Object.entries(panes)) p.hidden = k !== name;
    sheet.dataset.tab = name;
    update(); // the sheet's shape first (a wide panel or the side sheet), then the road is laid out in it
    if (name === 'timeline') timeline.layout();
    if (byUser) onTab?.();
  }
  tabs.forEach((t) => t.addEventListener('click', () => select(t.id.replace('tab-', ''), true, true)));

  function focusable() {
    return [...sheet.querySelectorAll('button, a[href], [tabindex]')].filter((e) => e.tabIndex >= 0 && !e.closest('[hidden]') && !e.disabled && e.getClientRects().length);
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
      select(tabs[j].id.replace('tab-', ''), true, true);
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
  // The beam: from the lens corner to the sheet's left edge. A bottom sheet has none. The Timeline is a wide panel across the top, with his glasses below it,
  // so its light goes to the panel's bottom edge (and the panel is kept above his glasses).
  function update() {
    if (!shown) return;
    const p = project();
    const wide = !COARSE && !NARROW.matches && sheet.dataset.tab === 'timeline';
    sheet.toggleAttribute('data-wide', wide);
    if (!p || NARROW.matches || SHORT.matches) { poly.setAttribute('points', ''); sheet.style.maxHeight = ''; return; }
    if (wide) {
      const room = `${Math.max(220, Math.floor(p[1] - 16 - sheet.offsetTop))}px`;
      if (sheet.style.maxHeight !== room) sheet.style.maxHeight = room;
    } else if (sheet.style.maxHeight) sheet.style.maxHeight = '';
    const r = sheet.getBoundingClientRect();
    const f = (v) => v.toFixed(1);
    if (wide) {
      const lo = r.left + 20, hi = r.right - 20;
      poly.setAttribute('points', `${f(p[0])},${f(p[1])} ${f(Math.min(Math.max(p[0] - 230, lo), hi))},${f(r.bottom)} ${f(Math.min(Math.max(p[0] + 290, lo), hi))},${f(r.bottom)}`);
    } else {
      poly.setAttribute('points', `${f(p[0])},${f(p[1])} ${f(r.left)},${f(r.top + 10)} ${f(r.left)},${f(r.bottom - 10)}`);
    }
  }
  // Where his face has room beside or above the sheet, in px of the window (src/look.js fits the view to it on a phone). The
  // same shapes as the CSS draws.
  function room() {
    const probe = getComputedStyle(document.documentElement);
    const inset = (side) => parseFloat(probe.getPropertyValue(`--sa${side}`)) || 0;
    const all = { left: inset('l') + 8, top: inset('t') + 8, right: innerWidth - inset('r') - 8, bottom: innerHeight - inset('b') - 8 };
    if (SHORT.matches) return { ...all, right: innerWidth * 0.42 - 8 };
    if (NARROW.matches) return { ...all, bottom: innerHeight * 0.36 - 8 };
    return { ...all, right: innerWidth * 0.444 - 8 };
  }
  return { open, close, update, room, isOpen: () => shown, narrow: () => NARROW.matches, tab: () => tabs.find((t) => t.tabIndex === 0)?.id.replace('tab-', '') };
}
