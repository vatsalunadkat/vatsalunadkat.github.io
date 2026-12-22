import { CV } from './cv.data.js';
import { COARSE } from './quality.js';

// The CV reader: it opens from the paper folder on the dash. A toolbar (the file name, the page count, zoom out and in, Download, close) above the pages as
// pictures, with the text of each page behind them for screen readers. src/look.js decides when it opens; this file builds it and runs its keys, focus and zoom.
// The pictures and the PDF are files of their own (src/cv/, copied to dist/cv/ by the build), made by tools/cv.py; the pictures are lazy, so they are
// fetched when the reader is first shown and not while the scene loads.

export const ZOOMS = [1, 1.25, 1.5, 2, 3]; // 1 is the page fitted to the width of the reader
export const zoomStep = (i, d) => Math.max(0, Math.min(ZOOMS.length - 1, i + d));
export const zoomLabel = (z) => (z === 1 ? 'Fit width' : `${Math.round(z * 100)}%`);
// Which page is on screen: the last page whose top is at or above the middle of the reader (tops are measured from the reader's top edge).
export const pageAt = (tops, mid) => Math.max(1, tops.filter((t) => t <= mid).length);

// A link of the PDF as a box over its picture (fractions of the page, from tools/cv.py): where it sits, and what a screen reader calls it. Only web and mail links.
export const linkOk = (l) => /^(https?:|mailto:)/i.test(l.uri);
export const linkBox = (l) => `left:${(l.x * 100).toFixed(2)}%;top:${(l.y * 100).toFixed(2)}%;width:${(l.w * 100).toFixed(2)}%;height:${(l.h * 100).toFixed(2)}%`;
export const linkName = (l) => (/^mailto:/i.test(l.uri) ? 'Email' : l.uri.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, ''));

// A page of the CV is too small to read on a phone held upright, however it is scrolled: under this width the text is set out
// to the screen instead, and the picture is one button away.
const READABLE = 800; // px of reader
// A line of text with the PDF's links in it made links.
function linked(text, links) {
  const found = links.map((l) => ({ l, i: text.indexOf(linkName(l)) })).filter((f) => f.i >= 0).sort((a, b) => a.i - b.i);
  const out = [];
  let from = 0;
  for (const { l, i } of found) {
    out.push(text.slice(from, i), h('a', { href: l.uri, target: '_blank', rel: 'noopener noreferrer' }, linkName(l)));
    from = i + linkName(l).length;
  }
  out.push(text.slice(from));
  return out;
}
// The blocks tools/cv.py read off the page, as headings, rows and lists.
function setText(p) {
  const out = h('div', { class: 'cvtext' });
  const links = (p.links ?? []).filter(linkOk);
  let list = null;
  for (const [kind, text, aside] of p.blocks ?? []) {
    if (kind === 'li') {
      if (!list) out.append(list = h('ul'));
      list.append(h('li', {}, ...linked(text, links)));
      continue;
    }
    list = null;
    if (kind === 'p' && text.includes(' | ')) { // the line of places to find him: each its own item, so that none is split
      out.append(h('p', { class: 'contact' }, ...text.split(' | ').map((t) => h('span', {}, ...linked(t, links)))));
      continue;
    }
    const tag = { h1: 'h2', h2: 'h3', title: 'h4' }[kind] ?? 'p';
    const head = h(tag, { class: kind }, ...linked(text, links));
    // A date or place stands at the right of its line where there is room, and under it where there is not.
    out.append(aside ? h('div', { class: `row ${kind}` }, head, h('p', { class: 'aside' }, aside)) : head);
  }
  return out;
}

function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...kids);
  return e;
}

