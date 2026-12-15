// The loader. The start card is on the page from the first paint, with its button disabled and counting the
// build in a bar along its bottom edge; when the scene is up the button turns into "Look around". The card
// is the loader, so nothing jumps when it is done.

// Let the browser draw what has changed, so far: a frame, then a task after it. A tab nobody is looking at gets
// no frames, so there it does not wait at all.
export function paint() {
  if (document.hidden) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, 250); // a frame that never comes
    requestAnimationFrame(() => setTimeout(() => { clearTimeout(timer); resolve(); }));
  });
}

export function buildLoader(ui) {
  let shown = 0;
  let state = 'loading'; // 'loading', 'ready' or 'failed'
  const idle = () => ui.go.removeAttribute('aria-busy');

  return {
    // Whether the scene is up; the keys and the mouse do nothing before that, or after a failure.
    ready: () => state === 'ready',
    // Say what is being built and how much of the build is done, 0 to 1; the bar only ever moves forward.
    async step(label, done) {
      shown = Math.max(shown, Math.min(1, Math.max(0, done)));
      ui.go.textContent = label;
      ui.go.style.setProperty('--p', String(shown));
      await paint();
    },
    // The scene is on screen.
    finish() {
      state = 'ready';
      shown = 1;
      ui.go.style.setProperty('--p', '1');
      ui.go.textContent = 'Look around';
      idle();
      ui.go.disabled = false;
      ui.cam.hidden = false;
    },
    // The build failed: say so, and let the button reload the page (reload: false for a browser that cannot draw
    // the scene at all, where a reload would not help and there is no button).
    fail(message, { reload = true } = {}) {
      state = 'failed';
      ui.text.textContent = message;
      ui.hint.hidden = true; // the keys are for a scene that is not there
      idle();
      ui.card.hidden = false;
      if (!reload) {
        ui.go.hidden = true;
        return;
      }
      ui.go.textContent = 'Reload page';
      ui.go.disabled = false;
      ui.go.addEventListener('click', () => location.reload());
    },
  };
}
