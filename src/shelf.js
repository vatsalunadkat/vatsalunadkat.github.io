import { PROJECTS } from './projects.js';
import { COARSE } from './quality.js';

// The shelf of project books that opens when the passenger lifts the pile in her lap, and the open book (a README on the left
// page, pictures and links on the right). This file builds both from src/projects.js and runs their keys, focus and arrows;
// src/look.js decides when the shelf opens and puts the books back.

function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...kids);
  return e;
}
const N = PROJECTS.length;
const mod = (i) => ((i % N) + N) % N;
// Where book i stands when book `cur` is in the middle: -1 or 1 beside it, and +-2 for any other book (kept out of sight, so a
// longer shelf still reads as a middle book and its two neighbours). With three books every book is -1, 0 or 1; with four, the one opposite the middle is out of sight.
export function slotOf(i, cur, n) {
  let d = (((i - cur) % n) + n) % n; // 0..n-1, counted to the right of the middle
  if (d > n / 2) d -= n; // the short way round
  return Math.max(-2, Math.min(2, d));
}
const ARROW = {
  prev: '<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M12.5 3.5L6 10l6.5 6.5"/></svg>',
  next: '<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M7.5 3.5L14 10l-6.5 6.5"/></svg>',
};

// A project's README as the left page: its blocks in order.
function readme(p) {
  const page = h('div', { class: 'page read', tabindex: '0', role: 'region', 'aria-label': `${p.title}, README` });
  page.append(h('span', { class: 'tag' }, 'README.md'));
  for (const b of p.readme) {
    if (b.t === 'h1') page.append(h('h1', {}, b.text));
    else if (b.t === 'sub') page.append(h('p', { class: 'sub' }, b.text));
    else if (b.t === 'h2') page.append(h('h2', {}, b.text));
    else if (b.t === 'p') page.append(h('p', {}, b.text));
    else if (b.t === 'ul') page.append(h('ul', {}, ...b.items.map((t) => h('li', {}, t))));
    else if (b.t === 'chips') page.append(h('div', { class: 'chips' }, ...b.items.map((t) => h('span', { class: 'chip2' }, t))));
  }
  return page;
}
// The right page: pictures, then links (the first link is the one to follow), or a note where a project has no link.
function look(p) {
  const page = h('div', { class: 'page look' });
  page.append(h('h2', {}, 'Pictures'));
  for (const im of p.images) {
    const img = h('img', { src: im.src, alt: im.alt, width: im.w, height: im.h, loading: 'lazy', decoding: 'async' });
    page.append(h('figure', { class: im.phone ? 'shot phone' : 'shot' }, img, h('figcaption', {}, im.caption)));
  }
  page.append(h('h2', {}, 'Links'));
  if (!p.links.length) { // a private project: no link to give, so say so
    page.append(h('p', { class: 'note' }, p.note));
    return page;
  }
  page.append(h('div', { class: 'links' }, ...p.links.map((l) => h('a', {
    class: l.key ? 'btn key' : 'btn plain', href: l.url, target: '_blank', rel: 'noopener noreferrer',
  }, l.label, h('span', { class: 'out', 'aria-hidden': 'true' }, '↗')))));
  return page;
}

