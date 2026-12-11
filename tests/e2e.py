"""End-to-end tests T1 and T3-T9 from SPEC.md, on dist/index.html in the installed Chrome.

Run:  uv run --with playwright --with pillow python tests/e2e.py [--headed] [--shots DIR] [T1 T4 ...]
Prints one PASS or FAIL line per check and a summary; exits 1 on any failure.
"""
import io
import math
import os
import sys

from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
URL = 'file://' + os.path.join(ROOT, 'dist', 'index.html')
args = sys.argv[1:]
HEADED = '--headed' in args
SHOTS = args[args.index('--shots') + 1] if '--shots' in args else os.path.join(ROOT, 'tests', 'shots')
ONLY = {a for a in args if a.startswith('T')}
os.makedirs(SHOTS, exist_ok=True)
results = []


def check(name, ok, detail=''):
    results.append((name, bool(ok)))
    print(('PASS ' if ok else 'FAIL ') + name + (f'  ({detail})' if detail else ''), flush=True)


def open_page(browser, init=None, scale=1):
    ctx = browser.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=scale)
    if init:
        ctx.add_init_script(init)
    pg = ctx.new_page()
    logs = []
    pg.on('console', lambda m: logs.append(f'{m.type}: {m.text}') if m.type in ('error', 'warning') else None)
    pg.on('pageerror', lambda e: logs.append(f'pageerror: {e}'))
    pg.goto(URL)
    pg.wait_for_function('window.__pp', timeout=20000)
    pg.wait_for_timeout(800)
    return ctx, pg, logs


def info(pg):
    return pg.evaluate('__pp.info()')


def colours(png, box=None):
    im = Image.open(io.BytesIO(png)).convert('RGB')
    if box:
        im = im.crop(box)
    raw = im.resize((160, 100)).tobytes()
    return len({raw[i:i + 3] for i in range(0, len(raw), 3)})


def find(pg, part):
    """The yaw and pitch (degrees) at which the centre ray hits `part`, found by a scan through the hooks."""
    for pitch in range(-50, 71, 3):
        for yaw in range(-90, 91, 3):
            pg.evaluate(f'__pp.look({yaw}, {pitch}); __pp.step(1/60)')
            if info(pg)['hovered'] == part:
                return yaw, pitch
    return None


def turn_to(pg, yaw, pitch):
    """Reach a look direction by real mouse movement (0.0022 rad per pixel)."""
    i = info(pg)
    dx = math.radians(yaw - i['yaw']) / 0.0022
    dy = -math.radians(pitch - i['pitch']) / 0.0022
    pg.mouse.move(720 + dx, 450 + dy, steps=8)
    pg.wait_for_timeout(150)


def wants(t):
    return not ONLY or t in ONLY


