// Run:  node tests/loader.mjs      (no browser)
//
// The loader (src/loader.js): the start card's button counts the build, and turns into "Look around" when the
// scene is up; when the build fails it says so and reloads the page. Read back from a stand-in for the page.
import assert from 'node:assert/strict';

let reloads = 0;
globalThis.location = { reload: () => { reloads++; } };
globalThis.document = { hidden: false };
globalThis.requestAnimationFrame = (f) => setTimeout(f, 0);
const { buildLoader, paint } = await import('../src/loader.js');

let checks = 0;
const test = async (name, fn) => { await fn(); checks++; console.log(`ok   ${name}`); };

function page() {
  const attrs = new Map([['aria-busy', 'true']]);
  const vars = new Map();
  const clicks = [];
  return {
    go: {
      textContent: 'Loading', disabled: true, hidden: false,
      style: { setProperty: (k, v) => vars.set(k, v) },
      removeAttribute: (k) => attrs.delete(k),
      addEventListener: (type, fn) => clicks.push(fn),
    },
    cam: { hidden: true }, card: { hidden: false }, hint: { hidden: false }, text: { textContent: 'Move the mouse to look around.' },
    attrs, vars, clicks,
  };
}

await test('a step says what is being built and how far along it is, and the button stays disabled and busy', async () => {
  const ui = page();
  await buildLoader(ui).step('Laying the road', 0.25);
  assert.equal(ui.go.textContent, 'Laying the road');
  assert.equal(ui.vars.get('--p'), '0.25');
  assert.equal(ui.go.disabled, true);
  assert.equal(ui.attrs.get('aria-busy'), 'true');
  assert.equal(ui.cam.hidden, true);
});

await test('the bar only moves forward and stays between 0 and 1', async () => {
  const ui = page();
  const loading = buildLoader(ui);
  const seen = [];
  for (const done of [0.2, 0.1, 0.5, -3, 7, 0.9]) {
    await loading.step('x', done);
    seen.push(Number(ui.vars.get('--p')));
  }
  assert.deepEqual(seen, [0.2, 0.2, 0.5, 0.5, 1, 1]);
});

await test('when the scene is up the button says Look around, is enabled, no longer busy, and the camera button shows', async () => {
  const ui = page();
  const loading = buildLoader(ui);
  await loading.step('Getting ready', 0.6);
  loading.finish();
  assert.equal(ui.go.textContent, 'Look around');
  assert.equal(ui.go.disabled, false);
  assert.equal(ui.attrs.has('aria-busy'), false);
  assert.equal(ui.vars.get('--p'), '1');
  assert.equal(ui.cam.hidden, false);
});

await test('a failed build says so on the card, and the button reloads the page', async () => {
  const ui = page();
  const loading = buildLoader(ui);
  await loading.step('Building the car', 0.2);
  ui.card.hidden = true;
  loading.fail('The scene could not be built. Reload the page to try again.');
  assert.equal(ui.text.textContent, 'The scene could not be built. Reload the page to try again.');
  assert.equal(ui.go.textContent, 'Reload page');
  assert.equal(ui.go.disabled, false);
  assert.equal(ui.attrs.has('aria-busy'), false);
  assert.equal(ui.card.hidden, false);
  assert.equal(ui.cam.hidden, true, 'the camera button shows for a scene that is not there');
  assert.equal(ui.hint.hidden, true, 'the card still explains keys for a scene that is not there');
  assert.equal(ui.clicks.length, 1);
  ui.clicks[0]();
  assert.equal(reloads, 1);
});

await test('the scene answers keys and clicks only once it is up: not while building, not after a failure', async () => {
  const ui = page();
  const loading = buildLoader(ui);
  assert.equal(loading.ready(), false, 'ready before anything was built');
  await loading.step('Getting ready', 0.9);
  assert.equal(loading.ready(), false, 'ready while still building');
  loading.finish();
  assert.equal(loading.ready(), true);
  const failed = buildLoader(page());
  failed.fail('The scene could not be built. Reload the page to try again.');
  assert.equal(failed.ready(), false, 'ready after a failure');
});

await test('a browser that cannot draw gets its message, with no button and no keys to explain', async () => {
  const ui = page();
  const loading = buildLoader(ui);
  await loading.step('Painting the sky', 0);
  loading.fail('This page needs WebGL, and this browser has it turned off.', { reload: false });
  assert.equal(ui.text.textContent, 'This page needs WebGL, and this browser has it turned off.');
  assert.equal(ui.go.hidden, true);
  assert.equal(ui.hint.hidden, true);
  assert.equal(ui.card.hidden, false);
  assert.equal(ui.attrs.has('aria-busy'), false);
  assert.equal(ui.clicks.length, 0, 'a reload was wired to a button that is not there');
  assert.equal(loading.ready(), false);
});

await test('paint waits for a frame and a task after it, so what changed has been drawn', async () => {
  const order = [];
  const real = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = (f) => setTimeout(() => { order.push('frame'); f(); }, 5);
  await paint().then(() => order.push('resolved'));
  globalThis.requestAnimationFrame = real;
  assert.deepEqual(order, ['frame', 'resolved']);
});

await test('paint does not wait for a frame in a tab nobody is looking at, and gives up on a frame that never comes', async () => {
  const real = globalThis.requestAnimationFrame;
  let asked = 0;
  globalThis.requestAnimationFrame = () => { asked++; };
  document.hidden = true;
  await paint();
  assert.equal(asked, 0, 'a hidden tab asked for a frame');
  document.hidden = false;
  const start = Date.now();
  const gaveUp = await Promise.race([paint().then(() => true), new Promise((resolve) => setTimeout(() => resolve(false), 1500))]);
  assert.ok(gaveUp, 'paint went on waiting for a frame that never came');
  assert.ok(Date.now() - start >= 200 && Date.now() - start < 1000, `gave up after ${Date.now() - start} ms`);
  globalThis.requestAnimationFrame = real;
});

console.log(`${checks} checks passed`);