// root: #shelf; onClose({ viaClick }): the shelf was put away (a click on the X or outside, or Esc).
export function buildShelf({ root, onClose }) {
  const box = root.querySelector('#projects');
  const stage = root.querySelector('#sh-stage');
  const status = root.querySelector('#sh-status');
  const closeBtn = root.querySelector('#sh-close');
  const prev = root.querySelector('#sh-prev');
  const next = root.querySelector('#sh-next');
  const bookEl = root.querySelector('#sh-book');
  if (COARSE) root.querySelector('.on-shelf').firstChild.textContent = 'Tap a book to open it'; // and the keys after it are hidden (screens.css)
  // A swipe across the shelf moves along it, as the arrows do.
  let swipe = null;
  root.addEventListener('pointerdown', (e) => { swipe = e.pointerType === 'mouse' || opened !== null ? null : { id: e.pointerId, x: e.clientX, y: e.clientY }; });
  root.addEventListener('pointerup', (e) => {
    if (!swipe || e.pointerId !== swipe.id) return;
    const dx = e.clientX - swipe.x;
    if (Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(e.clientY - swipe.y)) move(dx < 0 ? 1 : -1);
    swipe = null;
  });
  prev.innerHTML = ARROW.prev;
  next.innerHTML = ARROW.next;
  let cur = 0;
  let shown = false;
  let opened = null; // the index of the open book, or null on the shelf

  // The covers: a button each, kept in order; `place` puts each one left of, in, or right of the middle.
  const covers = PROJECTS.map((p, i) => {
    const ribbon = h('span', { class: 'ribbon', 'aria-hidden': 'true' }, h('span'));
    const art = h('span', { class: 'art' });
    art.innerHTML = p.art; // the drawing in src/projects.js, written by us
    const b = h('button', { class: 'book', type: 'button', style: `--cover:${p.colour};--spine:${p.spine}`, 'aria-label': `${p.title}. ${p.tagline}` },
      h('span', { class: 'spine', 'aria-hidden': 'true' }),
      h('span', { class: 'face', 'aria-hidden': 'true' }, art, h('span', { class: 'plate' }, h('b', {}, p.title), h('i', {}, p.tagline))),
      ribbon);
    b.addEventListener('click', () => { if (i === cur) openBook(i); else go(i); });
    return b;
  });
  stage.append(...covers);

  function place(jump) {
    covers.forEach((b, i) => {
      const r = slotOf(i, cur, N); // left of, in, right of the middle (+-2: out of sight)
      const was = b.style.getPropertyValue('--r');
      const wraps = was !== '' && Math.abs(Number(was) - r) > 1; // it goes round the back, not across the front
      b.classList.toggle('jump', jump || wraps);
      b.style.setProperty('--r', String(r));
      b.classList.toggle('far', Math.abs(r) > 1);
      b.tabIndex = r === 0 ? 0 : -1;
      b.setAttribute('aria-current', String(r === 0));
    });
    status.textContent = `${PROJECTS[cur].title}, ${cur + 1} of ${N}`;
  }

  function go(i) {
    const was = document.activeElement;
    const onCover = covers.includes(was);
    const inPages = opened !== null && bookEl.querySelector('.pages').contains(was);
    cur = mod(i);
    if (opened !== null) fill(cur);
    place(false);
    // The keyboard goes with the book: from a cover to the one that comes to the middle, from a page to the new README, so
    // that Enter opens the book you see and Page Down scrolls the one you read.
    if (inPages) bookEl.querySelector('.read').focus({ preventScroll: true });
    else if (onCover) covers[cur].focus({ preventScroll: true });
  }
  const move = (d) => go(cur + d);
  prev.addEventListener('click', () => move(-1));
  next.addEventListener('click', () => move(1));

  // The open book.
  function fill(i) {
    const p = PROJECTS[i];
    opened = i;
    bookEl.style.setProperty('--cover', p.colour);
    bookEl.setAttribute('aria-label', `${p.title}, open`);
    bookEl.querySelector('.pages').replaceChildren(readme(p), look(p));
    bookEl.querySelector('.pages').scrollTop = 0;
  }
  function openBook(i) {
    cur = mod(i);
    place(false);
    fill(cur);
    box.classList.add('is-open');
    closeBtn.setAttribute('aria-label', 'Close the book');
    bookEl.hidden = false;
    stage.setAttribute('aria-hidden', 'true');
    stage.inert = true;
    bookEl.querySelector('.read').focus({ preventScroll: true });
  }
  function closeBook() {
    if (opened === null) return;
    opened = null;
    box.classList.remove('is-open');
    closeBtn.setAttribute('aria-label', 'Put the books back');
    bookEl.hidden = true;
    stage.removeAttribute('aria-hidden');
    stage.inert = false;
    covers[cur].focus();
  }

  function focusable() {
    return [...box.querySelectorAll('button, a[href], [tabindex]')].filter((e) => e.tabIndex >= 0 && !e.closest('[hidden], [inert]') && !e.disabled && e.getClientRects().length);
  }
  function key(e) {
    if (!shown) return;
    if (e.code === 'Escape') {
      e.preventDefault();
      if (opened !== null) closeBook();
      else close(false);
      return;
    }
    if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      move(e.code === 'ArrowRight' ? 1 : -1);
      return;
    }
    if (e.code === 'Tab') {
      const f = focusable();
      if (!f.length) return;
      const i = f.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); f.at(-1).focus(); }
      else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
      else if (i < 0) { e.preventDefault(); f[0].focus(); }
    }
  }
  document.addEventListener('keydown', key, true);
  closeBtn.addEventListener('click', () => (opened !== null ? closeBook() : close(true))); // one X, in the corner: one step back
  root.querySelector('.scrim').addEventListener('click', () => (opened !== null ? closeBook() : close(true)));

  function open() {
    shown = true;
    root.hidden = false;
    document.body.classList.add('screen-open');
    place(true);
    covers[cur].focus();
  }
  function close(viaClick = false) {
    if (!shown) return;
    if (opened !== null) closeBook();
    shown = false;
    root.hidden = true;
    document.body.classList.remove('screen-open');
    onClose({ viaClick });
  }
  return {
    open, close, move, openBook, closeBook, isOpen: () => shown, update() {},
    narrow: () => matchMedia('(max-width:899px), (max-aspect-ratio:5/4)').matches,
    index: () => cur, book: () => (opened === null ? null : PROJECTS[opened].id), count: N,
  };
}