def run(p):
    browser = p.chromium.launch(channel='chrome', headless=not HEADED,
                                args=['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'])

    if wants('T1'):
        ctx, pg, logs = open_page(browser)
        i = info(pg)
        shot = pg.screenshot()
        check('T1 no console errors or warnings', not logs, '; '.join(logs[:3]))
        check('T1 the card shows', i['card'] and pg.is_visible('#card'))
        check('T1 the canvas is not blank', colours(shot) > 200, f"{colours(shot)} colours")
        check('T1 both shader patches applied', all(i['patches'].values()), str(i['patches']))
        check('T1 car inside the full-strength shadow zone', max(i['shadowCoord']) < 0.8, str(i['shadowCoord']))
        ctx.close()

    if wants('T3'):
        ctx, pg, logs = open_page(browser)
        pg.evaluate('__pp.freeze(true); __pp.step(120); __pp.skip(36000); __pp.step(120)')
        i = info(pg)
        jumps = i['chunks']['jumps']
        check('T3 chunks jumped', len(jumps) > 0, f"{len(jumps)} logged")
        check('T3 every jump left from >= 660 m and landed >= 600 m',
              all(j['left'] >= 660 - 1e-6 and j['landed'] >= 600 - 1e-6 for j in jumps), str(jumps[-3:]))
        check('T3 wall offset in [0, 60)', 0 <= i['wallOffset'] < 60, str(i['wallOffset']))
        check('T3 trees ahead and behind', i['chunks']['min'] <= -600 and i['chunks']['max'] >= 600,
              f"{i['chunks']['min']:.0f}..{i['chunks']['max']:.0f}")
        check('T3 texture offsets in [0, 1)', all(0 <= v < 1 for v in i['textureOffsets']), str(i['textureOffsets']))
        pg.evaluate("document.getElementById('card').hidden = true; __pp.look(0, -4); __pp.step(1/60)")
        a = pg.screenshot(path=os.path.join(SHOTS, 't3-ahead.png'))
        pg.evaluate('__pp.look(-22, 18); __pp.step(1/60)')
        pg.screenshot(path=os.path.join(SHOTS, 't3-rearmirror.png'))
        check('T3 ten hours later the view still draws', colours(a) > 200)
        check('T3 no console errors or warnings', not logs, '; '.join(logs[:3]))
        ctx.close()

    if wants('T4') or wants('T6'):
        ctx, pg, logs = open_page(browser)
        pg.click('#go')
        pg.wait_for_timeout(400)
        i = info(pg)
        locked = i['looking'] == 'locked'
        if wants('T4'):
            check('T4 "Look around" gives the lock and hides the card', locked and not i['card'], i['looking'])
        if locked and wants('T4'):
            pg.mouse.move(720, 450)
            y0 = info(pg)['yaw']
            pg.mouse.move(820, 450, steps=5)
            pg.wait_for_timeout(100)
            y1 = info(pg)['yaw']
            check('T4 mouse turns the head at 0.0022 rad per px', abs((y1 - y0) - 12.6) < 1.0, f"{y1 - y0:.1f} deg for 100 px")
            pg.mouse.move(820 + 3000, 450 - 3000, steps=10)
            pg.wait_for_timeout(100)
            i = info(pg)
            check('T4 clamps at +90 yaw and +70 pitch', i['yaw'] == 90 and i['pitch'] == 70, f"{i['yaw']}, {i['pitch']}")
            for part, key, secs, shot in (('crank', 'window', 3.2, None), ('visor', 'visor', 0.7, 't4-makeup.png')):
                pg.evaluate('__pp.freeze(true)')
                target = find(pg, part)
                pg.evaluate('__pp.look(0, 0); __pp.freeze(false)')
                if not target:
                    check(f'T4 the {part} can be found', False)
                    continue
                pg.mouse.move(720, 450)
                turn_to(pg, *target)
                i = info(pg)
                ring = pg.evaluate("document.getElementById('dot').classList.contains('on')")
                check(f'T4 the {part} lights and the dot rings', i['hovered'] == part and ring, f"{i['hovered']} at {target}")
                pg.evaluate('__pp.freeze(true)')
                pg.mouse.down()
                pg.mouse.up()
                pg.evaluate(f'__pp.step({secs})')
                opened = info(pg)[key]
                pg.mouse.down()
                pg.mouse.up()
                pg.evaluate(f'__pp.step({secs})')
                closed = info(pg)[key]
                check(f'T4 a real click opens the {part}, another closes it', opened == 1 and closed == 0, f"{opened}, {closed}")
                if shot:
                    pg.mouse.down()
                    pg.mouse.up()
                    pg.evaluate(f'__pp.step({secs}); __pp.look(0, 12); __pp.step(1/60)')
                    pg.screenshot(path=os.path.join(SHOTS, shot))
                    pg.evaluate(f'__pp.visorTo(0); __pp.step(1/60)')
                pg.evaluate('__pp.freeze(false)')
            pg.keyboard.press('Escape')
            pg.wait_for_timeout(300)
            how = 'Esc'
            if info(pg)['looking'] == 'locked':
                pg.evaluate('document.exitPointerLock()')
                pg.wait_for_timeout(300)
                how = "the browser's own unlock"
            i = info(pg)
            check('T4 leaving the lock shows the card', i['card'] and i['looking'] == 'idle', how)
            disabled = pg.evaluate("document.getElementById('go').disabled")
            pg.wait_for_timeout(1600)
            enabled = not pg.evaluate("document.getElementById('go').disabled")
            check('T4 the button is disabled for 1.5 s after an unlock', disabled and enabled)
            pg.click('#go')
            pg.wait_for_timeout(400)
            check('T4 then a real click locks again', info(pg)['looking'] == 'locked')
            pg.evaluate('document.exitPointerLock()')
            pg.wait_for_timeout(1700)
        elif wants('T4'):
            check('T4 interactions under a lock', False, 'this browser refused the lock; run with --headed')
        if wants('T6'):
            pg.keyboard.press('c')
            pg.wait_for_timeout(100)
            a = info(pg)['mode'], pg.inner_text('#cam')
            pg.evaluate('__pp.freeze(true); __pp.step(2)')
            off = info(pg)['chaseOffset']
            y0 = info(pg)['yaw']
            pg.mouse.move(200, 200, steps=5)
            pg.mouse.down(); pg.mouse.move(500, 300, steps=5); pg.mouse.up()
            pg.evaluate('__pp.step(1/60)')
            y1 = info(pg)['yaw']
            pg.click('#cam')
            pg.wait_for_timeout(100)
            b = info(pg)['mode'], pg.inner_text('#cam')
            check('T6 C and the button switch modes and swap the label',
                  a == ('chase', 'Passenger seat') and b == ('fp', 'Behind the car'), f"{a} {b}")
            check('T6 chase cam within 10 % of 6 m back and 2.5 m up',
                  abs(off[2] - 6) <= 0.6 and abs(off[1] - 2.5) <= 0.25, str(off))
            check('T6 mouse in chase changes nothing', y0 == y1)
            pg.evaluate('__pp.freeze(false)')
            pg.keyboard.press('c'); pg.keyboard.press('c')
            pg.wait_for_timeout(100)
            check('T6 load, C, C: the card shows', info(pg)['card'])
            pg.click('#go'); pg.wait_for_timeout(400)
            pg.keyboard.press('c'); pg.wait_for_timeout(100)
            pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
            if info(pg)['looking'] == 'locked':
                pg.evaluate('document.exitPointerLock()'); pg.wait_for_timeout(300)
            pg.keyboard.press('c'); pg.wait_for_timeout(100)
            i = info(pg)
            check('T6 look, C, Esc, C: the card shows', i['card'] and i['mode'] == 'fp', f"{i['mode']} {i['looking']}")
            check('T6 no console errors or warnings', not logs, '; '.join(logs[:3]))
        ctx.close()

    if wants('T5'):
        styles = {
            'Chrome style (rejects)': "HTMLCanvasElement.prototype.requestPointerLock = function () { return Promise.reject(new DOMException('no', 'NotAllowedError')); };",
            'Safari style (event)': "HTMLCanvasElement.prototype.requestPointerLock = function () { setTimeout(() => document.dispatchEvent(new Event('pointerlockerror')), 0); };",
        }
        for label, init in styles.items():
            ctx, pg, logs = open_page(browser, init)
            pg.click('#go')
            pg.wait_for_timeout(200)
            check(f'T5 {label}: refusal starts drag', info(pg)['looking'] == 'drag', info(pg)['looking'])
            y0 = info(pg)['yaw']
            pg.mouse.move(720, 450); pg.mouse.down(); pg.mouse.move(820, 450, steps=5); pg.mouse.up()
            pg.wait_for_timeout(100)
            check(f'T5 {label}: a real drag turns the head', abs(info(pg)['yaw'] - y0 - 12.6) < 1.0, f"{info(pg)['yaw'] - y0:.1f}")
            pg.mouse.move(720, 450)
            pg.evaluate('__pp.freeze(true)')
            target = find(pg, 'crank')
            pg.evaluate('__pp.freeze(false)')
            pg.mouse.move(700, 440); pg.mouse.move(720, 450)
            pg.wait_for_timeout(150)
            pg.evaluate('__pp.freeze(true)')
            pg.mouse.down(); pg.mouse.up()
            pg.evaluate('__pp.step(3.2)')
            check(f'T5 {label}: a real click on the crank opens the window', info(pg)['window'] == 1, str(target))
            pg.evaluate('__pp.freeze(false)')
            pg.keyboard.press('Escape'); pg.wait_for_timeout(100)
            check(f'T5 {label}: Esc brings the card back', info(pg)['card'])
            check(f'T5 {label}: no console errors', not [l for l in logs if not l.startswith('warning')], '; '.join(logs[:3]))
            ctx.close()

    if wants('T7'):
        ctx, pg, logs = open_page(browser)
        pg.evaluate('__pp.freeze(true)')
        wheels, bodies, steers = set(), set(), []
        for _ in range(60):
            pg.evaluate('__pp.step(1)')
            i = info(pg)
            wheels.add(i['wheel']); bodies.add(tuple(i['body'])); steers.append(i['steer'])
        d = i['driver']
        check('T7 the wheels turn', len(wheels) > 30, f"{len(wheels)} distinct angles")
        check('T7 the body offsets vary', len(bodies) > 30)
        check('T7 the driver looks at three or more targets', len(d['visits']) >= 3, str(d['visits']))
        check('T7 steering varies within +-3 deg', max(map(abs, steers)) <= 3 and len(set(steers)) > 10,
              f"{min(steers)}..{max(steers)}")
        check('T7 the needle sits at 80 km/h', i['needle'] == 27, f"{i['needle']} deg")
        pg.evaluate('__pp.windowTo(0); __pp.step(6)')
        shut = info(pg)['hair']
        pg.evaluate('__pp.windowTo(1); __pp.step(6)')
        open_ = info(pg)['hair']
        check('T7 hair sways more with the window open', open_ > shut * 2, f"{shut} -> {open_}")
        ctx.close()

    if wants('T8'):
        ctx, pg, logs = open_page(browser)
        pg.evaluate("document.getElementById('card').hidden = true; __pp.look(-22, 18)")
        r0 = info(pg)['mirrors']['rear']['renders']
        pg.wait_for_timeout(500)
        r1 = info(pg)['mirrors']['rear']['renders']
        pg.screenshot(path=os.path.join(SHOTS, 't8-rearmirror.png'))
        check('T8 fp: the rear-view mirror renders while looked at', r1 > r0, f"{r0} -> {r1}")
        pg.evaluate('__pp.look(85, -10)')
        pg.wait_for_timeout(200)
        r2 = info(pg)['mirrors']['rear']['renders']
        pg.wait_for_timeout(500)
        r3 = info(pg)['mirrors']['rear']['renders']
        check('T8 fp: looking away it stays still', r3 == r2, f"{r2} -> {r3}")
        pg.evaluate("__pp.mode('chase')")
        pg.wait_for_timeout(1500)
        m0 = info(pg)['mirrors']
        pg.wait_for_timeout(500)
        m1 = info(pg)['mirrors']
        check('T8 chase: the rear-view mirror renders', m1['rear']['renders'] > m0['rear']['renders'])
        check('T8 chase: the shut makeup mirror stays still', m1['makeup']['renders'] == m0['makeup']['renders'])
        ctx.close()

    if wants('T9'):
        ctx, pg, logs = open_page(browser, scale=2)
        pg.evaluate("document.getElementById('card').hidden = true")
        for label, setup in (('ahead', '__pp.look(0, -4)'), ('chase', "__pp.mode('chase')")):
            pg.evaluate(setup)
            pg.wait_for_timeout(3000)
            i = info(pg)
            fps = pg.evaluate('__pp.fps()')
            print(f"     T9 {label}: {fps:.1f} fps, pixel ratio {i['pixelRatio']}, view calls {i['calls']}, "
                  f"frame calls {i['frameCalls']}, frame triangles {i['frameTriangles']}", flush=True)
            check(f'T9 {label}: draw calls within 400', i['calls'] <= 400, str(i['calls']))
            check(f'T9 {label}: at least 55 fps', fps >= 55, f"{fps:.1f}")
        ctx.close()

    browser.close()


with sync_playwright() as p:
    run(p)
failed = [n for n, ok in results if not ok]
print(f"\n{len(results) - len(failed)} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