// root: #cv; onClose({ viaClick }): the reader was put away (a click on the X or outside, or Esc).
export function buildCv({ root, onClose }) {
  const box = root.querySelector('#cvbox');
  const pane = root.querySelector('#cv-pane');
  const status = root.querySelector('#cv-page');
  const minus = root.querySelector('#cv-minus');
  const plus = root.querySelector('#cv-plus');
  const label = root.querySelector('#cv-zoom');
  const download = root.querySelector('#cv-download');
  const closeBtn = root.querySelector('#cv-close');
  let shown = false;
  let zi = 0;

  root.querySelector('#cv-name').textContent = CV.name;
  download.setAttribute('href', CV.file);
  download.setAttribute('download', CV.name);
  pane.setAttribute('aria-label', `CV, ${CV.pages.length === 1 ? 'one page' : `${CV.pages.length} pages`}`);
  // The pages: a picture each (the text is behind it, for a screen reader, since a picture of a page cannot be read aloud).
  pane.replaceChildren(...CV.pages.map((p, i) => h('div', { class: 'cvpage' },
    h('img', { src: p.src, alt: '', width: p.w, height: p.h, loading: 'lazy', decoding: 'async' }),
    ...(p.links ?? []).filter(linkOk).map((l) => h('a', { class: 'cvlink', href: l.uri, target: '_blank', rel: 'noopener noreferrer', 'aria-label': linkName(l), style: linkBox(l) })),
    h('p', { class: 'sr' }, `Page ${i + 1}. ${p.text}`))));
  // On a phone or a tablet: the same CV as text, and a button to go between it and the pages.
  let asText = false;
  let chosen = false; // whether the visitor has asked for one of them
  let swap = null;
  if (COARSE) {
    pane.append(...CV.pages.map(setText));
    swap = h('button', { id: 'cv-swap', class: 'btn plain', type: 'button' });
    swap.addEventListener('click', () => { chosen = true; view(!asText); pane.scrollTo(0, 0); });
    download.before(swap);
    status.hidden = CV.pages.length === 1; // "Page 1 of 1" would only take the room the file's name needs
  }
  function view(text) {
    asText = text;
    box.classList.toggle('as-text', text);
    if (swap) swap.textContent = text ? 'Show page' : 'Show text';
    if (!text) names();
  }
  const fit = () => { if (COARSE && shown && !chosen) view(box.clientWidth < READABLE); };
  addEventListener('resize', fit);

  // The toolbar names the page that is on screen.
  const pageEls = [...pane.querySelectorAll('.cvpage')];
  function names() {
    const top = pane.getBoundingClientRect().top;
    const text = `Page ${pageAt(pageEls.map((e) => e.getBoundingClientRect().top - top), pane.clientHeight / 2)} of ${CV.pages.length}`;
    if (status.textContent !== text) status.textContent = text;
  }
  pane.addEventListener('scroll', names, { passive: true });

  function zoom(i) {
    zi = zoomStep(0, i);
    const z = ZOOMS[zi];
    box.style.setProperty('--zoom', String(z));
    label.textContent = zoomLabel(z);
    minus.disabled = zi === 0;
    plus.disabled = zi === ZOOMS.length - 1;
    // A button that is about to be disabled while it has the focus would drop the keyboard: it goes to the reader.
    if (document.activeElement?.disabled) pane.focus({ preventScroll: true });
    names();
  }
  minus.addEventListener('click', () => zoom(zi - 1));
  plus.addEventListener('click', () => zoom(zi + 1));
  zoom(0);

  function focusable() {
    return [...box.querySelectorAll('button, a[href], [tabindex]')].filter((e) => e.tabIndex >= 0 && !e.closest('[hidden]') && !e.disabled && e.getClientRects().length);
  }
  function key(e) {
    if (!shown) return;
    if (e.code === 'Escape') {
      e.preventDefault();
      close(false);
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
  closeBtn.addEventListener('click', () => close(true));
  root.querySelector('.scrim').addEventListener('click', () => close(true));

  function open() {
    shown = true;
    zoom(0);
    pane.scrollTo(0, 0);
    root.hidden = false;
    names();
    fit();
    document.body.classList.add('screen-open');
    pane.focus({ preventScroll: true });
  }
  function close(viaClick = false) {
    if (!shown) return;
    shown = false;
    root.hidden = true;
    document.body.classList.remove('screen-open');
    onClose({ viaClick });
  }
  return {
    open, close, isOpen: () => shown, update() {},
    narrow: () => matchMedia('(max-width:899px), (max-aspect-ratio:5/4)').matches,
    zoom: () => ZOOMS[zi], zoomTo: zoom, pages: CV.pages.length, placeholder: CV.placeholder,
    links: CV.pages.reduce((n, p) => n + (p.links?.length ?? 0), 0), // the PDF's own count, so that a test can tell that every one was drawn
  };
}
