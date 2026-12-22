// A finger on the scene: a drag turns the head, a tap acts on what it lands on or beside, rings show what there is to tap,
// and the phone's own Back leaves an open page. A mouse is handled in src/look.js, as it was.

const SLOP = 10; // px: a finger that has gone further than this from where it came down is dragging, and taps nothing
const RADIANS = 0.004; // per px of a drag: a swipe across a phone's short side turns about 90 degrees

// pages: the pages that open from the car, by name; rings: #spots; ready(): whether the scene is up.
export function buildTouch({ canvas, look, pages, rings, ready }) {
  const s = look.state;

  // ---- Drag or tap. The scene follows the finger (drag it right to see what is on the left), as in any panorama on a phone.
  let press = null; // the finger that is down
  let tapped = null; // where it lifted, when it never dragged: the click that follows acts there
  canvas.addEventListener('pointerdown', (e) => {
    tapped = null;
    if (e.pointerType === 'mouse') return;
    e.preventDefault(); // no mouse events made up from this finger
    if (!ready()) return;
    if (press) { press.dragged = true; return; } // a second finger: whatever this is, it is no tap
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, lastX: e.clientX, lastY: e.clientY, dragged: false };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!press || e.pointerId !== press.id) return;
    if (!press.dragged && Math.hypot(e.clientX - press.x, e.clientY - press.y) > SLOP) {
      press.dragged = true;
      if (s.mode === 'fp' && s.looking === 'idle') look.start();
    } else if (press.dragged && s.mode === 'fp') {
      // turn() counts in the mouse's pixels, at 0.0022 rad each.
      const k = RADIANS / 0.0022;
      look.turn(-(e.clientX - press.lastX) * k, -(e.clientY - press.lastY) * k);
    }
    press.lastX = e.clientX;
    press.lastY = e.clientY;
  });
  const lift = (e) => {
    if (!press || e.pointerId !== press.id) return;
    if (e.type === 'pointerup' && !press.dragged) tapped = { x: e.clientX, y: e.clientY };
    press = null;
  };
  canvas.addEventListener('pointerup', lift);
  canvas.addEventListener('pointercancel', lift);
  // A tap acts in its click, which every browser counts as the gesture a new tab needs.
  canvas.addEventListener('click', () => {
    const at = tapped;
    tapped = null;
    if (!at || !ready() || s.mode !== 'fp' || s.screen) return;
    if (s.looking === 'idle') { look.start(); return; } // the first tap past the card only starts looking
    const part = look.partAt(at.x, at.y);
    if (part) look.act(part);
  });

  // ---- The rings.
  const shown = new Map();
  function update() {
    const on = s.touch && ready() && s.mode === 'fp' && s.looking === 'drag' && !s.screen && !s.returning;
    const spots = on ? look.spots() : [];
    for (const i of shown.values()) i.hidden = true;
    for (const { part, x, y } of spots) {
      let i = shown.get(part);
      if (!i) {
        i = rings.appendChild(document.createElement('i'));
        i.dataset.part = part;
        shown.set(part, i);
      }
      i.hidden = false;
      i.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
    }
  }

  // ---- Back. Each open layer (a page; a book open on the shelf) is one entry of the history, pushed in the tap that opened it
  // (a browser passes over an entry made without one). Closed by its own button, the entry is taken back.
  const depth = () => (s.screen ? 1 + (s.screen === 'projects' && pages.projects.book() !== null ? 1 : 0) : 0);
  let pushed = history.state?.pp ?? 0; // a reload keeps the entry of a page that was open, and not the page: sync() below takes it back
  let unwinding = false; // we asked the browser to go back, and it has not yet
  function sync() {
    if (unwinding) return;
    const want = depth();
    if (want > pushed && s.touch) {
      while (pushed < want) history.pushState({ pp: ++pushed }, '');
    } else if (want < pushed) {
      unwinding = true;
      const n = pushed - want;
      pushed = want;
      history.go(-n);
    }
  }
  document.addEventListener('click', sync);
  addEventListener('keydown', sync);
  addEventListener('popstate', (e) => {
    if (unwinding) { unwinding = false; sync(); return; }
    const at = e.state?.pp ?? 0;
    if (at > pushed) { // Forward, to a page that was closed: it stays closed
      unwinding = true;
      history.go(pushed - at);
      return;
    }
    while (depth() > at) {
      const page = pages[s.screen];
      if (s.screen === 'projects' && page.book() !== null) page.closeBook();
      else if (page.isOpen()) page.close(false);
      else look.closePage(); // the view is still on its way in
    }
    pushed = at;
  });

  sync();

  return { update };
}
