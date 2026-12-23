"""End-to-end tests T1, T3-T9 and T11-T30, on dist/index.html in the installed Chrome.

Run:  uv run --with playwright --with pillow python tests/e2e.py [--headed] [--shots DIR] [T1 T4 ...]
Prints one PASS or FAIL line per check and a summary; exits 1 on any failure.
"""
import colorsys
import io
import math
import os
import re
import shutil
import statistics
import subprocess
import sys
from urllib.parse import urljoin
from urllib.request import urlopen

from PIL import Image, ImageFont, ImageChops, ImageStat
from playwright.sync_api import TimeoutError as PlaywrightTimeout
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGE = os.environ.get('PP_URL') or 'file://' + os.path.join(ROOT, 'dist', 'index.html')  # PP_URL: another build, for the mutation checks
# A visit picks its scene at random, and every group but T28 to T30 looks at the day: so they ask for it by name.
URL = PAGE + ('&' if '?' in PAGE else '?') + 'scene=day'
args = sys.argv[1:]
HEADED = '--headed' in args
SHOTS = args[args.index('--shots') + 1] if '--shots' in args else os.path.join(ROOT, 'tests', 'shots')
ONLY = {a for a in args if a.startswith('T')}
os.makedirs(SHOTS, exist_ok=True)
results = []


def about_flag(text):
    """ABOUT_APPROVED as src/content.js sets it: True once the owner has read the facts and said yes (about.md then carries them and the About page offers its card), False until then, None if the line cannot be read."""
    m = re.search(r'ABOUT_APPROVED = (true|false);', text)
    return None if m is None else m.group(1) == 'true'


def timeline_probe(pg):
    """What the Timeline tab shows, measured in the page: the road, the year pills, the car, the finish line, every sign and bar, and the scroll box.
    With no road drawn the answer is all zeros and empty, so each check fails on its own line instead of one exception ending the run."""
    if not pg.evaluate("!!document.querySelector('.chart .asph')"):
        return {'road': [0] * 4, 'centreY': 0, 'car': [0, 0], 'finish': [0, 0], 'years': [], 'nWork': 0, 'nStudy': 0, 'workAboveRoad': False, 'studyBelowRoad': False,
                'signOverlaps': -1, 'barUnderSign': False, 'bars': [], 'now': '', 'scroll': {'w': 0, 'c': 0, 'left': 0, 'tab': -1, 'role': None}, 'hint': None,
                'sheet': [0] * 4, 'docW': [0, 1], 'carShown': False, 'nowSignsShown': False}
    return pg.evaluate("""(() => {
      const q = (s) => [...document.querySelectorAll(s)], rc = (e) => e.getBoundingClientRect(), one = (s) => document.querySelector(s);
      const road = rc(one('.chart .asph')), car = rc(one('.chart .car')), centre = rc(one('.chart .centre')), fin = rc(one('.chart .finish'));
      const scroll = one('.tl-scroll'), sheet = rc(document.getElementById('about')), hint = one('#tl-hint');
      const sign = (e) => { const b = rc(e); return [Math.round(b.left * 10) / 10, Math.round(b.top * 10) / 10, Math.round(b.right * 10) / 10, Math.round(b.bottom * 10) / 10]; };
      const overlap = (l) => { let n = 0; for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) if (l[i][0] < l[j][2] && l[j][0] < l[i][2] && l[i][1] < l[j][3] && l[j][1] < l[i][3]) n++; return n; };
      const signs = q('.chart .sign').map(sign), bars = q('.chart .bar');
      return {
        road: [road.left, road.top, road.right, road.bottom], centreY: centre.top, car: [(car.left + car.right) / 2, (car.top + car.bottom) / 2], finish: [fin.left, fin.right],
        years: q('.chart .yr').map((e) => [e.textContent, (rc(e).left + rc(e).right) / 2, rc(e).top >= road.top && rc(e).bottom <= road.bottom]),
        nWork: q('.chart .sign.work').length, nStudy: q('.chart .sign.study').length,
        workAboveRoad: q('.chart .sign.work, .chart .bar.work').every((e) => rc(e).bottom <= road.top), studyBelowRoad: q('.chart .sign.study, .chart .bar.study').every((e) => rc(e).top >= road.bottom),
        signOverlaps: overlap(signs), barUnderSign: q('.chart .sign').every((e) => { const b = one('.chart .bar[data-i="' + e.dataset.i + '"]'); return b && Math.abs(rc(b).left - rc(e).left) <= 2; }),
        bars: bars.map((e) => [e.className, getComputedStyle(e).borderStyle]), now: one('#tl-now').textContent,
        scroll: { w: scroll.scrollWidth, c: scroll.clientWidth, left: Math.round(scroll.scrollLeft), tab: scroll.tabIndex, role: scroll.getAttribute('role') },
        hint: hint && !hint.hidden && getComputedStyle(hint).display !== 'none' ? hint.textContent : null,
        sheet: [sheet.left, sheet.top, sheet.right, sheet.bottom], docW: [document.documentElement.scrollWidth, innerWidth],
        carShown: car.right <= rc(scroll).right + 1 && car.left >= rc(scroll).left - 1,
        nowSignsShown: q('.chart .sign[data-now]').length === 2 && q('.chart .sign[data-now]').every((e) => rc(e).left >= rc(scroll).left - 1 && rc(e).right <= rc(scroll).right + 1),
      };
    })()""")


def check(name, ok, detail=''):
    results.append((name, bool(ok)))
    print(('PASS ' if ok else 'FAIL ') + name + (f'  ({detail})' if detail else ''), flush=True)


def open_page(browser, init=None, scale=1, url=None):
    ctx = browser.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=scale)
    if init:
        ctx.add_init_script(init)
    pg = ctx.new_page()
    logs = []
    pg.on('console', lambda m: logs.append(f'{m.type}: {m.text}') if m.type in ('error', 'warning') else None)
    pg.on('pageerror', lambda e: logs.append(f'pageerror: {e}'))
    pg.goto(url or URL)
    pg.wait_for_function('window.__pp', timeout=20000)
    pg.wait_for_timeout(800)
    return ctx, pg, logs


# What the start card shows: the id of every child that is drawn (a hidden one has no box).
CARD_SHOWS = "[...document.getElementById('card').children].filter((e) => e.getClientRects().length).map((e) => e.id || e.tagName)"


def corr(a, b):
    """Pearson correlation of two equally long lists."""
    n = len(a)
    ma, mb = sum(a) / n, sum(b) / n
    den = math.sqrt(sum((x - ma) ** 2 for x in a) * sum((y - mb) ** 2 for y in b))
    return sum((x - ma) * (y - mb) for x, y in zip(a, b)) / den if den else 0.0


def info(pg):
    return pg.evaluate('__pp.info()')


def esc_ink(png, corners):
    """The words on the glove box lid, "Press [Esc] to free your cursor", read off a picture inside the rectangle `corners` (top left, top right, bottom left,
    bottom right, in px) that the page says they fill: whether there are letters at all, the contrast ratio of the letters against the lid, whether they read in
    order (six groups of ink with the key, a filled block taller than the small letters, second), and the right way up (the first letter, a P, carries its bowl
    at the top)."""
    img = Image.open(io.BytesIO(png)).convert('RGB')
    x0, y0 = max(0, min(c[0] for c in corners) + 1), max(0, min(c[1] for c in corners) + 1)
    x1, y1 = min(img.width, max(c[0] for c in corners) - 1), min(img.height, max(c[1] for c in corners) - 1)
    out = {'rect': [x0, y0, x1, y1], 'letters': False, 'contrast': 0.0, 'upright': False, 'order': False}
    if x1 - x0 < 60 or y1 - y0 < 8:
        return out
    crop = img.crop((x0, y0, x1, y1))
    w, h = crop.size
    px = crop.load()
    grey = [[0.2126 * px[x, y][0] + 0.7152 * px[x, y][1] + 0.0722 * px[x, y][2] for x in range(w)] for y in range(h)]
    flat = sorted(v for row in grey for v in row)
    lid, top = flat[int(len(flat) * 0.4)], flat[int(len(flat) * 0.95)]
    if top - lid < 40:
        return out
    ink = [[1 if grey[y][x] > lid + 0.45 * (top - lid) else 0 for x in range(w)] for y in range(h)]

    def rel(rgb):
        v = [c / 255 for c in rgb]
        v = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in v]
        return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]
    mean = lambda l: tuple(sum(p[i] for p in l) / len(l) for i in range(3))
    heart = [px[x, y] for y in range(h) for x in range(w) if grey[y][x] >= lid + 0.75 * (top - lid)]
    ground = [px[x, y] for y in range(h) for x in range(w) if grey[y][x] <= lid + 4]
    li, lg = rel(mean(heart)), rel(mean(ground))
    out.update(letters=True, contrast=round((max(li, lg) + 0.05) / (min(li, lg) + 0.05), 2))
    cols = [sum(ink[y][x] for y in range(h)) for x in range(w)]
    xs = [x for x in range(w) if cols[x]]
    # A space is a run of empty columns wider than the gap between two letters of a word.
    wide = max(3, int((xs[-1] - xs[0] + 1) * 0.02))
    groups, start, last = [], xs[0], xs[0]
    for x in xs[1:]:
        if x - last > wide:
            groups.append((start, last))
            start = x
        last = x
    groups.append((start, last))

    def rows(a, b):
        found = [y for y in range(h) if any(ink[y][a:b + 1])]
        return found[0], found[-1]
    out['groups'] = [b - a + 1 for a, b in groups]
    if len(groups) == 6:
        a, b = groups[1]
        t, f = rows(a, b)
        fill = sum(ink[y][x] for y in range(t, f + 1) for x in range(a, b + 1)) / ((b - a + 1) * (f - t + 1))
        small = rows(*groups[2])  # "to"
        out['order'] = fill > 0.55 and f - t > 1.15 * (small[1] - small[0])
        out['key'] = [round(fill, 2), f - t + 1, small[1] - small[0] + 1]
        a = groups[0][0]
        b = a + max(4, int((groups[0][1] - a + 1) * 0.2))  # the P
        t, f = rows(a, b)
        half = (t + f + 1) // 2
        head, foot = sum(sum(ink[y][a:b]) for y in range(t, half)), sum(sum(ink[y][a:b]) for y in range(half, f + 1))
        out['upright'] = head > 1.15 * foot
        out['P'] = [head, foot]
    return out


ESC_TEXT = 'Press Esc to free your cursor'
ESC = '__pp.escWords?.() ?? null'


def visor_ink(png, corners, text):
    """The words `text` on the passenger's sun visor, read off a picture inside the rectangle `corners` (top left, top right, bottom left, bottom right, in px) that the
    page says they fill: whether there are letters at all (lighter than the cloth by 25 levels or more), the contrast ratio of the letters against the cloth, whether they
    stand the right way up (the line has more letters that reach up than hang down, so more ink lies above the small letters than below them) and read left to right (the
    gaps between the words fall where the text puts them: found from the lengths of the words, which every typeface keeps within a few percent)."""
    img = Image.open(io.BytesIO(png)).convert('RGB')
    x0, y0 = max(0, min(c[0] for c in corners) + 2), max(0, min(c[1] for c in corners) + 2)
    x1, y1 = min(img.width, max(c[0] for c in corners) - 2), min(img.height, max(c[1] for c in corners) - 2)
    out = {'letters': False, 'contrast': 0.0, 'upright': False, 'words': False}
    if x1 - x0 < 20 or y1 - y0 < 6:
        return out
    crop = img.crop((x0, y0, x1, y1))
    w, h = crop.size
    px = crop.load()
    light = [[0.2126 * px[x, y][0] + 0.7152 * px[x, y][1] + 0.0722 * px[x, y][2] for x in range(w)] for y in range(h)]
    flat = sorted(v for row in light for v in row)
    cloth, top = flat[len(flat) // 2], flat[int(len(flat) * 0.97)]
    if top - cloth < 25:
        return out
    ink = [[1 if light[y][x] > cloth + 0.5 * (top - cloth) else 0 for x in range(w)] for y in range(h)]
    cols = [sum(ink[y][x] for y in range(h)) for x in range(w)]
    rows = [sum(r) for r in ink]
    xs = [x for x in range(w) if cols[x]]
    if not xs:
        return out
    a, b = xs[0], xs[-1]
    mean = lambda l: tuple(sum(p[i] for p in l) / len(l) for i in range(3))
    li = lum(mean([px[x, y] for y in range(h) for x in range(w) if light[y][x] >= cloth + 0.8 * (top - cloth)]))  # the heart of the letters
    lg = lum(mean([px[x, y] for y in range(h) for x in range(w) if light[y][x] <= cloth + 6]))
    out.update(letters=True, contrast=round((max(li, lg) + 0.05) / (min(li, lg) + 0.05), 2))
    # The rows of the small letters are the full ones; what reaches above them is weighed against what hangs below.
    full = [y for y in range(h) if rows[y] >= 0.5 * max(rows)]
    above, below = sum(rows[:full[0]]), sum(rows[full[-1] + 1:])
    out['upright'], out['reach'] = above > 1.3 * below, [above, below]
    wide = max(2, int((b - a + 1) * 0.012))
    gaps, run = [], 0
    for x in range(a, b + 1):
        if cols[x] == 0:
            run += 1
        else:
            if run >= wide:
                gaps.append((x - run / 2 - a) / (b - a + 1))
            run = 0
    font = ImageFont.load_default(100)
    total = font.getlength(text)
    want, k = [], 0
    for word in text.split(' ')[:-1]:
        k += len(word) + 1
        want.append((font.getlength(text[:k - 1]) + font.getlength(' ') / 2) / total)
    out['words'] = len(gaps) <= len(want) + 2 and all(any(abs(g - e) < 0.03 for g in gaps) for e in want)
    out['gaps'], out['want'] = [round(g, 3) for g in gaps], [round(e, 3) for e in want]
    return out


def visor_bare(pg):
    """With the view turned up to the shut passenger's visor: how far the lightest of the cloth under the dot stands above its middle shade, 0 to 255."""
    pg.evaluate(aimed('0.38, 1.297, 0.196'))
    pg.wait_for_timeout(1200)
    w, h = pg.viewport_size['width'], pg.viewport_size['height']
    l = sorted(Image.open(io.BytesIO(pg.screenshot())).convert('L').crop((w // 2 - 140, h // 2 + 10, w // 2 + 140, h // 2 + 30)).getdata())
    return l[int(len(l) * 0.97)] - l[len(l) // 2]


def cv_pages_follow(pg, n, tag):
    """In the open CV reader: bring each page to the top and read what the toolbar names, then go back to the top. Two checks, named with `tag`."""
    names = []
    for k in range(n):
        pg.evaluate(f"(() => {{ const p = document.querySelector('#cv-pane'), a = document.querySelectorAll('.cvpage')[{k}]; p.scrollTo(0, p.scrollTop + a.getBoundingClientRect().top - p.getBoundingClientRect().top); }})()")
        pg.wait_for_timeout(150)
        names.append(pg.inner_text('#cv-page'))
    pg.wait_for_function(f"document.querySelectorAll('.cvpage img')[{n - 1}].naturalWidth > 0", timeout=10000)
    check(f'{tag} the page count follows the scrolling: each page, brought to the top, is the one the toolbar names', names == [f'Page {k + 1} of {n}' for k in range(n)], str(names))
    pg.evaluate("document.querySelector('#cv-pane').scrollTo(0, 0)")
    pg.wait_for_timeout(150)
    check(f'{tag} and back at the top it says Page 1 again', pg.inner_text('#cv-page') == f'Page 1 of {n}', pg.inner_text('#cv-page'))


def sky_share(png):
    """The share of the top 500 px of a 1440 px wide picture that is open blue sky."""
    raw = Image.open(io.BytesIO(png)).convert('RGB').crop((0, 0, 1440, 500)).resize((360, 125)).tobytes()
    px = [raw[i:i + 3] for i in range(0, len(raw), 3)]
    return sum(1 for r, g, b in px if b > r + 40 and b > g + 10 and b > 140) / len(px)


def cover_shares(png):
    """How much of the picture each of the three book covers fills (percent): teal, mustard and maroon, by hue.
    The saturation and brightness floors leave out skin, trousers, shadow and grey."""
    im = Image.open(io.BytesIO(png)).convert('RGB').resize((500, 350))
    raw = im.tobytes()
    bands = {'teal': (197, 20), 'mustard': (40, 15), 'maroon': (332, 15)}
    count = dict.fromkeys(bands, 0)
    for i in range(0, len(raw), 3):
        h, sat, v = colorsys.rgb_to_hsv(raw[i] / 255, raw[i + 1] / 255, raw[i + 2] / 255)
        if sat < 0.35 or v < 0.2:
            continue
        for name, (centre, width) in bands.items():
            if min(abs(h * 360 - centre), 360 - abs(h * 360 - centre)) <= width:
                count[name] += 1
    return {name: 100 * n / (im.width * im.height) for name, n in count.items()}


def bright_patches(png, floor=150, wide=25):
    """How many separate bright patches (chrome) a horizontal band across the middle of the picture holds, each at least `wide`
    px across (a screw is narrower): a run of bright columns, with dark ones between it and the next."""
    im = Image.open(io.BytesIO(png)).convert('L')
    w, h = im.size
    band = im.crop((0, h // 2 - h // 14, w, h // 2 + h // 14))
    px = band.tobytes()
    bw, bh = band.size
    lit = [any(px[y * bw + x] >= floor for y in range(bh)) for x in range(bw)]
    runs, start = 0, None
    for x in range(bw + 1):
        on = x < bw and lit[x]
        if on and start is None:
            start = x
        if not on and start is not None:
            runs += (x - start) >= wide
            start = None
    return runs


def red_pixels(png, box, least=180):
    """How many pixels of a crop are plain red (the pointer on a knob)."""
    raw = Image.open(io.BytesIO(png)).convert('RGB').crop(box).tobytes()
    return sum(1 for i in range(0, len(raw), 3) if raw[i] >= least and raw[i + 1] <= min(80, raw[i] * 0.45) and raw[i + 2] <= min(80, raw[i] * 0.45))


def colours(png, box=None):
    im = Image.open(io.BytesIO(png)).convert('RGB')
    if box:
        im = im.crop(box)
    raw = im.resize((160, 100)).tobytes()
    return len({raw[i:i + 3] for i in range(0, len(raw), 3)})


def distinct(png, box):
    """How many different colours a crop holds, at the screen's own resolution (a flat pane has a handful).
    Not `colours`, which first scales to 160 x 100: on a crop of 45 px that invents blended colours."""
    im = Image.open(io.BytesIO(png)).convert('RGB').crop(box)
    raw = im.tobytes()
    return len({raw[i:i + 3] for i in range(0, len(raw), 3)})


def moved(a, b, tol=12):
    """The share of pixels (0 to 1) that differ by more than `tol` in some colour, between two pictures of one size."""
    pa, pb = Image.open(io.BytesIO(a)).convert('RGB').tobytes(), Image.open(io.BytesIO(b)).convert('RGB').tobytes()
    n = len(pa) // 3
    return sum(1 for i in range(n) if max(abs(pa[3 * i + k] - pb[3 * i + k]) for k in range(3)) > tol) / n


# The CV reader's look in one theme, read in the page: the contrast of its text and the lightness of its bar (CV_COLOURS), and, after each Tab, the focus ring
# on the control that has the focus and its contrast against what is round it (CV_RING).
CV_HELPERS = """
  const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgb = (c) => { cv.clearRect(0, 0, 1, 1); cv.fillStyle = '#000'; cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); const d = cv.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  const bgOf = (e) => { for (; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c[3] > 0.99) return c; } return [255, 255, 255, 1]; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return +((x + 0.05) / (y + 0.05)).toFixed(2); };
  const q = (s) => document.querySelector(s);
"""
CV_COLOURS = "() => {" + CV_HELPERS + """
  const text = (s) => ratio(rgb(getComputedStyle(q(s)).color), bgOf(q(s)));
  return { bar: +lum(bgOf(q('.cvbar'))).toFixed(3), name: text('#cv-name'), page: text('#cv-page'), zoom: text('#cv-zoom'), chip: text('.cvtab'), download: text('#cv-download') };
}"""
CV_RING = "() => {" + CV_HELPERS + """
  const e = document.activeElement, st = getComputedStyle(e);
  const name = e.id || (e.classList.contains('cvlink') ? 'link' : e.tagName);
  return { name, style: st.outlineStyle, width: st.outlineWidth, ratio: ratio(rgb(st.outlineColor), bgOf(name === 'cv-pane' ? e : e.parentElement)) };
}"""


def find(pg, part):
    """The yaw and pitch (degrees) at which the centre ray hits `part`, found by a scan through the hooks."""
    for pitch in range(-50, 71, 3):
        for yaw in range(-90, 91, 3):
            pg.evaluate(f'__pp.look({yaw}, {pitch}); __pp.step(1/60)')
            if info(pg)['hovered'] == part:
                return yaw, pitch
    return None


def centre_of(pg, part):
    """The middle of the part's hit region: `find`'s first hit sits at its edge, so average every direction within 4 degrees of it that also hits."""
    first = find(pg, part)
    if not first:
        return None
    hits = []
    for dp in range(-8, 9):
        for dy in range(-8, 9):
            yaw, pitch = first[0] + dy * 0.5, first[1] + dp * 0.5
            pg.evaluate(f'__pp.look({yaw}, {pitch}); __pp.step(1/60)')
            if info(pg)['hovered'] == part:
                hits.append((yaw, pitch))
    return (sum(h[0] for h in hits) / len(hits), sum(h[1] for h in hits) / len(hits))


def turn_to(pg, yaw, pitch):
    """Reach a look direction by real mouse movement (0.0022 rad per pixel)."""
    i = info(pg)
    dx = math.radians(yaw - i['yaw']) / 0.0022
    dy = -math.radians(pitch - i['pitch']) / 0.0022
    pg.mouse.move(720 + dx, 450 + dy, steps=8)
    pg.wait_for_timeout(150)


def title_ink(png, d, fov):
    """The gold lettering on the top book, in a picture taken straight down at it from `d` metres: how much gold there is, whether the
    letters stand the right way up (the P is taller than the s; the j's descender is below the line and its dot is lighter than its hook),
    and how many skin-coloured pixels lie in the strip the lettering stands in."""
    img = Image.open(io.BytesIO(png)).convert('RGB')
    per_m = 450 / (d * math.tan(math.radians(fov / 2)))
    # The letters reach 0.0151 m from the middle up and down and 0.055 m to either side, and the picture is turned a few degrees (the camera keeps the world's up).
    crop = (int(720 - 0.059 * per_m), int(450 - 0.0203 * per_m), int(720 + 0.059 * per_m), int(450 + 0.0203 * per_m))
    c = img.crop(crop)
    w, h = c.size
    px = c.load()
    ink = [[1 if (px[x, y][0] > 170 and px[x, y][1] > 140 and px[x, y][2] < 150 and px[x, y][0] > px[x, y][2] + 60) else 0 for x in range(w)] for y in range(h)]
    gold = sum(map(sum, ink))
    cols = [x for x in range(w) if any(ink[y][x] for y in range(h))]
    rows = [y for y in range(h) if any(ink[y])]
    upright = False
    if gold > 2000:
        x0, x1, y0, y1 = cols[0], cols[-1], rows[0], rows[-1]
        span = x1 - x0 + 1
        height = lambda a, b: (lambda ys: (max(ys) - min(ys) + 1) if ys else 0)([y for y in range(h) for x in range(x0 + int(span * a), x0 + int(span * b)) if ink[y][x]])
        cut = max(8, (y1 - y0 + 1) // 8)
        jx = range(x0 + int(span * 0.38), x0 + int(span * 0.52))
        dot = sum(ink[y][x] for y in range(y0, y0 + cut) for x in jx)
        hook = sum(ink[y][x] for y in range(y1 - cut + 1, y1 + 1) for x in jx)
        low_x = max((y, x) for y in range(h) for x in range(x0, x1 + 1) if ink[y][x])[1]
        upright = height(0, 0.15) - height(0.85, 1) >= 15 and 0.35 <= (low_x - x0) / span <= 0.55 and dot < hook
    f = img.crop((int(720 - 0.059 * per_m), int(450 - 0.0203 * per_m), int(720 + 0.059 * per_m), int(450 + 0.0203 * per_m))).tobytes()
    skin = sum(1 for i in range(0, len(f), 3) if f[i] > 190 and 150 < f[i + 1] < 215 and 160 < f[i + 2] < 225 and f[i] - f[i + 1] > 15 and f[i + 2] > f[i + 1] - 5)
    return {'gold': gold, 'upright': upright, 'skin': skin}


def gold_light(lit_png, other_png, d, fov):
    """The mean brightness (0-255) of the gold lettering, in the picture taken straight down at it from `d` metres and in a second
    picture from the same place: the pixels that are gold in the first are read in both."""
    per_m = 450 / (d * math.tan(math.radians(fov / 2)))
    box = (int(720 - 0.059 * per_m), int(450 - 0.0203 * per_m), int(720 + 0.059 * per_m), int(450 + 0.0203 * per_m))
    a = Image.open(io.BytesIO(lit_png)).convert('RGB').crop(box).tobytes()
    b = Image.open(io.BytesIO(other_png)).convert('RGB').crop(box).tobytes()
    luma = lambda f, i: 0.3 * f[i] + 0.59 * f[i + 1] + 0.11 * f[i + 2]
    at = [i for i in range(0, len(a), 3) if a[i] > 100 and a[i] > a[i + 1] and a[i] > a[i + 2] + 45]
    if not at:
        return 0.0, 0.0
    return sum(luma(a, i) for i in at) / len(at), sum(luma(b, i) for i in at) / len(at)


def wants(t):
    return not ONLY or t in ONLY


NO_LOCK = "HTMLCanvasElement.prototype.requestPointerLock = function () { return Promise.reject(new Error('no')); };"


def fresh(browser, w, h, init=None, scheme='light', reduced='no-preference', url=None, scale=1):
    """A page at the given size and colour setting, past the loader and the start card, looking. `url`: another build than dist/index.html."""
    ctx = browser.new_context(viewport={'width': w, 'height': h}, color_scheme=scheme, reduced_motion=reduced, device_scale_factor=scale)
    if init:
        ctx.add_init_script(init)
    pg = ctx.new_page()
    logs = []
    pg.on('console', lambda m: logs.append(f'{m.type}: {m.text}') if m.type in ('error', 'warning') else None)
    pg.on('pageerror', lambda e: logs.append(f'pageerror: {e}'))
    pg.goto(url or URL)
    pg.wait_for_function("window.__pp && document.getElementById('go').textContent === 'Look around'", timeout=60000)
    pg.wait_for_timeout(500)
    pg.click('#go')
    pg.wait_for_timeout(400)
    return ctx, pg, logs


def ask_driver(pg, w, h):
    """Aim at the driver's face and click: with the pointer free (no lock) the mouse sits in the middle of the view."""
    for _ in range(3):
        pg.evaluate("(() => { const a = __pp.aimAt(-0.38, 1.13, 0.5); __pp.look(a[0], a[1]); __pp.step(1/60); })()")
    pg.mouse.move(w // 2, h // 2)
    pg.evaluate('__pp.step(1/60)')
    pg.mouse.down()
    pg.mouse.up()


# Every frame: the camera in use (where it is, which way it looks, its lens) and the frame's time.
REC = "(() => { window.__rec = []; const f = (t) => { window.__rec.push({ ...__pp.view(), shown: __pp.page().shown, t }); window.__raf = requestAnimationFrame(f); }; window.__raf = requestAnimationFrame(f); })()"
# The next press, click or key is followed by eight frames that each take 150 ms: a slow start to the movement it asks for.
SLOW = """(() => {
  const slow = (n) => { const t = performance.now(); while (performance.now() - t < 150); if (n > 1) requestAnimationFrame(() => slow(n - 1)); };
  const go = () => { for (const e of ['mouseup', 'click', 'keydown']) removeEventListener(e, go, true); requestAnimationFrame(() => slow(8)); };
  for (const e of ['mouseup', 'click', 'keydown']) addEventListener(e, go, true);
})()"""
# How far apart two views are: the largest difference of a part of the direction, or of the lens.
APART = "const apart = (a, b) => Math.max(Math.abs(a.fov - b.fov), ...a.dir.map((x, i) => Math.abs(x - b.dir[i])));"
# The view has moved since frame `mark` of the recording, and has been still for the last 8 frames.
MOVED_AND_STILL = "(mark) => { " + APART + " const r = window.__rec; return r.slice(mark).some((v) => apart(v, r[mark - 1]) > 1e-6) && r.slice(-9).every((v) => apart(v, r[r.length - 1]) < 1e-7); }"
# A promise of the view having been still for 8 frames.
STILL = "new Promise((done) => { " + APART + " let last = __pp.view(), n = 0; const f = () => { const v = __pp.view(); n = apart(v, last) < 1e-7 ? n + 1 : 0; last = v; if (n >= 8) done(); else requestAnimationFrame(f); }; requestAnimationFrame(f); })"
# Once the view is `deg` degrees from where it is now, or its lens that far, `act` (JS) is done, in that same frame.
ON_THE_WAY = """([deg, act]) => { const from = __pp.view(); window.__done = false; const f = () => { const v = __pp.view();
  const turned = Math.acos(Math.min(1, v.dir.reduce((t, x, i) => t + x * from.dir[i], 0))) * 180 / Math.PI;
  if (Math.max(turned, Math.abs(v.fov - from.fov)) < deg) { requestAnimationFrame(f); return; }
  window.__done = { fov: v.fov, turned }; eval(act); }; requestAnimationFrame(f); }"""


def angle(a, b):
    """The angle (degrees) between two view directions."""
    return math.degrees(2 * math.asin(min(1.0, math.dist(a, b) / 2)))


def apart(a, b):
    """How far two views are apart (degrees): the larger of the turn between them and the difference of their lenses."""
    return max(angle(a['dir'], b['dir']), abs(a['fov'] - b['fov']))


def settle(pg):
    """Wait until the view has stopped moving."""
    pg.evaluate(STILL)


def frames(pg, n=2):
    """Wait for `n` frames to have been drawn."""
    pg.evaluate(f"new Promise((done) => {{ let n = {n}; const f = () => (--n ? requestAnimationFrame(f) : done()); requestAnimationFrame(f); }})")


def record(pg, act, slow=False):
    """The camera on every frame from just before `act` until the movement it starts is over (or 20 s have passed)."""
    pg.evaluate(REC)
    frames(pg, 3)
    if slow:
        pg.evaluate(SLOW)
    mark = pg.evaluate('window.__rec.length')
    act()
    try:
        pg.wait_for_function(MOVED_AND_STILL, arg=mark, timeout=20000)
    except PlaywrightTimeout:
        pass  # the checks on the recording say what is wrong with it
    return pg.evaluate('(cancelAnimationFrame(window.__raf), window.__rec)')


def smooth(rec, fov_change):
    """Whether a recorded movement went smoothly to its place: (ok, what was measured). No frame covers more than 12 percent of the turn or of the
    lens's change, it takes 8 frames or more, the first and last steps are under half the largest one (eased at both ends), and the lens goes one way
    by `fov_change` degrees (0: it stays)."""
    turns = [angle(a['dir'], b['dir']) for a, b in zip(rec, rec[1:])]
    lens = [b['fov'] - a['fov'] for a, b in zip(rec, rec[1:])]
    moving = [i for i in range(len(turns)) if turns[i] > 0.005 or abs(lens[i]) > 0.005]
    if not moving:
        return False, 'nothing moved'
    total, zoom = angle(rec[0]['dir'], rec[-1]['dir']), rec[-1]['fov'] - rec[0]['fov']
    part = max(turns) / max(total, 1e-9)
    zpart = max(map(abs, lens)) / abs(zoom) if abs(zoom) > 0.5 else 0.0
    ease = max(turns[moving[0]], turns[moving[-1]]) / max(turns)
    one_way = all(d * zoom >= -1e-9 for d in lens) if abs(zoom) > 0.5 else max(map(abs, lens)) < 0.01
    ok = total > 3 and part <= 0.12 and zpart <= 0.12 and len(moving) >= 8 and ease < 0.5 and one_way and abs(zoom - fov_change) < 0.5
    return ok, f'turn {total:.1f} deg in {len(moving)} frames, largest step {max(turns):.2f} deg ({part:.0%}), lens {zoom:+.1f} deg, largest step {max(map(abs, lens)):.2f} ({zpart:.0%}), end steps {ease:.2f} of the largest'


def largest(rec):
    """The largest step of one frame in a recording: (turn, lens), degrees."""
    return (max(angle(a['dir'], b['dir']) for a, b in zip(rec, rec[1:])), max(abs(b['fov'] - a['fov']) for a, b in zip(rec, rec[1:])))


def peak(rec):
    """The fastest moment of a recording (degrees a second), turn or lens."""
    return max(apart(a, b) * 1000 / (b['t'] - a['t']) for a, b in zip(rec, rec[1:]) if b['t'] > a['t'])


def look_again(pg):
    """With the pointer free, Esc also stops the looking and brings the start card up: press its button, if it is there."""
    if pg.is_visible('#go'):
        pg.click('#go')
        frames(pg)


def aim_at(pg, spot):
    look_again(pg)
    for _ in range(3):
        pg.evaluate(f"(() => {{ const a = __pp.aimAt({spot}); __pp.look(a[0], a[1]); __pp.step(1/60); }})()")
    w, h = pg.viewport_size['width'], pg.viewport_size['height']
    pg.mouse.move(w // 2, h // 2)
    frames(pg, 3)


HIS_FACE = '-0.38, 1.13, 0.5'
PILE_SPOT = '0.38, 0.69, 0.3'


def aim_driver(pg):
    aim_at(pg, HIS_FACE)


def folder_spot(pg):
    return ', '.join(str(v) for v in pg.evaluate('__pp.cv().at'))


def press(pg):
    pg.mouse.down()
    pg.mouse.up()


def click_to(pg, spot):
    """Look at `spot`, click, and wait for the view to get where that takes it: the view there."""
    aim_at(pg, spot)
    record(pg, lambda: press(pg))
    return pg.evaluate('__pp.view()')


def point_at_driver(pg, yaw):
    """Look `yaw` degrees, then move the free pointer to somewhere on the driver (True), if any of him is in sight."""
    look_again(pg)
    pg.evaluate(f'__pp.look({yaw}, -8); __pp.step(1/60)')
    for x in range(20, 720, 40):
        for y in range(300, 880, 60):
            pg.mouse.move(x, y)
            frames(pg)
            if info(pg)['hovered'] == 'driver':
                return True
    return False


# ---- A phone: touch, a small screen at two or three device pixels, and no pointer lock (a phone has none; headless Chrome would grant it).
PHONES = [(390, 844, 3), (360, 740, 3), (844, 390, 3), (768, 1024, 2), (1024, 768, 2)]
OPENED = "window.__opened = []; window.open = (u) => { window.__opened.push(u); return null; };"


def handheld(browser, w, h, scale=3, url=None, tap_go=True, scheme='light'):
    ctx = browser.new_context(color_scheme=scheme, viewport={'width': w, 'height': h}, device_scale_factor=scale, has_touch=True, is_mobile=True)
    ctx.add_init_script(NO_LOCK)
    ctx.add_init_script(OPENED)
    pg = ctx.new_page()
    logs = []
    pg.on('console', lambda m: logs.append(f'{m.type}: {m.text}') if m.type in ('error', 'warning') else None)
    pg.on('pageerror', lambda e: logs.append(f'pageerror: {e}'))
    pg.goto('about:blank')
    pg.goto(url or URL)
    pg.wait_for_function("window.__pp && document.getElementById('go').textContent === 'Look around'", timeout=60000)
    pg.wait_for_timeout(300)
    if tap_go:
        pg.tap('#go')
        pg.wait_for_timeout(300)
    return ctx, pg, logs


def swipe(cdp, x0, y0, x1, y1, steps=8, second=False):
    """One finger from (x0, y0) to (x1, y1), as real touch events. `second`: another finger touches while it is down."""
    def send(kind, points):
        cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [{'x': x, 'y': y, 'id': i} for i, (x, y) in enumerate(points)]})
    send('touchStart', [(x0, y0)])
    if second:
        send('touchStart', [(x0, y0), (x0 + 80, y0 + 80)])
        send('touchEnd', [(x0, y0)])
    for n in range(1, steps + 1):
        send('touchMove', [(x0 + (x1 - x0) * n / steps, y0 + (y1 - y0) * n / steps)])
    send('touchEnd', [])


# Turn until the ring of `part` is as near the middle of the screen as it gets and nothing covers it: where to tap, or null.
FIND_RING = """(part) => {
  if (!__pp.spots) return null;
  let best = null;
  for (let yaw = -90; yaw <= 90; yaw += 10) for (let pitch = -50; pitch <= 70; pitch += 10) {
    __pp.look(yaw, pitch); __pp.step(1 / 60);
    const m = __pp.spots().find((s) => s.part === part);
    if (!m || document.elementFromPoint(m.x, m.y)?.id !== 'c') continue;
    const d = Math.hypot(m.x - innerWidth / 2, m.y - innerHeight / 2);
    if (!best || d < best.d) best = { x: m.x, y: m.y, yaw, pitch, d };
  }
  if (best) { __pp.look(best.yaw, best.pitch); __pp.step(1 / 60); }
  return best;
}"""
# What a page on a phone shows: the controls under 44 px, what scrolls sideways, what sticks out of the window.
FIT = """(() => {
  const shown = (e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden';
  const inView = (r) => r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight;
  const controls = [...document.querySelectorAll('button, [role=tab]')].filter((e) => shown(e) && inView(e.getBoundingClientRect()) && !e.matches('.book'));
  const small = controls.filter((e) => { const r = e.getBoundingClientRect(); return r.width < 43.5 || r.height < 43.5; }).map((e) => (e.id || e.className || e.textContent) + ' ' + Math.round(e.getBoundingClientRect().width) + 'x' + Math.round(e.getBoundingClientRect().height));
  const out = controls.filter((e) => { const r = e.getBoundingClientRect(); return r.left < -0.5 || r.right > innerWidth + 0.5 || r.top < -0.5 || r.bottom > innerHeight + 0.5; }).map((e) => e.id || e.className);
  const sideways = [...document.querySelectorAll('#screens *, #shelf .open *, #cv-pane, .pane')].filter((e) => shown(e) && ['auto', 'scroll'].includes(getComputedStyle(e).overflowX) && e.scrollWidth > e.clientWidth + 1).map((e) => e.id || e.className);
  return { n: controls.length, small, out, sideways, doc: document.documentElement.scrollWidth - innerWidth };
})()"""
# His head against the sheet, in px: the head's box, and whether all of it is in the window and clear of the sheet.
HEAD = """(() => {
  if (!__pp.headBox) return { box: null, ok: false };
  const [l, t, r, b] = __pp.headBox();
  const s = document.getElementById('about').getBoundingClientRect();
  const inside = l >= -2 && t >= -2 && r <= innerWidth + 2 && b <= innerHeight + 2;
  const clear = r <= s.left + 2 || l >= s.right - 2 || b <= s.top + 2 || t >= s.bottom - 2;
  return { box: [l, t, r, b], sheet: [Math.round(s.left), Math.round(s.top)], ok: inside && clear };
})()"""


# The first view: the cover's title and the Projects ring on the screen, the camera button, and the horizon (a share of the height).
FIRST_VIEW = """(() => {
  const ring = (__pp.spots ? __pp.spots() : []).find((s) => s.part === 'books') ?? null;
  const title = __pp.coverTitle ? __pp.coverTitle() : null;
  const b = document.getElementById('cam').getBoundingClientRect();
  const clear = (l, t, r, bt) => l >= 0 && t >= 0 && r <= innerWidth && bt <= innerHeight && (r <= b.left || l >= b.right || bt <= b.top || t >= b.bottom);
  const { pitch } = __pp.info(), { fov } = __pp.view();
  return { ring, title, ringClear: !!ring && clear(ring.x - 14, ring.y - 14, ring.x + 14, ring.y + 14), titleClear: !!title && clear(...title),
    horizon: Math.round((0.5 + Math.tan(pitch * Math.PI / 180) / (2 * Math.tan(fov * Math.PI / 360))) * 100) / 100 };
})()"""
# The CV as text: how far it stands from the reader's sides and from the file's name, the least contrast of any text against what is painted under it, and where each date or place stands.
CV_TEXT = """(() => {
  const box = document.getElementById('cvbox'), t = document.querySelector('.cvtext');
  if (!t || !t.getClientRects().length) return null;
  const ctx = document.createElement('canvas').getContext('2d');
  const rgba = (c) => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = c; ctx.fillRect(0, 0, 1, 1); return [...ctx.getImageData(0, 0, 1, 1).data]; };
  const lum = (c) => c.slice(0, 3).map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const under = (e) => { for (; e; e = e.parentElement) { const c = rgba(getComputedStyle(e).backgroundColor); if (c[3] === 255) return c; } return [255, 255, 255, 255]; };
  let worst = 99, what = '';
  for (const e of t.querySelectorAll('*')) {
    if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const a = lum(rgba(getComputedStyle(e).color)), b = lum(under(e)), r = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    if (r < worst) { worst = r; what = e.textContent.slice(0, 30); }
  }
  const words = [...t.querySelectorAll('h2, h3, h4, p, li')].map((e) => e.getBoundingClientRect());
  const bx = box.getBoundingClientRect(), name = box.querySelector('.cvname').getBoundingClientRect();
  const rows = [...t.querySelectorAll('.aside')].map((a) => {
    const head = a.previousElementSibling.getBoundingClientRect(), r = a.getBoundingClientRect();
    return r.top < head.bottom - 2 && r.left >= head.right - 1 ? 'beside' : r.top >= head.bottom - 2 ? 'under' : 'over';
  });
  return { left: Math.round(Math.min(...words.map((r) => r.left)) - bx.left), right: Math.round(bx.right - Math.max(...words.map((r) => r.right))),
    name: Math.round(t.querySelector('h2').getBoundingClientRect().left - name.left), contrast: Math.round(worst * 100) / 100, what,
    beside: rows.filter((r) => r === 'beside').length, under: rows.filter((r) => r === 'under').length, over: rows.filter((r) => r === 'over').length };
})()"""
FOREST_VIEWS = {'ahead': (0, -4), 'right window': (65, -6), 'roof': (0, 60), 'driver': (-60, -6)}


def open_part(pg, part, off=0):
    """Tap the ring of `part` (`off` px to its side) and wait for what it opens to get there. False if no ring was found."""
    at = pg.evaluate(FIND_RING, part)
    if not at:
        return False
    pg.touchscreen.tap(at['x'] + off, at['y'])
    pg.wait_for_timeout(200)
    return True


def settled_page(pg):
    pg.wait_for_function('__pp.page().shown', timeout=20000)
    pg.wait_for_timeout(700)


def phone_checks(browser):
    def part(name, fn):
        try:
            fn()
        except Exception as e:  # a build with no touch at all: the check fails, the rest still run
            check(f'T26 {name}', False, str(e).splitlines()[0][:140])

    def stitched():
        # The words on the visor are read off the picture, by day and by night; the glove box lid, where a desk has its words, has none. The rings are taken
        # off the pictures, and they are taken at the phone's own pixels, where the letters are a few pixels thick.
        for name in ('day', 'winter'):
            ctx, pg, logs = handheld(browser, 390, 844, url=scene_url(name))
            pg.evaluate("__pp.freeze(true); document.getElementById('spots').style.visibility = 'hidden'")
            text = pg.evaluate('__pp.words()')
            pg.evaluate("(() => { for (let i = 0; i < 3; i++) { const a = __pp.aimAt(0.38, 1.297, 0.196); __pp.look(a[0], a[1]); __pp.step(1/60); } })()")
            pg.wait_for_timeout(1200)
            lab = pg.evaluate('__pp.visorLabel()')
            c, words_box, cloth = lab['corners'], lab['words'], lab['cloth']
            check(f'T26 {name}: the words face her on the underside of the visor, on screen, inside its edges, left to right and top to bottom',
                  lab['open'] == 0 and lab['facing'] and all(0 <= q[0] <= 390 and 0 <= q[1] <= 844 for q in c)
                  and c[0][0] < c[1][0] and c[2][0] < c[3][0] and c[0][1] < c[2][1] and c[1][1] < c[3][1]
                  and all(words_box['min'][i] >= cloth['min'][i] + 0.01 and words_box['max'][i] <= cloth['max'][i] - 0.01 for i in (0, 2))
                  and words_box['max'][1] < cloth['min'][1], str(lab))
            png = pg.screenshot()
            Image.open(io.BytesIO(png)).save(os.path.join(SHOTS, f't26-visor-{name}.png'))
            ink = visor_ink(png, [[v * 3 for v in q] for q in c], text)
            check(f'T26 {name}: read off the picture, the letters are there, upright, the words where they belong, and clear of the cloth (contrast 4.5 or more)',
                  ink['letters'] and ink['upright'] and ink['words'] and ink['contrast'] >= 4.5, str(ink))
            pg.evaluate("(() => { for (let i = 0; i < 3; i++) { const a = __pp.aimAt(0.38, 0.73, -0.215); __pp.look(a[0], a[1]); __pp.step(1/60); } })()")
            pg.wait_for_timeout(1200)
            lid = sorted(shot(pg).convert('L').crop((390 // 2 - 90, 844 // 2 - 4, 390 // 2 + 90, 844 // 2 + 10)).getdata())  # under the handle, above the lid's lower ridge
            spread = lid[int(len(lid) * 0.97)] - lid[len(lid) // 2]
            check(f'T26 {name}: the glove box lid has no words on a phone', pg.evaluate(ESC) is None and spread < 40, f'{pg.evaluate(ESC) is not None}, {spread} of 255')
            check(f'T26 {name}: no console errors or warnings with the visor', not logs, '; '.join(logs[:3]))
            ctx.close()

    def looking():
        ctx, pg, logs = handheld(browser, 390, 844)
        cdp = ctx.new_cdp_session(pg)
        card = pg.evaluate("document.getElementById('card').textContent")
        check('T26 the card names no mouse, Esc or C key on a phone', not re.search(r'Esc|mouse|pointer|C switches', card), card.strip()[:120])
        words = pg.evaluate("__pp.words ? __pp.words() : ''")
        check('T26 the passenger visor says something true on a phone', words and not re.search('Esc|cursor', words), words)
        a = info(pg)
        swipe(cdp, 300, 300, 120, 300)
        pg.wait_for_timeout(300)
        b = info(pg)
        check('T26 a finger dragged across turns the head', abs(b['yaw'] - a['yaw']) > 20, f"yaw {a['yaw']} to {b['yaw']}")
        check('T26 the scene follows the finger (dragged left, she looks right)', b['yaw'] - a['yaw'] > 20, f"yaw {a['yaw']} to {b['yaw']}")
        swipe(cdp, 200, 300, 200, 480)
        pg.wait_for_timeout(300)
        check('T26 dragged down, she looks up', info(pg)['pitch'] - b['pitch'] > 20, f"pitch {b['pitch']} to {info(pg)['pitch']}")
        at = pg.evaluate(FIND_RING, 'driver')
        swipe(cdp, at['x'], at['y'], at['x'] + 30, at['y'], steps=3)
        pg.wait_for_timeout(300)
        check('T26 a small drag on him turns and opens nothing', pg.evaluate('__pp.page().screen') is None and info(pg)['yaw'] < at['yaw'] - 1, f"{pg.evaluate('__pp.page().screen')}, yaw {at['yaw']} to {info(pg)['yaw']}")
        at = pg.evaluate(FIND_RING, 'driver')
        swipe(cdp, at['x'], at['y'], at['x'], at['y'], second=True)
        pg.wait_for_timeout(300)
        check('T26 two fingers are never a tap', pg.evaluate('__pp.page().screen') is None)
        pg.evaluate('__pp.look(0, 40); __pp.step(1/60)')
        a = info(pg)
        pg.touchscreen.tap(60, 420)
        swipe(cdp, 300, 420, 304, 423, steps=2)
        pg.wait_for_timeout(300)
        b = info(pg)
        check('T26 a tap, and a finger that shakes a little, never turn the head', (a['yaw'], a['pitch']) == (b['yaw'], b['pitch']), f"{a['yaw']},{a['pitch']} to {b['yaw']},{b['pitch']}")
        rings = pg.evaluate("(() => { __pp.look(0, -10); __pp.step(1/60); return [...document.querySelectorAll('#spots i:not([hidden])')].map((i) => i.getBoundingClientRect().width); })()")
        check('T26 rings show what can be tapped', len(rings) >= 2 and min(rings) >= 20, str(rings))
        css = pg.evaluate("getComputedStyle(document.getElementById('c')).touchAction")
        check('T26 the browser takes no drag or pinch on the scene for itself', css == 'none', css)
        check('T26 no console errors while looking about', not logs, '; '.join(logs[:3]))
        ctx.close()

    def reaching():
        ctx, pg, logs = handheld(browser, 390, 844)
        screens = {'driver': 'about', 'books': 'projects', 'cv': 'cv'}
        for spot, screen in screens.items():
            found = open_part(pg, spot, off=18)
            got = pg.evaluate('__pp.page().screen')
            check(f'T26 a tap beside the ring of {spot} opens its page', found and got == screen, f'ring {found}, page {got}')
            if got:
                settled_page(pg)
                hidden = pg.evaluate("document.querySelectorAll('#spots i:not([hidden])').length")
                check(f'T26 no ring shows over the {screen} page', hidden == 0, str(hidden))
                if got == 'projects':
                    before = pg.evaluate('__pp.page().shelf')
                    swipe(ctx.new_cdp_session(pg), 340, 330, 60, 330)
                    pg.wait_for_timeout(900)
                    after, book = pg.evaluate('__pp.page().shelf'), pg.evaluate('__pp.page().book')
                    check('T26 a swipe moves along the shelf and opens nothing', after != before and book is None, f'{before} to {after}, book {book}')
                pg.tap({'about': '#ab-close', 'projects': '#sh-close', 'cv': '#cv-close'}[screen])
                pg.wait_for_function('__pp.page().screen === null', timeout=20000)
                pg.wait_for_timeout(900)
        for spot, key in (('glovebox', 'glove'), ('visor', 'visor'), ('crank', 'window')):
            found = open_part(pg, spot, off=18)
            pg.evaluate('__pp.step(3)')
            check(f'T26 a tap beside the ring of the {spot} works it', found and info(pg)[key] > 0.8, f"ring {found}, {key} {info(pg)[key]}")
        for link in ('linkedin', 'github', 'youtube'):
            pg.wait_for_timeout(600)
            found = open_part(pg, f'link-{link}')
            opened = pg.evaluate('window.__opened.slice()')
            check(f'T26 a tap on the {link} ring opens it', found and opened and link in opened[-1], f'ring {found}, {opened[-1:]}')
        found = open_part(pg, 'switch', off=18)
        check('T26 a tap beside the ring of the switch goes behind the car', found and info(pg)['mode'] == 'chase', f"ring {found}, {info(pg)['mode']}")
        pg.tap('#cam')
        pg.wait_for_timeout(500)
        check('T26 the button brings her back, looking', info(pg)['mode'] == 'fp' and info(pg)['looking'] == 'drag', f"{info(pg)['mode']} {info(pg)['looking']}")
        check('T26 no console errors while tapping', not logs, '; '.join(logs[:3]))
        ctx.close()

    def back():
        ctx, pg, logs = handheld(browser, 390, 844)
        url = pg.url

        def go_back(want):
            pg.go_back()
            pg.wait_for_timeout(1200)
            got = pg.evaluate('[__pp.page().screen, __pp.page().book]') if pg.url == url else ['left the site', pg.url]
            check(f'T26 the phone\'s Back: {want[0]}', got == want[1], str(got))

        open_part(pg, 'driver')
        settled_page(pg)
        go_back(['leaves his page', [None, None]])
        pg.wait_for_timeout(900)
        open_part(pg, 'books')
        settled_page(pg)
        pg.tap('.book[aria-current="true"]')
        pg.wait_for_timeout(800)
        book = pg.evaluate('__pp.page().book')
        go_back(['shuts the open book, and the shelf stays', ['projects', None]])
        check('T26 a tap on a book opens it', book is not None, str(book))
        go_back(['leaves the shelf', [None, None]])
        pg.wait_for_timeout(900)
        open_part(pg, 'cv')
        settled_page(pg)
        pg.tap('#cv-close')
        pg.wait_for_timeout(1200)
        state = pg.evaluate('history.state')
        check('T26 a page shut by its own button leaves nothing for Back to do', state is None and pg.url == url, str(state))
        check('T26 no console errors with Back', not logs, '; '.join(logs[:3]))
        ctx.close()

    def pages(w, h, scale):
        ctx, pg, logs = handheld(browser, w, h, scale)
        tag = f'{w}x{h}'

        def fits(what):
            f = pg.evaluate(FIT)
            check(f'T26 {tag} {what}: every control is 44 px or more and on the screen, nothing scrolls sideways',
                  f['n'] > 0 and not f['small'] and not f['out'] and not f['sideways'] and f['doc'] <= 0, str(f))

        def shut(button):
            pg.tap(button)
            pg.wait_for_function('__pp.page().screen === null', timeout=20000)
            pg.wait_for_timeout(900)

        fits('in the car')
        check(f'T26 {tag} driver: found by its ring', open_part(pg, 'driver'))
        settled_page(pg)
        for tab in ('about', 'timeline'):
            if tab == 'timeline':
                pg.tap('#tab-timeline')
                pg.wait_for_timeout(1500)
            head = pg.evaluate(HEAD)
            check(f'T26 {tag} {tab}: his whole head shows beside or above the page', head['ok'], str(head))
            fits(tab)
        shut('#ab-close')
        open_part(pg, 'books')
        settled_page(pg)
        hint = pg.evaluate("document.querySelector('#shelf .pill.keys').innerText")
        check(f'T26 {tag} shelf: it asks for a tap and names no key', hint.strip() == 'Tap a book to open it', repr(hint))
        fits('shelf')
        pg.tap('.book[aria-current="true"]')
        pg.wait_for_timeout(800)
        fits('open book')
        # Set to the screen's width under 900 px or upright; on anything wider and lower it leaves room for an arrow at each side.
        gaps = pg.evaluate("(() => { const r = document.querySelector('#shelf .open').getBoundingClientRect(); return [Math.round(r.left), Math.round(innerWidth - r.right)]; })()")
        most = 8 if w < 900 or w / h <= 1.25 else 130
        check(f'T26 {tag} open book: it fills the width there is', gaps[0] == gaps[1] and gaps[0] <= most, str(gaps))
        pg.tap('#sh-close')  # back to the shelf
        pg.wait_for_timeout(900)
        shut('#sh-close')
        open_part(pg, 'cv')
        settled_page(pg)
        size = pg.evaluate("""(() => { const t = document.querySelector('.cvtext');
          if (t && t.getClientRects().length) return parseFloat(getComputedStyle(t).fontSize);
          const i = document.querySelector('.cvpage img').getBoundingClientRect(); return 10 * i.width / 612; })()""")  # the PDF's 10 pt body on its 612 pt page
        check(f'T26 {tag} CV: the body text is 12 px or more without zooming', size >= 12, f'{size:.1f} px')
        fits('CV')
        check(f'T26 {tag} no console errors', not logs, '; '.join(logs[:3]))
        ctx.close()

    def turning():
        ctx, pg, logs = handheld(browser, 390, 844)
        open_part(pg, 'driver')
        settled_page(pg)
        for w, h in ((844, 390), (390, 844)):
            pg.set_viewport_size({'width': w, 'height': h})
            pg.wait_for_timeout(1800)
            head = pg.evaluate(HEAD)
            shown = pg.evaluate('__pp.page().screen === "about" && __pp.page().shown')
            check(f'T26 turned to {w}x{h}, his page stays open and his head in sight', shown and head['ok'], str(head))
        pg.tap('#ab-close')
        pg.wait_for_function('__pp.page().screen === null', timeout=20000)
        check('T26 no console errors when turned', not logs, '; '.join(logs[:3]))
        ctx.close()

    def edges():
        ctx, pg, logs = handheld(browser, 390, 844)
        ctx.new_cdp_session(pg).send('Emulation.setSafeAreaInsetsOverride', {'insets': {'top': 47, 'bottom': 34}})
        pg.wait_for_timeout(500)
        def clear(what, sel):
            r = pg.evaluate("(s) => [...document.querySelectorAll(s)].filter((e) => e.getClientRects().length).map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)]; })", sel)
            check(f'T26 {what} clears a 47 px notch and a 34 px home bar', r and all(t >= 47 and b <= 844 - 34 for t, b in r), str(r))
        clear('the camera button', '#cam')
        open_part(pg, 'driver')
        settled_page(pg)
        clear('his page', '#about')
        pg.tap('#ab-close')
        pg.wait_for_timeout(1500)
        open_part(pg, 'books')
        settled_page(pg)
        clear('the shelf\'s controls', '#sh-close, #shelf .pill')
        pg.tap('#sh-close')
        pg.wait_for_timeout(1500)
        open_part(pg, 'cv')
        settled_page(pg)
        clear('the CV', '#cvbox')
        ctx.close()

    def forest():
        ctx, pg, logs = handheld(browser, 390, 844)
        n = pg.evaluate('__pp.needles ? __pp.needles() : {}')
        check('T26 on a phone every kind of pine near the car has needle tufts', n and min(n.get(k, 0) for k in ('tall', 'mid', 'young')) > 500, str(n))
        pg.evaluate('__pp.freeze(true)')
        for name, (yaw, pitch) in FOREST_VIEWS.items():
            # the most of 40 places along the road, about 10 m apart
            tris = pg.evaluate(f'(() => {{ __pp.look({yaw}, {pitch}); let most = 0; for (let i = 0; i < 40; i++) {{ __pp.step(0.5); most = Math.max(most, __pp.info().viewTriangles); }} return most; }})()')
            check(f'T26 the phone forest stays near 3 million triangles, {name}', tris <= 3.1e6, f'{tris / 1e6:.2f} million')
        check('T26 no console errors with the phone forest', not logs, '; '.join(logs[:3]))
        ctx.close()

    def first_view(w, h, scale):
        ctx, pg, logs = handheld(browser, w, h, scale)
        v = pg.evaluate(FIRST_VIEW)
        check(f'T26 {w}x{h} first view: the Projects ring shows, clear of the button', v['ringClear'], str(v['ring']))
        check(f'T26 {w}x{h} first view: the title on the cover shows, clear of the button', v['titleClear'], str(v['title']))
        check(f'T26 {w}x{h} first view: the road is still well in view', 0.2 <= v['horizon'] <= 0.55, str(v['horizon']))
        card = pg.evaluate("document.getElementById('card-p').textContent")
        check(f'T26 {w}x{h} the card says where he sits', re.search(r'Vatsal.*on your left', card), card)
        pg.evaluate(f'__pp.look(0, {pg.evaluate("__pp.info().pitch")}); __pp.step(1/60)')
        cdp = ctx.new_cdp_session(pg)
        seen = []
        for _ in range(12):  # dragged toward him until the view stops turning
            swipe(cdp, w * 0.3, h * 0.45, w * 0.3 + 60, h * 0.45)
            pg.wait_for_timeout(150)
            m = pg.evaluate("(__pp.spots ? __pp.spots() : []).find((s) => s.part === 'driver') ?? null")
            seen.append((info(pg)['yaw'], m and round(m['x'] / w, 2)))
        check(f'T26 {w}x{h} dragging left brings his ring clearly on screen', any(x and 0.2 <= x <= 0.8 for _, x in seen), str(seen[-5:]))
        ring, chin = pg.evaluate("[(__pp.spots ? __pp.spots() : []).find((s) => s.part === 'driver') ?? null, __pp.headBox ? __pp.headBox() : null]")
        check(f'T26 {w}x{h} his ring is on his body, under his head', ring and chin and chin[0] <= ring['x'] <= chin[2] and ring['y'] > chin[3], str([ring, chin]))
        ctx.close()

    def paper(w, h, scale, scheme):
        ctx, pg, logs = handheld(browser, w, h, scale, scheme=scheme)
        open_part(pg, 'cv')
        settled_page(pg)
        v = pg.evaluate(CV_TEXT)
        tag = f'T26 {w}x{h} {scheme} CV as text'
        check(f'{tag}: 16 px or more at each side, the name under the file name', v and v['left'] >= 16 and v['right'] >= 16 and abs(v['name']) <= 1, str(v and [v['left'], v['right'], v['name']]))
        check(f'{tag}: every text is 4.5:1 or better on its ground', v and v['contrast'] >= 4.5, str(v and [v['contrast'], v['what']]))
        where = str(v and {k: v[k] for k in ('beside', 'under', 'over')})
        if w >= 600:
            check(f'{tag}: each date or place stands beside its title', v and v['beside'] > 8 and v['under'] == 0 and v['over'] == 0, where)
        else:
            check(f'{tag}: each date or place stands beside its title or under it', v and v['over'] == 0 and v['beside'] + v['under'] > 8 and v['beside'] > 0, where)
        ctx.close()

    def reloaded():
        # The entry of an open page outlives a reload (and a tab the phone threw away and brought back); the page does not.
        ctx, pg, logs = handheld(browser, 390, 844)
        open_part(pg, 'driver')
        settled_page(pg)
        pg.reload()
        pg.wait_for_function("window.__pp && document.getElementById('go').textContent === 'Look around'", timeout=60000)
        pg.wait_for_timeout(600)
        check('T26 after a reload with a page open, nothing is left for Back to do', pg.evaluate('history.state') is None, str(pg.evaluate('history.state')))
        pg.tap('#go')
        pg.wait_for_timeout(300)
        open_part(pg, 'driver')
        settled_page(pg)
        pg.go_back()
        pg.wait_for_timeout(1200)
        check('T26 after a reload, one Back leaves the next page opened', pg.evaluate('__pp.page().screen') is None, str(pg.evaluate('__pp.page().screen')))
        ctx.close()

    def side_notch():
        # The widest phones on their side: a notch 62 px deep at either end, and 900 px of width or more.
        sides = "(s) => [...document.querySelectorAll(s)].filter((e) => e.getClientRects().length).map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)]; })"
        for w, h in ((932, 430), (844, 390)):
            ctx, pg, logs = handheld(browser, w, h)
            ctx.new_cdp_session(pg).send('Emulation.setSafeAreaInsetsOverride', {'insets': {'left': 62, 'right': 62, 'bottom': 21}})
            pg.wait_for_timeout(500)

            def clear(what, sel):
                r = pg.evaluate(sides, sel)
                check(f'T26 {w}x{h} {what}: clear of a 62 px notch at either end', r and all(a >= 62 and b <= w - 62 for a, b in r), str(r))
            clear('the camera button', '#cam')
            open_part(pg, 'driver')
            settled_page(pg)
            r = pg.evaluate(sides, '#about')
            check(f'T26 {w}x{h} his page: clear of a 62 px notch', r and r[0][1] <= w - 62, str(r))
            pg.tap('#ab-close')
            pg.wait_for_timeout(1500)
            open_part(pg, 'books')
            settled_page(pg)
            clear('the shelf', '#sh-prev, #sh-next, #sh-close, #shelf .pill')
            pg.tap('.book[aria-current="true"]')
            pg.wait_for_timeout(900)
            clear('an open book', '#shelf .open, #sh-prev, #sh-next, #sh-close')
            over = pg.evaluate("(() => { const o = document.querySelector('#shelf .open').getBoundingClientRect(); return ['sh-prev', 'sh-next'].filter((i) => { const r = document.getElementById(i).getBoundingClientRect(); return r.left < o.right && r.right > o.left && r.top < o.bottom && r.bottom > o.top; }); })()")
            check(f'T26 {w}x{h} the arrows do not cover the open book', over == [], str(over))
            pg.tap('#sh-close')
            pg.wait_for_timeout(900)
            if pg.evaluate('__pp.page().screen'):
                pg.tap('#sh-close')
            pg.wait_for_timeout(1500)
            open_part(pg, 'cv')
            settled_page(pg)
            clear('the CV', '#cvbox')
            ctx.close()

    def mixed():
        # A finger on a laptop's touch screen, and a mouse on a tablet: the shot of his face goes with the shape of the page, not with the last pointer.
        ctx, pg, logs = fresh(browser, 1440, 900, init=NO_LOCK)
        ask_driver(pg, 1440, 900)
        settled_page(pg)
        pg.click('#tab-timeline')
        pg.wait_for_timeout(1500)
        want = info(pg)
        pg.click('#tab-about')
        pg.wait_for_timeout(1500)
        box = pg.locator('#tab-timeline').bounding_box()
        cdp = ctx.new_cdp_session(pg)
        at = [{'x': box['x'] + box['width'] / 2, 'y': box['y'] + box['height'] / 2}]
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': at})
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
        pg.wait_for_timeout(1500)
        got = info(pg)
        tab = pg.evaluate('document.querySelector("#screens [role=tab][aria-selected=true]").id')
        near = max(abs(got[k] - want[k]) for k in ('yaw', 'pitch'))
        check('T26 a finger on a laptop gets the Timeline shot a mouse gets', tab == 'tab-timeline' and near < 1, f"{tab}, {got['yaw']},{got['pitch']} against {want['yaw']},{want['pitch']}")
        ctx.close()
        ctx, pg, logs = handheld(browser, 1024, 768, 2)
        open_part(pg, 'driver')
        settled_page(pg)
        for tab in ('timeline', 'about'):
            pg.click(f'#tab-{tab}')
            pg.wait_for_timeout(1500)
            head = pg.evaluate(HEAD)
            check(f'T26 a mouse on a tablet, {tab}: his whole head shows', head['ok'], str(head))
        ctx.close()

    def cv_links():
        ctx, pg, logs = handheld(browser, 360, 740)
        open_part(pg, 'cv')
        settled_page(pg)
        pg.evaluate("[...document.querySelectorAll('.cvtext a')].at(-1).focus()")
        pg.keyboard.press('Tab')
        on = pg.evaluate("(() => { const e = document.activeElement; return [e.id, e.getClientRects().length > 0, e.closest('.cvtext') !== null]; })()")
        check('T26 Tab goes on from the last link of the CV as text', on[1] and not on[2], str(on))
        pg.tap('#cv-swap')
        pg.wait_for_timeout(400)
        short = pg.evaluate("""[...document.querySelectorAll('.cvlink')].filter((a) => { const r = a.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
          return [[0, -21.5], [0, 21.5], [-21.5, 0], [21.5, 0]].some(([i, j]) => document.elementFromPoint(x + i, y + j) !== a); }).length""")
        n = pg.evaluate("document.querySelectorAll('.cvlink').length")
        check("T26 each link on the CV's picture takes a tap 44 px across", n == 2 and short == 0, f'{short} of {n} smaller')
        ctx.close()

    def hidden_early():
        # The tab is left and come back to while the scene is still being made ready: one loop draws, not two.
        away = """new MutationObserver((_, me) => {
          if (document.getElementById('go')?.textContent !== 'Getting ready') return;
          me.disconnect();
          const set = (h) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => h }); document.dispatchEvent(new Event('visibilitychange')); };
          set(true); set(false); window.__left = true;
        }).observe(document, { subtree: true, childList: true, characterData: true });"""
        ctx, pg, logs = fresh(browser, 900, 600, init=away)
        got = pg.evaluate("""new Promise((done) => { let n = 0, from; const tick = () => { if (n === 0) from = __pp.frames(); if (n++ === 40) done([window.__left === true, (__pp.frames() - from) / 40]); else requestAnimationFrame(tick); }; requestAnimationFrame(tick); })""")
        check('T26 a tab left while it loads draws each frame once', got[0] and 0.9 < got[1] < 1.1, str(got))
        ctx.close()

    def saving():
        ctx, pg, logs = handheld(browser, 390, 844)
        q = pg.evaluate('__pp.quality ? __pp.quality() : {}')
        check('T26 a phone draws the lighter profile', q.get('ao') is False and q.get('forest') == 'middle' and q.get('shadowMap') == 2048, str(q))
        hide = "(h) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => h }); document.dispatchEvent(new Event('visibilitychange')); }"
        pg.evaluate(hide, True)
        a = pg.evaluate('__pp.frames()')
        pg.wait_for_timeout(600)
        b = pg.evaluate('__pp.frames()')
        pg.evaluate(hide, False)
        pg.wait_for_timeout(600)
        c = pg.evaluate('__pp.frames()')
        check('T26 nothing is drawn while the tab is hidden, and it goes on after', b == a and c > b + 5, f'{a}, {b}, {c}')
        ctx.close()
        ctx, pg, logs = handheld(browser, 390, 844, url=URL + ('&' if '?' in URL else '?') + 'style=toon')
        check('T26 ?style= still forces a look on a phone', pg.evaluate('__pp.style') == 'toon')
        ctx.close()
        ctx, pg, logs = fresh(browser, 1440, 900)
        q = pg.evaluate('__pp.quality ? __pp.quality() : {}')
        check('T26 at a desk the profile is the one the page always drew', (q.get('pixelRatio'), q.get('shadowMap'), q.get('mirrorScale'), q.get('ao'), q.get('forest')) == (1.5, 4096, 1, True, 'full'), str(q))
        rings = pg.evaluate("document.querySelectorAll('#spots i:not([hidden])').length")
        words = pg.evaluate("__pp.words ? __pp.words() : ''")
        check('T26 at a desk: no rings, and the words are the Esc ones, on the glove box, with the visor plain', rings == 0 and words == ESC_TEXT and pg.evaluate(ESC) is not None and pg.evaluate('__pp.visorLabel()') is None, f'{rings}, {words}')
        ctx.close()

    part('the words on the visor', stitched)
    part('looking about', looking)
    part('reaching every part', reaching)
    part('Back', back)
    for w, h, scale in PHONES:
        part(f'pages at {w}x{h}', lambda: pages(w, h, scale))
    part('turning the phone', turning)
    part('safe areas', edges)
    part('the forest', forest)
    for w, h, scale in (*PHONES[:2], (768, 1024, 2)):
        part(f'the first view at {w}x{h}', lambda: first_view(w, h, scale))
    for w, h, scale in ((390, 844, 3), (768, 1024, 2)):
        for scheme in ('light', 'dark'):
            part(f'the CV as text at {w}x{h} {scheme}', lambda: paper(w, h, scale, scheme))
    part('battery', saving)
    part('Back after a reload', reloaded)
    part('a notch at the side', side_notch)
    part('a finger on a laptop, a mouse on a tablet', mixed)
    part('the links of the CV', cv_links)
    part('a tab left while it loads', hidden_early)


# ---- Laptops: work that nobody sees, and the fallback for a machine that is still too slow. --------

# Frames with made-up times, fed to the page's own judge (src/fallback.js), so that no decision depends on this machine. `every` is how far apart the frames are
# shown, `cost` what one takes to draw (both ms). `slow` makes one frame late by that much at `at` seconds; `hide` puts the tab away for that long at `at`.
# The answer is when it asked for a step down (s), and how often it timed a frame.
JUDGE = """(o) => {
  const judge = __pp.judge();
  const steps = [];
  let probes = 0, now = 1000, slowed = false, hidden = false;
  while (now < 1000 + o.seconds * 1000) {
    now += o.every;
    const t = (now - 1000) / 1000;
    if (o.slow && !slowed && t >= o.at) { now += o.slow; slowed = true; }
    if (o.hide && !hidden && t >= o.at) { now += o.hide; judge.reset(); hidden = true; }
    if (judge.tick(now)) {
      probes++;
      if (judge.cost(now, o.cost)) steps.push(Math.round((now - 1000) / 100) / 10);
      if (o.stall) now += o.stall;
    }
  }
  return { steps, probes };
}"""


# As JUDGE, for a run in phases: each (seconds, ms between frames, ms a frame takes to draw); a list of gaps is gone round.
PHASES = """(phases) => {
  const judge = __pp.judge();
  const steps = [];
  let probes = 0, now = 1000, end = 1000;
  for (const [seconds, every, cost] of phases) {
    const gaps = [].concat(every);
    end += seconds * 1000;
    for (let i = 0; now < end; i++) {
      now += gaps[i % gaps.length];
      if (judge.tick(now)) {
        probes++;
        if (judge.cost(now, cost)) steps.push(Math.round((now - 1000) / 100) / 10);
      }
    }
  }
  return { steps, probes };
}"""

# Frames made 60 ms longer while window.__slow is set: a busy main thread, standing in for a slow machine.
BUSY = """(() => { window.__slow = false; const f = () => { if (window.__slow) { const t = performance.now(); while (performance.now() - t < 60); } requestAnimationFrame(f); }; requestAnimationFrame(f); })()"""
HIDE = "(h) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => h }); document.dispatchEvent(new Event('visibilitychange')); }"
# The road at `metres` from its start: the same chunks and the same trees in any page.
TO = "(metres) => { const at = () => __pp.info().metres; const a = at(); __pp.skip(1); const speed = at() - a; __pp.skip((metres - at()) / speed); __pp.step(0); return at(); }"


def whole(before, after):
    """Is the second picture still the first one's scene? Both shrunk to 96 x 60: few cells may differ much."""
    a, b = (Image.open(io.BytesIO(x)).convert('RGB').resize((96, 60), Image.BOX) for x in (before, after))
    far = [sum(abs(i - j) for i, j in zip(p, q)) / 3 for p, q in zip(a.getdata(), b.getdata())]
    return sum(f > 45 for f in far) / len(far) < 0.12 and sum(far) / len(far) < 18


def take_steps(pg, each=None):
    """Every step there is, one after another, in the running page. `each(name)` after each."""
    names = []
    while len(names) < 8:
        name = pg.evaluate('__pp.fallBack()')
        if not name:
            break
        pg.wait_for_function('!__pp.level().busy', timeout=60000)
        pg.evaluate('__pp.step(0)')
        names.append(name)
        if each:
            each(name)
    return names


def laptop_more(browser):
    """What a step keeps and gives back, in the running page."""
    # Seen from her seat, every mirror drawn is drawn at every frame, however small the window.
    drawn = "([yaw, pitch]) => { __pp.look(yaw, pitch); __pp.step(3); const before = __pp.info().mirrors; for (let i = 0; i < 30; i++) __pp.step(1/60); const after = __pp.info().mirrors; return Object.fromEntries(Object.keys(after).map((k) => [k, after[k].renders - before[k].renders]).filter(([, n]) => n > 0)); }"
    for label, make in (('1366x768', lambda: fresh(browser, 1366, 768)), ('1280x620, a short window', lambda: fresh(browser, 1280, 620)), ('a phone held sideways, 844x390', lambda: handheld(browser, 844, 390, 3))):
        ctx, pg, logs = make()
        pg.evaluate('__pp.freeze(true)')
        short = {}
        for yaw in (-80, -65, -50, -35, -20, 0, 20, 35, 50, 65, 80):
            for k, n in pg.evaluate(drawn, [yaw, -5]).items():
                if n != 30:
                    short.setdefault(k, []).append((yaw, n))
        check(f'T27 from her seat at {label} every mirror drawn is redrawn at every frame', not short, str(short))
        ctx.close()

    # A laptop's page (two pixels to a point), stepped all the way: what is given back, and the picture after each step.
    ctx = browser.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=2)
    pg = ctx.new_page()
    logs = []
    pg.on('console', lambda m: logs.append(f'{m.type}: {m.text}') if m.type in ('error', 'warning') else None)
    pg.on('pageerror', lambda e: logs.append(f'pageerror: {e}'))
    pg.goto(URL)
    pg.wait_for_function("window.__pp && document.getElementById('go').textContent === 'Look around'", timeout=60000)
    pg.evaluate("document.getElementById('card').hidden = true; __pp.freeze(true); __pp.look(0, -4)")
    pg.evaluate(TO, 2000)
    pg.evaluate('__pp.step(1/60)')
    shots = [pg.screenshot()]
    work = [pg.evaluate('__pp.work()')]
    widths = [pg.evaluate("document.getElementById('c').width")]
    torn, late = [], {}

    def each(name):
        pg.evaluate('__pp.step(0)')
        shots.append(pg.screenshot())
        work.append(pg.evaluate('__pp.work()'))
        widths.append(pg.evaluate("document.getElementById('c').width"))
        if not whole(shots[-2], shots[-1]):
            torn.append(name)
        if name == 'forest':
            late.update(work[-1])

    names = take_steps(pg, each)
    check('T27 on a screen with two pixels to a point the page takes its five steps', names == ['ao', 'mirrors', 'pixels', 'forest', 'last'], str(names))
    check('T27 the picture is whole after every step', not torn and len(shots) == 6, str(torn))
    black = "(css) => { const d = document.createElement('div'); d.id = 'broken'; d.style.cssText = 'position:fixed;z-index:99;background:#000;' + css; document.body.appendChild(d); }"
    broken = []
    for css in ('inset:0', 'left:50%;top:0;right:0;bottom:0'):
        pg.evaluate(black, css)
        broken.append(whole(shots[-1], pg.screenshot()))
        pg.evaluate("document.getElementById('broken').remove()")
    check('T27 that check refuses a picture broken on purpose, black or half black', broken == [False, False], str(broken))
    check('T27 the pixel step draws 1.25 pixels to a point, and the last one 1', widths == [2160, 2160, 2160, 1800, 1800, 1440], str(widths))
    if len(work) == 6:
        start, ao, mirrors, pixels, forest, last = work
        check('T27 with the occlusion given up its textures go from the graphics card', ao['textures'] <= start['textures'] - 4, f"{start['textures']} to {ao['textures']}")
        check('T27 and the buffer nothing is drawn into any more is a single pixel', ao['buffers'][1] == [1, 1] and ao['buffers'][0] == [2160, 1350] and last['buffers'] == [[1440, 900], [1, 1]], f"{ao['buffers']}, then {last['buffers']}")
        check('T27 the forest step leaks no geometry and no texture', forest['geometries'] <= pixels['geometries'] and forest['textures'] <= pixels['textures'], f"geometries {pixels['geometries']} to {forest['geometries']}, textures {pixels['textures']} to {forest['textures']}")
        check('T27 nor does the last step', last['geometries'] <= forest['geometries'] and last['textures'] <= forest['textures'], f"geometries {forest['geometries']} to {last['geometries']}, textures {forest['textures']} to {last['textures']}")
        check('T27 the replanted forest was compiled before it was shown: no shader is made after', late['planted'] is not None and late['newest'] == late['planted'], f"compiled up to {late.get('planted')}, newest after {late.get('newest')}")
    pg.set_viewport_size({'width': 1280, 'height': 800})
    pg.wait_for_timeout(300)
    pg.evaluate('__pp.step(1/60)')
    after = pg.evaluate('__pp.work()')
    check('T27 a resize after the steps draws at the new size, and the unused buffer stays a pixel', after['buffers'] == [[1280, 800], [1, 1]] and colours(pg.screenshot()) > 200, str(after['buffers']))
    check('T27 no console errors or warnings while stepping and resizing', not logs, '; '.join(logs[:3]))
    ctx.close()

    # The forest stepped down is the forest a page builds that starts with the lighter one, at the same place on the road.
    look = "({ tris: __pp.polys().forest, needles: __pp.needles(), trees: __pp.info().trees, plants: __pp.info().chunks.plants })"
    got = []
    for init, stepped in ((None, True), ("window.__ppQuality = { forest: 'middle' };", False)):
        ctx, pg, logs = fresh(browser, 1440, 900, init=init)
        pg.evaluate('__pp.freeze(true); __pp.look(0, -4)')
        pg.evaluate(TO, 2000)
        if stepped:
            take_steps(pg)
        pg.evaluate(TO, 2090)
        got.append(pg.evaluate(look))
        ctx.close()
    # (Half a percent: a few centimetres of road move a tree in or out of the finest ring.)
    check('T27 after the forest step the forest has the triangles of one built light from the start', abs(got[0]['tris'] - got[1]['tris']) <= 0.005 * got[1]['tris'] and got[0]['plants'] == got[1]['plants'],
          f"{got[0]['tris']:.0f} and {got[1]['tris']:.0f}, plants {got[0]['plants']} and {got[1]['plants']}")
    check('T27 and needle tufts on every kind of pine near the road', got[0]['needles'] == got[1]['needles'] and min(got[0]['needles'].values()) > 500, f"{got[0]['needles']} and {got[1]['needles']}")

    # A step with the driver's page open, and one with the visor open: nothing on screen moves.
    stay = "({ view: __pp.view(), metres: __pp.info().metres, page: __pp.page().shown, screen: __pp.page().screen, visor: __pp.info().visor })"
    for label, opening in (("the driver's page open", None), ('the visor open', '__pp.visorTo(1); __pp.look(20, 22)')):
        # Two pixels to a point, so that the pixel step is taken: it sizes the page anew, and with it the camera.
        ctx, pg, logs = fresh(browser, 1440, 900, scale=2)
        if opening is None:
            ask_driver(pg, 1440, 900)
            pg.wait_for_function('__pp.page().shown', timeout=10000)
        else:
            pg.evaluate(opening)
        pg.wait_for_timeout(2000)
        pg.evaluate('__pp.freeze(true); __pp.step(1/60)')
        a = pg.evaluate(stay)
        names = take_steps(pg)
        z = pg.evaluate(stay)
        pg.evaluate('__pp.step(2)')  # a camera sent elsewhere is on its way there only once time goes on
        later = pg.evaluate('__pp.view()')
        same = a['metres'] == z['metres'] and a['page'] == z['page'] and a['screen'] == z['screen'] and a['visor'] == z['visor'] and abs(a['view']['fov'] - z['view']['fov']) < 0.01 \
            and max(abs(i - j) for k in ('pos', 'dir') for i, j in zip(a['view'][k], z['view'][k])) < 0.002 \
            and abs(a['view']['fov'] - later['fov']) < 0.05 and max(abs(i - j) for k in ('pos', 'dir') for i, j in zip(a['view'][k], later[k])) < 0.01
        there = bool(z['page']) if opening is None else z['visor'] > 0.9
        check(f'T27 with {label}, every step leaves the view and the place on the road as they were', len(names) == 5 and there and same and not logs, f'{names} {a} {z} {later} {logs[:2]}')
        ctx.close()

    # A phone, stepped live to the end.
    ctx, pg, logs = handheld(browser, 390, 844, 3)
    pg.evaluate('__pp.freeze(true); __pp.look(0, -4); __pp.step(1)')
    shots = [pg.screenshot()]
    torn = []

    def each_phone(name):
        shots.append(pg.screenshot())
        pg.screenshot(path=os.path.join(SHOTS, f't27-phone-{len(shots) - 1}-{name}.png'))
        if not whole(shots[-2], shots[-1]):
            torn.append(name)

    pg.screenshot(path=os.path.join(SHOTS, 't27-phone-0-start.png'))
    names = take_steps(pg, each_phone)
    pg.evaluate('__pp.freeze(false)')
    a = pg.evaluate('__pp.info().metres')
    pg.wait_for_timeout(800)
    z = pg.evaluate('__pp.info().metres')
    wide = pg.evaluate("document.getElementById('c').width")
    check('T27 a phone page steps to the end while it drives', names == ['mirrors', 'pixels', 'last'] and not torn and z > a + 5 and wide == 390 and not logs, f'{names}, torn {torn}, {a} to {z}, {wide} wide, {logs[:2]}')
    ctx.close()

    # Compiling ahead that fails half-way leaves nothing behind: the forest still changes, in its own colours and in the haze.
    ctx, pg, logs = fresh(browser, 1440, 900)
    pg.evaluate('__pp.freeze(true); __pp.look(0, -4); __pp.step(1)')
    before = pg.screenshot()
    pg.evaluate('__pp.failCompile?.()')
    names = take_steps(pg)
    ok = pg.evaluate('__pp.dressed?.() ?? null')
    check('T27 a forest whose shaders cannot be compiled ahead is still planted whole, with the haze', names == ['ao', 'mirrors', 'forest', 'last'] and ok == {'fog': True, 'depth': 0} and whole(before, pg.screenshot()), f'{names} {ok}')
    ctx.close()

    # A tab put away for a few seconds, in the middle of a slow spell: what came before it does not count after.
    ctx = browser.new_context(viewport={'width': 1440, 'height': 900})
    pg = ctx.new_page()
    pg.goto(URL)
    pg.wait_for_function("window.__pp && document.getElementById('go').textContent === 'Look around'", timeout=60000)
    pg.evaluate(BUSY)
    pg.wait_for_timeout(5000)
    pg.evaluate('window.__slow = true')
    pg.wait_for_timeout(5500)
    pg.evaluate('window.__slow = false')
    pg.evaluate(HIDE, True)
    pg.wait_for_timeout(6000)
    pg.evaluate(HIDE, False)
    pg.evaluate('window.__slow = true')
    pg.wait_for_timeout(5500)
    lv = pg.evaluate('__pp.level()')
    check('T27 two short slow spells with the tab hidden between them step nothing down', lv['ao'] is True, str(lv))
    ctx.close()


def laptop_checks(browser):
    ctx, pg, logs = fresh(browser, 1440, 900)
    has = pg.evaluate("typeof __pp.judge === 'function'")
    judge = lambda **o: pg.evaluate(JUDGE, {'seconds': 60, **o}) if has else {'steps': None, 'probes': None}
    j = judge(every=1000 / 60, cost=9)
    check('T27 at 60 frames a second nothing is timed and nothing steps down', j == {'steps': [], 'probes': 0}, str(j))
    j = judge(every=40, cost=38)
    gaps = [b - a for a, b in zip(j['steps'] or [], (j['steps'] or [])[1:])]
    check('T27 a slow machine takes its first step 8 to 12 s after the 2 s of settling, and later ones sooner',
          len(gaps) >= 4 and 10 <= j['steps'][0] <= 14 and 6 <= min(gaps) and max(gaps) <= 10.5, str(j['steps'] and j['steps'][:6]))
    run = (lambda *ph: pg.evaluate(PHASES, list(ph))) if has else (lambda *ph: {'steps': None, 'probes': None})
    fast, slow = [16.7, 40], [40, 38]
    a, b = run([60, [16.7] * 3 + [33.3] * 2, 25]), run([60, [16.7] * 4 + [33.3], 25])
    check('T27 the rate is the average: 43 frames a second steps down, 50 does not, though the middle gap is 16.7 ms in both', bool(a['steps']) and b == {'steps': [], 'probes': 0}, f'{a["steps"][:3]} and {b}')
    for every, cost in ((40, 38), (500, 480)):
        got = {s: run([10, 16.7, 9], [s, every, cost], [60, 16.7, 9])['steps'] for s in (2, 4, 6)}
        check(f'T27 slow frames ({every} ms) for 2, 4 or 6 s and then quick ones again step nothing down', all(v == [] for v in got.values()), str(got))
    # One late frame, or a few quick seconds, just before a stall is not part of it; nor does a stall count for more once a step has been taken.
    late = [33.3] + [16.7] * 110
    got = {s: run([10, 16.7, 9], [1.85, late, 9], [s, 40, 38], [60, 16.7, 9])['steps'] for s in (4, 6, 8)}
    check('T27 a late frame shortly before a stall does not make the stall longer', all(v == [] for v in got.values()), str(got))
    got = {s: run([16, 40, 38], [30, 16.7, 9], [1.85, late, 9], [s, 40, 38], [60, 16.7, 9])['steps'] for s in (2, 3, 4, 5)}
    check('T27 once a step has been taken, a stall of up to 5 s still steps nothing down', all(v is not None and len(v) == 1 for v in got.values()), str(got))
    got = {t: run([t, 50, 40], [60, 1000 / 30, 9])['steps'] for t in (4, 6, 8)}
    check('T27 at 30 a second and quick to draw, a stall in the first seconds of a visit steps nothing down', all(v == [] for v in got.values()), str(got))
    j = run([10, 16.7, 9], [7, 40, 38], [120, 16.7, 9], [60, 1000 / 30, 9])
    check('T27 what was timed in a slow spell is forgotten: minutes later a 30 a second limit steps nothing down', j['steps'] == [], str(j))
    for t in (4, 6):
        got = {o: run([o, 1000 / 30, 9], [t, 50, 40], [60, 1000 / 30, 9])['steps'] for o in range(2, 28)}
        check(f'T27 at 30 a second and quick to draw, a passing stall of {t} s steps nothing down, whenever it comes', all(v == [] for v in got.values()), str({k: v for k, v in got.items() if v}))
    a, b = run([60, 1000 / 30, 18]), run([60, 1000 / 30, 15])
    check('T27 a frame of 18 ms shown 30 times a second steps down, one of 15 ms does not', bool(a['steps']) and b['steps'] == [], f'{a["steps"][:3]} and {b}')
    j = judge(every=1000 / 30, cost=8)
    check('T27 a browser that shows 30 a second of frames that are drawn quickly is not slow', j['steps'] == [] and 0 < j['probes'] <= 40, str(j))
    j = judge(every=1000 / 60, cost=9, slow=2000, at=10)
    check('T27 one very slow frame steps nothing down', j['steps'] == [], str(j))
    j = judge(every=1000 / 60, cost=9, hide=120000, at=10, seconds=200)
    check('T27 time spent in a hidden tab steps nothing down', j['steps'] == [], str(j))
    j = judge(every=900, cost=850)
    check('T27 a machine that draws a frame a second still steps down', bool(j['steps']) and j['steps'][0] <= 16, str(j['steps'] and j['steps'][:3]))
    # Timing a frame waits for every frame still queued behind it, which on the slowest machines is longer than any absence.
    j = judge(every=4300, cost=17000, stall=13000, seconds=300)
    check('T27 a machine so slow that timing a frame holds the next one up for seconds still steps down', bool(j['steps']) and j['steps'][0] <= 120, str(j))

    # What is stepped down, and in what order: walked from the profile of a laptop, of a phone, and with a look forced by ?style=.
    walk = """(o) => { const out = []; let now = o.now; for (let step = __pp.nextStep(now, o.forced); step; step = __pp.nextStep(now, o.forced)) { out.push(step.name); now = { ...now, ...step.set }; if (out.length > 9) break; } return { order: out, end: now }; }"""
    desk = {'ao': True, 'mirrorTurns': False, 'pixelRatio': 1.5, 'forest': 'full', 'shadowMap': 4096}
    phone = {'ao': False, 'mirrorTurns': False, 'pixelRatio': 1.5, 'forest': 'middle', 'shadowMap': 2048}
    can = pg.evaluate("typeof __pp.nextStep === 'function'")
    w = (lambda now, forced=False: pg.evaluate(walk, {'now': now, 'forced': forced})) if can else (lambda now, forced=False: {'order': None, 'end': None})
    a, b, c = w(desk), w(phone), w(desk, True)
    one = w({**desk, 'pixelRatio': 1})
    check('T27 a laptop gives up ambient occlusion, then mirror frames, then some sharpness, then the dense forest, then the rest of the sharpness',
          a['order'] == ['ao', 'mirrors', 'pixels', 'forest', 'last'] and a['end'] == {'ao': False, 'mirrorTurns': True, 'pixelRatio': 1, 'forest': 'middle', 'shadowMap': 2048}, str(a))
    check('T27 a phone takes only the steps that change something for it', b['order'] == ['mirrors', 'pixels', 'last'], str(b))
    check('T27 a screen with one pixel to a point is never drawn below that', one['order'] == ['ao', 'mirrors', 'forest', 'last'] and one['end']['pixelRatio'] == 1, str(one))
    check('T27 with a look forced by ?style= only the sharpness steps down', c['order'] == ['pixels', 'last'] and c['end'] == {**desk, 'pixelRatio': 1}, str(c))

    # Work that nobody sees. The occlusion's own output needs no smoothing of edges: it is one sheet drawn over the whole picture.
    seen = pg.evaluate("__pp.work ? __pp.work() : {}")
    check('T27 only the buffer the scene is drawn into smooths edges, not the one the occlusion writes', seen.get('samples') == [4, 0], str(seen.get('samples')))
    # Behind the car the mirrors are a few pixels across: each is redrawn every third frame. From her seat a mirror looked at is redrawn every frame.
    count = "(n) => { const before = __pp.info().mirrors; for (let i = 0; i < n; i++) __pp.step(1/60); const after = __pp.info().mirrors; return Object.fromEntries(Object.keys(after).map((k) => [k, after[k].renders - before[k].renders])); }"
    pg.evaluate("__pp.freeze(true); __pp.mode('chase'); __pp.step(3)")
    d = pg.evaluate(count, 30)
    check('T27 behind the car the mirrors, a few pixels across there, are redrawn every third frame', [d[k] for k in ('rear', 'doorL', 'doorR')] == [10, 10, 10], str(d))
    pg.evaluate("__pp.mode('fp'); __pp.look(-22, 18); __pp.step(3)")
    d = pg.evaluate(count, 30)
    check('T27 from her seat the rear-view mirror is redrawn at every frame', d['rear'] == 30, str(d))

    # Every step taken in the running page: each does what it says, the drive goes on, and the forest keeps its trees where they stand.
    pg.evaluate("__pp.freeze(true); __pp.skip(1234); __pp.look(0, -4); __pp.step(1)")
    state = "({ level: __pp.level ? __pp.level() : null, info: __pp.info(), polys: __pp.polys(), at: __pp.trunks ? __pp.trunks() : null })"
    first = pg.evaluate(state)
    took = []
    for _ in range(7):
        name = pg.evaluate("__pp.fallBack ? __pp.fallBack() : null")
        if not name:
            break
        pg.wait_for_function("!__pp.level().busy", timeout=60000)
        pg.evaluate('__pp.step(1/60)')
        took.append((name, pg.evaluate(state)))
        pg.screenshot(path=os.path.join(SHOTS, f't27-{len(took)}-{name}.png'))
    names = [n for n, _ in took]
    check('T27 on this screen (device scale 1) the running page takes its four steps', names == ['ao', 'mirrors', 'forest', 'last'], str(names))
    if names == ['ao', 'mirrors', 'forest', 'last']:
        by = dict(took)
        check('T27 without the occlusion the frame draws fewer calls', by['ao']['info']['calls'] < first['info']['calls'] - 50, f"{first['info']['calls']} to {by['ao']['info']['calls']}")
        check('T27 the lighter forest has under half the triangles, and the same trunks in the same places',
              by['forest']['polys']['forest'] < 0.5 * by['mirrors']['polys']['forest'] and by['forest']['info']['trees'] == by['mirrors']['info']['trees'] and by['forest']['at'] == by['mirrors']['at'],
              f"{by['mirrors']['polys']['forest'] / 1e6:.0f} to {by['forest']['polys']['forest'] / 1e6:.0f} million; trees {by['mirrors']['info']['trees']} and {by['forest']['info']['trees']}")
        pg.evaluate("__pp.look(-22, 18); __pp.step(3)")
        d = pg.evaluate(count, 30)
        check('T27 with the mirrors taking turns, the rear-view mirror is redrawn every other frame', d['rear'] == 15, str(d))
        pg.evaluate("__pp.freeze(false)")
        a = pg.evaluate('[__pp.frames(), __pp.info().metres]')
        pg.wait_for_timeout(1000)
        z = pg.evaluate('[__pp.frames(), __pp.info().metres]')
        check('T27 after all the steps the drive goes on', z[0] > a[0] + 20 and z[1] > a[1] + 10, f'{a} to {z}')
    check('T27 no console errors or warnings', not logs, '; '.join(logs[:3]))
    ctx.close()

    ctx, pg, logs = fresh(browser, 1440, 900, url=URL + ('&' if '?' in URL else '?') + 'style=toon')
    names = []
    for _ in range(4):
        name = pg.evaluate("__pp.fallBack ? __pp.fallBack() : null")
        if not name:
            break
        names.append(name)
    check('T27 ?style= keeps its look whatever the machine', names == [] and pg.evaluate("__pp.style") == 'toon' and pg.evaluate("__pp.level ? __pp.level().forest : null") == 'full', str(names))
    ctx.close()

    # And the real thing: every frame takes 60 ms longer, from the start card on, until the page has given up its occlusion.
    ctx = browser.new_context(viewport={'width': 1440, 'height': 900})
    pg = ctx.new_page()
    pg.goto(URL)
    pg.wait_for_function("window.__pp && document.getElementById('go').textContent === 'Look around'", timeout=60000)
    pg.evaluate("(() => { const slow = () => { const t = performance.now(); while (performance.now() - t < 60); requestAnimationFrame(slow); }; requestAnimationFrame(slow); })()")
    try:
        pg.wait_for_function('__pp.level && !__pp.level().ao', timeout=30000)
        stepped = True
    except PlaywrightTimeout:
        stepped = False
    # The slow machine here is only imitated, by made-up frame times above and by a busy main thread in this one: neither
    # shows a slow graphics card or a real laptop.
    check('T27 a page whose frames really are slow steps down by itself, behind the start card', stepped and pg.is_visible('#card'), str(pg.evaluate('__pp.level ? __pp.level() : null')))
    ctx.close()


# ---- T28 to T30: the scenes, changing them, and what fails ---------------------------------------------------------------------------------------------------

def scene_url(name=None, extra=''):
    """The page asking for scene `name`, or for none (it picks one)."""
    query = '&'.join(q for q in (f'scene={name}' if name else '', extra) if q)
    return PAGE + (('&' if '?' in PAGE else '?') + query if query else '')


def first_random(value):
    """The page's first random number, which picks the scene: `value`. Every one after it is random as ever."""
    return f'(() => {{ const r = Math.random; let first = true; Math.random = () => (first ? ((first = false), {value}) : r()); }})();'


def shot(pg):
    return Image.open(io.BytesIO(pg.screenshot(scale='css'))).convert('RGB')


def lum(c):
    def lin(v):
        v /= 255
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    return 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2])


def contrast(img, box):
    """The WCAG ratio between the light and the dark of what is in `box`: the 97th and the 20th percentile of its luminance."""
    l = sorted(lum(c) for c in img.crop(tuple(box)).getdata())
    return (l[int(len(l) * 0.97)] + 0.05) / (l[int(len(l) * 0.2)] + 0.05) if l else 0.0


def pixels_apart(a, b, box=None, by=12):
    """How many pixels of `box` differ by more than `by` in some colour."""
    d = ImageChops.difference(a, b)
    d = d.crop(box) if box else d
    return sum(1 for c in d.getdata() if max(c) > by)


def brightness(img, box):
    l = img.crop(box).convert('L').getdata()
    return sum(l) / len(l)


def settled(pg):
    pg.wait_for_function('!__pp.changing()', timeout=60000)
    pg.wait_for_timeout(200)


def aim_knob(pg):
    for _ in range(3):
        pg.evaluate('(() => { const a = __pp.aimAt(...__pp.knobAt()); __pp.look(a[0], a[1]); __pp.step(1/60); })()')
    pg.mouse.move(pg.viewport_size['width'] // 2, pg.viewport_size['height'] // 2)
    pg.wait_for_timeout(200)


# Where the words that must be read at night are, each in its own view: the script that turns to them, and the script that says where they are on the screen.
def aimed(spot):
    return f'(() => {{ for (let i = 0; i < 3; i++) {{ const a = __pp.aimAt({spot}); __pp.look(a[0], a[1]); __pp.step(1/60); }} }})()'


def words(pg):
    """The contrast of each thing with words on it, read from the picture: the three roof buttons, the Esc words on the glove box and the scene switch's label."""
    out = {}
    pg.evaluate("__pp.mode('fp'); __pp.visorTo(0); __pp.look(0, -4); __pp.step(1)")
    pg.wait_for_timeout(1500)
    lab = pg.evaluate(ESC)  # in the view the drive opens with
    out['Esc words'] = esc_ink(pg.screenshot(), lab['corners'])['contrast'] if lab else 0.0
    pg.evaluate('__pp.look(0, 52); __pp.step(1)')
    pg.wait_for_timeout(1000)
    img = shot(pg)
    for name in ('linkedin', 'github', 'youtube'):
        out[f'{name} button'] = contrast(img, pg.evaluate(f"__pp.capBox('{name}')"))
    aim_knob(pg)
    pg.wait_for_timeout(1000)
    out['switch label'] = contrast(shot(pg), pg.evaluate('__pp.labelBox()'))
    pg.evaluate('__pp.look(-12, -55); __pp.step(1)')
    pg.wait_for_timeout(1000)
    out['Projects title'] = contrast(shot(pg), (775, 335, 940, 372))
    return out


def his_face(pg):
    """How light his cheek and neck are in the picture, 0 to 255, with the view turned to him."""
    pg.evaluate(aimed(HIS_FACE))
    pg.wait_for_timeout(1200)
    return brightness(shot(pg), (620, 490, 690, 580))


def tail_pool(pg):
    """How much red the tail lamps lay on the ground, 0 to 255, looked at from straight above behind the car: the frame with their light less the
    frame without. Gives the most of it just behind the bumper, how much is left three metres behind the lamps or out past the lane (1.8 m to a side),
    and the steepest step between two places 10 cm apart down the middle."""
    # A little off straight down: looking straight down, the sway of the body would turn the picture about.
    high, mid, lean = 14.0, 5.5, 1.5
    pg.evaluate(f"__pp.probeFalling({{ show: false }}); __pp.cam(0, {high}, {mid + lean}, 0, 0, {mid}, 40); __pp.step(0)")
    pg.wait_for_timeout(300)
    on = shot(pg)
    pg.evaluate("window.__tail = __pp.lamps.lampTail.value.clone(); __pp.lamps.lampTail.value.setRGB(0, 0, 0); __pp.step(0)")
    pg.wait_for_timeout(300)
    off = shot(pg)
    pg.evaluate("__pp.lamps.lampTail.value.copy(window.__tail); __pp.cam(); __pp.probeFalling({}); __pp.step(0)")
    w, h = on.size
    focal = (h / 2) / math.tan(math.radians(20))

    def at(x, z):  # where a place on the road, in the body's frame, is in the picture
        depth = (high * high - lean * (z - mid - lean)) / math.hypot(high, lean)
        return int(w / 2 + x / depth * focal), int(h / 2 + high * (z - mid) / math.hypot(high, lean) / depth * focal)
    red = ImageChops.subtract(on.getchannel('R'), off.getchannel('R'))
    changed = ImageChops.difference(on, off)
    most = lambda img, box: max((max(c) if isinstance(c, tuple) else c) for c in img.crop(box).getdata())
    middle = [brightness(red.convert('RGB'), (*at(-0.3, z / 10), at(0.3, z / 10)[0], at(0.3, z / 10)[1] + 3)) for z in range(27, 62)]
    return {
        'near': round(most(red, (*at(-0.8, 2.6), *at(0.8, 3.4)))),
        'far': most(changed, (0, at(0, 2.46 + 3.1)[1], w, h)),
        'bank': max(most(changed, (0, at(0, 1.0)[1], at(-1.8, 3.5)[0], h)), most(changed, (at(1.8, 3.5)[0], at(0, 1.0)[1], w, h))),
        'step': round(max(abs(a - b) for a, b in zip(middle, middle[1:])), 1),
    }


def flakes(pg, roof=1.66):
    """The most pixels, over several moments, that falling flakes change in views where the cabin fills the middle of the screen: looking down at her lap and
    at his, with every flake painted loud and drawn large."""
    worst = 0
    for yaw, pitch in ((0, -62), (-55, -55), (30, -60)):
        pg.evaluate(f"__pp.look({yaw}, {pitch}); __pp.step(1)")
        pg.wait_for_timeout(500)
        for _ in range(14):  # few are near enough to matter at any one moment, so many moments are looked at
            pg.evaluate('__pp.skip(0.13); __pp.step(1/60)')
            pg.evaluate('__pp.probeFalling({ show: false })')
            without = shot(pg)
            pg.evaluate(f"__pp.probeFalling({{ colour: '#ff00ff', grow: 5, roof: {roof} }})")
            worst = max(worst, pixels_apart(without, shot(pg), (320, 250, 1120, 750), 40))
    pg.evaluate('__pp.probeFalling({})')
    return worst


# Notes the page's loading steps, and every shader program linked: when, and how often it has drawn.
LINKS = """(() => {
  window.__links = []; window.__steps = [];
  const gl = WebGL2RenderingContext.prototype;
  const { linkProgram, useProgram } = gl;
  const notes = new WeakMap();
  let current = null;
  gl.linkProgram = function (p) { const note = { at: performance.now(), draws: 0 }; notes.set(p, note); __links.push(note); return linkProgram.call(this, p); };
  gl.useProgram = function (p) { current = p && notes.get(p); return useProgram.call(this, p); };
  for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
    const draw = gl[name];
    gl[name] = function (...args) { if (current) current.draws++; return draw.apply(this, args); };
  }
  document.addEventListener('DOMContentLoaded', () => {
    const go = document.getElementById('go');
    new MutationObserver(() => __steps.push([go.textContent, performance.now()])).observe(go, { childList: true, characterData: true, subtree: true });
  });
})();"""


def edges(im, box, by=10):
    """How many pixels in the box differ by more than `by` from the one to their right, and from the one under them."""
    im = im.convert('L').crop(box)
    w, h = im.size
    px = im.load()
    return (sum(abs(px[x, y] - px[x + 1, y]) > by for y in range(h - 1) for x in range(w - 1)),
            sum(abs(px[x, y] - px[x, y + 1]) > by for y in range(h - 1) for x in range(w - 1)))


def moor_looks(pg):
    """What only the moor has: rain kept out of the car, the street lamps' light on the road and in the cabin, and the wipers."""
    out = {}
    pg.evaluate("__pp.mode('fp'); __pp.step(1)")
    out['flakes'] = flakes(pg)
    out['through'] = flakes(pg, 0.2)
    out['turns'] = []
    for _ in range(40):
        pg.evaluate('__pp.step(1/20)')
        out['turns'].append(pg.evaluate('__pp.dress().wiped'))
    # The drops over one round of the wipers, on a piece of glass that they sweep and on one of the same size over their reach.
    pg.evaluate('__pp.look(0, 0); __pp.step(1)')
    out['beads'] = []
    for _ in range(15):
        pg.evaluate('__pp.step(1/10); __pp.probeFalling({ show: false })')
        pg.wait_for_timeout(120)
        im = shot(pg)
        out['beads'].append([edges(im, box, 14)[0] for box in ((600, 310, 700, 400), (440, 150, 540, 240))])
    pg.evaluate('__pp.probeFalling({})')
    # The road ahead from behind the car, then her lap over one gap between two lamps: with the lamps, and without.
    without = "window.__street ??= __pp.lamps.streetColour.value.clone(); __pp.lamps.streetColour.value.setRGB(0, 0, 0);"
    back = "__pp.lamps.streetColour.value.copy(window.__street);"
    pg.evaluate("__pp.probeFalling({ show: false }); __pp.mode('chase'); __pp.step(3); __pp.probeFalling({ show: false })")
    road, streak = [], []
    for js in ('', without):
        pg.evaluate(js + '__pp.step(0); __pp.probeFalling({ show: false })')
        pg.wait_for_timeout(300)
        im = shot(pg)
        # The lamps mirrored in the wet: a streak far brighter than the road they light.
        streak.append(sum(v > 195 for v in im.convert('L').crop((690, 340, 780, 440)).getdata()))
        # The road beside that streak without the car's own beam, at its brightest as one lamp's pool of light goes by.
        pg.evaluate('window.__beam = __pp.lamps.lampBeam.value.clone(); __pp.lamps.lampBeam.value.setRGB(0, 0, 0)')
        pools, verge, paint = [], [], []
        for _ in range(10):
            pg.evaluate(f'__pp.skip({36 / 22 / 10}); __pp.step(0); __pp.probeFalling({{ show: false }})')
            pg.wait_for_timeout(120)
            im = shot(pg)
            pools.append(brightness(im, (590, 370, 680, 430)))
            verge.append(brightness(im, (980, 420, 1200, 520)))
            paint.append(brightness(im, (600, 600, 840, 645)))
        # What the rain adds to the air under the lamps, and what the spray alone adds behind the wheels.
        added = []
        for _ in range(4):
            pg.evaluate('__pp.skip(0.21); __pp.step(0); __pp.probeFalling({ show: false })')
            pg.wait_for_timeout(120)
            dry = shot(pg)
            pg.evaluate('__pp.probeFalling({})')
            pg.wait_for_timeout(120)
            wet = shot(pg)
            pg.evaluate('__pp.probeFalling({ spray: true })')
            pg.wait_for_timeout(120)
            spray = shot(pg)
            added.append([sum(ImageChops.difference(dry.convert('L').crop(b), im.convert('L').crop(b)).getdata()) for im, b in ((wet, (600, 100, 900, 300)), (spray, (500, 760, 940, 890)))])
        out.setdefault('verge', []).append(max(verge))
        out.setdefault('paint', []).append(max(paint))
        out.setdefault('rain', []).append([sum(v) for v in zip(*added)])
        # The tail lights mirrored in the wet behind the car.
        out.setdefault('tail', []).append(sum(r > 70 and r > g * 3 and r > b * 3 for r, g, b in dry.convert('RGB').crop((500, 790, 940, 900)).getdata()))
        road.append(max(pools))
        pg.evaluate('__pp.lamps.lampBeam.value.copy(window.__beam)')
    out['road'] = road
    out['streak'] = streak
    def laps():
        got = []
        for _ in range(12):
            pg.evaluate('__pp.skip(0.135); __pp.step(0); __pp.probeFalling({ show: false })')
            pg.wait_for_timeout(120)
            got.append(brightness(shot(pg), (420, 450, 1020, 750)))
        return got
    pg.evaluate("__pp.mode('fp'); __pp.look(0, -62); __pp.step(1)")
    dark = laps()
    out['still'] = max(dark) - min(dark)
    pg.evaluate(back)
    out['sweep'] = laps()
    pg.evaluate('__pp.probeFalling({})')
    return out


def load_checks(browser):
    """A first visit waits for the graphics driver to build every shader. They are built together, off the main thread, before the first frame: one
    the first frame still has to build holds the page up, and so does one prepared in a form that nothing draws with."""
    got = {}
    for label, name, extra in (('day', 'day', ''), ('winter', 'winter', ''), ('sakura', 'sakura', ''), ('moor', 'moor', ''), ('toon', 'day', 'style=toon'), ('paint', 'day', 'style=paint')):
        ctx, pg, logs = open_page(browser, init=LINKS, url=scene_url(name, extra))
        pg.wait_for_function("performance.getEntriesByName('pp:ready').length", timeout=60000)
        pg.wait_for_timeout(700)
        got[label] = pg.evaluate("""() => {
          const start = __steps.filter(([t]) => t === 'Getting ready').pop()[1];
          return { early: __links.filter((l) => l.at < start).length, late: __links.filter((l) => l.at >= start).length, idle: __links.filter((l) => !l.draws).length };
        }""")
        ctx.close()
    check('T28 every shader is ready before the first frame, which builds none itself (34 to 43 when they were prepared for the wrong buffers)',
          all(v['early'] >= 20 and v['late'] == 0 for v in got.values()), str(got))
    check('T28 and none is built for nothing: at most 3 have not drawn yet (those of things that show later)', all(v['idle'] <= 3 for v in got.values()), str(got))


def scene_checks(browser):
    still = NO_LOCK + 'window.__ppQuality = { ao: false };'  # the occlusion's own noise would move pixels between two pictures of one still frame

    # A visit picks its own scene, every one can come up, an address can force one, and nothing is stored.
    got = {}
    for label, value, name in (('low', 0.01, None), ('second', 0.3, None), ('third', 0.7, None), ('high', 0.99, None), ('forced', 0.01, 'winter'), ('blossom', 0.01, 'sakura'), ('rain', 0.01, 'moor'), ('unknown', 0.99, 'summer')):
        ctx, pg, logs = open_page(browser, init=NO_LOCK + first_random(value), url=scene_url(name))
        got[label] = pg.evaluate('[__pp.scene(), __pp.scenes(), localStorage.length + sessionStorage.length]')
        ctx.close()
    names = got['low'][1]
    check('T28 a visit picks its scene at random, and each scene can come up', names == ['day', 'winter', 'sakura', 'moor'] and [got[k][0] for k in ('low', 'second', 'third', 'high')] == names, str(got))
    check('T28 ?scene= forces a scene, and an unknown name counts as none', got['forced'][0] == 'winter' and got['blossom'][0] == 'sakura' and got['rain'][0] == 'moor' and got['unknown'][0] == names[-1], str(got))
    check('T28 nothing about the scene is stored', all(v[2] == 0 for v in got.values()), str(got))

    # All of them side by side: what each has, its trees, and the words on her things.
    seen = {}
    for name in ('day', 'winter', 'sakura', 'moor'):
        ctx, pg, logs = open_page(browser, init=still, url=scene_url(name))
        pg.click('#go')
        pg.wait_for_timeout(600)
        pg.evaluate('__pp.freeze(true)')
        s = {'dress': pg.evaluate('__pp.dress()'), 'trunks': pg.evaluate('__pp.trunks()'), 'words': words(pg), 'face': his_face(pg)}
        pg.evaluate("__pp.mode('chase'); __pp.step(3)")
        pg.wait_for_timeout(500)
        s['chase'] = shot(pg)
        if name == 'winter':
            pg.evaluate("window.__beam = __pp.lamps.lampBeam.value.clone(); __pp.lamps.lampBeam.value.setRGB(0, 0, 0); __pp.step(0)")
            pg.wait_for_timeout(300)
            s['unlit'] = shot(pg)
            pg.evaluate("__pp.lamps.lampBeam.value.copy(window.__beam); __pp.mode('fp'); __pp.step(1)")
            s['tail'] = tail_pool(pg)
            s['flakes'] = flakes(pg)
            s['through'] = flakes(pg, 0.2)
            pg.evaluate("['lampColour'].forEach((k) => __pp.lamps[k].value.forEach((v) => v.set(0, 0, 0)))")
            s['dark words'], s['dark face'] = words(pg), his_face(pg)
        if name == 'sakura':
            pg.evaluate("__pp.mode('fp'); __pp.step(1)")
            s['flakes'] = flakes(pg)
            s['through'] = flakes(pg, 0.2)
        if name == 'moor':
            s |= moor_looks(pg)
        s['logs'] = logs
        seen[name] = s
        ctx.close()
    d, w, k, m = seen['day'], seen['winter'], seen['sakura'], seen['moor']
    esc = {n: seen[n]['words']['Esc words'] for n in seen}
    check('T28 the Esc words on the glove box stand clear of the lid in every scene (contrast 4.5 or more)', all(v >= 4.5 for v in esc.values()), str(esc))
    check('T28 by day there is no falling snow, the lamps and dials are as built, and no night theme colour', [d['dress'][k] for k in ('falling', 'head', 'tail', 'dials', 'theme')] == [0, '6b6450', '4a0808', 0.4, None], str(d['dress']))
    check('T28 at night the head, tail and dial lamps are lit and snow falls', w['dress']['head'] != '000000' and w['dress']['tail'] != '000000' and w['dress']['dials'] > d['dress']['dials'] and w['dress']['falling'] > 3000, str(w['dress']))
    check('T28 the winter forest stands on the same trunks as the day\'s', d['trunks'] == w['trunks'] and bool(d['trunks']), '')
    road = (560, 250, 880, 420)  # behind the car: the road ahead of it
    lit, unlit = brightness(w['chase'], road), brightness(w['unlit'], road)
    check('T28 the headlights light the road ahead', lit > unlit * 1.25 and lit - unlit > 12, f'{unlit:.0f} unlit, {lit:.0f} lit')
    # The lamps: pixels bright red at night where the day's picture, the car in the same place, has none.
    box = (420, 420, 1020, 760)
    glowing = sum(1 for n, a in zip(w['chase'].crop(box).getdata(), d['chase'].crop(box).getdata()) if n[0] > 225 and n[1] < 110 and n[2] < 90 and a[0] < 180)
    check('T28 behind the car the tail lamps glow', glowing > 600, f'{glowing} pixels')
    pool = w['tail']
    check('T28 the red the tail lamps lay on the snow is soft, under the bumper, gone within three metres and not on the bank', 10 <= pool['near'] <= 50 and pool['far'] <= 3 and pool['bank'] <= 3 and pool['step'] <= 6, str(pool))
    check('T28 no flake is ever inside the cabin', w['flakes'] == 0, f"{w['flakes']} pixels")
    check('T28 that check sees flakes let through the roof', w['through'] > 50, f"{w['through']} pixels")
    low = {k: round(v, 1) for k, v in w['words'].items() if v < 3}
    check('T28 the words in the car are read at night (contrast 3 or more)', not low, ', '.join(f'{k} {v:.1f} (day {d["words"][k]:.1f})' for k, v in w['words'].items()))
    check('T28 his face is lit at night', w['face'] >= 80, f"{w['face']:.0f} of 255 (day {d['face']:.0f})")
    check('T28 those two checks see the dark without the cabin lamps', w['dark face'] < 80 and w['dark words']['Projects title'] < 3, f"face {w['dark face']:.0f}, Projects title {w['dark words']['Projects title']:.1f}")
    kd = k['dress']
    check('T28 the sakura sunrise has cherry trees in place of the pines, petals falling and petals come to rest on the car', d['dress']['trees'] == w['dress']['trees'] == 'pine' and kd['trees'] == 'cherry' and kd['falling'] > 3000 and kd['litter'] > 50 and d['dress']['litter'] == 0 and w['dress']['litter'] == 0 and bool(k['trunks']) and k['trunks'] != d['trunks'], f"{kd}")
    check('T28 at sunrise the lamps are still faintly lit, fainter than the night, and no frost or snow lies', kd['head'] != d['dress']['head'] and kd['tail'] != d['dress']['tail'] and kd['frost'] == 0 and w['dress']['frost'] == 3 and d['dress']['frost'] == 0, f"{kd}")
    check('T28 no petal is ever inside the cabin, and that check sees them let through the roof', k['flakes'] == 0 and k['through'] > 50, f"{k['flakes']} and {k['through']} pixels")
    pale = {n: round(v, 1) for n, v in k['words'].items() if v < 3}
    check('T28 the words in the car are read at sunrise (contrast 3 or more) and his face is lit', not pale and k['face'] >= 80, f"{ {n: round(v, 1) for n, v in k['words'].items()} } face {k['face']:.0f}")
    md = m['dress']
    check('T28 the moor has its own open country, rain, drops on the five panes, his window up, and no frost, snow or petals', md['trees'] == 'heath' and md['falling'] > 2000 and md['drops'] == 5 and md['hisWindow'] and md['frost'] == 0 and md['litter'] == 0 and md['head'] != d['dress']['head'], str(md))
    check('T28 and no other scene has drops, a turned wiper or his window up', all(seen[n]['dress']['drops'] == 0 and seen[n]['dress']['wiped'] == 0 and not seen[n]['dress']['hisWindow'] for n in ('day', 'winter', 'sakura')), '')
    check('T28 no rain is ever inside the cabin, and that check sees it let through the roof', m['flakes'] == 0 and m['through'] > 50, f"{m['flakes']} and {m['through']} pixels")
    check('T28 the wet road mirrors the street lamps in a streak, gone with the lamps', m['streak'][0] > 150 and m['streak'][1] == 0, f"{m['streak']} pixels")
    check('T28 the wipers clear the drops off the windscreen', sorted(a for a, _ in m['beads'])[7] < sorted(b for _, b in m['beads'])[7] * 0.5, f"{m['beads']}")
    check('T28 the street lamps light the heather beside the road and the car\'s paint', m['verge'][0] > m['verge'][1] * 1.5 and m['paint'][0] > m['paint'][1] * 1.5, f"heather {m['verge']}, paint {m['paint']}")
    check('T28 the rain is lit under a lamp', m['rain'][0][0] > m['rain'][1][0] * 1.8, f"{m['rain'][0][0]} lit, {m['rain'][1][0]} with the lamps out")
    check('T28 spray stands behind the wheels', all(r[1] > 15000 for r in m['rain']), str(m['rain']))
    check('T28 the wet road mirrors the tail lights', min(m['tail']) > 1500, f"{m['tail']} pixels")
    check('T28 the street lamps light the road', m['road'][0] > m['road'][1] + 12 and m['road'][0] > m['road'][1] * 1.4, f"{m['road'][0]:.0f} lit, {m['road'][1]:.0f} with the lamps out")
    check('T28 their light sweeps through the cabin as each goes by', max(m['sweep']) - min(m['sweep']) > 4 and m['still'] < 1, f"lap {min(m['sweep']):.1f} to {max(m['sweep']):.1f}; {m['still']:.1f} with the lamps out")
    check('T28 the wipers go all the way up and back', min(m['turns']) < 0.1 and max(m['turns']) > 1.35, f"{min(m['turns']):.2f} to {max(m['turns']):.2f} radians")
    dim = {n: round(v, 1) for n, v in m['words'].items() if v < 3}
    check('T28 the words in the car are read on the moor (contrast 3 or more) and his face is lit', not dim and m['face'] >= 80, f"{ {n: round(v, 1) for n, v in m['words'].items()} } face {m['face']:.0f}")
    noise = [line for s in seen.values() for line in s['logs']]
    check('T28 no console errors or warnings in any scene', not noise, '; '.join(noise[:3]))


def scene_changes(browser):
    # The switch on the dash, by mouse: day, winter, sakura, moor and round, with the drive and the view as they were; a second press while it changes does nothing more.
    ctx, pg, logs = open_page(browser, init=NO_LOCK, url=scene_url('day'))
    pg.click('#go')
    pg.wait_for_timeout(600)
    aim_knob(pg)
    hover = pg.evaluate('__pp.info().hovered')
    check('T29 the switch is found under the mouse', hover == 'scene', str(hover))
    before = pg.evaluate('[__pp.info(), __pp.knob(), __pp.frames()]')
    planted = pg.evaluate('[__pp.stand(), __pp.info().metres]')  # the day's forest, before any change
    press(pg)
    pg.wait_for_timeout(250)
    mid = pg.evaluate('[__pp.changing(), __pp.dress().veil]')
    press(pg)
    settled(pg)
    after = pg.evaluate('[__pp.info(), __pp.knob(), __pp.frames(), __pp.scene(), __pp.dress()]')
    check('T29 a click on the switch changes the scene, behind a veil', after[3] == 'winter' and mid == [True, True] and not after[4]['veil'], f'{after[3]}, {mid}')
    check('T29 a second press while it changes does nothing more', after[3] == 'winter', after[3])
    check('T29 the switch has turned', abs(after[1] - before[1]) > 0.3, f'{before[1]:.2f} to {after[1]:.2f}')
    check('T29 the drive goes on and the view stays', after[0]['metres'] > before[0]['metres'] and after[2] > before[2] and abs(after[0]['yaw'] - before[0]['yaw']) < 0.5 and abs(after[0]['pitch'] - before[0]['pitch']) < 0.5,
          f"{before[0]['metres']:.0f} m to {after[0]['metres']:.0f} m")
    round_, turns = [], [after[1]]
    for _ in range(3):
        press(pg)
        settled(pg)
        pg.wait_for_timeout(1500)
        round_.append(pg.evaluate('[__pp.scene(), __pp.dress().trees]'))
        turns.append(pg.evaluate('__pp.knob()'))
    check('T29 and on to sakura, the moor and round to the day, the switch always turning onward', round_ == [['sakura', 'cherry'], ['moor', 'heath'], ['day', 'pine']] and pg.evaluate('__pp.dress().falling') == 0 and turns == sorted(set(turns)), f'{round_} {turns}')
    stands = pg.evaluate('[__pp.stand(), __pp.info().metres]')
    driven = stands[1] - planted[1]
    then = {c['index']: c for c in planted[0]}
    same = [(then[c['index']], c) for c in stands[0] if c['index'] in then]
    moved = [c['trunks'] != t['trunks'] or abs(c['z'] - t['z'] - driven) > 0.2 for t, c in same]
    check('T29 back by day the pines stand where the day planted them', len(same) >= 8 and not any(moved) and driven > 20,
          f'{sum(moved)} of {len(same)} chunks not where they stood, {driven:.0f} m driven; first {[(round(c["z"] - t["z"], 1), c["trunks"] == t["trunks"]) for t, c in same[:2]]}')
    pg.evaluate('__pp.freeze(false)')

    # Twenty-four changes leave nothing behind.
    counts = []
    pg.evaluate('__pp.freeze(true)')  # the road held still: what has not yet come into view is not on the GPU, and would count as one more
    for n in range(25):
        pg.evaluate('__pp.changeScene()')
        settled(pg)
        pg.wait_for_timeout(300)
        work = pg.evaluate('__pp.work()')
        counts.append((pg.evaluate('__pp.scene()'), work['geometries'], work['textures'], work['programs']))
    growth = {s: sorted({c[1:] for c in counts[4:] if c[0] == s}) for s in ('day', 'winter', 'sakura', 'moor')}
    check('T29 twenty-four changes leave nothing behind: geometries, textures and programs stay as they were', all(max(x[i] for x in v) - min(x[i] for x in v) <= (0, 0, 2)[i] for v in growth.values() for i in range(3)), str(growth))

    # Every step of the fallback, the forest's live swap among them, works at sunrise, and so does a change after it, through all of them.
    while pg.evaluate('__pp.scene()') != 'sakura':
        pg.evaluate('__pp.changeScene()')
        settled(pg)
    took = []
    for _ in range(7):
        name = pg.evaluate('__pp.fallBack()')
        if not name:
            break
        pg.wait_for_function('!__pp.level().busy', timeout=60000)
        pg.wait_for_timeout(500)
        took.append(name)
    state = pg.evaluate('[__pp.scene(), __pp.dress().falling, __pp.dress().trees]')
    pg.screenshot(path=os.path.join(SHOTS, 't28-sakura-fallen-back.png'))
    later = []
    for _ in range(4):
        pg.evaluate('__pp.changeScene()')
        settled(pg)
        later.append(pg.evaluate('__pp.scene()'))
    check('T29 every fallback step works at sunrise, and the scenes still change after them', 'forest' in took and state[0] == 'sakura' and state[1] > 0 and state[2] == 'cherry' and later == ['moor', 'day', 'winter', 'sakura'], f'{took} {state} {later}')
    check('T29 no console errors or warnings over the changes', not logs, '; '.join(logs[:3]))
    ctx.close()

    # With the pointer locked, and by the key.
    ctx, pg, logs = open_page(browser, url=scene_url('day'))
    pg.click('#go')
    pg.wait_for_timeout(600)
    locked = pg.evaluate('!!document.pointerLockElement')
    for _ in range(3):
        pg.evaluate('(() => { const a = __pp.aimAt(...__pp.knobAt()); __pp.look(a[0], a[1]); __pp.step(1/60); })()')
    pg.wait_for_timeout(200)
    press(pg)
    pg.wait_for_timeout(100)
    settled(pg)
    one = pg.evaluate('__pp.scene()')
    pg.keyboard.press('n')
    pg.wait_for_timeout(100)
    settled(pg)
    check('T29 the switch works with the pointer locked, and the N key with it', locked and one == 'winter' and pg.evaluate('__pp.scene()') == 'sakura', f'locked {locked}, {one}')
    ctx.close()

    # By touch, on a phone; and the night asks the phone for no more triangles than the day.
    tris = {}
    for name in ('day', 'winter', 'sakura', 'moor'):
        ctx, pg, logs = handheld(browser, 390, 844, url=scene_url(name))
        pg.evaluate('__pp.freeze(true)')
        worst = 0
        for _ in range(8):
            pg.evaluate('__pp.skip(0.37)')
            pg.wait_for_timeout(120)
            worst = max(worst, pg.evaluate('__pp.info().viewTriangles'))
        tris[name] = worst
        pg.evaluate('__pp.freeze(false)')
        if name == 'day':
            at = pg.evaluate(FIND_RING, 'scene')
            if at:
                pg.wait_for_timeout(400)
                pg.tap('#c', position={'x': at['x'], 'y': at['y']})
                pg.wait_for_timeout(100)
                settled(pg)
            check('T29 on a phone the switch has a ring, and a tap on it changes the scene', bool(at) and pg.evaluate('__pp.scene()') == 'winter', str(at))
        check(f'T29 no console errors or warnings on the phone, {name}', not logs, '; '.join(logs[:3]))
        ctx.close()
    check('T29 no scene draws over a tenth more triangles than the day on a phone', all(v <= 1.1 * tris['day'] for v in tris.values()), str(tris))

    # Before the scene is there the page is already the night's: no bright flash. And less motion means fewer flakes.
    ctx = browser.new_context(viewport={'width': 1440, 'height': 900})
    pg = ctx.new_page()
    pg.goto(scene_url('winter'), wait_until='commit')
    pg.wait_for_function("document.getElementById('card')")
    img = shot(pg)
    corner = img.getpixel((20, 20))
    check('T29 the page is dark before a night scene is built', max(corner) < 110, str(corner))
    # The card itself too, with the system asking for light: its ground is dark, not a bright panel on a dark page.
    b = pg.evaluate("(() => { const r = document.getElementById('card').getBoundingClientRect(); return [r.left + 8, r.top + 8, r.right - 8, r.bottom - 8].map(Math.round); })()")
    card = sorted(img.crop(tuple(b)).convert('L').getdata())
    check('T29 and the start card of a night is dark while it loads, in its own colours', card[len(card) // 2] < 90 and card[int(len(card) * 0.75)] < 110, f'{card[len(card) // 2]} and {card[int(len(card) * 0.75)]} of 255')
    pg.screenshot(path=os.path.join(SHOTS, 't28-winter-loading.png'))
    ctx.close()
    ctx = browser.new_context(viewport={'width': 1440, 'height': 900})
    pg = ctx.new_page()
    pg.goto(scene_url('sakura'), wait_until='commit')
    pg.wait_for_function("document.getElementById('card')")
    corner = shot(pg).getpixel((20, 20))
    check('T29 the page is blossom-pale before the sunrise is built', corner[0] > 200 and corner[0] > corner[1] + 8, str(corner))
    ctx.close()
    ctx, pg, logs = fresh(browser, 1440, 900, init=NO_LOCK, url=scene_url('winter'), reduced='reduce')
    less = pg.evaluate('__pp.dress().falling')
    ctx.close()
    ctx, pg, logs = fresh(browser, 1440, 900, init=NO_LOCK, url=scene_url('winter'))
    full = pg.evaluate('__pp.dress().falling')
    ctx.close()
    check('T29 with less motion asked for, at most half the snow falls', 0 < less <= full / 2 + 2, f'{less} of {full}')
    rain = {}
    for motion in ('reduce', 'no-preference'):
        ctx, pg, logs = fresh(browser, 1440, 900, init=NO_LOCK, url=scene_url('moor'), reduced=motion)
        pg.evaluate("__pp.mode('chase')")
        turns = []
        for _ in range(200):
            pg.evaluate('__pp.step(1/20)')
            turns.append(pg.evaluate('__pp.dress().wiped'))
        wipes = sum(a <= 0.7 < b for a, b in zip(turns, turns[1:]))
        pg.evaluate("__pp.probeFalling({ colour: '#ffffff' })")
        pg.wait_for_timeout(300)
        across, down = edges(shot(pg), (100, 20, 500, 200), 25)
        rain[motion] = {'falling': pg.evaluate('__pp.dress().falling'), 'wipes': wipes, 'across': across, 'down': down}
        ctx.close()
    calm, usual = rain['reduce'], rain['no-preference']
    check('T29 with less motion asked for, half the rain falls and the wipers go slower', 0 < calm['falling'] <= usual['falling'] / 2 + 2 and 0 < calm['wipes'] <= usual['wipes'] / 2, str(rain))
    check('T29 and that rain is drawn in upright streaks', calm['across'] > 150 and calm['across'] > calm['down'] * 2 and usual['across'] < usual['down'] * 2, str(rain))


def error_free(logs):
    """What the page logged, the failures the test itself asked for left out."""
    return [l for l in logs if 'made to fail' not in l]


# The parts of the first view that must be there: each a box of the 1440 by 900 picture.
PARTS = {'sky': (560, 80, 720, 200), 'road': (520, 420, 800, 470), 'forest': (840, 150, 1040, 380), 'car': (360, 540, 1060, 760)}
HIS_BOX = (600, 470, 710, 600)  # with the view turned to him


def parts(pg):
    """The mean colour of each part of the view and how much it varies (a part that is not drawn is one flat colour), the flakes hidden."""
    def measure(img, box):
        stat = ImageStat.Stat(img.crop(box))
        return tuple(round(v, 1) for v in stat.mean), round(max(stat.stddev), 1)
    pg.evaluate("__pp.mode('fp'); __pp.visorTo(0); __pp.look(0, -4); __pp.step(0); __pp.probeFalling({ show: false })")  # step(0): the road stays where it is
    pg.wait_for_timeout(700)
    img = shot(pg)
    out = {name: measure(img, box) for name, box in PARTS.items()}
    pg.evaluate(f'(() => {{ for (let i = 0; i < 3; i++) {{ const a = __pp.aimAt({HIS_FACE}); __pp.look(a[0], a[1]); __pp.step(0); }} }})()')
    pg.evaluate('__pp.probeFalling({ show: false })')
    pg.wait_for_timeout(700)
    out['people'] = measure(shot(pg), HIS_BOX)
    return out, img


def change(pg, to=''):
    """One change of scene, waited for: what it returned, or what it threw, or that it never came back."""
    got = pg.evaluate("""(to) => Promise.race([__pp.changeScene(to || undefined).then((v) => v, (e) => 'rejected: ' + e.message),
        new Promise((done) => setTimeout(done, 15000, 'hung'))])""", to)
    pg.wait_for_timeout(700)
    return got


def picture_apart(pg, ref):
    """The share of the first view's pixels that are not as in `ref`."""
    pg.evaluate("__pp.mode('fp'); __pp.visorTo(0); __pp.look(0, -4); __pp.step(0); __pp.probeFalling({ show: false })")
    pg.wait_for_timeout(700)
    return pixels_apart(ref, shot(pg), by=24) / (ref.width * ref.height)


def scene_faults(browser):
    still = NO_LOCK + 'window.__ppQuality = { ao: false };'

    # A change that fails half way puts the old scene back, whichever part of the build threw.
    ctx, pg, logs = open_page(browser, init=still, url=scene_url('winter'))
    pg.click('#go')
    pg.wait_for_timeout(600)
    pg.evaluate('__pp.freeze(true)')
    for to in ('sakura', 'day', 'winter'):  # once round, so that what is made on first sight is made
        change(pg, to)
    for where in ('world', 'forest', 'dress'):
        change(pg, 'day')
        _, day = parts(pg)
        day_work = pg.evaluate('__pp.work()')
        change(pg, 'winter')
        _, winter = parts(pg)
        work = pg.evaluate('__pp.work()')
        pg.evaluate(f"__pp.fail('{where}')")
        got = change(pg, 'sakura')
        state = pg.evaluate("[__pp.scene(), __pp.changing(), document.getElementById('veil').classList.contains('on')]")
        apart = picture_apart(pg, winter)
        after = pg.evaluate('__pp.work()')
        check(f'T30 a change that fails while the {where} is built returns false and leaves winter up, with no veil', got is False and state == ['winter', False, False], f'{got} {state}')
        check(f'T30 and after the failed {where} the picture is winter as it was: sky, road and trees drawn', apart < 0.01, f'{apart:.1%} of the pixels differ')
        check(f'T30 and after the failed {where} geometries and textures are as before, and at most two programs more',
              after['geometries'] == work['geometries'] and after['textures'] == work['textures'] and after['programs'] <= work['programs'] + 2, f'{work} to {after}')
        nxt = change(pg, 'sakura')  # from winter, or from wherever the failure left it
        there = pg.evaluate('__pp.scene()')
        check(f'T30 and the next press works after the failed {where}', nxt is True and there == 'sakura', f'{nxt} {there}')
        change(pg, 'day')  # the road has not moved, so the day must be the day read before the failure
        apart = picture_apart(pg, day)
        now = pg.evaluate('__pp.work()')
        check(f'T30 and by day after the failed {where} no snow is left on the pines, and the picture is the day as it was', apart < 0.01, f'{apart:.1%} of the pixels differ')
        check(f'T30 and by day geometries and textures are what they were', now['geometries'] == day_work['geometries'] and now['textures'] == day_work['textures'], f'{day_work} to {now}')
        metres = pg.evaluate('(() => { __pp.freeze(false); return __pp.info().metres; })()')
        pg.wait_for_timeout(500)
        gone = pg.evaluate('(() => { __pp.freeze(true); return __pp.info().metres; })()') - metres
        check(f'T30 and the drive goes on after the failed {where}', gone > 2, f'{gone:.1f} m in half a second')
    said = [l for l in logs if 'made to fail' in l]
    check('T30 each failed change is written to the console as an error, and nothing else is', len(said) == 3 and all(l.startswith('error:') for l in said) and not error_free(logs), '; '.join(logs[:4]))

    # If the old scene cannot be put back either, the page is loaded again.
    pg.evaluate("__pp.freeze(false); window.__mark = 1; __pp.fail('world', 2); setTimeout(() => __pp.changeScene('sakura').catch(() => {}))")
    try:
        pg.wait_for_function('!window.__mark && window.__pp', timeout=30000)
        again = pg.evaluate('__pp.scene()')
    except Exception:
        again = None
    check('T30 if the old scene cannot be put up again either, the page is loaded afresh', again == 'winter', str(again))
    ctx.close()

    # The forest's live swap that fails keeps the old forest, and scenes can still be changed.
    ctx, pg, logs = open_page(browser, init=NO_LOCK, url=scene_url('winter'))
    pg.click('#go')
    pg.wait_for_timeout(600)
    pg.evaluate('__pp.freeze(true)')
    name, before = None, None
    for _ in range(5):
        before = pg.evaluate('[__pp.level(), __pp.work(), __pp.coat()]')
        pg.evaluate("__pp.fail('forest')")
        name = pg.evaluate('__pp.fallBack()')
        pg.wait_for_timeout(1500)
        if name in ('forest', None):
            break
    after = pg.evaluate('[__pp.level(), __pp.work(), __pp.coat()]')
    check('T30 a forest swap that fails leaves the old forest and its level, nothing half built, and is not left busy',
          name == 'forest' and after[0] == before[0] and after[2] == before[2] and after[1]['geometries'] == before[1]['geometries'], f'{name} {before[:2]} {after[:2]}')
    onward = pg.evaluate('__pp.fallBack()')
    check('T30 and the step after it is not held up by it', onward == 'last', str(onward))
    pg.evaluate('__pp.fail(\'forest\', 0)')
    got = change(pg, 'sakura')
    check('T30 and a scene change works after a failed swap', got is True and pg.evaluate('[__pp.scene(), __pp.dress().trees]') == ['sakura', 'cherry'], str(got))
    ctx.close()

    # Pressed again and again, every 20 ms, to the end of a change and past it: no scene is ever built in sight.
    ctx, pg, logs = open_page(browser, init=NO_LOCK, url=scene_url('day'))
    pg.click('#go')
    pg.wait_for_timeout(600)
    pg.evaluate("new Promise((done) => { const t = setInterval(() => __pp.changeScene(), 20); setTimeout(() => { clearInterval(t); done(); }, 5000); })")
    settled(pg)
    pg.wait_for_timeout(800)
    built = pg.evaluate('__pp.builds()')
    veil = pg.evaluate("Number(getComputedStyle(document.getElementById('veil')).opacity)")
    check('T30 pressed every 20 ms, no new scene is ever built without the veil over it', len(built) >= 3 and all(b['veil'] >= 0.99 for b in built),
          f"{len(built)} built, the thinnest veil {min(b['veil'] for b in built):.2f}" if built else 'none built')
    check('T30 and the veil is not left on', veil == 0, str(veil))
    check('T30 no console errors or warnings from the presses', not logs, '; '.join(logs[:3]))
    ctx.close()

    # The toon look: its materials are another kind, and take the cabin's lamps at night like any other.
    ctx, pg, logs = open_page(browser, init=still, url=scene_url('winter', 'style=toon'))
    pg.click('#go')
    pg.wait_for_timeout(600)
    pg.evaluate('__pp.freeze(true)')
    read, face = words(pg), his_face(pg)
    pg.screenshot(path=os.path.join(SHOTS, 't28-toon-winter-him.png'))
    low = {k: round(v, 1) for k, v in read.items() if v < 3}
    check('T30 under ?style=toon the words in the car are read at night (contrast 3 or more)', not low, str({k: round(v, 1) for k, v in read.items()}))
    check('T30 under ?style=toon his face is lit at night', face >= 80, f'{face:.0f} of 255')
    plain = pg.evaluate('__pp.unlit()')
    check('T30 under ?style=toon every material in the car that takes light has the cabin lamps and the dusting of snow', plain == [], f'{len(plain)} without: {sorted(set(plain))}')
    ctx.close()
    for look in ('smooth', 'low', 'toon', 'paint'):
        for name in ('winter', 'sakura', 'moor'):
            ctx, pg, logs = open_page(browser, init=NO_LOCK, url=scene_url(name, f'style={look}'))
            pg.click('#go')
            pg.wait_for_timeout(1200)
            img = shot(pg)
            flat = [n for n, box in PARTS.items() if max(ImageStat.Stat(img.crop(box)).stddev) < 3]
            check(f'T30 ?style={look} in {name}: a sound picture and no console message', not flat and not logs, f"flat: {flat}; {'; '.join(logs[:2])}")
            ctx.close()

    # Every step of the fallback, in each scene but the day, with a look at the picture after each.
    for name in ('winter', 'sakura', 'moor'):
        ctx, pg, logs = open_page(browser, init=NO_LOCK, url=scene_url(name))
        pg.click('#go')
        pg.wait_for_timeout(600)
        pg.evaluate('__pp.freeze(true)')
        was, _ = parts(pg)
        coat = pg.evaluate('__pp.coat()')
        took, bad = [], []
        for _ in range(7):
            step = pg.evaluate('__pp.fallBack()')
            if not step:
                break
            pg.wait_for_function('!__pp.level().busy', timeout=60000)
            pg.wait_for_timeout(500)
            took.append(step)
            now, img = parts(pg)
            img.save(os.path.join(SHOTS, f't28-{name}-after-{step}.png'))
            for part, (mean, spread) in now.items():
                off = max(abs(a - b) for a, b in zip(mean, was[part][0]))
                if spread < 3 or off > (30 if step == 'forest' and part == 'forest' else 16):
                    bad.append(f'{step}: {part} {was[part]} to {(mean, spread)}')
            was = now
            if step == 'forest':
                new = pg.evaluate('__pp.coat()')
                wears = lambda c: (c['share'], 'snow-' in c['tree'], 'snow-' in c['plant'], 'lamps-far' in c['tree'], 'lamps-far' in c['plant'])
                check(f'T30 in {name} the forest swapped in wears what the old one did: its snow, its lamps, its thinning', wears(new) == wears(coat) and (name != 'winter' or (wears(coat)[0] < 1 and all(wears(coat)[1:]))), f'{wears(coat)} to {wears(new)}')
        check(f'T30 in {name} every fallback step is taken, with road, forest, car and people drawn after each', took[-2:] == ['forest', 'last'] and not bad, f'{took} {bad[:3]}')
        got = [change(pg), pg.evaluate('__pp.scene()')]
        check(f'T30 and the scene still changes after the steps in {name}', got[0] is True and got[1] != name, str(got))
        check(f'T30 no console errors or warnings over the steps in {name}', not logs, '; '.join(logs[:3]))
        ctx.close()


def speed_checks(p):
    """Every other scene against day, in turn: the time between frames, unbound from the screen's refresh, in every desktop view, and the time to ready.
    None may be more than 10 percent above day. When one is, all are measured as many times again and the middle of every reading, old and new, decides:
    a busy moment of this machine then does not count as a slow scene. The time to ready swings more from load to load than a scene may differ,
    so each turn loads every page three times for it. About two and a half minutes, twice that when measured again."""
    browser = p.chromium.launch(channel='chrome', headless=not HEADED,
                                args=['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-frame-rate-limit', '--disable-gpu-vsync'])
    got = {}

    def measure():
        for turn in range(3):
            for name in (('day', 'winter', 'sakura', 'moor') if turn % 2 == 0 else ('moor', 'sakura', 'winter', 'day')):
                for load in range(3):
                    if load:
                        ctx.close()
                    ctx = browser.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=2)
                    ctx.add_init_script(NO_LOCK + 'window.__ppQuality = {};')  # the whole quality for the whole run: no step down on the way
                    pg = ctx.new_page()
                    pg.goto(scene_url(name))
                    pg.wait_for_function("performance.getEntriesByName('pp:ready').length", timeout=60000)
                    got.setdefault((name, 'ready'), []).append(pg.evaluate("performance.getEntriesByName('pp:ready')[0].startTime"))
                pg.click('#go')
                pg.wait_for_timeout(500)
                for view, (yaw, pitch) in FOREST_VIEWS.items():
                    pg.evaluate(f'__pp.look({yaw}, {pitch})')
                    pg.wait_for_timeout(700)
                    got.setdefault((name, view), []).append(pg.evaluate("""new Promise((done) => { let n = 0, first = 0;
                        const tick = (t) => { first ||= t; n++; if (t - first < 1500) requestAnimationFrame(tick); else done((t - first) / (n - 1)); };
                        requestAnimationFrame(tick); })"""))
                ctx.close()

    def results():
        middle = {k: statistics.median(v) for k, v in got.items()}
        return [(name, what, middle[name, what], middle['day', what], (middle[name, what] / middle['day', what] - 1) * 100)
                for what in (*FOREST_VIEWS, 'ready') for name in ('winter', 'sakura', 'moor')]

    measure()
    if any(r[-1] > 10 for r in results()):
        print('     T9 above 10%, measured again: ' + '; '.join(f'{r[0]} {r[1]} {r[-1]:+.1f}%' for r in results() if r[-1] > 10), flush=True)
        measure()
    browser.close()
    for name, what, ms, day, over in results():
        figures = f"{ms:.1f} ms against day's {day:.1f} ms, {over:+.1f}%"
        label = 'time to ready' if what == 'ready' else f'frame time, {what}'
        print(f'     T9 {name} {label}: {figures}', flush=True)
        check(f'T9 {name}: {label} at most 10% above day', over <= 10, figures)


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
            # The CAM switch on the console: pointing at it lights it and says what it does, and a click changes the camera.
            pg.evaluate('__pp.look(0, 0)')
            pg.wait_for_timeout(150)
            check('T4 no label while she points at nothing', pg.evaluate("document.getElementById('tip').hidden"))
            pg.evaluate('__pp.freeze(true)')
            target = centre_of(pg, 'switch')
            pg.evaluate('__pp.look(0, 0); __pp.freeze(false)')
            if not target:
                check('T4 the camera switch can be found', False)
            else:
                pg.mouse.move(720, 450)
                turn_to(pg, *target)
                i = info(pg)
                ring = pg.evaluate("document.getElementById('dot').classList.contains('on')")
                tip = pg.evaluate("(() => { const t = document.getElementById('tip'); return t.hidden ? null : t.textContent.trim(); })()")
                check('T4 the camera switch lights, the dot rings and a label says what it does',
                      i['hovered'] == 'switch' and i['lit'] == ['switch'] and ring and tip is not None and 'Change camera' in tip,
                      f"{i['hovered']}, lit {i['lit']}, ring {ring}, label {tip!r}, at {target}")
                pg.screenshot(path=os.path.join(SHOTS, 't4-switch.png'))
                pg.mouse.down()
                pg.mouse.up()
                pg.wait_for_timeout(300)
                i = info(pg)
                gone = pg.evaluate("document.getElementById('tip').hidden")
                check('T4 a real click on the switch changes the camera to behind the car, and the label goes', i['mode'] == 'chase' and gone, f"{i['mode']}, label hidden {gone}")
                check('T4 nothing stays lit once the camera has moved away from the switch', i['lit'] == [], f"lit {i['lit']}")
                pg.keyboard.press('c')
                pg.wait_for_timeout(300)
                i = info(pg)
                check('T4 and C brings her back to her seat, still looking at the switch, so it lights again',
                      i['mode'] == 'fp' and i['hovered'] == 'switch' and i['lit'] == ['switch'], f"{i['mode']}, {i['hovered']}, lit {i['lit']}")
                pg.evaluate('__pp.look(0, 0)')
                pg.wait_for_timeout(200)
                i = info(pg)
                gone = pg.evaluate("document.getElementById('tip').hidden")
                check('T4 looking away puts the switch out and hides the label', i['hovered'] is None and i['lit'] == [] and gone, f"{i['hovered']}, lit {i['lit']}, label hidden {gone}")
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
            # The camera switch with a free pointer: its label sits beside the pointer, and a click changes the camera.
            pg.mouse.move(720, 450)
            pg.evaluate('__pp.freeze(true)')
            spot = centre_of(pg, 'switch') or (0, 0)
            pg.evaluate(f'__pp.look({spot[0]}, {spot[1]}); __pp.step(1/60)')
            pg.mouse.move(732, 456)
            pg.evaluate('__pp.step(1/60)')
            i = info(pg)
            tip = pg.evaluate("(() => { const t = document.getElementById('tip'); const r = t.getBoundingClientRect(); return [t.hidden, r.left + r.width / 2, r.top]; })()")
            check(f'T5 {label}: the camera switch shows its label beside the pointer',
                  i['hovered'] == 'switch' and not tip[0] and abs(tip[1] - 732) <= 2 and 456 < tip[2] < 516, f"{i['hovered']}, label {tip}")
            inside = {}
            for corner, (x, y) in {'top left': (2, 2), 'top right': (1438, 2), 'bottom left': (2, 898), 'bottom right': (1438, 898)}.items():
                pg.mouse.move(x, y)
                inside[corner] = pg.evaluate("(() => { const t = document.getElementById('tip'); const r = t.getBoundingClientRect(); return !t.hidden && r.left >= 12 && r.top >= 12 && r.right <= innerWidth - 12 && r.bottom <= innerHeight - 12; })()")
            check(f'T5 {label}: the label keeps 12 px clear of the window edge with the pointer at every corner', all(inside.values()), str(inside))
            pg.mouse.move(732, 456)
            pg.evaluate('__pp.step(1/60)')
            pg.mouse.down(); pg.mouse.up()
            check(f'T5 {label}: a click on it changes the camera', info(pg)['mode'] == 'chase', info(pg)['mode'])
            if info(pg)['mode'] == 'chase':
                pg.keyboard.press('c')
            pg.evaluate('__pp.freeze(false)')
            pg.keyboard.press('Escape'); pg.wait_for_timeout(100)
            check(f'T5 {label}: Esc brings the card back', info(pg)['card'])
            check(f'T5 {label}: no console errors', not [l for l in logs if not l.startswith('warning')], '; '.join(logs[:3]))
            ctx.close()

    if wants('T7'):
        ctx, pg, logs = open_page(browser)
        pg.evaluate('__pp.freeze(true)')
        wheels, bodies, samples = set(), set(), []
        slips = []
        for _ in range(60):
            pg.evaluate('__pp.step(1)')
            i = info(pg)
            wheels.add(i['wheel']); bodies.add(tuple(i['body'])); samples.append(i)
            slips.append(pg.evaluate('__pp.grip()'))
        d = i['driver']
        steers = [s['steer'] for s in samples]
        xs = [s['drive']['x'] for s in samples]
        kmh = [s['drive']['kmh'] for s in samples]
        check('T7 the wheels turn', len(wheels) > 30, f"{len(wheels)} distinct angles")
        check('T7 the body offsets vary', len(bodies) > 30)
        check('T7 the driver looks at three or more targets', len(d['visits']) >= 3, str(d['visits']))
        # The wheel he turns is the one the car steers by: a few degrees, one way then the other.
        check('T7 he turns the steering wheel a few degrees, never more than 8',
              max(map(abs, steers)) <= 8 and max(steers) - min(steers) >= 2, f"{min(steers)}..{max(steers)} deg")
        check('T7 the wheel on screen is the wheel the car steers by',
              all(abs(s['steer'] + s['drive']['wheel']) <= 0.02 for s in samples))
        # At nine o'clock the ring moves up and down as it turns (across, it hardly moves), so the hand is read in y.
        hand = [s['driver']['hand'][1] for s in samples]
        check('T7 his left hand goes with the wheel',
              max(map(abs, hand)) >= 3 and corr(hand, [s['drive']['wheel'] for s in samples]) > 0.95,
              f"{min(hand)}..{max(hand)} mm up and down, r {corr(hand, [s['drive']['wheel'] for s in samples]):.3f}")
        # The hand does not only slide: it turns with the ring, so no point of it moves against the rim (under 1.5 mm).
        check('T7 his left hand turns with the wheel and stays where it was on the ring', max(slips) <= 0.0015,
              f"slips {max(slips) * 1000:.2f} mm over a wheel travel of {min(steers)}..{max(steers)} deg")
        check('T7 the car wanders in its lane, not out of it',
              all(-0.6 <= x <= 0.4 for x in xs) and max(xs) - min(xs) >= 0.15, f"{min(xs)}..{max(xs)} m")
        check('T7 the speed drifts around 80 km/h',
              all(75 <= k <= 85 for k in kmh) and max(kmh) - min(kmh) >= 2, f"{min(kmh)}..{max(kmh)} km/h")
        check('T7 the needle follows the speed',
              all(abs(s['needle'] - (27 - 1.35 * (s['drive']['kmh'] - 80))) <= 0.1 for s in samples))
        # The road runs past at the speed on the needle, which is not quite 80 km/h: over six seconds at a time the
        # metres it covers match the speed it was going, to 0.3 m (80 km/h flat would be out by 1 to 3 m).
        runs = pg.evaluate("""() => {
          const out = [];
          for (let w = 0; w < 20; w++) {
            const m = __pp.info().metres;
            let was = __pp.info().drive.kmh, want = 0;
            for (let k = 0; k < 12; k++) { __pp.step(0.5); const now = __pp.info().drive.kmh; want += (was + now) / 2 / 3.6 * 0.5; was = now; }
            out.push([__pp.info().metres - m, want]);
          }
          return out;
        }""")
        off = max(abs(a - b) for a, b in runs)
        check('T7 the road runs past at the car speed', off <= 0.3,
              f"within {off:.2f} m of the speed, where 80 km/h flat is {max(abs(a - 400 / 3) for a, b in runs):.1f} m out")
        # Heading: the car turns at speed / wheelbase * wheel / ratio, 0.45 deg/s for each degree of wheel at 80 km/h.
        fine = pg.evaluate("""() => {
          const out = [];
          for (let n = 0; n < 150; n++) {
            const a = __pp.info().drive;
            let turned = 0, along = a.heading / 2; // along: the heading averaged over the half second (trapezoid rule)
            for (let k = 0; k < 5; k++) {
              __pp.step(0.1);
              const now = __pp.info().drive;
              turned += now.wheel * 0.1;
              along += k < 4 ? now.heading : now.heading / 2;
            }
            const b = __pp.info().drive;
            out.push([turned, b.heading - a.heading, (b.x - a.x) / 0.5, along / 5]);
          }
          return out;
        }""")
        slope = sum(f[0] * f[1] for f in fine) / sum(f[0] * f[0] for f in fine)
        r = corr([f[0] for f in fine], [f[1] for f in fine])
        check('T7 the car turns the way the wheel turns, 0.45 deg/s per degree', 0.40 <= slope <= 0.50 and r > 0.97,
              f"{slope:.3f}, r {r:.3f}")
        # And it goes where it points, as drawn: to the right when the nose points right, about 22 m/s for each radian.
        pointing = [math.radians(f[3]) for f in fine]
        sideways = [f[2] for f in fine]
        drift = sum(a * b for a, b in zip(pointing, sideways)) / sum(a * a for a in pointing)
        r = corr(pointing, sideways)
        check('T7 the car drifts toward where its nose points', 20 <= drift <= 24.5 and r > 0.95,
              f"{drift:.1f} m/s per radian, r {r:.3f}")
        lean = pg.evaluate("""() => {
          const out = [];
          for (let n = 0; n < 400; n++) { __pp.step(0.5); const i = __pp.info(); out.push([i.body[1], i.body[2], i.drive.ay, i.drive.ax]); }
          return out;
        }""")
        r_roll, r_pitch = corr([v[0] for v in lean], [v[2] for v in lean]), corr([v[1] for v in lean], [v[3] for v in lean])
        check('T7 the body rolls out of a turn and pitches with the speed', r_roll > 0.2 and r_pitch > 0.2,
              f"roll r {r_roll:.2f}, pitch r {r_pitch:.2f}")
        gaps = pg.evaluate('__pp.feet()')
        check('T7 his feet rest on the pedals, not through them', all(-0.002 <= g <= 0.012 for g in gaps.values()),
              ', '.join(f"{k} {v * 1000:.1f} mm" for k, v in gaps.items()))
        pg.evaluate('__pp.windowTo(0); __pp.step(6)')
        shut = info(pg)['hair']
        pg.evaluate('__pp.windowTo(1); __pp.step(6)')
        open_ = info(pg)['hair']
        check('T7 hair sways more with the window open', open_ > shut * 2, f"{shut} -> {open_}")
        check('T7 no console errors or warnings across the whole drive (his hand always reaches the ring)', not logs,
              '; '.join(logs[:3]))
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
        # The two door mirrors reflect like the rear-view mirror: they draw while looked at, stand still when not, and
        # show the road and the trees behind the car (a pane that reflects nothing is one flat colour).
        pg.evaluate("__pp.mode('fp'); __pp.look(47, 2); document.getElementById('card').hidden = true")  # the card shows again with first person, last
        pg.wait_for_timeout(400)
        dr0 = info(pg)['mirrors']['doorR']
        pg.wait_for_timeout(500)
        dr1 = info(pg)['mirrors']['doorR']
        check('T8 fp: her door mirror renders while looked at',
              dr1['renders'] > dr0['renders'] and dr1['inView'] and dr1['facing'], f"{dr0['renders']} -> {dr1['renders']}")
        x0, y0, x1, y1 = dr1['rect']
        check('T8 fp: her door mirror is on the screen and a hand across, not a speck', 0 <= x0 and x1 <= 1440 and 0 <= y0 and y1 <= 900 and (x1 - x0) >= 60, f"rect {dr1['rect']}")
        # The middle of the glass, clear of the bezel: shrunk by a quarter each side.
        cx0, cy0, cx1, cy1 = x0 + (x1 - x0) // 4, y0 + (y1 - y0) // 4, x1 - (x1 - x0) // 4, y1 - (y1 - y0) // 4
        clip = {'x': cx0, 'y': cy0, 'width': cx1 - cx0, 'height': cy1 - cy0}
        pane = pg.screenshot(path=os.path.join(SHOTS, 't8-doormirror.png'), clip=clip)
        pg.wait_for_timeout(600)
        later = pg.screenshot(clip=clip)
        n_colours, share = distinct(pane, (0, 0, cx1 - cx0, cy1 - cy0)), moved(pane, later)
        check('T8 fp: her door mirror shows the scene behind the car, and it changes as the car drives',
              n_colours > 40 and share > 0.05, f"{n_colours} colours in {cx1 - cx0} x {cy1 - cy0} px, {share:.0%} of them changed in 0.6 s")
        pg.evaluate('__pp.look(-67, -5)')
        pg.wait_for_timeout(400)
        dl0 = info(pg)['mirrors']['doorL']
        pg.wait_for_timeout(500)
        dl1 = info(pg)['mirrors']['doorL']
        check('T8 fp: his door mirror renders while looked at',
              dl1['renders'] > dl0['renders'] and dl1['inView'], f"{dl0['renders']} -> {dl1['renders']}")
        pg.evaluate('__pp.look(0, 40)')
        pg.wait_for_timeout(400)
        a = info(pg)['mirrors']
        pg.wait_for_timeout(500)
        b = info(pg)['mirrors']
        check('T8 fp: looking up, away from both, both door mirrors stand still',
              not a['doorR']['inView'] and not a['doorL']['inView'] and a['doorR']['renders'] == b['doorR']['renders'] and a['doorL']['renders'] == b['doorL']['renders'],
              f"{a['doorR']} {a['doorL']}")
        pg.evaluate("__pp.mode('chase')")
        pg.wait_for_timeout(1500)
        c0 = info(pg)['mirrors']
        pg.wait_for_timeout(500)
        c1 = info(pg)['mirrors']
        check('T8 chase: the door mirrors in view of the camera render',
              c1['doorR']['inView'] and c1['doorL']['inView'] and c1['doorR']['renders'] > c0['doorR']['renders'] and c1['doorL']['renders'] > c0['doorL']['renders'],
              f"{c0['doorR']['renders']} -> {c1['doorR']['renders']}, {c0['doorL']['renders']} -> {c1['doorL']['renders']}")
        check('T8 no console errors or warnings', not logs, '; '.join(logs[:3]))
        ctx.close()

    if wants('T11'):
        # The forest: undergrowth on the floor, and foliage that hides the sky. Four cameras low by the road, looking up
        # or along it, at ten places along 400 m of it (the page starts a little differently each time, and one place
        # alone swings the share by 5%; forty views do not).
        # The old forest (flat discs a tree) lets 30.6% of these views through, the new one 24.4%.
        ctx, pg, logs = open_page(browser)
        pg.evaluate("document.getElementById('card').hidden = true; __pp.freeze(true); __pp.step(1)")
        i = info(pg)
        check('T11 the forest has undergrowth, counted apart from its trees',
              i['chunks'].get('plants', 0) > 3000 and i['chunks']['trees'] > 5000 and i['trees'] == i['chunks']['trees'],
              f"{i['chunks'].get('plants', 0)} plants, {i['chunks']['trees']} trees")
        cams = ['__pp.cam(6, 1.2, 2, 14, 12, -22, 60)', '__pp.cam(5, 1.4, 2, 12, 3, -30, 60)',
                '__pp.cam(0.4, 1.3, 1, 0.4, 3.5, -60, 50)', '__pp.cam(-3, 1.2, 2, -14, 12, -22, 60)']
        shares = []
        for _ in range(10):
            pg.evaluate('__pp.skip(1.7); __pp.step(1/60)')
            for cam in cams:
                pg.evaluate(cam + "; document.getElementById('card').hidden = true; __pp.step(1/60)")
                pg.wait_for_timeout(120)
                shares.append(sky_share(pg.screenshot()))
        mean = sum(shares) / len(shares)
        check('T11 the foliage hides the sky: under 27.5% of the views is open sky', mean < 0.275, f'{mean:.3f} over {len(shares)} views')
        pg.evaluate('__pp.cam()')
        check('T11 no console errors or warnings', not logs, '; '.join(logs[:3]))
        ctx.close()

    if wants('T9'):
        for url in (None, URL + ('&' if '?' in URL else '?') + 'style=low'):
            ctx, pg, logs = open_page(browser, scale=2, url=url)
            pg.evaluate("document.getElementById('card').hidden = true")
            # The budgets are per look, and T9 runs on each: the default page, and the plain look at ?style=low. The plain look keeps the
            # spec's 400 calls and 1.5 million triangles. The smooth look, the default since 2026-12-16, has several times the triangles by
            # design, so its budgets sit just above what it draws (2026-12-22: 328 to 505 calls, 9.4 million triangles in view at
            # most, 60 fps), to catch a regression rather than to hold it to the plain look's numbers.
            look = pg.evaluate('__pp.style')
            max_calls, max_tris = {'smooth': (560, 10e6)}.get(look, (400, 1.5e6))  # toon and paint draw the plain look's shapes
            # The third view looks down at the words on the glove box (one more see-through mesh, which a slowdown or extra draw calls in them would show nowhere
            # else). It is last, since it turns the head the others do not.
            glove_view = "__pp.mode('fp'); (() => { const a = __pp.aimAt(0.38, 0.73, -0.215); __pp.look(a[0], a[1]); })()"
            for label, setup in (('ahead', '__pp.look(0, -4)'), ('chase', "__pp.mode('chase')"), ('glove box words', glove_view)):
                pg.evaluate(setup)
                pg.wait_for_timeout(3000)
                i = info(pg)
                fps = pg.evaluate('__pp.fps()')
                print(f"     T9 {label}: {fps:.1f} fps, pixel ratio {i['pixelRatio']}, view calls {i['calls']}, "
                      f"frame calls {i['frameCalls']}, frame triangles {i['frameTriangles']}", flush=True)
                check(f'T9 {label} ({look} look): draw calls within {max_calls}', i['calls'] <= max_calls, str(i['calls']))
                check(f'T9 {label} ({look} look): at least 55 fps', fps >= 55, f"{fps:.1f}")
                # The budget is for the triangles in one view. What the view holds depends on where the
                # chunks of forest happen to stand, so look at eight places along one chunk's length (8 x 8.2 m > 60 m).
                worst = 0
                pg.evaluate('__pp.freeze(true)')
                for _ in range(8):
                    pg.evaluate('__pp.skip(0.37)')
                    pg.wait_for_timeout(150)
                    worst = max(worst, info(pg)['viewTriangles'])
                pg.evaluate('__pp.freeze(false)')
                print(f"     T9 {label}: at most {worst / 1e6:.2f} million triangles in the view", flush=True)
                check(f'T9 {label} ({look} look): at most {max_tris / 1e6:g} million triangles in the view, wherever the chunks stand', worst <= max_tris, f"{worst / 1e6:.2f} million")
            if url is None:
                # The view's count leaves the shadow map out, whether a mirror or the view itself draws it first. Looking at
                # the roof no mirror is drawn, so the frame is the shadow map and the view and nothing else.
                pg.evaluate("__pp.mode('fp'); __pp.look(0, 70)")
                pg.wait_for_timeout(2000)  # the head and the camera take a moment to get there
                pg.evaluate('__pp.freeze(true); __pp.skip(0.37)')
                pg.wait_for_timeout(300)
                i = info(pg)
                drawn = [k for k, v in i['mirrors'].items() if v['facing'] and v['inView']]
                pg.evaluate('__pp.freeze(false)')
                check('T9 looking at the roof, no mirror is drawn', not drawn, str(drawn))
                check('T9 the view\'s triangles leave the shadow map out, even when no mirror draws it first',
                      i['shadowTriangles'] > 0 and i['viewTriangles'] + i['shadowTriangles'] == i['frameTriangles'],
                      f"view {i['viewTriangles']} + shadow map {i['shadowTriangles']} against frame {i['frameTriangles']}")

            ctx.close()

    if wants('T9'):
        speed_checks(p)

    if wants('T12'):
        # The loader. The scene takes a moment to build (at 4 x slower than this machine, about a second), so the page
        # shows its card first, the button counts the build, and the scene cannot be touched until it is there.
        watch = """
          window.__seen = [];
          setInterval(() => {
            const g = document.getElementById('go');
            if (!g) return;
            const row = [g.textContent, g.getAttribute('aria-busy') === 'true', g.disabled, parseFloat(g.style.getPropertyValue('--p') || '0'),
                         document.getElementById('cam').hidden, (document.elementFromPoint(30, 30) || {}).id || ''];
            const last = window.__seen[window.__seen.length - 1];
            if (!last || last.join() !== row.join()) window.__seen.push(row);
          }, 4);
        """
        ctx = browser.new_context(viewport={'width': 1440, 'height': 900})
        ctx.add_init_script(watch)
        pg = ctx.new_page()
        logs = []
        pg.on('console', lambda m: logs.append(f'{m.type}: {m.text}') if m.type in ('error', 'warning') else None)
        pg.on('pageerror', lambda e: logs.append(f'pageerror: {e}'))
        ctx.new_cdp_session(pg).send('Emulation.setCPUThrottlingRate', {'rate': 4})
        pg.goto(URL)
        pg.wait_for_function('window.__pp', timeout=30000)
        pg.wait_for_timeout(500)
        seen = pg.evaluate('window.__seen')
        paint = pg.evaluate("performance.getEntriesByName('first-contentful-paint')[0].startTime")
        ready = pg.evaluate("performance.getEntriesByName('pp:ready')[0].startTime")
        loading = [r for r in seen if r[1]]
        labels = [r[0] for r in loading]
        ps = [r[3] for r in seen]
        print(f"     T12 seen: {' > '.join(dict.fromkeys(r[0] for r in seen))}; first paint {paint:.0f} ms, ready {ready:.0f} ms", flush=True)
        check('T12 the card is drawn well before the scene is built', paint < ready / 2, f"first paint {paint:.0f} ms, ready {ready:.0f} ms")
        stages = ['Painting the sky', 'Laying the road', 'Planting the forest', 'Building the car', 'Fitting the interior', 'Seating the people', 'Getting ready']
        check('T12 the button names each stage of the build, in order, while it is busy',
              [l for l in dict.fromkeys(labels) if l in stages] == stages, ', '.join(dict.fromkeys(labels)))
        check('T12 while busy the button is disabled and the camera button is hidden', all(r[2] and r[4] for r in loading), str(loading[:2]))
        check('T12 the bar only moves forward, from the start to full', ps == sorted(ps) and ps[0] < 0.1 and ps[-1] == 1, str(ps))
        check('T12 while busy a click on the scene would land on the page, not the canvas',
              all(r[5] != 'c' for r in loading) and seen[-1][5] == 'c', str([r[5] for r in seen]))
        last = seen[-1]
        check('T12 when the scene is up the button says Look around, is on, and the camera button shows',
              last[0] == 'Look around' and not last[1] and not last[2] and not last[4], str(last))
        check('T12 no console errors or warnings', not logs, '; '.join(logs[:3]))
        name = pg.evaluate("[document.title, document.getElementById('card-h').textContent]")
        check('T12 the page and its card are named for the ride along with Vatsal', name == ['Ride along with Vatsal'] * 2, str(name))
        look = pg.evaluate('''(() => {
          const c = getComputedStyle(document.getElementById('card'));
          return [c.paddingTop, c.rowGap, c.borderTopWidth, c.borderTopLeftRadius, c.boxShadow.replace(/rgba?\\([^)]*\\)/, '').trim()];
        })()''')
        check('T12 the card keeps the house look: 16 px padding, 12 px between its parts, 2 px edge, 22 px corners, the 4 px hard shadow',
              look == ['16px', '12px', '2px', '22px', '0px 4px 0px 0px'], str(look))
        shown = pg.evaluate(CARD_SHOWS)
        check('T12 the card holds a heading, one line of help, the button and one hint, nothing else', shown == ['card-h', 'card-p', 'go', 'card-hint'], str(shown))
        ctx.close()

        # A build that fails says so and offers a reload, instead of staying at "Loading" for ever.
        ctx = browser.new_context(viewport={'width': 1440, 'height': 900})
        ctx.add_init_script("""
          const gc = HTMLCanvasElement.prototype.getContext;
          HTMLCanvasElement.prototype.getContext = function (type, ...rest) { return type === '2d' ? null : gc.call(this, type, ...rest); };
        """)
        pg = ctx.new_page()
        logs = []
        pg.on('console', lambda m: logs.append(f'{m.type}: {m.text}') if m.type == 'error' else None)
        pg.goto(URL)
        try:
            pg.wait_for_function("document.getElementById('go').textContent === 'Reload page'", timeout=8000)
            said = True
        except Exception:
            said = False
        go = pg.evaluate("(() => { const g = document.getElementById('go'); return [g.disabled, g.hasAttribute('aria-busy')]; })()")
        text = pg.inner_text('#card-p')
        check('T12 a build that fails says so on the card', said and 'could not be built' in text and pg.is_visible('#card'), f"{text}; button {pg.inner_text('#go')!r}")
        check('T12 and its button is on, and offers a reload', go == [False, False] and pg.is_visible('#go'), str(go))
        check('T12 and the camera button stays hidden', pg.evaluate("document.getElementById('cam').hidden"))
        check('T12 and the card no longer explains keys for a scene that is not there', not pg.is_visible('#card-hint'))
        shown = pg.evaluate(CARD_SHOWS)
        check('T12 and nothing else is left on the card but the heading, the message and the button', shown == ['card-h', 'card-p', 'go'], str(shown))
        check('T12 and the failure is in the console, with its cause', any("fillStyle" in l for l in logs), logs[0].split(chr(10))[0] if logs else 'nothing logged')
        pg.evaluate('window.__marker = 1')
        pg.click('#go', timeout=3000) if said else None
        try:
            pg.wait_for_function('!window.__marker', timeout=10000)
            reloaded = True
        except Exception:
            reloaded = False
        check('T12 the reload button reloads the page', reloaded)
        ctx.close()

        # A failure after the controls exist (the first frame cannot be drawn) leaves the card up and the scene dead to
        # keys and clicks, which are sent in one go inside the page, as no real click can reach a canvas that is covered.
        PRESS = """async () => {
          const g = document.getElementById('go');
          const busy = g.hasAttribute('aria-busy');
          window.dispatchEvent(new KeyboardEvent('keydown', {code: 'KeyC', bubbles: true}));
          document.getElementById('c').dispatchEvent(new MouseEvent('click', {bubbles: true}));
          await new Promise((resolve) => setTimeout(resolve, 300));  // a click that is let through asks for the pointer, and the answer comes after a moment
          return {cardHidden: document.getElementById('card').hidden, label: g.textContent, busy, text: document.getElementById('card-p').textContent};
        }"""
        ctx = browser.new_context(viewport={'width': 1440, 'height': 900})
        ctx.add_init_script("""
          window.__armed = false;
          for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
            const f = WebGL2RenderingContext.prototype[name];
            WebGL2RenderingContext.prototype[name] = function (...a) { if (window.__armed) throw new Error('draw failed'); return f.apply(this, a); };
          }
          setInterval(() => { const g = document.getElementById('go'); if (g && g.textContent === 'Getting ready') window.__armed = true; }, 2);
        """)
        pg = ctx.new_page()
        logs = []
        pg.on('console', lambda m: logs.append(f'{m.type}: {m.text}') if m.type == 'error' else None)
        pg.goto(URL)
        try:
            pg.wait_for_function("document.getElementById('go').textContent === 'Reload page'", timeout=20000)
            said = True
        except Exception:
            said = False
        after = pg.evaluate(PRESS)
        check('T12 a first frame that cannot be drawn says so on the card', said and 'could not be built' in after['text'], f"{after['text']}; button {after['label']!r}")
        check('T12 and then keys and clicks on the scene leave that card up', said and not after['cardHidden'], str(after))
        ctx.close()

        # In the last stage the scene's controls exist but the scene is not up: a key or a click does nothing yet.
        ctx = browser.new_context(viewport={'width': 1440, 'height': 900})
        ctx.add_init_script('window.requestAnimationFrame = () => 0;')
        pg = ctx.new_page()
        pg.goto(URL, wait_until='commit')
        pg.wait_for_function("document.getElementById('go') && document.getElementById('go').textContent === 'Getting ready'", timeout=20000, polling=5)
        during = pg.evaluate(PRESS)
        check('T12 while the last stage runs, keys and clicks on the scene leave the loader up', during['busy'] and not during['cardHidden'], str(during))
        ctx.close()

        # The bar gets near the end before the button turns on, instead of stopping at the last stage and vanishing.
        ctx = browser.new_context(viewport={'width': 1440, 'height': 900})
        ctx.add_init_script('window.requestAnimationFrame = () => 0;')
        pg = ctx.new_page()
        pg.goto(URL, wait_until='commit')
        try:
            pg.wait_for_function("document.getElementById('go') && document.getElementById('go').hasAttribute('aria-busy') && parseFloat(document.getElementById('go').style.getPropertyValue('--p')) >= 0.85", timeout=10000, polling=5)
            reached = True
        except Exception:
            reached = False
        check('T12 the bar is nearly full while the button is still busy, so it does not stop short and vanish', reached)
        ctx.close()

        # A browser with no WebGL gets its one line, no loader left behind, and no keys explained.
        ctx = browser.new_context(viewport={'width': 1440, 'height': 900})
        ctx.add_init_script("""
          const gc = HTMLCanvasElement.prototype.getContext;
          HTMLCanvasElement.prototype.getContext = function (type, ...rest) { return /webgl/.test(type) ? null : gc.call(this, type, ...rest); };
        """)
        pg = ctx.new_page()
        pg.goto(URL)
        try:
            pg.wait_for_function("document.getElementById('card-p').textContent.includes('needs WebGL')", timeout=8000)
            said = True
        except Exception:
            said = False
        state = pg.evaluate("(() => { const g = document.getElementById('go'); return [g.hidden, g.hasAttribute('aria-busy')]; })()")
        check('T12 a browser with no WebGL is told so on the card', said and pg.is_visible('#card'), pg.inner_text('#card-p'))
        check('T12 and it has no button, no loader and no keys explained', said and state == [True, False] and not pg.is_visible('#card-hint') and not pg.is_visible('#go'), str(state))
        shown = pg.evaluate(CARD_SHOWS)
        check('T12 and nothing else is left on the card but the heading and the message', shown == ['card-h', 'card-p'], str(shown))
        ctx.close()

        # In slow motion (no frames, so every stage waits out its 250 ms timer) the disabled button can be pressed.
        ctx = browser.new_context(viewport={'width': 1440, 'height': 900})
        ctx.add_init_script('window.requestAnimationFrame = () => 0;')
        pg = ctx.new_page()
        pg.goto(URL, wait_until='commit')
        pg.wait_for_function("document.getElementById('go') && document.getElementById('go').textContent === 'Fitting the interior'", timeout=20000, polling=10)
        box = pg.locator('#go').bounding_box()
        pg.mouse.move(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
        pg.mouse.down()
        pressed = pg.evaluate("getComputedStyle(document.getElementById('go')).transform")
        pg.mouse.up()
        check('T12 a button that is still loading does not press down', pressed in ('none', 'matrix(1, 0, 0, 1, 0, 0)'), pressed)
        ctx.close()

    if wants('T13'):
        # The two people. His left hand holds the wheel at nine o'clock, a quarter turn from the top toward his
        # window (that it goes with the wheel as it turns is T7's); she holds three books on her lap, her hands
        # on the top cover.
        ctx, pg, logs = open_page(browser)
        pg.evaluate("document.getElementById('card').hidden = true; __pp.freeze(true); __pp.step(2)")
        rest = pg.evaluate('__pp.hands()')
        check('T13 his left hand holds the wheel at nine o\'clock', abs(rest['left'] - 90) <= 5, f"{rest['left']:.1f} degrees from the top, toward his window")
        books = rest['books']
        check('T13 she holds three books on her lap', books['count'] == 3, str(books['count']))
        check('T13 and both hands lie on the top cover: none goes in, none floats (-2 to +6 mm)',
              all(-0.002 <= g <= 0.006 for g in books['gap'].values()), str({k: round(v * 1000, 1) for k, v in books['gap'].items()}))
        check('T13 and the pile rests on her: under 3 mm of it in her lap, and no more than 6 mm of it above it',
              books.get('sink', 1) < 0.003 and books.get('float', 1) <= 0.006,
              f"{books.get('sink', 1) * 1000:.1f} mm in, {books.get('float', 1) * 1000:.1f} mm above")
        pg.evaluate("__pp.mode('fp'); __pp.cam(0.38, 1.3, 0.5, 0.38, 0.65, 0.28, 38); document.getElementById('card').hidden = true; __pp.step(1/60)")
        pg.wait_for_timeout(200)
        shares = cover_shares(pg.screenshot())
        pg.screenshot(path=os.path.join(SHOTS, 'T13-pile.png'))
        pg.evaluate('__pp.cam()')
        # The top book reads "Projects": gold lettering on its cover, upright from her seat, with her fingertips stopping short of it.
        view = books.get('title')
        ink = {'gold': 0, 'upright': False, 'skin': 0}
        light = (0.0, 0.0)
        if view:
            pg.evaluate(f"document.getElementById('dot').style.visibility = 'hidden'; __pp.cam({', '.join(f'{v:.4f}' for v in view['eye'] + view['at'])}, 20); __pp.step(1/60)")
            pg.wait_for_timeout(250)
            plate = pg.screenshot(path=os.path.join(SHOTS, 't13-the-title.png'))
            # The same picture with a sheet hung in the sun's way, so that its shadow falls across the book: the gold must darken as the
            # cover does.
            pg.evaluate(f"__pp.shade({', '.join(f'{v:.4f}' for v in view['at'])}); __pp.step(1/60)")
            pg.wait_for_timeout(250)
            shaded = pg.screenshot(path=os.path.join(SHOTS, 't13-the-title-shaded.png'))
            pg.evaluate("__pp.shade(); __pp.step(1/60)")
            pg.evaluate("document.getElementById('dot').style.visibility = ''; __pp.cam()")
            ink = title_ink(plate, 0.28, 20)
            light = gold_light(plate, shaded, 0.28, 20)
        # And from where she sits: her eyes look at the lettering (the head tips down to it) and the word is there, whole, in the middle
        # of the picture, not behind her fingers or forearms or lost to the slant of the pile. (With the lettering gone the same strip
        # holds no gold at all.)
        def seat_title(page, at, tag):
            """The lettering as she sees it from her seat: the gold pixels in the strip across the middle of her view of it, how far across
            they reach, and how many lie in each sixth of that reach."""
            page.evaluate("document.getElementById('dot').style.visibility = 'hidden'; __pp.mode('fp'); __pp.cam()")
            for _ in range(3):
                page.evaluate(f"(() => {{ const a = __pp.aimAt({', '.join(f'{v:.4f}' for v in at)}); __pp.look(a[0], a[1]); __pp.step(1/60); }})()")
            page.wait_for_timeout(250)
            seat_png = page.screenshot(path=os.path.join(SHOTS, f't13-the-title-from-her-seat{tag}.png'))
            page.evaluate("document.getElementById('dot').style.visibility = ''; __pp.look(0, 0); __pp.step(1/60)")
            strip = Image.open(io.BytesIO(seat_png)).convert('RGB').crop((720 - 110, 450 - 30, 720 + 110, 450 + 30)).tobytes()
            gold = [[1 if (strip[(y * 220 + x) * 3] > 170 and strip[(y * 220 + x) * 3 + 1] > 140 and strip[(y * 220 + x) * 3 + 2] < 150 and strip[(y * 220 + x) * 3] > strip[(y * 220 + x) * 3 + 2] + 60) else 0 for x in range(220)] for y in range(60)]
            cols = [sum(gold[y][x] for y in range(60)) for x in range(220)]
            lit_cols = [x for x, c in enumerate(cols) if c]
            reach = (lit_cols[-1] - lit_cols[0] + 1) if lit_cols else 0
            sixths = [sum(cols[lit_cols[0] + k * reach // 6: lit_cols[0] + (k + 1) * reach // 6]) for k in range(6)] if lit_cols else [0] * 6
            return sum(cols), reach, sixths

        seat, reach, sixths = seat_title(pg, view['at'], '') if view else (0, 0, [0] * 6)

        # The top cover is a picture, not a plain colour: from her seat the red car on its road shows between her fingers.
        def seat_car(page, at, tag):
            """Pixels of the car's red (#e84a5f, lit) in the window below the title, as she sees it from her seat. The sky's
            orange band is as red on paper, but not as lit in this look: the same cover without the car gives none."""
            page.evaluate("document.getElementById('dot').style.visibility = 'hidden'; __pp.mode('fp'); __pp.cam()")
            for _ in range(3):
                page.evaluate(f"(() => {{ const a = __pp.aimAt({at[0]:.4f}, {at[1] - 0.02:.4f}, {at[2] + 0.05:.4f}); __pp.look(a[0], a[1]); __pp.step(1/60); }})()")
            page.wait_for_timeout(250)
            png = page.screenshot(path=os.path.join(SHOTS, f't13-the-cover-art-from-her-seat{tag}.png'))
            page.evaluate("document.getElementById('dot').style.visibility = ''; __pp.look(0, 0); __pp.step(1/60)")
            win = Image.open(io.BytesIO(png)).convert('RGB').crop((720 - 160, 450 - 135, 720 + 180, 450 + 295)).tobytes()
            return sum(1 for i in range(0, len(win), 3) if win[i] > 205 and win[i + 1] < 100 and 50 < win[i + 2] < 125)

        car_px = seat_car(pg, view['at'], '') if view else 0
        check('T13 the top book has a picture on its cover, not a plain colour: the red rally car shows from her seat (at least 300 of its red pixels, 421 seen; none without the car)', car_px >= 300, f'{car_px} red pixels')
        art = view['art'] if view else None
        ratio = [art['board'][i] / art['image'][i] for i in (0, 1)] if art else [1, 0]
        check('T13 and the picture is not stretched: a pixel of it is as long across the board as along it (within 1 %)', abs(ratio[0] / ratio[1] - 1) < 0.01, f'{ratio}')
        check('T13 the top book reads "Projects" from her seat too, the whole word: at least 1,500 gold pixels (1,619 seen), reaching 170 or more pixels across, and at least 150 in each sixth of that reach (so no part of it is hidden)',
              seat >= 1500 and reach >= 170 and min(sixths) >= 150, f'{seat} gold pixels, {reach} across, sixths {sixths}')
        check('T13 the top book reads "Projects" in gold (at least 20,000 gold pixels in the lettering, seen straight on)', bool(view) and view['text'] == 'Projects' and ink['gold'] >= 20000, f"{view and view['text']!r}, {ink['gold']} gold pixels")
        check('T13 and the lettering is upright: the P is taller than the s, the j hangs below the line, its dot is lighter than its hook', ink['upright'], str(ink))
        check('T13 and the lettering takes shadow like the cover under it (a shadow across the book darkens the gold by a fifth or more)', light[0] > 100 and light[1] <= 0.8 * light[0], f'lit {light[0]:.1f}, in shade {light[1]:.1f} of 255')
        check('T13 and her fingers stop short of the title (under 100 skin-coloured pixels in the strip it stands in)', bool(view) and ink['skin'] < 100, f"{ink['skin']} skin pixels")
        # The look's own materials: in the toon look the lettering is cel-shaded like the rest of the book (the default look is not).
        tctx, tpg, tlogs = open_page(browser, url=URL + ('&' if '?' in URL else '?') + 'style=toon')
        tpg.evaluate("document.getElementById('card').hidden = true; __pp.freeze(true); __pp.step(2)")
        tview = tpg.evaluate('__pp.hands().books.title')
        toon_seat = seat_title(tpg, tview['at'], '-toon') if tview else (0, 0, [0] * 6)
        tctx.close()
        check('T13 and the lettering is made like the rest of the look (a standard material by default, a toon one at ?style=toon)', bool(view) and view['material'] == 'MeshStandardMaterial' and bool(tview) and tview['material'] == 'MeshToonMaterial', f"{view and view['material']}, toon look {tview and tview['material']}")
        check('T13 and the lettering still reads in the toon look, from her seat (the whole word again, a little looser: 1,000 gold pixels, 150 across, 100 in each sixth)',
              toon_seat[0] >= 1000 and toon_seat[1] >= 150 and min(toon_seat[2]) >= 100, f'{toon_seat[0]} gold pixels, {toon_seat[1]} across, sixths {toon_seat[2]}')
        logs.extend(tlogs)
        check('T13 and all three covers show from above (each fills at least 0.4% of the picture)', all(v >= 0.4 for v in shares.values()),
              ', '.join(f'{k} {v:.2f}%' for k, v in shares.items()))
        check('T13 no console errors or warnings (both hands reach what they hold)', not logs, '; '.join(logs[:3]))
        ctx.close()

    if wants('T14'):
        # Her side of the dash, as in the owner's pictures 6 and 8: a lid in a raised frame that opens (the glove box), and a
        # row of five toggles under the gauges.
        ctx, pg, logs = open_page(browser)
        pg.click('#go')
        pg.wait_for_timeout(400)
        pg.evaluate('__pp.freeze(true)')
        rest = pg.evaluate('__pp.glow()')  # on a fresh page, before anything is pointed at
        found = find(pg, 'glovebox')
        g0 = pg.evaluate('__pp.glove()')
        mid = [(a + b) / 2 for a, b in zip(g0['lid']['min'], g0['lid']['max'])]
        target = pg.evaluate(f'__pp.aimAt({mid[0]}, {mid[1]}, {mid[2]})')  # the middle of the shut lid, where a person aims
        pg.evaluate('__pp.look(0, 0); __pp.freeze(false)')
        check('T14 the glove box can be found by pointing', bool(found), str(found))
        if found:
            pg.mouse.move(720, 450)
            turn_to(pg, *target)
            i = info(pg)
            ring = pg.evaluate("document.getElementById('dot').classList.contains('on')")
            check('T14 pointing at the lid lights it and the dot rings', i['hovered'] == 'glovebox' and i['lit'] == ['glovebox'] and ring, f"{i['hovered']}, lit {i['lit']}")
            pg.evaluate('__pp.freeze(true)')
            shut = pg.evaluate('__pp.glove()')
            pg.mouse.down()
            pg.mouse.up()
            pg.evaluate('__pp.step(0.7)')
            wide = pg.evaluate('__pp.glove()')
            still = info(pg)['hovered']
            pg.screenshot(path=os.path.join(SHOTS, 't14-glovebox-open.png'))
            pg.mouse.down()
            pg.mouse.up()
            pg.evaluate('__pp.step(0.7)')
            again = pg.evaluate('__pp.glove()')
            check('T14 a real click opens the lid all the way, another closes it', shut['open'] == 0 and wide['open'] == 1 and again['open'] == 0,
                  f"{shut['open']}, {wide['open']}, {again['open']}")
            check('T14 and while it lies open the dot is still on it, so a second click at the same spot closes it', still == 'glovebox', str(still))
            away = pg.evaluate('__pp.look(0, 0); __pp.step(0.05); __pp.glow()')
            check('T14 pointing away puts every glowing part back to the shade it had before, not to black (the lid is cabin paint, which is not black)',
                  info(pg)['hovered'] is None and away == rest and any(v for vs in rest.values() for v in vs), f'before {rest}, after {away}')
            # The lid's own vertices, against its hinge: up is y and toward her is z.
            foot = lambda g: g['lid']['min'][1] - g['hinge'][1]
            tall = lambda g: g['lid']['max'][1] - g['lid']['min'][1]
            out = lambda g: g['lid']['max'][2] - g['hinge'][2]
            check('T14 shut, the lid stands on its hinge: its foot at the hinge, 8 cm tall, flat to the dash',
                  abs(foot(shut)) <= 0.006 and 0.075 <= tall(shut) <= 0.09 and out(shut) < 0.02,
                  f"foot {foot(shut) * 1000:.1f} mm from the hinge, {tall(shut) * 1000:.0f} mm tall, {out(shut) * 1000:.0f} mm out")
            check('T14 open, it has swung down on that hinge toward her, as a shelf (6 cm or more out, no higher than 4 cm above the hinge, none of it below it by more than 2 cm)',
                  out(wide) >= 0.06 and wide['lid']['max'][1] - wide['hinge'][1] <= 0.04 and foot(wide) >= -0.02,
                  f"{out(wide) * 1000:.0f} mm out, {(wide['lid']['max'][1] - wide['hinge'][1]) * 1000:.0f} mm up, foot {foot(wide) * 1000:.0f} mm")
            check('T14 and shut again it is back where it was', abs(foot(again) - foot(shut)) < 0.001 and abs(out(again) - out(shut)) < 0.001, str(again['lid']))
        # The lid is long and sits across her seat, from the owner's note of 2026-12-16 ("longer and centered to the passenger").
        wide_lid = g0['lid']['max'][0] - g0['lid']['min'][0]
        mid_lid = (g0['lid']['max'][0] + g0['lid']['min'][0]) / 2
        check('T14 the lid is long (at least 38 cm across; it was 27) and centred on her seat (within 2 cm)',
              wide_lid >= 0.38 and abs(mid_lid - g0['her']) <= 0.02, f"{wide_lid * 1000:.0f} mm across, its middle {mid_lid * 1000:.0f} mm, her seat {g0['her'] * 1000:.0f} mm")
        # The row under the gauges: four toggles and a knob with a red pointer. Seen from above the gear lever's ball, with the
        # people out of the way, the toggles' chrome tips are four separate wide bright patches along the plate (a screw is narrow),
        # and the pointer is the only red above the console's rocker.
        pg.evaluate("__pp.people(false); __pp.mode('fp'); __pp.cam(-0.005, 0.95, 0.15, -0.005, 0.7, -0.25, 24); document.getElementById('card').hidden = true; __pp.step(1/60)")
        pg.wait_for_timeout(200)
        # A tree's shade over the dash would dim the chrome and the red below the counts' levels, and where one falls depends on
        # the forest, not on the dash: the one picture is taken with the forest away, so no tree shades it.
        pg.evaluate('__pp.forest(false); __pp.step(1/60)')
        pg.wait_for_timeout(200)
        row = pg.screenshot()
        toggles, red = bright_patches(row), red_pixels(row, (0, 0, 1440, 700), 90)
        pg.screenshot(path=os.path.join(SHOTS, 't14-switches.png'))
        pg.evaluate('__pp.forest(true)')
        # The round vent that stood at the end of her side of the dash is gone (the owner: "you can skip the circular air vent").
        # A vent can be seen in two places now: through the open lid, where the old one would show in the black pocket (the long
        # lid hides it when shut), and on the open face beyond the lid, out to the end of the dash. Both must be plain dark: no steel
        # ring, no bright vanes. (The page's own dot sits in the middle of every picture, so it is hidden for these.)
        dark = lambda crop: max(Image.open(io.BytesIO(pg.screenshot())).convert('L').crop(crop).tobytes())
        pg.evaluate("document.getElementById('dot').style.visibility = 'hidden'; __pp.gloveTo(1); __pp.cam(0.545, 0.79, 0.15, 0.545, 0.7425, -0.244, 14); __pp.step(1/60)")
        pg.wait_for_timeout(200)
        pocket = dark((420, 300, 1020, 600))
        pg.screenshot(path=os.path.join(SHOTS, 't14-the-open-pocket.png'))
        pg.evaluate("__pp.gloveTo(0); __pp.cam(0.72, 0.8, 0.25, 0.72, 0.745, -0.244, 30); __pp.step(1/60)")
        pg.wait_for_timeout(200)
        beside = dark((400, 150, 1000, 740))  # the bare face between the lid's frame (ends near x 365 px) and the crank (starts near x 1020 px)
        pg.screenshot(path=os.path.join(SHOTS, 't14-face-beside-the-lid.png'))
        pg.evaluate("document.getElementById('dot').style.visibility = ''; __pp.cam(); __pp.people(true)")
        check('T14 no round vent shows in the open glove box (the pocket is plain dark: no pixel above 80 of 255)', pocket < 80, f'brightest {pocket}')
        check('T14 no round vent stands on the open face beside the lid (it is plain dark: no pixel above 80 of 255)', beside < 80, f'brightest {beside}')
        check('T14 the dash carries a row of four toggles under the gauges', toggles == 4, f'{toggles} wide bright patches along the row')
        check('T14 and a knob with a red pointer at the end of it', red >= 800, f'{red} red pixels')
        check('T14 no console errors or warnings', not logs, '; '.join(logs[:3]))
        ctx.close()

    if wants('T15'):
        # The instrument pod, as in the owner's picture 6: a small gauge, the speedometer, the rev counter (the two as big as
        # each other), a small gauge, and a red lamp up beside the last gauge. The live needles turn at their own dials.
        ctx, pg, logs = open_page(browser)
        pg.click('#go')
        pg.wait_for_timeout(400)
        pod = pg.evaluate('__pp.pod()')
        by_x = sorted(pod['gauges'], key=lambda g: g['x'])
        order = [g['dial'] for g in by_x]
        check('T15 the pod runs small gauge, speedometer, rev counter, small gauge, left to right', order == [2, 0, 1, 3], str(order))
        speed, revs = by_x[1], by_x[2]
        small = max(by_x[0]['r'], by_x[3]['r'])
        check('T15 the speedometer and the rev counter are as big as each other, and bigger than the small gauges',
              abs(speed['r'] - revs['r']) <= 0.1 * speed['r'] and min(speed['r'], revs['r']) >= 1.4 * small,
              f"radii {speed['r']}, {revs['r']}, small {small}")
        gaps = [b['x'] - b['r'] - (a['x'] + a['r']) for a, b in zip(by_x, by_x[1:])]
        check('T15 no two dials touch (each is clear of the next by at least 16 mm, so their black bezels stay apart)', all(g >= 0.016 for g in gaps), f'gaps {gaps}')
        check('T15 the needles turn at the speedometer and at the rev counter',
              abs(pod['needles']['speed'] - speed['x']) <= 0.001 and abs(pod['needles']['revs'] - revs['x']) <= 0.001, str(pod['needles']))
        lamp = pod['lamp']
        c = lamp['color'] if lamp else 0
        check('T15 a red lamp is drawn up beside the last gauge, clear of the rev counter (read from the lamp as built, not from a number)',
              bool(lamp) and lamp['drawn'] and (c >> 16) & 255 >= 3 * max((c >> 8) & 255, c & 255)
              and lamp['x'] >= revs['x'] + revs['r'] and lamp['x'] <= by_x[3]['x'] and lamp['y'] >= 0.88, str(lamp))
        check('T15 no console errors or warnings', not logs, '; '.join(logs[:3]))
        ctx.close()

    if wants('T16'):
        # The arcade buttons: a console hung on the roof's lining above the rear-view mirror, its face upright and tipped toward the back
        # of the car (toward her seat, not her side), with one square button for each link (LinkedIn, GitHub, YouTube) in that order from her left to her
        # right, each in the site's colours and with its logo, lit from within. Pointing at one lights it and names it; a click opens its
        # address in a new tab and the button sinks and comes back.
        ctx, pg, logs = open_page(browser, init="window.__opened = []; window.open = (u, t, f) => { window.__opened.push([u, t, f]); return null; };")
        pg.click('#go')
        pg.wait_for_timeout(400)
        pg.evaluate('__pp.freeze(true)')
        bars = pg.evaluate('__pp.arcade()')
        rest_glow = {b['id']: b['glow'] for b in bars}  # a button shines a little at rest (lit from within); pointing at it adds to that
        by_x = sorted(bars, key=lambda b: b['x'])
        check('T16 three arcade buttons run LinkedIn, GitHub, YouTube from left to right', [b['id'] for b in by_x] == ['linkedin', 'github', 'youtube'], str([b['id'] for b in by_x]))
        dist = lambda a, b: math.dist((a['x'], a['y'], a['z']), (b['x'], b['y'], b['z']))
        gaps = [round(dist(a, b) * 1000, 1) for a, b in zip(by_x, by_x[1:])]
        mid = sum(b['x'] for b in bars) / len(bars)
        low = min(b['y'] for b in bars)
        mid_z = sum(b['z'] for b in bars) / len(bars)
        check('T16 they are 5.6 cm apart (within 2 mm), on the roof above the rear-view mirror (middle x within 2 cm of its 0 and z within 15 cm of its 0.09, every button above its top edge, y 1.257)',
              all(54 <= g <= 58 for g in gaps) and abs(mid) <= 0.02 and abs(mid_z - 0.09) <= 0.15 and low >= 1.27, f'gaps {gaps} mm, middle x {mid * 1000:.0f} mm, z {mid_z * 1000:.0f} mm, lowest y {low:.3f}')
        check('T16 each button goes to its own address, from the vault of links (https, no tracking)',
              {b['id']: b['url'] for b in bars} == {
                  'linkedin': 'https://www.linkedin.com/in/vatsalunadkat/', 'github': 'https://github.com/vatsalunadkat', 'youtube': 'https://www.youtube.com/@vatsalunadkat'},
              str({b['id']: b['url'] for b in bars}))
        for n, bar in enumerate(bars):
            # Tipping her head up moves her eyes a few centimetres, so the aim is settled in three passes from where the head ends up.
            for _ in range(3):
                pg.evaluate(f"(() => {{ const a = __pp.aimAt({bar['x']}, {bar['y']}, {bar['z']}); __pp.look(a[0], a[1]); __pp.step(1/60); }})()")
            target = pg.evaluate(f"__pp.aimAt({bar['x']}, {bar['y']}, {bar['z']})")
            pg.evaluate('__pp.look(0, 0); __pp.freeze(false)')
            pg.mouse.move(720, 450)
            turn_to(pg, *target)
            i = info(pg)
            tip = pg.evaluate("(() => { const t = document.getElementById('tip'); return t.hidden ? null : t.innerText.trim(); })()")
            glow = [x['glow'] for x in pg.evaluate('__pp.arcade()') if x['id'] == bar['id']][0]
            ring = pg.evaluate("document.getElementById('dot').classList.contains('on')")
            check(f"T16 pointing at {bar['label']} lights it, rings the dot and names it ('Open {bar['label']}')",
                  i['hovered'] == f"link-{bar['id']}" and i['lit'] == [f"link-{bar['id']}"] and glow != rest_glow[bar['id']] and ring and tip == f"Open {bar['label']}", f"{i['hovered']}, lit {i['lit']}, glow {glow:#x} against {rest_glow[bar['id']]:#x} at rest, ring {ring}, label {tip}")
            pg.evaluate('__pp.freeze(true)')
            pg.mouse.down()
            pg.mouse.up()
            pg.evaluate('__pp.step(0.09)')
            sunk = [x['sunk'] for x in pg.evaluate('__pp.arcade()') if x['id'] == bar['id']][0]
            opened = pg.evaluate('window.__opened.slice()')
            pg.mouse.down()
            pg.mouse.up()
            again = pg.evaluate('window.__opened.length')
            pg.evaluate('__pp.step(0.3)')
            back = [x['sunk'] for x in pg.evaluate('__pp.arcade()') if x['id'] == bar['id']][0]
            check(f"T16 a click on {bar['label']} opens {bar['url']} in a new tab, once",
                  len(opened) == n + 1 and opened[-1][0] == bar['url'] and opened[-1][1] == '_blank' and 'noopener' in (opened[-1][2] or ''), str(opened))
            check(f"T16 and the {bar['label']} button sinks 3.5 to 6 mm and comes back", 0.0035 <= sunk <= 0.006 and abs(back) < 0.0005, f'sunk {sunk * 1000:.1f} mm, then {back * 1000:.1f} mm')
            check(f"T16 and a second click on {bar['label']} while it is still sinking opens nothing more (a double click is one tab)", again == n + 1, f'{again} opened, {n + 1} expected')
        # Pointing at the edge of a cap picks that cap, not its neighbour: she looks up from the side, so a hit box that hangs deep below
        # the panel would sit in front of the next button's. Each button is aimed at in four places on its own cap: the middle of its front
        # wall (the side toward her), the front corner on her side, the front corner away from her, and its right wall, in the middle and at its foot
        # (the part nearest the panel, where the next button's box reaches furthest), and the strip of its dark frame to the right of the cap, and the back of its face and of its frame (the ray runs sideways past a deep box there only if the
        # box stays clear of them).
        pg.evaluate('__pp.look(0, 0); __pp.freeze(false)')
        edge_misses = []
        n = pg.evaluate('__pp.arcadeBar()')['normal']  # the panel leans back: its up is the normal turned a quarter, (0, n.z, -n.y), and its right is the car's
        for bar in by_x:
            # (x along the panel, y up its face, out of its face), in metres from the middle of the cap's face
            for label, (px, py, po) in {'front': (0, 0.0145, 0), 'front near corner': (0.012, 0.0145, 0), 'front far corner': (-0.012, 0.0145, 0),
                                        'right wall': (0.0145, 0, 0), 'foot of the right wall': (0.0145, 0, -0.0027), 'right strip of its frame': (0.020, 0, -0.0052),
                                        'back near corner of its face': (0.012, -0.012, 0.003), 'back right of its frame': (0.020, -0.018, -0.0052)}.items():
                dx, dy, dz = px, n[2] * py + n[1] * po, -n[1] * py + n[2] * po
                at = (bar['x'] + dx, bar['y'] + dy, bar['z'] + dz)
                for _ in range(3):
                    pg.evaluate(f"(() => {{ const a = __pp.aimAt({at[0]:.4f}, {at[1]:.4f}, {at[2]:.4f}); __pp.look(a[0], a[1]); __pp.step(1/60); }})()")
                target = pg.evaluate(f'__pp.aimAt({at[0]:.4f}, {at[1]:.4f}, {at[2]:.4f})')
                pg.evaluate('__pp.look(0, 0); __pp.freeze(false)')
                pg.mouse.move(720, 450)
                turn_to(pg, *target)
                got = info(pg)['hovered']
                if got != f"link-{bar['id']}":
                    edge_misses.append(f"{bar['label']} {label}: {got}")
        pg.evaluate('__pp.look(0, 0); __pp.freeze(true)')
        check('T16 pointing at the front or the side of a cap picks that button, not its neighbour (24 places: 8 on each of the 3 buttons, from her seat)', not edge_misses, '; '.join(edge_misses))
        # The console lies under the roof: nothing of it is above the roof's top (a ray from above over its whole footprint meets the roof,
        # at least 1 mm over the console's highest corner), and the roof is there to be met.
        con = pg.evaluate('__pp.arcadeBar()')
        lean = math.degrees(math.atan2(-con['normal'][1], con['normal'][2]))  # how far the face looks below level: 0 is an upright wall, 90 flat in the lining
        check('T16 the panel stands upright, tipped toward the back of the car, a console on the roof: its face looks 25 to 45 degrees below level, toward her seat and not toward her side',
              abs(con['normal'][0]) < 0.005 and con['normal'][2] > 0 and 25 <= lean <= 45, f"normal {con['normal']}, {lean:.1f} degrees below level")
        xs = [c[0] for c in con['corners']]
        zs = [c[2] for c in con['corners']]
        top = max(c[1] for c in con['corners'])
        pts = [(min(xs) + (max(xs) - min(xs)) * i / 10, min(zs) + (max(zs) - min(zs)) * j / 10) for i in range(11) for j in range(11)]
        seen_roof = pg.evaluate(f"{[list(q) for q in pts]}.map(([x, z]) => __pp.roofTop(x, z))")
        roof = [r[0] if r else None for r in seen_roof]
        names = sorted({r[1] for r in seen_roof if r})
        window = pg.evaluate('__pp.roofTop(0, 0.5)')  # (positive control: further back, where the roof window is, the ray names it)
        check('T16 the panel lies under the roof lining, not under its window (over its footprint the roof is met from above 1.33 to 1.36 high, is no roof glass, and is at least 1 mm over its highest corner: 121 rays)',
              all(y is not None and 1.33 <= y <= 1.36 and y >= top + 0.001 for y in roof) and 'roofGlass' not in names and bool(window) and window[1] == 'roofGlass', f'highest corner {top:.3f}, roof {min((y for y in roof if y is not None), default=None)} to {max((y for y in roof if y is not None), default=None)}, {sum(y is None for y in roof)} misses, parts met {names}')
        # Its face: a ray straight up at it from 30 cm meets the panel between the buttons and at its two ends (the panel's face, 4 mm out
        # of its middle), and a button's front (14.5 mm out), so the panel is really there, behind and around the buttons.
        rays = pg.evaluate("[[-0.028, 0], [0.028, 0], [-0.0835, 0], [0.0835, 0], [-0.056, 0], [0, 0], [0.056, 0]].map(([x, y]) => __pp.consoleRay(x, y))")
        check('T16 the buttons sit in a panel (a ray at its face meets it 4 mm out between the buttons and at its ends, and a button 14.5 mm out)',
              all(r is not None and abs(r - 0.296) <= 0.0025 for r in rays[:4]) and all(r is not None and abs(r - 0.2855) <= 0.0025 for r in rays[4:]), str(rays))
        # Each button wears its logo, seen as she sees it when she looks up at it (a camera 28 cm away, 45 degrees up at it from behind it,
        # the picture upright): the LinkedIn button is blue with a white "in" on it, the GitHub one light with the dark cat, the YouTube one
        # red with the white play button. Each button's place in the picture is read from the scene (capBox).
        look_up = "(() => { const c = __pp.arcadeBar().centre; __pp.cam(c[0], c[1] - 0.2, c[2] + 0.2, c[0], c[1], c[2], 30); })(); __pp.step(1/60)"
        hide = "for (const id of ['tip', 'dot']) document.getElementById(id).style.visibility = 'hidden'"
        def logo_shares(page, tag):
            """Each button's logo as the picture shows it, from the camera that looks up at the panel."""
            page.evaluate(f"__pp.look(0, 0); __pp.step(0.05); {hide}")
            page.evaluate(look_up)
            page.wait_for_timeout(250)
            shot = page.screenshot(path=os.path.join(SHOTS, f't16-the-arcade-panel{tag}.png'))
            boxes = {name: page.evaluate(f"__pp.capBox('{name}')") for name in ('linkedin', 'github', 'youtube')}
            page.evaluate("for (const id of ['tip', 'dot']) document.getElementById(id).style.visibility = ''; __pp.cam()")
            img = Image.open(io.BytesIO(shot)).convert('RGB')
            out = {}
            for name, (l, t, r, b) in boxes.items():
                w_, h_ = r - l, b - t
                f = img.crop((int(l + 0.1 * w_), int(t + 0.1 * h_), int(r - 0.1 * w_), int(b - 0.1 * h_))).tobytes()
                n = len(f) // 3
                px = [(f[i], f[i + 1], f[i + 2]) for i in range(0, len(f), 3)]
                white = sum(1 for r_, g_, b2 in px if min(r_, g_, b2) >= 170) / n
                light = sum(1 for r_, g_, b2 in px if min(r_, g_, b2) >= 95 and max(r_, g_, b2) - min(r_, g_, b2) < 40) / n
                dark = sum(1 for r_, g_, b2 in px if max(r_, g_, b2) <= 70) / n
                blue = sum(1 for r_, g_, b2 in px if b2 > 1.6 * r_ and b2 > 100) / n
                red = sum(1 for r_, g_, b2 in px if r_ > 2.2 * max(g_, b2) and r_ > 110) / n
                out[name] = (round(white, 3), round(dark, 3), round(blue, 3), round(red, 3), round(light, 3))
            return out

        shares = logo_shares(pg, '')
        check('T16 and each wears its logo: LinkedIn a white "in" on blue, GitHub the dark cat on a light button, YouTube the white play button on red (white, dark, blue, red, light shares of each button)',
              shares['linkedin'][0] >= 0.04 and shares['linkedin'][2] >= 0.4 and shares['github'][1] >= 0.08 and shares['github'][4] >= 0.3 and shares['youtube'][0] >= 0.04 and shares['youtube'][3] >= 0.4, str(shares))
        # Pointing at a button warms it where it can be seen (the lift of the plastic and its own light must not swallow the glow, white
        # GitHub's most of all): seen from the same place, the top rim of its cap is redder (by 20 or more of 255) lit than unlit.
        warm = {}
        pg.evaluate(f"{hide}; __pp.freeze(true)")
        for bar in by_x:
            for _ in range(3):
                pg.evaluate(f"(() => {{ const a = __pp.aimAt({bar['x']}, {bar['y']}, {bar['z']}); __pp.look(a[0], a[1]); __pp.step(1/60); }})()")
            hov = info(pg)['hovered']
            reds = []
            for state in ('lit', 'unlit'):
                if state == 'unlit':
                    pg.evaluate('__pp.look(0, 0); __pp.step(0.05)')
                pg.evaluate(look_up)
                pg.wait_for_timeout(250)
                l, t, r, b = pg.evaluate(f"__pp.capBox('{bar['id']}')")
                band = Image.open(io.BytesIO(pg.screenshot())).convert('RGB').crop((int(l + 0.2 * (r - l)), int(t + 0.05 * (b - t)), int(r - 0.2 * (r - l)), int(t + 0.2 * (b - t)))).tobytes()
                reds.append(sum(band[0::3]) / (len(band) // 3))
            warm[bar['id']] = round(reds[0] - reds[1], 1) if hov == f"link-{bar['id']}" else None
            pg.evaluate('__pp.cam()')
        pg.evaluate("for (const id of ['tip', 'dot']) document.getElementById(id).style.visibility = ''; __pp.look(0, 0); __pp.step(0.05)")
        check('T16 and pointing at a button warms it where it can be seen (the red of its cap rim up by 20 or more of 255, lit against unlit)', all(v is not None and v >= 20 for v in warm.values()) and len(warm) == 3, str(warm))
        # The logos are made like the rest of the look: standard materials by default, toon ones (cel-shaded) at ?style=toon.
        tctx, tpg, tlogs = open_page(browser, url=URL + ('&' if '?' in URL else '?') + 'style=toon')
        toon_logos = {a['id']: a['logo'] for a in tpg.evaluate('__pp.arcade()')}
        tpg.click('#go')
        tpg.wait_for_timeout(400)
        tpg.evaluate('__pp.freeze(true)')
        toon_shares = logo_shares(tpg, '-toon')
        tctx.close()
        check('T16 and the logos are made like the rest of the look (standard materials by default, toon ones at ?style=toon)',
              all(b['logo'] == 'MeshStandardMaterial' for b in bars) and set(toon_logos.values()) == {'MeshToonMaterial'} and len(toon_logos) == 3, f"{[b['logo'] for b in bars]}, toon look {toon_logos}")
        check('T16 and the logos still read in the toon look (the same colours and shapes, a little looser: the "in" and the play button white, the cat dark, the buttons blue, light and red)',
              toon_shares['linkedin'][0] >= 0.03 and toon_shares['linkedin'][2] >= 0.3 and toon_shares['github'][1] >= 0.06 and toon_shares['github'][4] >= 0.25 and toon_shares['youtube'][0] >= 0.03 and toon_shares['youtube'][3] >= 0.3, str(toon_shares))
        logs.extend(tlogs)
        pg.evaluate('__pp.look(0, 0); __pp.step(0.05)')
        check('T16 pointing away takes the label away and puts every button back to its own shade',
              info(pg)['hovered'] is None and pg.evaluate("document.getElementById('tip').hidden") and all(x['glow'] == rest_glow[x['id']] for x in pg.evaluate('__pp.arcade()')), str(pg.evaluate('__pp.arcade()')))
        check('T16 no console errors or warnings', not logs, '; '.join(logs[:3]))
        ctx.close()

    if wants('T17'):
        # His page: pointing at the driver names him; a click makes him face her and opens the About page as a sheet his glasses project
        # (a beam from the top outer corner of the lens to the sheet's edge), with a Timeline tab laid out as a road, the car at the end of 2026.
        ctx, pg, logs = open_page(browser, init=NO_LOCK)
        ctx.grant_permissions(['clipboard-read', 'clipboard-write'])
        pg.click('#go')
        pg.wait_for_timeout(400)
        for _ in range(3):
            pg.evaluate("(() => { const a = __pp.aimAt(-0.38, 1.13, 0.5); __pp.look(a[0], a[1]); __pp.step(1/60); })()")
        pg.mouse.move(720, 450)
        pg.evaluate('__pp.step(1/60)')
        before = info(pg)
        tip = pg.evaluate("(() => { const t = document.getElementById('tip'); return t.hidden ? null : t.innerText.trim(); })()")
        check("T17 pointing at the driver names him ('Talk to him')", before['hovered'] == 'driver' and tip == 'Talk to him', f"{before['hovered']}, tip {tip!r}")
        pg.mouse.down()
        pg.mouse.up()
        pg.wait_for_timeout(1600)
        page = pg.evaluate('__pp.page()')
        vis = lambda sel: pg.evaluate(f"(() => {{ const e = document.querySelector('{sel}'); return !!e && e.getClientRects().length > 0; }})()")
        check('T17 a click on him opens his About page: the sheet is shown, the start card is gone and the view has closed in (field of view 48)',
              page['screen'] == 'about' and page['shown'] and page['fov'] == 48 and vis('#about') and not vis('#card'), str(page))
        check('T17 he faces her while it is open', info(pg)['driver']['target'] == 'you', str(info(pg)['driver']['target']))
        APPROVED = about_flag(open(os.path.join(ROOT, 'src', 'content.js')).read())
        check('T17 src/content.js says whether about.md is approved (ABOUT_APPROVED = true or false)', APPROVED is not None)
        text = pg.evaluate("[document.getElementById('ab-name').textContent, document.getElementById('ab-prompt').textContent, !!document.getElementById('ab-file')]")
        check('T17 it says who he is, offers a short prompt that only points to about.md, and shows the about.md card only once he has agreed',
              text[0] == 'Vatsal Unadkat' and text[1].startswith('Read https://') and text[1].split()[1].endswith('/about.md') and len(text[1]) <= 200 and 'Georgia Tech' not in text[1] and text[2] is bool(APPROVED), str(text)[:200])
        if URL.startswith('http'):
            md = pg.request.get(urljoin(URL, 'about.md'))  # not through the page: the browser logs a 404 it fetches as a console error
            body = md.text() if md.status == 200 else None
        else:
            path = os.path.join(os.path.dirname(URL[len('file://'):]), 'about.md')
            body = open(path).read() if os.path.exists(path) else None
        if APPROVED:
            check('T17 about.md is published and carries the facts (the owner has approved it)', body is not None and body.startswith('# Vatsal Unadkat') and 'Jun 2021 - Aug 2022: Mindstix' in body, repr(body)[:120])
        else:
            check('T17 about.md is published, and is blank (empty) until the owner says yes', body == '', repr(body)[:120])
        # The prompt box is narrow (about 265 px): a line may break at a space or after a "/" or a "." (so the address splits at its own joints), never in the middle of a word.
        brk = pg.evaluate("""(() => {
          const pre = document.getElementById('ab-prompt'), w = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT);
          const chars = []; for (let n = w.nextNode(); n; n = w.nextNode()) for (let i = 0; i < n.length; i++) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1); const b = r.getClientRects()[0]; chars.push([n.data[i], b ? Math.round(b.top) : null]); }
          const bad = []; for (let i = 1; i < chars.length; i++) if (chars[i][1] !== null && chars[i - 1][1] !== null && chars[i][1] > chars[i - 1][1] && !' /.'.includes(chars[i - 1][0]) && chars[i][0] !== ' ') bad.push(chars.slice(Math.max(0, i - 6), i + 6).map((c) => c[0]).join(''));
          return { bad, lines: new Set(chars.map((c) => c[1])).size };
        })()""")
        check('T17 the prompt box wraps only at a space or after a "/" or a "." (the address does not split in the middle of a word)', not brk['bad'], str(brk))
        poly = pg.evaluate("document.querySelector('#beam polygon').getAttribute('points')")
        pts = [tuple(float(v) for v in q.split(',')) for q in poly.split()] if poly else []
        g = pg.evaluate('__pp.glasses()')
        left = pg.evaluate("document.getElementById('about').getBoundingClientRect().left")
        check("T17 the light leaves the top outer corner of his glasses (within 6 px) and spreads to the sheet's left edge",
              len(pts) == 3 and g and math.dist(pts[0], g) <= 6 and all(abs(q[0] - left) <= 1 for q in pts[1:]), f'{pts}, glasses {g}, sheet left {left}')
        check('T17 while it is open a click on the scene lands on the page, not the canvas, and the camera button is out of the way',
              pg.evaluate("getComputedStyle(document.getElementById('c')).pointerEvents") == 'none' and not vis('#cam'))
        keys = pg.evaluate("[...document.querySelectorAll('#about .key')].filter((e) => e.getClientRects().length).length")
        check('T17 the About view has one yellow `key` button, as the look allows (two if the about.md link is shown)', keys == 1, f'{keys}')
        link = pg.evaluate("(() => { const a = document.getElementById('ab-file'); if (!a) return null; const cs = getComputedStyle(a); return [cs.borderTopWidth, cs.borderTopStyle, Math.round(a.getBoundingClientRect().height), cs.backgroundColor]; })()")
        if link is not None:  # only when the owner has said yes to about.md: the link is then a plain button of the look (the one key button is "Copy the prompt")
            check('T17 the about.md link, when it is shown, is a plain button: a 2px outline, 48 px tall, not the yellow key', link[0] == '2px' and link[1] == 'solid' and link[2] == 48 and link[3] != 'rgb(255, 201, 61)', str(link))
        pg.click('#ab-copy')
        pg.wait_for_timeout(300)
        said = pg.inner_text('#ab-say')
        clip = pg.evaluate('navigator.clipboard.readText().catch(() => null)')
        check('T17 "Copy the prompt" says it copied and puts the prompt on the clipboard', said.startswith('Copied') and clip == text[1], f'{said!r}, clipboard {str(clip)[:40]!r}')
        stays = []
        for _ in range(14):
            pg.keyboard.press('Tab')
            stays.append(pg.evaluate("document.getElementById('about').contains(document.activeElement)"))
        check('T17 Tab stays inside the sheet (14 presses)', all(stays), str(stays))
        pg.click('#tab-timeline')
        pg.wait_for_timeout(1100)  # the camera swings to the Timeline's close shot (0.7 s)
        geo = timeline_probe(pg)
        # The facts as the owner confirmed them on 2026-12-21, newest first: dates, name, role (and the chip).
        want = [['May 2026 - now', 'Svea Solar', 'Full Stack Engineer'], ['Aug 2025 - 2027', 'Uppsala University', "Master's in Information Systems"],
                ['Sep 2024 - Aug 2025', 'Syneos Health', 'Lead Software Engineer'], ['2023 - 2025', 'Georgia Tech', "Master's in Computer Science"],
                ['Sep 2022 - Aug 2024', 'Ridecell', 'Associate Backend Engineer', 'Won the 2023 hackathon'], ['Jun 2021 - Aug 2022', 'Mindstix Software Labs', 'Member of Technical Staff'],
                ['Nov 2020 - Jun 2021', 'iSynergy TechSys', 'Software Trainee'], ['Graduated 2021', 'COEP, Pune', "Bachelor's in Computer Engineering"]]
        got = pg.evaluate("[...document.querySelectorAll('.chart .sign')].map((e) => [...e.children].map((c) => c.textContent))")
        check('T17 the eight stops say what the owner confirmed, newest first (Mindstix Jun 2021 - Aug 2022, Syneos "Lead Software Engineer", Georgia Tech "2023 - 2025", COEP only "Graduated 2021" and no 2016 anywhere)',
              got == want and '2016' not in str(got), str(got))
        dashed = [b for b in geo['bars'] if b[1] == 'dashed']
        check('T17 only the part of a bar past the end of 2026 is dashed (Uppsala, one bar): every other bar is solid, COEP included, since its start is known', len(dashed) == 1 and 'study' in dashed[0][0], str(geo['bars']))
        # Where the study bars stand, read off the year marks (each mark's style.left is the start of its year, in the chart's own px): COEP from the road's edge
        # (2020) to mid 2021, solid; Georgia Tech from mid 2023 to mid 2025.
        bg = pg.evaluate("""(() => {
          const yr = Object.fromEntries([...document.querySelectorAll('.chart .yr')].map((e) => [e.textContent, parseFloat(e.style.left)]));
          const bars = (name) => { const sg = [...document.querySelectorAll('.chart .sign')].find((e) => e.querySelector('b').textContent === name); if (!sg) return [];
            return [...document.querySelectorAll('.chart .bar[data-i="' + sg.dataset.i + '"]')].map((b) => [parseFloat(b.style.left), parseFloat(b.style.width), getComputedStyle(b).borderStyle]); };
          return { yr, coep: bars('COEP, Pune'), gt: bars('Georgia Tech') };
        })()""")
        ch = bg['yr']
        ppy = ch['2021'] - ch['2020'] if ch else 0
        def span_in_years(b):  # [start, end] of a bar as years (a year with a fraction), from the marks
            return [round(2020 + (b[0] - ch['2020']) / ppy, 2), round(2020 + (b[0] + b[1] - ch['2020']) / ppy, 2)] if ppy else [0, 0]
        coep = bg['coep'][0] if len(bg['coep']) == 1 else None
        gt = bg['gt'][0] if len(bg['gt']) == 1 else None
        check('T17 the COEP bar is one solid bar: it starts at the road\'s edge (2020, its mid 2016 start is off the road) and ends at mid 2021',
              coep is not None and coep[2] == 'solid' and span_in_years(coep) == [2020.0, 2021.5], str(bg['coep']) + ' ' + str(coep and span_in_years(coep)))
        check('T17 the Georgia Tech bar is one solid bar from mid 2023 to mid 2025',
              gt is not None and gt[2] == 'solid' and span_in_years(gt) == [2023.5, 2025.5], str(bg['gt']) + ' ' + str(gt and span_in_years(gt)))
        chip = pg.evaluate("(() => { const t = document.querySelector('.chart .sign .chip'), s = document.querySelector('.chart .sign'); if (!t || !s) return [false, false]; const c = getComputedStyle(t), p = getComputedStyle(s); const ratio = (x) => Math.round(parseFloat(x.lineHeight) / parseFloat(x.fontSize) * 100) / 100; return [c.fontFamily === p.fontFamily, ratio(c) === ratio(p), c.fontFamily, ratio(c), ratio(p)]; })()")
        check('T17 the stop chip in the Timeline keeps the page\'s own face and line spacing (not the README tag\'s monospace)', chip[0] and chip[1], str(chip))
        ys = geo['years']
        check('T17 the Timeline is a road on its side: the years 2020 to 2027 stand on it from left to right, work (5 signs and bars) above it, education (3) below it, the finish line past the car',
              [y[0] for y in ys] == [str(n) for n in range(2020, 2028)] and all(y[2] for y in ys) and all(ys[i][1] < ys[i + 1][1] for i in range(7))
              and geo['nWork'] == 5 and geo['nStudy'] == 3 and geo['workAboveRoad'] and geo['studyBelowRoad'] and geo['barUnderSign'] and geo['finish'][0] > geo['car'][0], str(geo))
        check('T17 the car is on the road in the right-hand lane (below the dashed centre line), between the 2026 and 2027 marks, and the chip says "Now: end of 2026"',
              geo['road'][1] < geo['car'][1] < geo['road'][3] and geo['car'][1] > geo['centreY'] and ys[6][1] < geo['car'][0] < ys[7][1] + 10 and geo['now'] == 'Now: end of 2026', str(geo))
        check('T17 no two signs overlap', geo['signOverlaps'] == 0, f"{geo['signOverlaps']} overlapping pairs")
        check('T17 on a laptop the whole road fits the sheet (no sideways scroll, so no hint), and the sheet is a wide panel across the top with the light from his glasses reaching its bottom edge',
              geo['scroll']['w'] <= geo['scroll']['c'] + 1 and geo['hint'] is None and geo['sheet'][0] < 0.05 * 1440 and geo['sheet'][2] > 0.95 * 1440, str(geo))
        poly = pg.evaluate("document.querySelector('#beam polygon').getAttribute('points')")
        pts = [tuple(float(v) for v in q.split(',')) for q in poly.split()] if poly else []
        g = pg.evaluate('__pp.glasses()')
        check("T17 the Timeline's light leaves the top outer corner of his glasses (within 6 px), his glasses are below the panel, and it spreads to the panel's bottom edge",
              len(pts) == 3 and g and math.dist(pts[0], g) <= 6 and g[1] > geo['sheet'][3] + 8 and all(abs(q[1] - geo['sheet'][3]) <= 1 for q in pts[1:]), f"{pts}, glasses {g}, sheet {geo['sheet']}")
        # Changing tab swings the view to that page's close shot without zooming out, and back on the About tab he is left of the side sheet again.
        pg.click('#tab-about')
        pg.wait_for_timeout(120)
        fov_mid = pg.evaluate('__pp.page().fov')
        pg.wait_for_timeout(1000)
        poly = pg.evaluate("document.querySelector('#beam polygon').getAttribute('points')")
        pts = [tuple(float(v) for v in q.split(',')) for q in poly.split()] if poly else []
        g = pg.evaluate('__pp.glasses()')
        left = pg.evaluate("document.getElementById('about').getBoundingClientRect().left")
        check("T17 a change of tab keeps the lens at 48 (no zoom out in between), and back on About the sheet is the side sheet and the light spreads to its left edge",
              fov_mid == 48 and left > 0.4 * 1440 and len(pts) == 3 and g and math.dist(pts[0], g) <= 6 and all(abs(q[0] - left) <= 1 for q in pts[1:]), f'fov {fov_mid}, {pts}, glasses {g}, sheet left {left}')
        pg.click('#tab-timeline')
        pg.wait_for_timeout(1100)
        prompt_text = pg.evaluate("document.getElementById('ab-prompt').textContent")
        check('T17 the prompt a visitor pastes carries none of the facts (they live in about.md, which node tests/about.mjs checks)', not any(w in prompt_text for w in ('Mindstix', 'Lead Software Engineer', 'Graduated', 'Jun 2021', 'Svea')), prompt_text[-300:])
        pg.keyboard.press('Escape')
        pg.wait_for_timeout(1000)
        after = pg.evaluate('__pp.page()')
        i2 = info(pg)
        check('T17 Esc closes it: the sheet is gone, the view is back (field of view 70, the same yaw and pitch within a degree) and he looks away again',
              not after['shown'] and after['screen'] is None and after['fov'] == 70 and abs(i2['yaw'] - before['yaw']) < 1 and abs(i2['pitch'] - before['pitch']) < 1 and not vis('#about') and i2['driver']['target'] != 'you',
              f"{after}, yaw {before['yaw']} to {i2['yaw']}, pitch {before['pitch']} to {i2['pitch']}")
        focus_on = pg.evaluate('document.activeElement && document.activeElement.id')
        check('T17 and Esc leaves the start card up, as Esc does anywhere in the game, with the keyboard on its button (the view is still, ready to be resumed)', vis('#card') and i2['looking'] == 'idle' and focus_on == 'go', f"card {vis('#card')}, looking {i2['looking']}, focus {focus_on!r}")
        # The other state, built from a scratch copy of the sources with the flag turned the other way (so the day the owner says yes is tested too, and the day after):
        # about.md is empty or carries the facts, and the card is absent or is a plain button that opens it in a new tab. Failures are checks, never exceptions.
        if APPROVED is None or not os.path.isdir(os.path.join(ROOT, 'node_modules')):
            print('note: T17 scratch build of the other about.md state skipped (the flag cannot be read, or there is no node_modules)')
        else:
            other = not APPROVED
            state = 'approved' if other else 'blank'
            work = os.path.join(ROOT, 'tests', 'shots', 'about-' + state)  # tests/shots is not tracked
            built_ok, why = True, ''
            try:
                os.makedirs(work, exist_ok=True)
                shutil.copytree(os.path.join(ROOT, 'src'), os.path.join(work, 'src'), dirs_exist_ok=True)
                shutil.copy(os.path.join(ROOT, 'build.mjs'), work)
                if not os.path.islink(os.path.join(work, 'node_modules')):
                    os.symlink(os.path.join(ROOT, 'node_modules'), os.path.join(work, 'node_modules'))
                src_js = os.path.join(work, 'src', 'content.js')
                was = open(src_js).read()
                now = f'ABOUT_APPROVED = {str(other).lower()};'
                flipped = re.sub(r'ABOUT_APPROVED = (true|false);', now, was)
                open(src_js, 'w').write(flipped)
                done = subprocess.run(['node', 'build.mjs'], cwd=work, capture_output=True, text=True)
                built_ok, why = done.returncode == 0 and os.path.exists(os.path.join(work, 'dist', 'about.md')), done.stderr[-200:]
            except OSError as err:
                built_ok, why = False, str(err)
            check(f'T17 ({state}) the page builds from a scratch copy of the sources with ABOUT_APPROVED {str(other).lower()}', built_ok, why)
            if built_ok:
                body2 = open(os.path.join(work, 'dist', 'about.md')).read()
                if other:
                    check('T17 (approved) about.md then carries the facts the page shows', body2.startswith('# Vatsal Unadkat') and 'Jun 2021 - Aug 2022: Mindstix' in body2 and 'Lead Software Engineer' in body2, body2[:80])
                else:
                    check('T17 (blank) about.md is then empty', body2 == '', repr(body2)[:80])
                ctx2, pg2, logs2 = open_page(browser, init=NO_LOCK, url='file://' + os.path.join(work, 'dist', 'index.html') + '?scene=day')
                pg2.click('#go')
                pg2.wait_for_timeout(400)
                for _ in range(3):
                    pg2.evaluate("(() => { const a = __pp.aimAt(-0.38, 1.13, 0.5); __pp.look(a[0], a[1]); __pp.step(1/60); })()")
                pg2.mouse.move(720, 450)
                pg2.evaluate('__pp.step(1/60)')
                pg2.mouse.down()
                pg2.mouse.up()
                pg2.wait_for_timeout(1600)
                card = pg2.evaluate("(() => { const a = document.getElementById('ab-file'); if (!a) return null; const cs = getComputedStyle(a); return [a.getAttribute('href'), a.target, a.rel, cs.borderTopWidth, cs.borderTopStyle, Math.round(a.getBoundingClientRect().height), cs.backgroundColor]; })()")
                if other:
                    check('T17 (approved) the About page offers the "Read it as a file" card: a plain 48 px button with a 2px outline (not the yellow key) that opens about.md in a new tab',
                          card is not None and card[0].endswith('/about.md') and card[1] == '_blank' and 'noopener' in card[2] and card[3] == '2px' and card[4] == 'solid' and card[5] == 48 and card[6] != 'rgb(255, 201, 61)', str(card))
                else:
                    check('T17 (blank) the About page offers no "Read it as a file" card', card is None, str(card))
                keys2 = pg2.evaluate("[...document.querySelectorAll('#about .key')].filter((e) => e.getClientRects().length).length")
                check(f'T17 ({state}) the About page has one yellow `key` button', keys2 == 1, f'{keys2}')
                check(f'T17 ({state}) no console errors or warnings', not logs2, str(logs2)[:200])
                ctx2.close()
        # Again, and closed with the X (which asks for the view back, so the card stays down).
        pg.click('#go')
        pg.wait_for_timeout(300)
        pg.evaluate("(() => { const a = __pp.aimAt(-0.38, 1.13, 0.5); __pp.look(a[0], a[1]); __pp.step(1/60); })()")
        pg.mouse.move(720, 450)
        pg.evaluate('__pp.step(1/60)')
        pg.mouse.down()
        pg.mouse.up()
        pg.wait_for_timeout(1600)
        opened = pg.evaluate('__pp.page().shown')
        pg.click('#ab-close')
        pg.wait_for_timeout(800)
        check('T17 it opens again, and the X closes it and gives the view back (no start card, looking again)', opened and not pg.evaluate('__pp.page().shown') and not vis('#about') and not vis('#card') and info(pg)['looking'] != 'idle', f"{opened}, looking {info(pg)['looking']}")
        check('T17 no console errors or warnings', not logs, '; '.join(logs[:3]))
        ctx.close()

        # On a phone's width the sheet is a bottom sheet with no beam, and nothing runs off the side.
        ctx = browser.new_context(viewport={'width': 390, 'height': 844})
        ctx.add_init_script(NO_LOCK)
        pg = ctx.new_page()
        pg.goto(URL)
        pg.wait_for_function("document.getElementById('go').textContent === 'Look around'", timeout=60000)
        pg.click('#go')
        pg.wait_for_timeout(400)
        for _ in range(3):
            pg.evaluate("(() => { const a = __pp.aimAt(-0.38, 1.13, 0.5); __pp.look(a[0], a[1]); __pp.step(1/60); })()")
        pg.mouse.move(195, 422)
        pg.evaluate('__pp.step(1/60)')
        pg.mouse.down()
        pg.mouse.up()
        pg.wait_for_timeout(1600)
        for tab in ('about', 'timeline'):
            pg.click(f'#tab-{tab}')
            pg.wait_for_timeout(400)
            m = pg.evaluate("""(() => { const r = document.getElementById('about').getBoundingClientRect();
              return { scroll: [document.documentElement.scrollWidth, innerWidth], sheet: [Math.round(r.left), Math.round(r.right), Math.round(r.bottom)], beam: document.querySelector('#beam polygon').getAttribute('points'),
                       over: [...document.querySelectorAll('.pane:not([hidden]) *')].filter((e) => e.getClientRects().length && !e.closest('svg') && !e.closest('.chart') && e.getBoundingClientRect().right > r.right + 1).length }; })()""")
            check(f'T17 at 390 px the {tab} page is a bottom sheet inside the screen, without the beam, and does not run off the side',
                  m['scroll'][0] == m['scroll'][1] and m['sheet'][0] >= 0 and m['sheet'][1] <= 390 and m['sheet'][2] <= 844 and not m['beam'] and m['over'] == 0, str(m))
        ctx.close()

        # The same page at other sizes: a laptop of 1100 px keeps the road (the sheet is a side sheet, its grid about 545 px), a tablet gets a bottom sheet that still has the road,
        # and in both the road is as long as the stops (cards that wrap push the stops lower than the road was drawn, and it grows with them).
        for w, h, bottom in ((1100, 800, False), (768, 1024, True), (390, 844, True)):
            ctx, pg, logs = fresh(browser, w, h, init=NO_LOCK)
            ask_driver(pg, w, h)
            pg.wait_for_timeout(1500)
            pg.click('#tab-timeline')
            pg.wait_for_timeout(600)
            m = timeline_probe(pg)
            m['beam'] = pg.evaluate("document.querySelector('#beam polygon').getAttribute('points')")
            check(f'T17 at {w} px the Timeline is a road that scrolls sideways inside the sheet ({"bottom sheet, no beam" if bottom else "wide panel with the beam"}), it opens on what he is doing now (the car and both current stops in view) with the hint, no signs overlap, nothing runs off the side',
                  m['scroll']['w'] > m['scroll']['c'] + 40 and m['carShown'] and m['nowSignsShown'] and m['hint'] == 'Drag sideways to see the earlier years'
                  and m['scroll']['tab'] == 0 and m['scroll']['role'] == 'region' and m['signOverlaps'] == 0 and (m['sheet'][0] < 20) == bottom and bool(m['beam']) != bottom
                  and m['docW'][0] == m['docW'][1] and m['sheet'][0] >= 0 and m['sheet'][2] <= w, str(m))
            check(f'T17 no console errors or warnings at {w} px', not logs, '; '.join(logs[:3]))
            # The hint says "drag": a mouse drag on the road scrolls it (a finger already does) and selects no text.
            box = pg.evaluate("(() => { const b = document.querySelector('.tl-scroll').getBoundingClientRect(); return [b.left, b.top, b.width, b.height]; })()")
            x0, y0 = box[0] + 80, box[1] + box[3] / 2
            before = pg.evaluate("document.querySelector('.tl-scroll').scrollLeft")
            pg.mouse.move(x0, y0)
            pg.mouse.down()
            pg.mouse.move(x0 + 160, y0, steps=6)
            pg.mouse.up()
            after, picked = pg.evaluate("[document.querySelector('.tl-scroll').scrollLeft, String(getSelection())]")
            check(f'T17 at {w} px a mouse drag on the road scrolls it toward the earlier years (so the hint is true for a mouse) and selects no text', after < before - 100 and picked == '', f'scrollLeft {before} -> {after}, selected {picked!r}')
            ctx.close()

        # The Timeline open while the window changes shape: wide panel -> bottom sheet -> wide panel again. Each time the view is framed again for it, the road opens on what he
        # is doing now when it has to scroll (even though it fitted a moment before), and the panel is kept above his glasses.
        ctx, pg, logs = fresh(browser, 1440, 900, init=NO_LOCK)
        ask_driver(pg, 1440, 900)
        pg.wait_for_timeout(1500)
        pg.click('#tab-timeline')
        pg.wait_for_timeout(1100)
        shape = lambda: pg.evaluate("""(() => { const sh = document.getElementById('about'), r = sh.getBoundingClientRect();
          return { wide: sh.hasAttribute('data-wide'), beam: document.querySelector('#beam polygon').getAttribute('points'), top: r.top, bottom: r.bottom, glasses: __pp.glasses(), maxH: sh.style.maxHeight }; })()""")
        pg.set_viewport_size({'width': 390, 'height': 844})
        pg.wait_for_timeout(1200)
        phone, probe = shape(), timeline_probe(pg)
        check('T17 narrowing the window with the Timeline open gives the bottom sheet (not wide, no beam, no height limit), his glasses above it, and the road opens on what he is doing now (the car and both current stops in view, with the hint) though it fitted before',
              not phone['wide'] and phone['maxH'] == '' and not phone['beam'] and phone['glasses'] and phone['glasses'][1] < phone['top'] - 10 and probe['hint'] and probe['carShown'] and probe['nowSignsShown'], f'{phone}, {probe["scroll"]}, hint {probe["hint"]!r}')
        pg.set_viewport_size({'width': 1440, 'height': 900})
        pg.wait_for_timeout(1200)
        again, probe = shape(), timeline_probe(pg)
        pts = [tuple(float(v) for v in q.split(',')) for q in again['beam'].split()] if again['beam'] else []
        check('T17 widening it again gives the wide panel back: the light from his glasses to its bottom edge, his glasses below it, the whole road fits',
              again['wide'] and len(pts) == 3 and all(abs(q[1] - again['bottom']) <= 1 for q in pts[1:]) and again['glasses'] and again['glasses'][1] > again['bottom'] + 8 and probe['hint'] is None, f'{again}, hint {probe["hint"]!r}')
        check('T17 no console errors or warnings while the window changes shape', not logs, '; '.join(logs[:3]))
        ctx.close()

        # A press on the road's own scrollbar belongs to the scrollbar (the drag would fight the thumb). Playwright hides scrollbars by default, so this one browser draws them.
        sb = p.chromium.launch(channel='chrome', headless=not HEADED, ignore_default_args=['--hide-scrollbars'],
                               args=['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-features=OverlayScrollbar'])
        ctx, pg, logs = fresh(sb, 1100, 800, init=NO_LOCK)
        ask_driver(pg, 1100, 800)
        pg.wait_for_timeout(1500)
        pg.click('#tab-timeline')
        pg.wait_for_timeout(700)
        box = pg.evaluate("(() => { const s = document.querySelector('.tl-scroll'), b = s.getBoundingClientRect(); return [b.left, b.top, s.clientHeight, s.offsetHeight - s.clientHeight]; })()")
        dragging = lambda: pg.evaluate("document.querySelector('.tl-scroll').classList.contains('drag')")
        pg.mouse.move(box[0] + 200, box[1] + box[2] + box[3] / 2)
        pg.mouse.down()
        on_bar = dragging()
        pg.mouse.up()
        # An overlay scrollbar (the Mac default) is drawn inside the box, over its bottom edge: a press there is the thumb's too.
        pg.mouse.move(box[0] + 200, box[1] + box[2] + box[3] - 12)  # 12 px above the box's bottom edge: inside its content, where an overlay bar would be
        pg.mouse.down()
        on_edge = dragging()
        pg.mouse.up()
        pg.mouse.move(box[0] + 200, box[1] + box[2] / 2)
        pg.mouse.down()
        on_road = dragging()
        # While the drag is on, a move that reports no button down (its release got lost) ends it instead of scrolling the road.
        held = pg.evaluate("document.querySelector('.tl-scroll').scrollLeft")
        pg.evaluate("(() => { const s = document.querySelector('.tl-scroll'), b = s.getBoundingClientRect(); s.dispatchEvent(new PointerEvent('pointermove', { pointerType: 'mouse', buttons: 0, bubbles: true, clientX: b.left + 400, clientY: b.top + 100 })); })()")
        lost_left, lost_on = pg.evaluate("[document.querySelector('.tl-scroll').scrollLeft, document.querySelector('.tl-scroll').classList.contains('drag')]")
        pg.mouse.up()
        check('T17 a press on the road\'s scrollbar, or on the strip an overlay scrollbar covers at its bottom edge, does not start the drag, a press on the road does (the scrollbar is drawn: %d px)' % box[3],
              box[3] >= 6 and not on_bar and not on_edge and on_road, f'scrollbar {box[3]} px, drag on the bar {on_bar}, on the bottom edge {on_edge}, on the road {on_road}')
        check('T17 a move with no button down ends a drag whose release was lost (it neither scrolls the road nor keeps the drag on)',
              lost_left == held and not lost_on, f'scrollLeft {held} -> {lost_left}, drag still on: {lost_on}')
        # A drag whose release never arrives (the sheet is closed while the button is held) must not stay on: back on the road with no button down, the mouse only moves.
        pg.mouse.move(box[0] + 200, box[1] + box[2] / 2)
        pg.mouse.down()
        pg.mouse.move(box[0] + 260, box[1] + box[2] / 2, steps=4)
        pg.keyboard.press('Escape')
        pg.wait_for_timeout(1800)
        pg.mouse.up()
        pg.click('#go')  # Esc brings the start card back
        pg.wait_for_timeout(400)
        ask_driver(pg, 1100, 800)
        pg.wait_for_timeout(1500)
        pg.click('#tab-timeline')
        pg.wait_for_timeout(700)
        left = pg.evaluate("document.querySelector('.tl-scroll').scrollLeft")
        pg.mouse.move(box[0] + 200, box[1] + box[2] / 2)
        pg.mouse.move(box[0] + 400, box[1] + box[2] / 2, steps=6)
        left_after, still = pg.evaluate("[document.querySelector('.tl-scroll').scrollLeft, document.querySelector('.tl-scroll').classList.contains('drag')]")
        check('T17 a drag cut short by closing the sheet does not follow the mouse later (scrollLeft %s -> %s)' % (left, left_after), left_after == left and not still, f'drag still on: {still}')
        check('T17 no console errors or warnings with the scrollbar drawn', not logs, '; '.join(logs[:3]))
        ctx.close()
        sb.close()

        # Closed on the Timeline and asked again: the page opens on About, so a resize while the view is still swinging in frames him for About (not for the tab left open last time).
        ctx, pg, logs = fresh(browser, 1440, 900, init=NO_LOCK)
        ask_driver(pg, 1440, 900)
        pg.wait_for_timeout(1500)
        pg.click('#tab-timeline')
        pg.wait_for_timeout(1100)
        pg.click('#ab-close')
        pg.wait_for_timeout(1800)
        ask_driver(pg, 1440, 900)
        pg.set_viewport_size({'width': 1400, 'height': 900})
        pg.wait_for_timeout(1800)
        g, tab = pg.evaluate("[__pp.glasses(), document.getElementById('about').dataset.tab]")
        check('T17 asking him again after closing on the Timeline and resizing during the swing still frames him for the About page (his glasses left of the side sheet, high in the view)',
              tab == 'about' and g and g[0] < 350 and g[1] < 0.55 * 900, f'tab {tab}, glasses {g}')
        ctx.close()

        # The road's outline is the look's `edge` colour, so it holds in the dark too (the day's ink on a dark ground would vanish).
        for scheme, edge in (('light', 'rgb(42, 34, 56)'), ('dark', 'rgb(141, 132, 176)')):
            ctx, pg, logs = fresh(browser, 1440, 900, init=NO_LOCK, scheme=scheme)
            ask_driver(pg, 1440, 900)
            pg.wait_for_timeout(1500)
            pg.click('#tab-timeline')
            pg.wait_for_timeout(500)
            got = pg.evaluate("['.chart .asph', '.chart .verge', '.chart .sign', '.chart .car .paint'].map((q) => { const e = document.querySelector(q); if (!e) return null; const c = getComputedStyle(e); return e instanceof SVGElement ? c.stroke : c.borderTopColor; })")
            check(f'T17 in the {scheme} the road, its verges, the signs and the car are outlined in the look\'s edge colour ({edge})', all(c == edge for c in got), str(got))
            ctx.close()

        # Opened in a wide window and then the window gets narrow: he is framed again for the bottom sheet, and back.
        ctx, pg, logs = fresh(browser, 1440, 900, init=NO_LOCK)
        ask_driver(pg, 1440, 900)
        pg.wait_for_timeout(1500)
        pg.set_viewport_size({'width': 390, 'height': 844})
        pg.wait_for_timeout(700)
        g = pg.evaluate('__pp.glasses()')
        top = pg.evaluate("document.getElementById('about').getBoundingClientRect().top")
        beam = pg.evaluate("document.querySelector('#beam polygon').getAttribute('points')")
        check('T17 if the window turns narrow while it is open, his glasses stay above the bottom sheet and the beam goes', g and 0 <= g[0] <= 390 and 0 <= g[1] < top - 10 and not beam, f'glasses {g}, sheet top {top}, beam {beam!r}')
        pg.set_viewport_size({'width': 1440, 'height': 900})
        pg.wait_for_timeout(700)
        g = pg.evaluate('__pp.glasses()')
        left = pg.evaluate("document.getElementById('about').getBoundingClientRect().left")
        beam = pg.evaluate("document.querySelector('#beam polygon').getAttribute('points')")
        check('T17 and back to a wide window his glasses are left of the side sheet again and the beam returns', g and 0 <= g[0] < left - 10 and 0 <= g[1] <= 900 and bool(beam), f'glasses {g}, sheet left {left}, beam {beam!r}')
        ctx.close()

        # Esc before the page is up (the view is still swinging round) backs out of it.
        ctx, pg, logs = fresh(browser, 1440, 900, init=NO_LOCK)
        ask_driver(pg, 1440, 900)
        pg.wait_for_timeout(120)
        pg.keyboard.press('Escape')
        pg.wait_for_timeout(1300)
        i3 = info(pg)
        check('T17 Esc just after the click, before the page is up, backs out: no page, the view is back, the start card is up', not pg.evaluate('__pp.page().shown') and pg.evaluate('__pp.page().screen') is None and not vis('#about')
              and vis('#card') and pg.evaluate('__pp.page().fov') == 70 and i3['driver']['target'] != 'you', f"{pg.evaluate('__pp.page()')}, card {vis('#card')}, driver {i3['driver']['target']}")
        ctx.close()

        # Reduced motion: the view moves to his face too (more slowly: T24 measures it) and the page comes up.
        ctx, pg, logs = fresh(browser, 1440, 900, init=NO_LOCK, reduced='reduce')
        ask_driver(pg, 1440, 900)
        up = True
        try:
            pg.wait_for_function('__pp.page().shown && __pp.page().fov === 48', timeout=15000)
        except PlaywrightTimeout:
            up = False
        check('T17 with reduced motion the view still reaches his face and the page comes up', up, str(pg.evaluate('__pp.page()')))
        ctx.close()

        # A browser that refuses the clipboard: the fallback must give the keyboard back to the button.
        ctx, pg, logs = fresh(browser, 1440, 900, init=NO_LOCK + "Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('no')) }, configurable: true });")
        ask_driver(pg, 1440, 900)
        pg.wait_for_timeout(1500)
        pg.click('#ab-copy')
        pg.wait_for_timeout(400)
        on = pg.evaluate('document.activeElement && document.activeElement.id')
        said = pg.inner_text('#ab-say')
        check('T17 when the clipboard is refused the fallback says so or copies, and the keyboard stays on "Copy the prompt"', on == 'ab-copy' and (said.startswith('Copied') or said.startswith('Could not copy')), f'focus {on!r}, said {said!r}')
        ctx.close()

        # The real pointer lock (the tests above run without it): opening his page lets go of the pointer; the X asks for it back, and a browser that refuses a re-lock this soon gets the start card instead.
        ctx, pg, logs = open_page(browser)
        pg.click('#go')
        pg.wait_for_timeout(500)
        was = info(pg)['looking']
        for _ in range(3):
            pg.evaluate("(() => { const a = __pp.aimAt(-0.38, 1.13, 0.5); __pp.look(a[0], a[1]); __pp.step(1/60); })()")
        pg.evaluate('__pp.step(1/60)')
        pg.mouse.down()
        pg.mouse.up()
        pg.wait_for_timeout(900)
        i4 = info(pg)
        free = pg.evaluate('document.pointerLockElement === null')
        check('T17 with the pointer locked, a click on him opens the page, lets go of the pointer and holds the start button for a moment', was == 'locked' and pg.evaluate('__pp.page().shown') and free and i4['looking'] == 'idle' and pg.evaluate("document.getElementById('go').disabled"), f"was {was}, {i4['looking']}, free {free}")
        pg.click('#ab-close')
        pg.wait_for_timeout(400)
        check('T17 the X within 1.5 s of that cannot get the pointer back, so the start card is up (and its button waits, then works)', not pg.evaluate('__pp.page().shown') and vis('#card') and info(pg)['looking'] == 'idle', f"{info(pg)['looking']}, card {vis('#card')}")
        pg.wait_for_timeout(1700)
        pg.click('#go')
        pg.wait_for_timeout(500)
        for _ in range(3):
            pg.evaluate("(() => { const a = __pp.aimAt(-0.38, 1.13, 0.5); __pp.look(a[0], a[1]); __pp.step(1/60); })()")
        pg.evaluate('__pp.step(1/60)')
        pg.mouse.down()
        pg.mouse.up()
        pg.wait_for_timeout(1700)
        pg.click('#ab-close')
        pg.wait_for_timeout(600)
        check('T17 the X after the wait asks for the pointer and gets it: no page, no start card, looking again', not pg.evaluate('__pp.page().shown') and not vis('#card') and info(pg)['looking'] == 'locked', f"{info(pg)['looking']}, card {vis('#card')}")
        # Esc inside the browser's re-lock pause: the start button cannot take the keyboard yet, so it gets it when the pause ends.
        for _ in range(3):
            pg.evaluate("(() => { const a = __pp.aimAt(-0.38, 1.13, 0.5); __pp.look(a[0], a[1]); __pp.step(1/60); })()")
        pg.evaluate('__pp.step(1/60)')
        pg.mouse.down()
        pg.mouse.up()
        pg.wait_for_timeout(800)
        pg.keyboard.press('Escape')
        pg.wait_for_timeout(150)
        waiting = pg.evaluate("[document.getElementById('go').disabled, document.activeElement && document.activeElement.id]")
        pg.wait_for_timeout(1800)
        after_wait = pg.evaluate("[document.getElementById('go').disabled, document.activeElement && document.activeElement.id]")
        check('T17 Esc inside the re-lock pause closes the page, and when the pause ends the keyboard is on the start button', not pg.evaluate('__pp.page().shown') and waiting[0] is True and waiting[1] != 'go' and after_wait == [False, 'go'], f'during {waiting}, after {after_wait}')
        check('T17 no console errors or warnings with the real lock', not logs, '; '.join(logs[:3]))
        ctx.close()

    if wants('T18'):
        # The shelf of projects: pointing at the pile of books in her lap names it; a click raises the books (her hands go with them) and opens a shelf of
        # four project books (three in sight, the one opposite the middle hidden), moved along by two arrows or the arrow keys; a click on the middle book opens it, README on the left page, pictures and links on the right.
        # Esc and the X take one step back; the pile goes back to her lap.
        PILE = '(() => { const a = __pp.aimAt(0.38, 0.69, 0.3); __pp.look(a[0], a[1]); __pp.step(1/60); })()'

        def ask_pile(pg, w, h):
            for _ in range(3):
                pg.evaluate(PILE)
            pg.mouse.move(w // 2, h // 2)
            pg.evaluate('__pp.step(1/60)')
            pg.mouse.down()
            pg.mouse.up()

        def vis(pg, sel):
            return pg.evaluate(f"(() => {{ const e = document.querySelector('{sel}'); return !!e && e.getClientRects().length > 0; }})()")

        def mid(pg):
            return pg.evaluate("document.querySelector('.book[aria-current=true] b').textContent")

        TITLES = ['ERICK', 'archives', 'Frigg', 'Rally Pioneers']
        IDS = ['erick', 'archives', 'frigg', 'rally']
        BOOK_BY_TITLE = dict(zip(TITLES, IDS))
        LINKS = {
            'erick': [('Website', 'https://vatsalunadkat.github.io/ERICKeyboard/'), ('Google Play', 'https://play.google.com/store/apps/details?id=com.vatoo.erick'), ('Code on GitHub', 'https://github.com/vatsalunadkat/ERICKeyboard')],
            'archives': [],  # private repositories: no link, a note instead
            'frigg': [],
            'rally': [('Watch the trailer', 'https://youtu.be/rrk0dRZUqbY'), ('Download the game', 'https://github.com/vatsalunadkat/RallyPioneersRacing/releases'), ('Code on GitHub', 'https://github.com/vatsalunadkat/RallyPioneersRacing')],
        }
        ctx, pg, logs = fresh(browser, 1440, 810, NO_LOCK)
        rest = pg.evaluate('({ pile: __pp.pile(), page: __pp.page(), hands: __pp.hands().books })')
        for _ in range(3):
            pg.evaluate("(() => { const a = __pp.aimAt(0, 1.2, -5); __pp.look(a[0], a[1]); __pp.step(1/60); })()")
        pg.mouse.move(720, 405)
        pg.evaluate('__pp.step(1/60)')
        pg.mouse.down()
        pg.mouse.up()
        pg.wait_for_timeout(300)
        check('T18 a click on the road ahead opens no shelf, and in her lap the pile lies at rest (not raised, hands on it)', pg.evaluate('__pp.page().screen') is None and rest['page']['lift'] == 0 and rest['page']['reach'] <= 0.002, str(rest['page']))
        for _ in range(3):
            pg.evaluate(PILE)
        pg.mouse.move(720, 405)
        pg.evaluate('__pp.step(1/60)')
        before = info(pg)
        tip = pg.evaluate("(() => { const t = document.getElementById('tip'); return t.hidden ? null : t.innerText.trim(); })()")
        check("T18 pointing at the pile of books in her lap names it ('Open the projects')", before['hovered'] == 'books' and tip == 'Open the projects', f"{before['hovered']}, tip {tip!r}")
        pg.mouse.down()
        pg.mouse.up()
        pg.wait_for_timeout(1700)
        page = pg.evaluate('__pp.page()')
        pile = pg.evaluate('__pp.pile()')
        hands = pg.evaluate('__pp.hands().books')
        check('T18 a click on the pile opens the shelf: the page is up, the start card is gone, the view has closed in (lens 58) and the books are fully raised',
              page['screen'] == 'projects' and page['shown'] and page['fov'] == 58 and page['lift'] == 1 and vis(pg, '#projects') and not vis(pg, '#card'), str(page))
        check('T18 the books rose at least 15 cm and her wrists stay where the hands hold them (within 2 mm)',
              pile[1] - rest['pile'][1] >= 0.15 and page['reach'] <= 0.002, f"rose {round((pile[1] - rest['pile'][1]) * 100, 1)} cm, reach {page['reach']}")
        grip = hands['grip']
        check('T18 raised, she holds the pile by its two sides: each hand lies against it (within 5 mm, and no more than 4 mm into a book) and none of either hand is over the cover\'s picture',
              all(g['touch'] <= 0.005 and g['sink'] <= 0.004 and g['over'] == 0 for g in grip.values()), str({k: {a: round(b, 4) for a, b in v.items()} for k, v in grip.items()}))
        shelf = pg.evaluate("""(() => { const all = [...document.querySelectorAll('#sh-stage .book')]; const m = document.querySelector('.book[aria-current=true]'); const r = m.getBoundingClientRect();
          return { titles: all.map((b) => b.querySelector('b').textContent), mid: m.querySelector('b').textContent, x: r.left + r.width / 2, tab0: all.filter((b) => b.tabIndex === 0).length, focus: document.activeElement === m,
                   status: document.getElementById('sh-status').textContent, left: all[3].getBoundingClientRect().right, right: all[1].getBoundingClientRect().left, midL: r.left, midR: r.right }; })()""")
        keys_shelf = pg.evaluate("document.querySelectorAll('#projects .key').length")
        check('T18 the shelf has no yellow key button (the arrows are plain buttons: in an open book the first link is the one yellow button on the whole page)', keys_shelf == 0, str(keys_shelf))
        check('T18 the shelf holds four books (ERICK, archives, Frigg, Rally Pioneers); ERICK is in the middle of the screen, named under it ("ERICK, 1 of 4"), the only one in the tab order, and has the keyboard',
              shelf['titles'] == TITLES and shelf['mid'] == 'ERICK' and abs(shelf['x'] - 720) <= 2 and shelf['tab0'] == 1 and shelf['focus'] and shelf['status'] == 'ERICK, 1 of 4', str(shelf))
        check('T18 the next two stand either side of it (Rally Pioneers on the left, archives on the right)', shelf['left'] < shelf['midL'] + 30 and shelf['right'] > shelf['midR'] - 30, str(shelf))
        # Of four, the middle book and its two neighbours are in sight; the one opposite the middle is hidden and cannot be reached by the keyboard.
        FAR = """(() => { const all = [...document.querySelectorAll('#sh-stage .book')]; const hid = all.filter((b) => { const c = getComputedStyle(b); return c.visibility === 'hidden' || parseFloat(c.opacity) < 0.01; });
          return { hidden: hid.map((b) => b.querySelector('b').textContent), tabs: hid.map((b) => b.tabIndex), clicks: hid.map((b) => getComputedStyle(b).pointerEvents), mid: document.querySelector('.book[aria-current=true] b').textContent }; })()"""
        far = pg.evaluate(FAR)
        check('T18 of the four books the one opposite the middle (Frigg) is out of sight, out of the tab order and cannot be clicked', far['hidden'] == ['Frigg'] and far['tabs'] == [-1] and far['clicks'] == ['none'], str(far))
        # The arrows and the arrow keys move along the shelf, round the end.
        seen = []
        opposite = []
        for how in ('ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowLeft', '#sh-next', '#sh-prev'):
            if how.startswith('Arrow'):
                pg.keyboard.press(how)
            else:
                pg.click(how)
            pg.wait_for_timeout(600)
            seen.append(mid(pg))
            opposite.append(pg.evaluate(FAR)['hidden'])
        x = pg.evaluate("(() => { const r = document.querySelector('.book[aria-current=true]').getBoundingClientRect(); return [r.left + r.width / 2, document.getElementById('sh-status').textContent]; })()")
        check('T18 the right arrow key, the left arrow key and the two arrows move along the shelf and round its end, and the book that arrives sits in the middle',
              seen == ['archives', 'Frigg', 'Rally Pioneers', 'ERICK', 'Rally Pioneers', 'ERICK', 'Rally Pioneers'] and abs(x[0] - 720) <= 2 and x[1] == 'Rally Pioneers, 4 of 4', f'{seen} {x}')
        check('T18 at every step along the shelf, round the end too, exactly one book is out of sight: the one opposite the middle',
              opposite == [[TITLES[(TITLES.index(m) + 2) % 4]] for m in seen], f'{seen} {opposite}')
        # A click on a book at the side brings it to the middle; a click on the one in the middle opens it.
        pg.evaluate("(() => { const r = document.querySelector('.book[style*=\"--r: -1\"]').getBoundingClientRect(); window.__side = [r.left + r.width / 2, r.top + r.height / 2]; })()")
        side = pg.evaluate('window.__side')
        pg.mouse.click(side[0], side[1])
        pg.wait_for_timeout(600)
        check('T18 a click on a book at the side brings it to the middle and does not open it', mid(pg) == 'Frigg' and pg.evaluate('__pp.page().book') is None, f"{mid(pg)} {pg.evaluate('__pp.page()')}")
        pg.keyboard.press('ArrowLeft'); pg.wait_for_timeout(600)
        pg.keyboard.press('ArrowRight'); pg.wait_for_timeout(600)
        check('T18 the keys still work after a click: left then right leaves the same book (Frigg) in the middle', mid(pg) == 'Frigg', mid(pg))
        # The keyboard path: the keyboard goes with the book that comes to the middle, so Enter opens the book you see.
        pg.evaluate("document.querySelector('.book[aria-current=true]').focus()")
        pg.keyboard.press('ArrowRight'); pg.wait_for_timeout(600)
        fk = pg.evaluate("(() => { const a = document.activeElement; return [a.classList.contains('book') && a.getAttribute('aria-current') === 'true', a.getAttribute('aria-label')]; })()")
        seen_mid = mid(pg)
        pg.keyboard.press('Enter'); pg.wait_for_timeout(600)
        got = pg.evaluate('__pp.page().book')
        check('T18 on the shelf the keyboard goes with the book that moves to the middle, and Enter opens the book you see', fk[0] and got == BOOK_BY_TITLE[seen_mid], f'{fk} {seen_mid} {got}')
        if got is not None:
            pg.keyboard.press('Escape'); pg.wait_for_timeout(400)
        for _ in range(4):  # back to archives in the middle, whatever happened above
            if mid(pg) == 'archives':
                break
            pg.keyboard.press('ArrowRight'); pg.wait_for_timeout(600)
        pg.keyboard.press('ArrowLeft'); pg.wait_for_timeout(600)
        pg.click('.book[aria-current=true]')
        pg.wait_for_timeout(700)
        check('T18 a click on the book in the middle opens it', pg.evaluate('__pp.page().book') == 'erick' and mid(pg) == 'ERICK' and vis(pg, '#sh-book'), str(pg.evaluate('__pp.page()')))
        # The open book: README on the left page, pictures and links on the right (or a note where the repository is private); the same for each of the four.
        H1 = {'erick': 'ERICK', 'archives': 'archives', 'frigg': 'Frigg', 'rally': 'Rally Pioneers!'}
        for pid, title in ((i, H1[i]) for i in IDS):
            pg.wait_for_function("[...document.querySelectorAll('#sh-book img')].every((i) => i.complete)", timeout=10000)
            ob = pg.evaluate("""(() => { const L = document.querySelector('#sh-book .read'), R = document.querySelector('#sh-book .look'); const l = L.getBoundingClientRect(), r = R.getBoundingClientRect();
              return { h1: L.querySelector('h1').textContent, tag: L.querySelector('.tag').textContent, side: l.right <= r.left + 2 && Math.abs(l.top - r.top) < 2, book: __pp.page().book,
                       imgs: [...R.querySelectorAll('img')].map((i) => [i.naturalWidth > 0, i.alt.length > 10]), figs: R.querySelectorAll('figcaption').length,
                       links: [...R.querySelectorAll('a')].map((a) => [a.textContent.replace('↗', '').trim(), a.href, a.target, a.rel, a.classList.contains('key')]), focus: document.activeElement === L,
                       note: [...R.querySelectorAll('.note')].map((n) => [n.textContent, n.getClientRects().length > 0]),
                       keys: document.querySelectorAll('#projects .key').length, lis: L.querySelectorAll('li').length, text: L.innerText.length }; })()""")
            want = LINKS[pid]
            check(f'T18 the {pid} book has its README on the left page (title, README.md tag, text) and its pictures (loaded, described) and links on the right page',
                  ob['book'] == pid and ob['h1'] == title and ob['tag'] == 'README.md' and ob['side'] and ob['lis'] >= 3 and ob['text'] > 600 and ob['imgs'] and all(i[0] and i[1] for i in ob['imgs']) and ob['figs'] == len(ob['imgs']), str(ob))
            if want:
                check(f'T18 the {pid} links go where the project says (a new tab, no opener), the first one is the one yellow button, and there is no note',
                      [(l[0], l[1]) for l in ob['links']] == want and all(l[2] == '_blank' and 'noopener' in l[3] and 'noreferrer' in l[3] for l in ob['links']) and [l[4] for l in ob['links']] == [True] + [False] * (len(want) - 1) and ob['keys'] == 1 and ob['note'] == [], str(ob['links']))
            else:
                check(f'T18 the {pid} book is private: no link and no yellow button, a note on the right page says there is nothing to open (and offers a walk-through)',
                      ob['links'] == [] and ob['keys'] == 0 and len(ob['note']) == 1 and ob['note'][0][1] and 'private' in ob['note'][0][0] and 'Ask me' in ob['note'][0][0], str(ob['note']))
            if pid == 'erick':
                check('T18 the keyboard is on the README page when a book opens, so Page Down and the keys that scroll work at once', ob['focus'], str(ob['focus']))
                pg.evaluate("document.querySelector('#sh-book .read').scrollTop = 400")
            if pid != 'rally':
                pg.keyboard.press('ArrowRight')
                pg.wait_for_timeout(500)
                fc = pg.evaluate("(() => { const L = document.querySelector('#sh-book .read'); return [document.activeElement === L, L.querySelector('h1').textContent]; })()")
                check(f'T18 after an arrow key turns the {pid} book, the keyboard is on the new README page', fc[0] and fc[1] == H1[IDS[IDS.index(pid) + 1]], str(fc))
                if pid == 'erick':
                    top = pg.evaluate("document.querySelector('#sh-book .read').scrollTop")
                    check('T18 in the open book the arrow keys turn to the next book, and its README starts at the top', top == 0 and pg.evaluate('__pp.page().book') == 'archives', f"scrollTop {top}")
        # One step back at a time: Esc, then the X, then Esc again.
        pg.keyboard.press('Escape')
        pg.wait_for_timeout(300)
        st = pg.evaluate("({ page: __pp.page(), label: document.getElementById('sh-close').getAttribute('aria-label'), focus: document.activeElement && document.activeElement.classList.contains('book') && document.activeElement.getAttribute('aria-current') })")
        check('T18 Esc closes the open book and leaves the shelf up (the X says "Put the books back" again and the keyboard is on the book in the middle)',
              st['page']['book'] is None and st['page']['shown'] and st['page']['screen'] == 'projects' and st['label'] == 'Put the books back' and st['focus'] == 'true', str(st))
        pg.keyboard.press('Enter')
        pg.wait_for_timeout(500)
        opened = pg.evaluate("[__pp.page().book, document.getElementById('sh-close').getAttribute('aria-label')]")
        pg.click('#sh-close')
        pg.wait_for_timeout(300)
        closed = pg.evaluate("[__pp.page().book, __pp.page().shown]")
        check('T18 Enter opens the book in the middle, the X in the corner ("Close the book") closes only the book', opened[0] == 'rally' and opened[1] == 'Close the book' and closed == [None, True], f'{opened} {closed}')
        # Tab stays inside the page, on the shelf and in the open book.
        stays = []
        for _ in range(8):
            pg.keyboard.press('Tab')
            stays.append(pg.evaluate("!!(document.activeElement && document.activeElement.closest('#projects'))"))
        pg.keyboard.press('Enter')
        pg.wait_for_timeout(400)
        for _ in range(8):
            pg.keyboard.press('Tab')
            stays.append(pg.evaluate("!!(document.activeElement && document.activeElement.closest('#projects') && !document.activeElement.closest('#sh-stage'))"))
        check('T18 Tab stays inside the page (16 presses: on the shelf, and in the open book where the covers cannot be reached)', all(stays), str(stays))
        ring = pg.evaluate("(() => { const L = document.querySelector('#sh-book .read'); L.focus(); const c = getComputedStyle(L); return [c.outlineStyle, c.outlineWidth]; })()")
        check('T18 the README page shows a 3px focus ring when the keyboard is on it', ring == ['solid', '3px'], str(ring))
        pg.keyboard.press('Escape')
        pg.wait_for_timeout(300)
        pg.keyboard.press('Escape')
        pg.wait_for_timeout(1900)
        end = pg.evaluate("({ page: __pp.page(), pile: __pp.pile(), hands: __pp.hands().books, focus: document.activeElement && document.activeElement.id, looking: __pp.info().looking })")
        check('T18 Esc on the shelf puts the books back: the page is gone, the view is back (lens 70), the pile lies in her lap where it lay (within 1 mm) with her hands on it, and the start card is up with the keyboard on its button',
              end['page']['screen'] is None and not end['page']['shown'] and end['page']['fov'] == 70 and end['page']['lift'] == 0 and all(abs(a - b) <= 0.001 for a, b in zip(end['pile'], rest['pile']))
              and all(abs(end['hands']['gap'][k] - rest['hands']['gap'][k]) <= 0.001 for k in rest['hands']['gap']) and end['page']['reach'] <= 0.002 and vis(pg, '#card') and end['focus'] == 'go', str(end))
        # The X leaves the shelf and asks for the view back (no start card), as it does for the About page.
        pg.click('#go')
        pg.wait_for_timeout(500)
        ask_pile(pg, 1440, 810)
        pg.wait_for_timeout(1700)
        opened = pg.evaluate('__pp.page().shown')
        pg.click('#sh-close')
        pg.wait_for_timeout(1900)
        end = pg.evaluate("({ page: __pp.page(), pile: __pp.pile(), looking: __pp.info().looking })")
        check('T18 it opens again, and the X puts the books back and gives the view back (no start card, looking again, the pile back in her lap)',
              opened and not end['page']['shown'] and not vis(pg, '#card') and end['looking'] != 'idle' and end['page']['lift'] == 0 and all(abs(a - b) <= 0.001 for a, b in zip(end['pile'], rest['pile'])), str(end))
        # Esc just after the click, before the shelf is up, backs out; the books go back.
        ask_pile(pg, 1440, 810)
        pg.wait_for_timeout(120)
        pg.keyboard.press('Escape')
        pg.wait_for_timeout(1900)
        end = pg.evaluate("({ page: __pp.page(), pile: __pp.pile() })")
        check('T18 Esc just after the click, before the shelf is up, backs out: no page, the view is back, the pile is in her lap again, the start card is up',
              not end['page']['shown'] and end['page']['screen'] is None and end['page']['fov'] == 70 and end['page']['lift'] == 0 and all(abs(a - b) <= 0.001 for a, b in zip(end['pile'], rest['pile'])) and vis(pg, '#card'), str(end))
        check('T18 no console errors or warnings', not logs, '; '.join(logs[:3]))
        ctx.close()

        # In the light and in the dark: the books are outlined in the look's edge colour, and the pages stay paper (dark ink on cream) either way.
        paper = {}
        for scheme, edge in (('light', 'rgb(42, 34, 56)'), ('dark', 'rgb(141, 132, 176)')):
            ctx, pg, logs = fresh(browser, 1440, 810, NO_LOCK, scheme=scheme)
            ask_pile(pg, 1440, 810)
            pg.wait_for_timeout(1700)
            sh = pg.evaluate("(() => { const b = document.querySelector('.book[aria-current=true] .face'); const c = getComputedStyle(b); return [c.borderTopColor, getComputedStyle(document.querySelector('.book[aria-current=true] .art')).borderTopColor]; })()")
            pg.click('.book[aria-current=true]')
            pg.wait_for_timeout(600)
            pp = pg.evaluate("(() => { const p = document.querySelector('#sh-book .pages'); const c = getComputedStyle(p); const t = getComputedStyle(document.querySelector('#sh-book .read h1')); return [c.backgroundColor, t.color, getComputedStyle(document.querySelector('#sh-book .links .plain')).backgroundColor, getComputedStyle(document.querySelector('#sh-book .links .plain')).borderTopColor]; })()")
            check(f'T18 in the {scheme} the books are outlined in the look\'s edge colour ({edge}), the pages are cream with dark ink and the plain link button is white with a dark outline',
                  sh == [edge, edge] and pp == ['rgb(255, 253, 246)', 'rgb(42, 34, 56)', 'rgb(255, 255, 255)', 'rgb(42, 34, 56)'], f'{sh} {pp}')
            paper[scheme] = pg.evaluate("[...document.querySelectorAll('#sh-book .pages *')].filter((e) => e.tagName !== 'IMG' && !e.closest('svg')).map((e) => { const c = getComputedStyle(e); return [e.tagName + '.' + e.className, c.color, c.backgroundColor, c.borderTopColor, c.boxShadow]; })")
            check(f'T18 no console errors or warnings in the {scheme}', not logs, '; '.join(logs[:3]))
            ctx.close()
        diff = [(x, y) for x, y in zip(paper['light'], paper['dark']) if x != y]
        check('T18 the pages are paper: every colour, outline and shadow on them (text, chips, tags, buttons) is the same in the dark as in the light', len(paper['light']) > 30 and len(paper['light']) == len(paper['dark']) and not diff, f"{len(paper['light'])} elements, differing: {diff[:2]}")

        # The window turns narrow while the shelf is open: the books are framed again for it.
        ctx, pg, logs = fresh(browser, 1440, 810, NO_LOCK)
        ask_pile(pg, 1440, 810)
        pg.wait_for_timeout(1700)
        pg.set_viewport_size({'width': 390, 'height': 844})
        pg.wait_for_timeout(700)
        m = pg.evaluate("(() => { const r = document.querySelector('.book[aria-current=true]').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), Math.round(r.top), Math.round(r.bottom), document.documentElement.scrollWidth, innerWidth]; })()")
        check('T18 when the window turns narrow while the shelf is open, the book in the middle is inside the screen and the page does not run off the side', m[0] >= 0 and m[1] <= 390 and m[2] >= 0 and m[3] <= 844 and m[4] == m[5], str(m))
        ctx.close()

        # A phone's width: one book at a time, the open book a sheet with the README above the pictures, the arrows, the label and the X in a row at the top.
        ctx, pg, logs = fresh(browser, 390, 844, NO_LOCK)
        ask_pile(pg, 390, 844)
        pg.wait_for_timeout(1700)
        sh = pg.evaluate("""(() => { const r = (q) => document.querySelector(q).getBoundingClientRect(); const m = r('.book[aria-current=true]'), a = r('#sh-prev'), b = r('#sh-next');
          return { mid: [Math.round(m.left), Math.round(m.right), Math.round(m.top), Math.round(m.bottom)], prev: [Math.round(a.left), Math.round(a.right)], next: [Math.round(b.left), Math.round(b.right)], scroll: [document.documentElement.scrollWidth, innerWidth],
                   fit: [...document.querySelectorAll('.book .plate')].filter((p) => p.scrollHeight > p.clientHeight + 1).length }; })()""")
        check('T18 at 390 px the shelf shows ERICK inside the screen between the two arrows (no overlap), the page does not run off the side, and no plate holds more text than it fits',
              sh['mid'][0] >= 0 and sh['mid'][1] <= 390 and sh['prev'][1] <= sh['mid'][0] and sh['next'][0] >= sh['mid'][1] and sh['scroll'][0] == sh['scroll'][1] and sh['fit'] == 0, str(sh))
        pg.click('.book[aria-current=true]')
        pg.wait_for_timeout(700)
        ob = pg.evaluate("""(() => { const q = (s) => document.querySelector(s).getBoundingClientRect(); const bk = q('#sh-book'), L = q('#sh-book .read'), R = q('#sh-book .look'); const top = ['#sh-prev', '#sh-next', '#sh-status', '#sh-close'].map((s) => { const r = q(s); return [r.left, r.right, r.top, r.bottom]; });
          const clash = []; for (let i = 0; i < top.length; i++) for (let j = i + 1; j < top.length; j++) if (top[i][0] < top[j][1] && top[j][0] < top[i][1] && top[i][2] < top[j][3] && top[j][2] < top[i][3]) clash.push([i, j]);
          const p = document.querySelector('#sh-book .pages'); return { book: [Math.round(bk.left), Math.round(bk.right), Math.round(bk.bottom)], stacked: L.bottom <= R.top + 2, clash, topBottom: Math.max(...top.map((t) => t[3])), bookTop: bk.top, wide: p.scrollWidth <= p.clientWidth,
            size: getComputedStyle(document.querySelector('#sh-book .read p')).fontSize }; })()""")
        check('T18 at 390 px the open book is a sheet inside the screen, the README above the pictures, nothing sideways, 16 px text, and the arrows, the label and the X sit in a row above it without touching',
              ob['book'][0] >= 0 and ob['book'][1] <= 390 and ob['book'][2] <= 844 and ob['stacked'] and not ob['clash'] and ob['topBottom'] <= ob['bookTop'] + 1 and ob['wide'] and ob['size'] == '16px', str(ob))
        check('T18 no console errors or warnings at 390 px', not logs, '; '.join(logs[:3]))
        ctx.close()

        # Other sizes: a narrow window shows one book at a time, an arrow never touches a book or the open page, and nothing in the top row hides under another.
        def meet(a, b):
            return a[0] < b[1] - 0.5 and b[0] < a[1] - 0.5 and a[2] < b[3] - 0.5 and b[2] < a[3] - 0.5
        GEO = """(sels) => sels.map((q) => { const e = document.querySelector(q); if (!e || getComputedStyle(e).display === 'none') return null; const r = e.getBoundingClientRect(); return [r.left, r.right, r.top, r.bottom]; })"""
        SEEN = """[...document.querySelectorAll('.book')].filter((b) => { const c = getComputedStyle(b); return c.visibility !== 'hidden' && parseFloat(c.opacity) > 0.01; }).length"""
        for w, h, narrow in ((390, 844, True), (360, 740, True), (320, 568, True), (768, 1024, True), (844, 390, True), (1024, 768, False), (1280, 720, False), (932, 430, False)):
            ctx, pg, logs = fresh(browser, w, h, NO_LOCK)
            ask_pile(pg, w, h)
            pg.wait_for_timeout(1700)
            seen_books = pg.evaluate(SEEN)
            sels = ['.book[aria-current=true]', '#sh-prev', '#sh-next', '#sh-status', '.pill.keys', '#sh-close']
            g = dict(zip(sels, pg.evaluate(GEO, sels)))
            clash = [(x, y) for i, x in enumerate(sels) for y in sels[i + 1:] if g[x] and g[y] and meet(g[x], g[y])]
            inside = all(v[0] >= 0 and v[1] <= w and v[2] >= 0 and v[3] <= h for v in g.values() if v)
            check(f'T18 at {w}x{h} the shelf shows {"one book" if narrow else "three of the four books"}, and the book, the arrows, the label, the hint and the X do not touch each other and stay inside the screen',
                  seen_books == (1 if narrow else 3) and not clash and inside, f'{seen_books} books, touching {clash}, inside {inside}')
            pg.keyboard.press('ArrowLeft')
            pg.wait_for_timeout(600)
            pg.click('.book[aria-current=true]')
            pg.wait_for_timeout(800)
            sels = ['.open', '#sh-prev', '#sh-next', '#sh-status', '.pill.keys', '#sh-close']
            g = dict(zip(sels, pg.evaluate(GEO, sels)))
            clash = [(x, y) for i, x in enumerate(sels) for y in sels[i + 1:] if g[x] and g[y] and meet(g[x], g[y])]
            label = pg.evaluate("(() => { const s = document.getElementById('sh-status'); return [s.textContent, s.scrollWidth <= s.clientWidth + 1, s.scrollHeight <= s.clientHeight + 1]; })()")
            check(f'T18 at {w}x{h} with "Rally Pioneers, 4 of 4" open, the arrows, the label, the hint, the X and the book do not touch each other, and the label is not cut off',
                  not clash and label[1] and label[2] and label[0] == 'Rally Pioneers, 4 of 4', f'touching {clash}, label {label}')
            check(f'T18 no console errors or warnings at {w}x{h}', not logs, '; '.join(logs[:3]))
            ctx.close()

        # The pile rises and lies back a little each frame, with reduced motion too: at once would be a jump in front of her.
        for reduced in ('reduce', 'no-preference'):
            ctx, pg, logs = fresh(browser, 1440, 810, NO_LOCK, reduced=reduced)
            for way, act, end in (('rises', lambda: ask_pile(pg, 1440, 810), 1), ('lies back', lambda: pg.keyboard.press('Escape'), 0)):
                pg.evaluate("(() => { window.__lift = [__pp.page().lift]; const f = () => { window.__lift.push(__pp.page().lift); window.__raf = requestAnimationFrame(f); }; window.__raf = requestAnimationFrame(f); })()")
                act()
                done = True
                try:
                    pg.wait_for_function(f'__pp.page().lift === {end} && window.__lift.at(-1) === {end}', timeout=20000)
                except PlaywrightTimeout:
                    done = False
                lifts = pg.evaluate('(cancelAnimationFrame(window.__raf), window.__lift)')
                steps = [abs(b - a) for a, b in zip(lifts, lifts[1:])]
                check(f'T18 with {"reduced motion" if reduced == "reduce" else "motion allowed"} the pile {way} over many frames, no frame more than a sixth of the way',
                      done and sum(d > 0 for d in steps) >= 10 and max(steps) <= 1 / 6, f'largest step {max(steps):.3f} in {sum(d > 0 for d in steps)} frames, done {done}')
            ctx.close()

        # With the pointer really locked: a click on the pile opens the shelf, lets go of the pointer and holds the start button for a moment; Esc and the X go the way they do for his page.
        ctx, pg, logs = fresh(browser, 1440, 810)
        was = info(pg)['looking']
        ask_pile(pg, 1440, 810)
        pg.wait_for_timeout(900)
        free = pg.evaluate('document.pointerLockElement === null')
        i4 = info(pg)
        check('T18 with the pointer locked, a click on the pile opens the shelf, lets go of the pointer and holds the start button for a moment', was == 'locked' and pg.evaluate('__pp.page().shown') and free and i4['looking'] == 'idle' and pg.evaluate("document.getElementById('go').disabled"), f"{was} {free} {i4['looking']}")
        pg.click('#sh-close')
        pg.wait_for_timeout(400)
        check('T18 the X within 1.5 s of that cannot get the pointer back, so the start card is up', not pg.evaluate('__pp.page().shown') and vis(pg, '#card') and info(pg)['looking'] == 'idle', f"{info(pg)['looking']}")
        pg.wait_for_timeout(1700)
        pg.click('#go')
        pg.wait_for_timeout(500)
        ask_pile(pg, 1440, 810)
        pg.wait_for_timeout(1700)
        pg.click('#sh-close')
        pg.wait_for_timeout(1900)
        check('T18 the X after the wait asks for the pointer and gets it: no page, no start card, looking again, the pile back in her lap', not pg.evaluate('__pp.page().shown') and not vis(pg, '#card') and info(pg)['looking'] == 'locked' and pg.evaluate('__pp.page().lift') == 0, f"{info(pg)['looking']}")
        ask_pile(pg, 1440, 810)
        pg.wait_for_timeout(800)
        pg.keyboard.press('Escape')
        pg.wait_for_timeout(150)
        waiting = pg.evaluate("[document.getElementById('go').disabled, document.activeElement && document.activeElement.id]")
        pg.wait_for_timeout(1800)
        after_wait = pg.evaluate("[document.getElementById('go').disabled, document.activeElement && document.activeElement.id]")
        check('T18 Esc inside the re-lock pause puts the books back, and when the pause ends the keyboard is on the start button', not pg.evaluate('__pp.page().shown') and waiting[0] is True and waiting[1] != 'go' and after_wait == [False, 'go'], f'{waiting} {after_wait}')
        check('T18 no console errors or warnings with the real lock', not logs, '; '.join(logs[:3]))
        ctx.close()

    if wants('T19'):
        # Safari blocks a link opened from a locked pointer as a pop-up: WebKit hands the mouse events of a locked pointer to the page with no
        # user gesture (its EventHandler returns from the locked branch before it makes one), and Chrome does count them. This models that rule:
        # a tab opens only from a mouse, click or key event while the pointer is not locked, and navigator.userActivation says the same.
        SAFARI = r"""
          window.__opened = []; window.__g = false;
          for (const t of ['mousedown', 'mouseup', 'click', 'keydown']) window.addEventListener(t, () => { window.__g = true; setTimeout(() => { window.__g = false; }, 0); }, true);
          Object.defineProperty(navigator, 'userActivation', { configurable: true, get: () => ({ get isActive() { return !document.pointerLockElement; }, hasBeenActive: true }) });
          window.open = (u, t, f) => { const ok = window.__g && !document.pointerLockElement; window.__opened.push([u, t, f, ok]); return ok ? { closed: false } : null; };
        """
        LINKEDIN = 'https://www.linkedin.com/in/vatsalunadkat/'

        def aim_at_linkedin(pg):
            bar = [b for b in pg.evaluate('__pp.arcade()') if b['id'] == 'linkedin'][0]
            pg.evaluate('__pp.freeze(true)')
            for _ in range(3):
                pg.evaluate(f"(() => {{ const a = __pp.aimAt({bar['x']}, {bar['y']}, {bar['z']}); __pp.look(a[0], a[1]); __pp.step(1/60); }})()")
            target = pg.evaluate(f"__pp.aimAt({bar['x']}, {bar['y']}, {bar['z']})")
            pg.evaluate('__pp.look(0, 0); __pp.freeze(false)')
            pg.mouse.move(720, 450)
            turn_to(pg, *target)
            return info(pg)

        # Safari knows a click as active for some seconds after it, gesture or not, so the real navigator.userActivation cannot be what tells the
        # two browsers apart: the same page, with that still reporting true and Safari's own user agent, has to wait for the click as well.
        SAFARI_UA = SAFARI.replace('return !document.pointerLockElement;', 'return true;') + r'''
          Object.defineProperty(navigator, 'userAgent', { configurable: true, get: () => 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15' });
        '''
        WAIT_UI = "[document.getElementById('card').hidden, document.getElementById('tip').hidden, document.getElementById('tip-text').textContent]"

        for how, init, hold in (('a press that is held a moment', SAFARI, 400), ('a quick tap', SAFARI, 0),
                                ('Safari that still reports the last click as active', SAFARI_UA, 400)):
            ctx, pg, logs = open_page(browser, init=init)
            pg.click('#go')
            pg.wait_for_timeout(500)
            check(f'T19 ({how}) the pointer is really locked, as it is in Safari', info(pg)['looking'] == 'locked', info(pg)['looking'])
            i = aim_at_linkedin(pg)
            check(f'T19 ({how}) she is pointing at the LinkedIn button', i['hovered'] == 'link-linkedin', str(i['hovered']))
            pg.mouse.down()
            if hold:
                pg.wait_for_timeout(hold)
                ui = pg.evaluate(WAIT_UI)
                check(f'T19 ({how}) with the pointer let go and no click yet, the start card stays away and the label says what to do',
                      info(pg)['looking'] == 'idle' and ui[0] is True and ui[1] is False and ui[2] == 'Click to open LinkedIn', str(ui))
            pg.mouse.up()
            pg.wait_for_timeout(400)
            if not hold:
                pg.mouse.click(720, 450)  # a quick tap can be over before the browser has let go of the pointer: the next click is the one that counts
                pg.wait_for_timeout(400)
            opened = pg.evaluate('window.__opened.slice()')
            check(f'T19 ({how}) LinkedIn opens, once, in a new tab that a pop-up blocker lets through (every try came from a gesture with the pointer free)',
                  len(opened) == 1 and opened[0][0] == LINKEDIN and opened[0][1] == '_blank' and 'noopener' in (opened[0][2] or '') and opened[0][3] is True, str(opened))
            check(f'T19 ({how}) no console errors or warnings', not logs, '; '.join(logs[:3]))
            ctx.close()

        # The click that opens the waiting tab must not also take the pointer again: it comes after the browser's re-lock pause, as it does once she
        # has read the label, and she is leaving for the new tab (Safari may refuse the lock there, and the game would fall back to drag-look).
        ctx, pg, logs = open_page(browser, init=SAFARI)
        pg.click('#go')
        pg.wait_for_timeout(500)
        aim_at_linkedin(pg)
        pg.evaluate("document.querySelector('canvas').dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true }))")
        pg.wait_for_timeout(1800)
        pg.mouse.click(720, 450)
        pg.wait_for_timeout(500)
        i = info(pg)
        opened = pg.evaluate('window.__opened.slice()')
        check('T19 (click after the re-lock pause) it opens LinkedIn once, and does not also take the pointer again: the pointer is free and the start card is back',
              len(opened) == 1 and opened[0][3] is True and i['looking'] == 'idle' and i['card'] is True, f"{opened} looking {i['looking']} card {i['card']}")
        check('T19 (click after the re-lock pause) no console errors or warnings', not logs, '; '.join(logs[:3]))
        ctx.close()

        # A press with no click after it: the link is dropped quietly when the wait is over, and the start card is back.
        ctx, pg, logs = open_page(browser, init=SAFARI)
        pg.click('#go')
        pg.wait_for_timeout(500)
        aim_at_linkedin(pg)
        pg.evaluate("document.querySelector('canvas').dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true }))")
        pg.wait_for_timeout(600)
        ui = pg.evaluate(WAIT_UI)
        check('T19 (no click follows) while it waits, the start card stays away and the label says what to do', ui[0] is True and ui[1] is False and ui[2] == 'Click to open LinkedIn', str(ui))
        pg.wait_for_timeout(4200)
        ui = pg.evaluate(WAIT_UI)
        pg.mouse.click(720, 450)
        pg.wait_for_timeout(400)
        check('T19 (no click follows) after the wait the start card is back, the label is gone, and a late click opens nothing',
              ui[0] is False and ui[1] is True and pg.evaluate('window.__opened.length') == 0, f'{ui} opened={pg.evaluate("window.__opened.length")}')
        check('T19 (no click follows) no console errors or warnings', not logs, '; '.join(logs[:3]))
        ctx.close()

    if wants('T20'):
        # Her cat-eye sunglasses, seen from in front of her and from the side: frameless, just the dark lenses, each filling its outline right to the
        # edge, no frame round it, no bridge between them, no arms; and the outer top corner of each lens swept up above the inner one (the cat-eye).
        ctx, pg, logs = open_page(browser)
        pg.evaluate("document.getElementById('card').hidden = true; for (const id of ['tip', 'dot']) document.getElementById(id).style.visibility = 'hidden'; __pp.freeze(true); __pp.look(0, 0); __pp.step(2)")
        h = pg.evaluate('__pp.lenses().head')

        def view(cam):
            pg.evaluate(f"__pp.cam({cam[0]}, {cam[1]}, {cam[2]}, {h[0]}, {h[1] + 0.05}, {h[2]}, 18); __pp.step(1/60)")
            pg.wait_for_timeout(200)
            return Image.open(io.BytesIO(pg.screenshot())).convert('RGB'), pg.evaluate('__pp.lenses()')

        def inside(poly, x, y):
            hit = False
            for (x0, y0), (x1, y1) in zip(poly, poly[1:] + poly[:1]):
                if (y0 > y) != (y1 > y) and x < x0 + (y - y0) * (x1 - x0) / (y1 - y0):
                    hit = not hit
            return hit

        def ivory(shot, lens):
            # How many pixels near the frame's ivory lie round her eyes: the box of both lenses, a lens's height more above and below, and a lens's width more each side.
            pts = [q for ring in (lens['-1'], lens['1']) for q in ring]
            x0, x1 = min(q[0] for q in pts), max(q[0] for q in pts)
            y0, y1 = min(q[1] for q in pts), max(q[1] for q in pts)
            wide, high = x1 - x0, y1 - y0
            box = shot.crop((max(0, int(x0 - wide / 2)), max(0, int(y0 - high)), min(1439, int(x1 + wide / 2)), min(899, int(y1 + high))))
            return sum(r > 180 and g - b > 8 and r - g < 20 for r, g, b in box.getdata())  # ivory is light, yellowish (green over blue) and near red; her skin is pink (blue not under green)

        front, lens = view((h[0], h[1] + 0.05, h[2] - 0.55))
        lum = lambda x, y: sum(front.getpixel((min(1439, max(0, round(x))), min(899, max(0, round(y)))))) / 3
        for s, name in ((-1, 'left'), (1, 'right')):
            ring = lens[str(s)]
            cx = sum(q[0] for q in ring) / len(ring)
            cy = sum(q[1] for q in ring) / len(ring)
            core = [[cx + (q[0] - cx) * 0.6, cy + (q[1] - cy) * 0.6] for q in ring]  # the lens, a little in from its edge
            xs, ys = [q[0] for q in core], [q[1] for q in core]
            px = [(x, y) for x in range(int(min(xs)), int(max(xs)) + 1, 2) for y in range(int(min(ys)), int(max(ys)) + 1, 2) if inside(core, x, y)]
            dark = sum(lum(x, y) < 70 for x, y in px) / max(1, len(px))
            check(f'T20 her {name} lens is dark: at least 90% of its inside is near black ({len(px)} points)', len(px) > 200 and dark >= 0.9, f'{dark:.2f} of {len(px)}')
            edge = [[cx + (ring[i][0] - cx) * 0.94, cy + (ring[i][1] - cy) * 0.94] for i in (0, 2, 3, 8, 9, 11)]  # just inside the outline along the nose side, the top and the bottom (the outer corner can lie under a lock of her hair)
            black = sum(all(lum(q[0] + dx, q[1] + dy) < 70 for dx in (-2, 0, 2) for dy in (-2, 0, 2)) for q in edge) / len(edge)
            check(f'T20 there is no frame round her {name} lens: the lens is dark right to its edge, at 5 of the 6 points along its front', black >= 5 / 6, f'{black:.2f}')
            height = max(q[1] for q in ring) - min(q[1] for q in ring)
            rise = ring[1][1] - ring[5][1]  # the inner top corner, minus the outer tip (screen y grows downward)
            check(f'T20 and the outer corner of her {name} lens is swept up (at least a third of the lens\'s height above the inner top corner): cat-eye', rise >= height / 3, f'{rise:.0f} px of {height:.0f}')
        n_front = ivory(front, lens)
        side, lens_side = view((h[0] - 0.4, h[1] + 0.05, h[2]))
        n_side = ivory(side, lens_side)
        check('T20 nothing of an ivory frame, bridge or arm is left round her eyes, from the front or from the side (under 12 pixels of it)', n_front < 12 and n_side < 12, f'front {n_front}, side {n_side}')
        check('T20 no console errors or warnings', not logs, '; '.join(logs[:3]))
        ctx.close()

    if wants('T21'):
        # The CV: a paper folder on the dash, on her side. Point at it and it lights and says so; click it and the reader opens over the view (the file name, the page
        # count, zoom out and in, Download, close); Esc, the X and a click outside put it away and the view comes back. Whatever CV the build carries is read from the page, so a CV of
        # more than one page would be read too; his real one is a single page, and T22 reads the two-page stand-in tools/cv.py --placeholder makes.
        ctx, pg, logs = fresh(browser, 1440, 900, init=NO_LOCK)
        cv_at = pg.evaluate('__pp.cv()')
        cv_n = cv_at['pages']
        cv_aim = f"(() => {{ const a = __pp.aimAt({cv_at['at'][0]}, {cv_at['at'][1]}, {cv_at['at'][2]}); __pp.look(a[0], a[1]); __pp.step(1/60); }})()"
        for _ in range(3):
            pg.evaluate(cv_aim)
        pg.mouse.move(720, 450)
        pg.evaluate('__pp.step(1/60)')
        cv_i = info(pg)
        check('T21 pointing at the folder on the dash names it, and it lights', cv_i['hovered'] == 'cv' and 'cv' in cv_i['lit'], f"{cv_i['hovered']}, lit {cv_i['lit']}")
        check('T21 the label says what it is: Read his CV', pg.is_visible('#tip') and pg.inner_text('#tip').startswith('Read his CV'), pg.inner_text('#tip')[:40])
        cv_yaw = cv_i['yaw']
        cv_fov0 = pg.evaluate('__pp.page().fov')
        cv_early = pg.evaluate(r"[...document.images].filter((i) => /cv\/page-/.test(i.src)).map((i) => i.naturalWidth)")
        check('T21 the CV pictures are not fetched until the reader is asked for (every page picture is still unloaded on the dash)', len(cv_early) == cv_n and all(w == 0 for w in cv_early), str(cv_early))
        pg.mouse.down()
        pg.mouse.up()
        pg.wait_for_timeout(1700)
        cv_p = pg.evaluate('__pp.page()')
        check('T21 a click opens the reader: the page is the CV and it is up', cv_p['screen'] == 'cv' and cv_p['shown'], str(cv_p))
        check('T21 the view closed in on the folder (a closer lens than the usual 70 degrees, and wider than the 48 of his page)', 55 < cv_p['fov'] < 70, str(cv_p['fov']))
        cv_ui = pg.evaluate("""() => {
          const q = (s) => document.querySelector(s), r = (e) => { const b = e.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; };
          const pane = q('#cv-pane'), pic = q('.cvpage img'), box = q('#cvbox');
          return { name: q('#cv-name').textContent, pg: q('#cv-page').textContent, label: q('#cv-zoom').textContent, minus: q('#cv-minus').disabled, plus: q('#cv-plus').disabled,
            href: q('#cv-download').getAttribute('href'), dl: q('#cv-download').getAttribute('download'), dlBox: r(q('#cv-download')), closeBox: r(q('#cv-close')), minusBox: r(q('#cv-minus')),
            pane: r(pane), pic: r(pic), natural: pic.naturalWidth, complete: pic.complete, alt: pic.getAttribute('alt'), sr: q('.cvpage .sr').textContent, box: r(box),
            role: box.getAttribute('role'), modal: box.getAttribute('aria-modal'), by: box.getAttribute('aria-labelledby'), title: q('#' + box.getAttribute('aria-labelledby')).textContent,
            paneRole: pane.getAttribute('role'), paneLabel: pane.getAttribute('aria-label'), focus: document.activeElement.id, bodyOpen: document.body.classList.contains('screen-open'),
            sheetHidden: q('#screens').hidden, shelfHidden: q('#shelf').hidden };
        }""")
        check('T21 the toolbar has the file name, the page count and Fit width', cv_ui['name'] == 'vatsal-unadkat-cv.pdf' and cv_ui['pg'] == f'Page 1 of {cv_n}' and cv_ui['label'] == 'Fit width', f"{cv_ui['name']} | {cv_ui['pg']} | {cv_ui['label']}")
        check('T21 at Fit width zoom out is off and zoom in is on', cv_ui['minus'] and not cv_ui['plus'])
        check('T21 the page is a picture that loaded, and it fills the reader across (fit width)', cv_ui['complete'] and cv_ui['natural'] > 600 and cv_ui['pane']['w'] - 40 <= cv_ui['pic']['w'] <= cv_ui['pane']['w'], f"{cv_ui['natural']} px, shown {cv_ui['pic']['w']:.0f} of {cv_ui['pane']['w']:.0f}")
        check('T21 the picture is decoration (alt empty) and its text is there for a screen reader', cv_ui['alt'] == '' and len(cv_ui['sr']) > 20, f"alt {cv_ui['alt']!r}, {len(cv_ui['sr'])} chars")
        check('T21 it is a modal dialog named by its title, with a labelled scroll region, and the focus is in the pane', cv_ui['role'] == 'dialog' and cv_ui['modal'] == 'true' and cv_ui['title'].endswith('vatsal-unadkat-cv.pdf') and cv_ui['paneRole'] == 'region' and bool(cv_ui['paneLabel']) and cv_ui['focus'] == 'cv-pane', f"{cv_ui['role']}, {cv_ui['by']}, {cv_ui['paneLabel']!r}, focus {cv_ui['focus']}")
        check('T21 only the reader is up (not the About sheet or the shelf), and the page behind takes no clicks', cv_ui['sheetHidden'] and cv_ui['shelfHidden'] and cv_ui['bodyOpen'])
        check('T21 the controls are at least 48 px, and the whole toolbar is inside the box', all(b['w'] >= 47.5 and b['h'] >= 47.5 for b in (cv_ui['dlBox'], cv_ui['closeBox'], cv_ui['minusBox'])) and cv_ui['closeBox']['x'] + cv_ui['closeBox']['w'] <= cv_ui['box']['x'] + cv_ui['box']['w'], f"close {cv_ui['closeBox']}")
        cv_url = urljoin(URL, cv_ui['href'])
        cv_bytes = urlopen(cv_url).read(5)
        check('T21 Download is the PDF itself, saved under the file name, and the file is served', cv_ui['href'].endswith('cv/vatsal-unadkat-cv.pdf') and cv_ui['dl'] == 'vatsal-unadkat-cv.pdf' and cv_bytes == b'%PDF-', f"{cv_ui['href']} {cv_ui['dl']} {cv_bytes!r}")
        check('T21 the reader shows his CV, not the stand-in (the build is not marked as the placeholder, and its text for a screen reader does not say so)', not cv_at['placeholder'] and 'placeholder' not in cv_ui['sr'].lower(), cv_ui['sr'][:60])
        cv_box = pg.evaluate('__pp.cv().box')
        check('T21 on a laptop screen (1440 by 900) the whole folder is under the reader, no sliver of it beside the panel', cv_ui['box']['x'] <= cv_box[0] and cv_box[2] <= cv_ui['box']['x'] + cv_ui['box']['w'], f"folder {cv_box}, reader {cv_ui['box']['x']:.0f} to {cv_ui['box']['x'] + cv_ui['box']['w']:.0f}")

        # Which page is on screen: bring each page to the top of the reader and the toolbar names it (a CV of one page has nothing to follow: T22 does it on two).
        if cv_n > 1:
            cv_pages_follow(pg, cv_n, 'T21')

        # The links of the PDF are links over the picture: each one a real anchor that opens in a new tab, inside the page, and growing with it.
        cv_ln = "[...document.querySelectorAll('.cvpage .cvlink')].map((a) => { const b = a.getBoundingClientRect(), p = a.closest('.cvpage').getBoundingClientRect(); return { href: a.href, target: a.target, rel: a.rel, name: a.getAttribute('aria-label'), inside: b.left >= p.left - 1 && b.right <= p.right + 1 && b.top >= p.top - 1 && b.bottom <= p.bottom + 1, w: b.width, h: b.height }; })"
        cv_links = pg.evaluate(cv_ln)
        check('T21 the PDF\'s links are links over the picture: as many as the PDF has, each an anchor to a web or mail address, opening in a new tab without the opener, named, and inside the page',
              len(cv_links) == cv_at['links'] and all(re.match(r'(https?|mailto):', a['href']) and a['target'] == '_blank' and 'noopener' in a['rel'] and a['name'] and a['inside'] and a['w'] > 20 and a['h'] > 6 for a in cv_links),
              f"{len(cv_links)} of {cv_at['links']}: " + ', '.join(a['name'] for a in cv_links))
        check('T21 the links over the page are his LinkedIn and GitHub, and nothing else', sorted(a['href'] for a in cv_links) == ['https://www.github.com/vatsalunadkat', 'https://www.linkedin.com/in/vatsalunadkat'], str([a['href'] for a in cv_links]))

        # Zoom: in steps, sideways scroll once it is wider than the reader, and the keyboard is never dropped onto a button that went off.
        cv_w = cv_ui['pic']['w']
        pg.click('#cv-plus')
        pg.wait_for_timeout(150)
        cv_z = pg.evaluate("({ label: document.querySelector('#cv-zoom').textContent, w: document.querySelector('.cvpage img').getBoundingClientRect().width, sw: document.querySelector('#cv-pane').scrollWidth, cw: document.querySelector('#cv-pane').clientWidth, minus: document.querySelector('#cv-minus').disabled, zoom: __pp.page().zoom })")
        check('T21 zoom in once: 125 percent, a quarter wider, and the pane scrolls sideways', cv_z['label'] == '125%' and abs(cv_z['w'] / cv_w - 1.25) < 0.02 and cv_z['sw'] > cv_z['cw'] and not cv_z['minus'] and cv_z['zoom'] == 1.25, str(cv_z))
        cv_ln2 = pg.evaluate(cv_ln)
        check('T21 the link boxes grow with the page when it is zoomed in (a quarter wider at 125 percent)', all(abs(b['w'] / a['w'] - 1.25) < 0.03 and b['inside'] for a, b in zip(cv_links, cv_ln2)), str([(round(a['w']), round(b['w'])) for a, b in zip(cv_links, cv_ln2)]))
        for _ in range(5):
            pg.click('#cv-plus', force=True, timeout=1500) if not pg.is_disabled('#cv-plus') else None
        cv_top = pg.evaluate("({ label: document.querySelector('#cv-zoom').textContent, plus: document.querySelector('#cv-plus').disabled, focus: document.activeElement.id })")
        check('T21 zoom in to the end: 300 percent, zoom in goes off and the focus moves to the reader, not to nothing', cv_top == {'label': '300%', 'plus': True, 'focus': 'cv-pane'}, str(cv_top))
        pg.evaluate("document.querySelector('#cv-pane').scrollTo(400, 300)")
        for _ in range(5):
            pg.click('#cv-minus', force=True, timeout=1500) if not pg.is_disabled('#cv-minus') else None
        cv_back = pg.evaluate("({ label: document.querySelector('#cv-zoom').textContent, minus: document.querySelector('#cv-minus').disabled, focus: document.activeElement.id, w: document.querySelector('.cvpage img').getBoundingClientRect().width })")
        check('T21 zoom out to the start: Fit width again, zoom out off, the focus in the reader', cv_back['label'] == 'Fit width' and cv_back['minus'] and cv_back['focus'] == 'cv-pane' and abs(cv_back['w'] - cv_w) < 2, str(cv_back))

        # The keys: Tab stays inside the dialog both ways; Esc closes it and the view comes back to where it was.
        cv_seen = set()
        for _ in range(8):
            pg.keyboard.press('Tab')
            cv_seen.add(pg.evaluate("document.querySelector('#cvbox').contains(document.activeElement) ? document.activeElement.id || document.activeElement.tagName : 'OUT'"))
        pg.keyboard.press('Shift+Tab')
        cv_seen.add(pg.evaluate("document.querySelector('#cvbox').contains(document.activeElement) ? document.activeElement.id || document.activeElement.tagName : 'OUT'"))
        check('T21 Tab and Shift+Tab never leave the reader, and reach the zoom buttons, Download and close', 'OUT' not in cv_seen and {'cv-plus', 'cv-download', 'cv-close'} <= cv_seen, str(sorted(cv_seen)))
        pg.keyboard.press('Escape')
        pg.wait_for_timeout(1200)
        cv_gone = pg.evaluate("({ page: __pp.page(), hidden: document.getElementById('cv').hidden, open: document.body.classList.contains('screen-open'), yaw: __pp.info().yaw })")
        check('T21 Esc closes the reader and the view comes back (the same yaw, the same lens as before)', cv_gone['page']['screen'] is None and cv_gone['hidden'] and not cv_gone['open'] and abs(cv_gone['yaw'] - cv_yaw) < 1.5 and abs(cv_gone['page']['fov'] - cv_fov0) < 0.6, f"yaw {cv_gone['yaw']} vs {cv_yaw}, fov {cv_gone['page']['fov']} vs {cv_fov0}")

        # Open it again (it opens as often as it is asked), close with the X, then once more and close with a click outside the box.
        for cv_how in ('the X', 'a click outside'):
            if pg.is_visible('#go'):
                pg.click('#go')
                pg.wait_for_timeout(400)
            for _ in range(3):
                pg.evaluate(cv_aim)
            pg.mouse.move(720, 450)
            pg.evaluate('__pp.step(1/60)')
            pg.mouse.down()
            pg.mouse.up()
            pg.wait_for_timeout(1700)
            cv_reopen = pg.evaluate('__pp.page()')
            if cv_how == 'the X':
                pg.click('#cv-close')
            else:
                pg.mouse.click(40, 450)
            pg.wait_for_timeout(1200)
            cv_after = pg.evaluate("({ screen: __pp.page().screen, hidden: document.getElementById('cv').hidden })")
            check(f'T21 it opens again, and {cv_how} puts it away', cv_reopen['screen'] == 'cv' and cv_reopen['shown'] and cv_after['screen'] is None and cv_after['hidden'], f"{cv_reopen['screen']}, {cv_after}")
        check('T21 no console errors or warnings', not logs, '; '.join(logs[:3]))
        ctx.close()

        # Its look in each theme: the text reads (4.5 to 1), the bar is light in the light theme and dark in the dark one, and every kind of control shows a solid 3 px ring
        # when reached by Tab that stands out (3 to 1) from what is round it: the zoom in and Download and close buttons, the reader itself, and a link over the page.
        for cv_scheme in ('light', 'dark'):
            ctx, pg, logs = fresh(browser, 1440, 810, init=NO_LOCK, scheme=cv_scheme)
            for _ in range(3):
                pg.evaluate(cv_aim)
            pg.mouse.move(720, 405)
            pg.evaluate('__pp.step(1/60)')
            pg.mouse.down()
            pg.mouse.up()
            pg.wait_for_timeout(1700)
            cv_c = pg.evaluate(CV_COLOURS)
            check(f'T21 ({cv_scheme}) the text of the toolbar reads: 4.5 to 1 or better', min(cv_c['name'], cv_c['page'], cv_c['zoom'], cv_c['chip'], cv_c['download']) >= 4.5, str(cv_c))
            check(f'T21 ({cv_scheme}) the bar is {"light" if cv_scheme == "light" else "dark"}', (cv_c['bar'] > 0.7) if cv_scheme == 'light' else (cv_c['bar'] < 0.1), str(cv_c['bar']))
            cv_rings = {}
            for _ in range(10):
                pg.keyboard.press('Tab')
                cv_r = pg.evaluate(CV_RING)
                cv_rings[cv_r['name']] = cv_r
            cv_want = {'cv-pane', 'cv-plus', 'cv-download', 'cv-close'} | ({'link'} if cv_at['links'] else set())
            check(f'T21 ({cv_scheme}) Tab reaches the reader, zoom in, Download, close and the link over the page', cv_want <= set(cv_rings), str(sorted(cv_rings)))
            check(f'T21 ({cv_scheme}) each shows a solid 3 px ring that stands out 3 to 1 from what is round it', all(r['style'] == 'solid' and r['width'] == '3px' and r['ratio'] >= 3 for r in cv_rings.values()), str({k: (r['style'], r['width'], r['ratio']) for k, r in cv_rings.items()}))
            check(f'T21 ({cv_scheme}) no console errors or warnings', not logs, '; '.join(logs[:3]))
            ctx.close()

        # Where the folder is while the reader is open, by the width of the window: with room beside the reader (1920 by 1080) the whole folder is seen in the gap; at a
        # mid width (1000 by 700, a laptop window with room for no gap) the view is the usual close-up and the whole folder is under the reader, no sliver of it beside it.
        for cv_w, cv_h, cv_where in ((1920, 1080, 'beside'), (1000, 700, 'under')):
            ctx, pg, logs = fresh(browser, cv_w, cv_h, init=NO_LOCK)
            for _ in range(3):
                pg.evaluate(cv_aim)
            pg.mouse.move(cv_w // 2, cv_h // 2)
            pg.evaluate('__pp.step(1/60)')
            pg.mouse.down()
            pg.mouse.up()
            pg.wait_for_timeout(1700)
            cv_mid = pg.evaluate("(() => { const b = document.querySelector('#cvbox').getBoundingClientRect(); return { screen: __pp.page().screen, box: __pp.cv().box, left: b.left, right: b.right }; })()")
            if cv_where == 'beside':
                cv_fit = cv_mid['box'][0] >= 0 and cv_mid['box'][2] <= cv_mid['left'] + 4 and cv_mid['box'][1] >= 0 and cv_mid['box'][3] <= cv_h
            else:
                cv_fit = cv_mid['left'] <= cv_mid['box'][0] and cv_mid['box'][2] <= cv_mid['right']
            check(f'T21 at {cv_w} by {cv_h} the reader opens and the whole folder is {"in the gap beside it" if cv_where == "beside" else "under it, no sliver of it beside the reader"}', cv_mid['screen'] == 'cv' and cv_fit, str(cv_mid))
            check(f'T21 no console errors or warnings at {cv_w} by {cv_h}', not logs, '; '.join(logs[:3]))
            ctx.close()

        # A phone: the reader fits the screen, nothing scrolls the page sideways, and every control is still 48 px.
        ctx, pg, logs = fresh(browser, 390, 844, init=NO_LOCK)
        for _ in range(3):
            pg.evaluate(cv_aim)
        pg.mouse.move(195, 422)
        pg.evaluate('__pp.step(1/60)')
        pg.mouse.down()
        pg.mouse.up()
        pg.wait_for_timeout(1700)
        cv_ph = pg.evaluate("""() => {
          const q = (s) => document.querySelector(s), r = (e) => { const b = e.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; };
          return { screen: __pp.page().screen, doc: [document.documentElement.scrollWidth, innerWidth], box: r(q('#cvbox')), bar: r(q('.cvbar')), pane: r(q('#cv-pane')),
            controls: ['#cv-minus', '#cv-plus', '#cv-download', '#cv-close'].map((s) => r(q(s))), pic: r(q('.cvpage img')) };
        }""")
        cv_in = all(b['x'] >= 0 and b['x'] + b['w'] <= 390 and b['w'] >= 47.5 and b['h'] >= 47.5 for b in cv_ph['controls'])
        check('T21 on a phone the reader is up, the page does not scroll sideways, and every control is inside the screen and 48 px', cv_ph['screen'] == 'cv' and cv_ph['doc'][0] <= cv_ph['doc'][1] and cv_in, str(cv_ph['controls'])[:200])
        check('T21 on a phone the toolbar takes two rows (not three) and the page gets most of the height', cv_ph['bar']['h'] < 140 and cv_ph['pane']['h'] > 500, f"bar {cv_ph['bar']['h']:.0f}, pane {cv_ph['pane']['h']:.0f}")
        check('T21 on a phone the page is as wide as the pane (fit width)', cv_ph['pane']['w'] - 40 <= cv_ph['pic']['w'] <= cv_ph['pane']['w'], f"{cv_ph['pic']['w']:.0f} of {cv_ph['pane']['w']:.0f}")
        check('T21 no console errors or warnings on the phone', not logs, '; '.join(logs[:3]))
        ctx.close()

    if wants('T22'):
        # A CV of more than one page. His is a single page, so the page counter ("Page k of n", following the scroll) and the stand-in's own marks have nothing to read in the real
        # build: a scratch copy of the sources is built with the two-page stand-in that tools/cv.py --placeholder makes, and read in the reader the way T21 reads the real one.
        # Failures are checks, never exceptions.
        if not os.path.isdir(os.path.join(ROOT, 'node_modules')) or shutil.which('uv') is None:
            print('note: T22 skipped (there is no node_modules, or no uv)')
        else:
            work = os.path.join(ROOT, 'tests', 'shots', 'cv-two-pages')  # tests/shots is not tracked
            built_ok, why = True, ''
            try:
                os.makedirs(work, exist_ok=True)
                shutil.copytree(os.path.join(ROOT, 'src'), os.path.join(work, 'src'), dirs_exist_ok=True)
                shutil.copy(os.path.join(ROOT, 'build.mjs'), work)
                if not os.path.islink(os.path.join(work, 'node_modules')):
                    os.symlink(os.path.join(ROOT, 'node_modules'), os.path.join(work, 'node_modules'))
                made = subprocess.run(['uv', 'run', '--quiet', '--with', 'pymupdf', '--with', 'pillow', 'python', '-I', os.path.join(ROOT, 'tools', 'cv.py'), '--placeholder', os.path.join(work, 'src')],
                                      cwd=ROOT, capture_output=True, text=True)
                done = subprocess.run(['node', 'build.mjs'], cwd=work, capture_output=True, text=True) if made.returncode == 0 else made
                built_ok = made.returncode == 0 and done.returncode == 0 and os.path.exists(os.path.join(work, 'dist', 'cv', 'page-2.webp'))
                why = (made.stderr + done.stderr)[-200:]
            except OSError as err:
                built_ok, why = False, str(err)
            check('T22 the page builds from a scratch copy of the sources with the two-page stand-in CV', built_ok, why)
            if built_ok:
                ctx, pg, logs = fresh(browser, 1440, 900, init=NO_LOCK, url='file://' + os.path.join(work, 'dist', 'index.html') + '?scene=day')
                cv2 = pg.evaluate('__pp.cv()')
                aim2 = f"(() => {{ const a = __pp.aimAt({cv2['at'][0]}, {cv2['at'][1]}, {cv2['at'][2]}); __pp.look(a[0], a[1]); __pp.step(1/60); }})()"
                for _ in range(3):
                    pg.evaluate(aim2)
                pg.mouse.move(720, 450)
                pg.evaluate('__pp.step(1/60)')
                pg.mouse.down()
                pg.mouse.up()
                pg.wait_for_timeout(1700)
                st = pg.evaluate("""() => ({ screen: __pp.page().screen, shown: __pp.page().shown, count: document.querySelectorAll('.cvpage').length, pg: document.querySelector('#cv-page').textContent,
                  sr: document.querySelector('.cvpage .sr').textContent, links: [...document.querySelectorAll('.cvpage .cvlink')].map((a) => a.href) })""")
                check('T22 the build carries the stand-in: marked as the placeholder, with two pages', cv2['placeholder'] is True and cv2['pages'] == 2, str(cv2['pages']))
                check('T22 the reader opens on it and the toolbar says Page 1 of 2', st['screen'] == 'cv' and st['shown'] and st['count'] == 2 and st['pg'] == 'Page 1 of 2', str(st))
                cv_pages_follow(pg, 2, 'T22')
                check('T22 the stand-in says it is one (nothing of a real CV is on the page)', 'placeholder' in st['sr'].lower(), st['sr'][:60])
                check('T22 and it has its one link, to the site, over the first page', st['links'] == ['https://vatsalunadkat.github.io/'], str(st['links']))
                check('T22 no console errors or warnings', not logs, '; '.join(logs[:3]))
                ctx.close()

    if wants('T23'):
        # The words for a visitor who does not know how to leave: "Press [Esc] to free your cursor", printed on the glove box lid under its handle, Esc drawn as
        # a key. On screen and readable in the view the drive opens with, lying on the lid and swinging with it; the passenger's visor at a desk is plain.
        for (w, h) in ((1440, 900), (1280, 720), (390, 844)):
            ctx, pg, logs = fresh(browser, w, h, init=NO_LOCK)
            tag = f'T23 at {w}x{h}'
            pg.evaluate('__pp.freeze(true)')
            lab = pg.evaluate(ESC)  # before she turns her head: the view the drive opens with
            check(f'{tag}: the page says the words are on the glove box', lab is not None and pg.evaluate('__pp.words()') == ESC_TEXT, f"{pg.evaluate('__pp.words()')}")
            if lab is None:
                ctx.close()
                continue
            c = lab['corners']
            first_png = pg.screenshot()
            first = esc_ink(first_png, c)
            Image.open(io.BytesIO(first_png)).save(os.path.join(SHOTS, f't23-esc-{w}.png'))
            check(f'{tag}: the view the drive opens with has the whole line on screen, facing her and left to right',
                  all(0 <= q[0] <= w and 0 <= q[1] <= h for q in c) and lab['facing'] and lab['open'] == 0 and c[0][0] < c[1][0] and c[0][1] < c[2][1], str(lab))
            check(f'{tag}: it is big enough to read ({min(240, w * 0.17):.0f} px wide and 18 px tall or more)', c[1][0] - c[0][0] >= min(240, w * 0.17) and c[2][1] - c[0][1] >= 18, str(c))
            words, lid = lab['words'], lab['lid']
            check(f'{tag}: the words are on the face of the lid, under its handle and clear of its edges',
                  all(words['min'][i] >= lid['min'][i] + 0.008 and words['max'][i] <= lid['max'][i] - 0.008 for i in (0, 1))
                  and words['max'][1] <= lab['handle'] - 0.002 and 0 <= words['min'][2] - lid['front'] <= 0.002, f'words {words}, lid {lid}, handle {lab["handle"]}')
            check(f'{tag}: read off the picture, the letters are there, in order with the key second, upright, and stand clear of the lid (contrast 4.5 or more)',
                  first['letters'] and first['order'] and first['upright'] and first['contrast'] >= 4.5, str(first))
            pg.evaluate("(() => { for (let i = 0; i < 3; i++) { const a = __pp.aimAt(0.38, 0.73, -0.215); __pp.look(a[0], a[1]); __pp.step(1/60); } })()")
            pg.mouse.move(w // 2, h // 2)
            pg.evaluate('__pp.step(1/60)')
            pointed = info(pg)['hovered']
            ink = esc_ink(pg.screenshot(), pg.evaluate(ESC)['corners'])
            check(f'{tag}: pointed at, the lid lights as before and the words stay readable (contrast 4.5 or more)', pointed == 'glovebox' and ink['letters'] and ink['contrast'] >= 4.5, f'{pointed}, {ink}')
            pg.mouse.down()
            pg.mouse.up()
            pg.evaluate('__pp.step(1)')
            down = pg.evaluate(ESC)
            check(f'{tag}: a real click still opens the glove box, and the words go down with the lid, turned from her', down['open'] == 1 and not down['facing'], str(down))
            pg.mouse.down()
            pg.mouse.up()
            pg.evaluate('__pp.step(1)')
            back = pg.evaluate(ESC)
            check(f'{tag}: a second click shuts it and the words face her again', back['open'] == 0 and back['facing'], str(back))
            pg.mouse.move(60, h - 60)
            bare = visor_bare(pg)
            check(f'{tag}: the passenger\'s visor is plain, with no words and nothing left of them', pg.evaluate('__pp.visorLabel()') is None and bare < 25, f'{bare} of 255')
            check(f'{tag}: no console errors or warnings', not logs, '; '.join(logs[:3]))
            ctx.close()
        for look in ('toon', 'paint'):
            ctx, pg, logs = fresh(browser, 1440, 900, url=URL + ('&' if '?' in URL else '?') + 'style=' + look, init=NO_LOCK)
            pg.evaluate('__pp.freeze(true)')
            lab = pg.evaluate(ESC)
            ink = esc_ink(pg.screenshot(), lab['corners']) if lab else {}
            check(f'T23 under ?style={look} the words are readable in the first view (contrast 4.5 or more)', ink.get('letters') and ink['contrast'] >= 4.5, str(ink))
            ctx.close()

    if wants('T24'):
        # The view moves to its place and back, it does not jump: measured frame by frame through real clicks, with and without reduced motion, and with slow frames.
        peaks = {}
        for reduced in ('no-preference', 'reduce'):
            for slow in (False, True):
                ctx, pg, logs = fresh(browser, 1440, 900, init=NO_LOCK, reduced=reduced)
                tag = f"T24 {'reduced motion' if reduced == 'reduce' else 'motion allowed'}{', slow first frames' if slow else ''}:"
                def moves(name, act, fov, said_as):
                    rec = record(pg, act, slow)
                    ok, said = smooth(rec, fov)
                    check(f'{tag} {said_as}', ok and (name != 'click' or pg.evaluate('__pp.page().shown')), said)
                    if not slow:
                        peaks[reduced, name] = peak(rec)
                    if name == 'click':
                        up = next((v['fov'] for v in rec if v['shown']), None)  # the lens (70 at the start, 48 at the end) when the page came up
                        check(f'{tag} and his page comes up only when the view is nearly there', not rec[0]['shown'] and up is not None and up < 52, f'lens {up} when it came up')

                aim_driver(pg)
                moves('click', lambda: press(pg), -22, 'a click on the driver zooms in smoothly to his face')
                moves('to the Timeline', lambda: pg.click('#tab-timeline'), 0, 'a click on the Timeline tab moves the view smoothly to its place')
                moves('back to About', lambda: pg.click('#tab-about'), 0, 'and the About tab moves it back just as smoothly')
                moves('Esc', lambda: pg.keyboard.press('Escape'), 22, 'Esc zooms back out smoothly')
                click_to(pg, HIS_FACE)
                moves('the X', lambda: pg.click('#ab-close'), 22, 'and so does the X')
                ctx.close()

        for name in ('click', 'to the Timeline', 'back to About', 'Esc', 'the X'):
            usual, calmer = peaks['no-preference', name], peaks['reduce', name]
            check(f'T24 with reduced motion no moment of "{name}" is faster than with motion allowed (it is the same path, more slowly)', calmer <= usual * 0.85, f'fastest {calmer:.0f} deg/s, with motion allowed {usual:.0f}')

        # From a view off to one side (the pointer free, only part of him in sight), and the books and the CV, which open with the same movement.
        ctx, pg, logs = fresh(browser, 1440, 900, init=NO_LOCK)
        seen = point_at_driver(pg, -15)
        ok, said = smooth(record(pg, lambda: press(pg)), -22) if seen else (False, 'no part of him under the pointer')
        check('T24 a click on the part of him in sight, looking well to the side of his face, zooms in smoothly too', ok, said)
        ok, said = smooth(record(pg, lambda: pg.keyboard.press('Escape')), 22)
        back = info(pg)['yaw']
        check('T24 and Esc takes the view smoothly back to that side', ok and abs(back + 15) < 0.5, f'{said}; yaw {back}')
        for name, spot, lens in (('the books', '0.38, 0.69, 0.3', -12), ('the CV folder', None, -6)):
            at = spot or ', '.join(str(v) for v in pg.evaluate('__pp.cv().at'))
            aim_at(pg, at)
            ok, said = smooth(record(pg, lambda: press(pg)), lens)
            check(f'T24 a click on {name} zooms in smoothly', ok, said)
            ok, said = smooth(record(pg, lambda: pg.keyboard.press('Escape')), -lens)
            check(f'T24 and Esc leaves {name} smoothly', ok, said)

        # Changing her mind in the middle of a movement: it goes on from where the view is.
        aim_driver(pg)
        start = pg.evaluate('__pp.view()')

        def back_early():
            pg.evaluate(ON_THE_WAY, [7, "dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true }))"])
            press(pg)
            pg.wait_for_function('window.__done', timeout=20000)

        rec = record(pg, back_early)
        turn, lens = largest(rec)
        low = min(v['fov'] for v in rec)
        check('T24 Esc in the middle of the zoom turns back from where the view is, with no snap', turn <= 3 and lens <= 3 and 48 < low < 66 and rec[-1]['fov'] == 70 and angle(rec[-1]['dir'], start['dir']) < 0.1,
              f'largest step {turn:.2f} deg, lens {lens:.2f}, lens went down to {low:.1f}, ends {rec[-1]["fov"]:.1f}')
        aim_driver(pg)
        start = pg.evaluate('__pp.view()')
        click_to(pg, HIS_FACE)

        def in_again():
            # On the way back: Esc brought the start card up (the pointer is free), so its button, and then a click on him where he is by then.
            pg.evaluate(ON_THE_WAY, [6, """(() => { document.getElementById('go').click(); const c = document.getElementById('c'), [x, y] = __pp.glasses();
              const at = { clientX: x, clientY: y + 60, button: 0, bubbles: true };
              c.dispatchEvent(new MouseEvent('mousemove', at));
              requestAnimationFrame(() => { window.__done.fov = __pp.view().fov; c.dispatchEvent(new MouseEvent('mousedown', at)); dispatchEvent(new MouseEvent('mouseup', at)); window.__done.clicked = true; }); })()"""])
            pg.keyboard.press('Escape')
            pg.wait_for_function('window.__done && window.__done.clicked', timeout=20000)
            pg.wait_for_function('__pp.page().shown && __pp.view().fov === 48', timeout=20000)

        rec = record(pg, in_again)
        turn, lens = largest(rec)
        at_click = pg.evaluate('window.__done.fov')
        check('T24 a click on him while the view is still on its way back goes in again from where it is, with no snap', turn <= 3 and lens <= 3 and pg.evaluate('__pp.page().shown') and rec[-1]['fov'] == 48 and 50 < at_click < 69,
              f'largest step {turn:.2f} deg, lens {lens:.2f}, lens at the second click {at_click:.1f}, shown {pg.evaluate("__pp.page().shown")}')
        rec = record(pg, lambda: pg.keyboard.press('Escape'))
        check('T24 and Esc after that still gives back the view she had before the first of the two clicks', angle(rec[-1]['dir'], start['dir']) < 0.1 and rec[-1]['fov'] == 70, f'{angle(rec[-1]["dir"], start["dir"]):.2f} deg off, lens {rec[-1]["fov"]}')
        click_to(pg, HIS_FACE)

        def two_tabs():
            pg.evaluate(ON_THE_WAY, [6, "document.getElementById('tab-about').click()"])
            pg.click('#tab-timeline')
            pg.wait_for_function('window.__done', timeout=20000)

        rec = record(pg, two_tabs)
        turn, lens = largest(rec)
        check('T24 a change of tab in the middle of the movement goes on from where the view is, with no snap', turn <= 3 and lens <= 0.01 and pg.evaluate('__pp.page().tab') == 'about', f'largest step {turn:.2f} deg, lens {lens:.2f}')
        check('T24 no console errors or warnings', not logs, '; '.join(logs[:3]))
        ctx.close()

        # Where a page's view comes to rest depends on the page, the tab and the window's shape, not on where she was looking.
        ctx, pg, logs = fresh(browser, 1440, 900, init=NO_LOCK)

        def close():
            record(pg, lambda: pg.keyboard.press('Escape'))

        def same(name, views):
            off = max(apart(views[0], v) for v in views[1:])
            check(f'T24 {name} comes to rest at the same place however she got there', off < 0.05, f'{off:.3f} deg apart at most, over {len(views)} ways')

        views = [click_to(pg, HIS_FACE)]
        record(pg, lambda: pg.click('#tab-timeline'))
        first_timeline = pg.evaluate('__pp.view()')
        record(pg, lambda: pg.click('#tab-about'))
        views.append(pg.evaluate('__pp.view()'))
        close()
        views.append(click_to(pg, '-0.38, 0.9, 0.45'))
        close()
        seen = point_at_driver(pg, -15)
        record(pg, lambda: press(pg))
        views.append(pg.evaluate('__pp.view()'))
        same('the About page', views)
        record(pg, lambda: pg.click('#tab-timeline'))
        tl = [first_timeline, pg.evaluate('__pp.view()')]
        record(pg, lambda: pg.click('#tab-about'))
        record(pg, lambda: pg.click('#tab-timeline'))
        tl.append(pg.evaluate('__pp.view()'))
        same('the Timeline', tl)
        close()
        for name, spots in (('the books', (PILE_SPOT, '0.44, 0.69, 0.34')), ('the CV folder', (folder_spot(pg), '0.62, 0.93, -0.33'))):
            got = []
            for spot in spots:
                got.append(click_to(pg, spot))
                close()
            same(name, got)

        # A window that really changes shape: at rest the view follows it at once, in the middle of a movement it carries on to the new place.
        small = {'width': 1280, 'height': 720}
        narrow = {'width': 390, 'height': 844}
        wide = {'width': 1440, 'height': 900}
        want = {}
        for size in (small, narrow):
            pg.set_viewport_size(size)
            frames(pg, 3)
            want[size['width']] = click_to(pg, HIS_FACE)
            close()
        pg.set_viewport_size(wide)
        frames(pg, 3)
        click_to(pg, HIS_FACE)
        pg.set_viewport_size(small)
        frames(pg, 3)
        off = apart(pg.evaluate('__pp.view()'), want[1280])
        check('T24 at rest a window that changes shape takes the view to where a first click in that shape would, at once', off < 0.05, f'{off:.3f} deg off')
        close()
        for size in (small, narrow):
            pg.set_viewport_size(wide)
            frames(pg, 3)
            aim_driver(pg)

            def reshape():
                press(pg)
                pg.wait_for_function('__pp.view().fov < 64', timeout=20000)
                pg.set_viewport_size(size)

            rec = record(pg, reshape)
            settle(pg)
            turn, lens = largest(rec)
            off = apart(pg.evaluate('__pp.view()'), want[size['width']])
            check(f'T24 a window turned {size["width"]}x{size["height"]} in the middle of the zoom: the view carries on to the new place with no snap', turn <= 5 and lens <= 3 and off < 0.05,
                  f'largest step {turn:.2f} deg, lens {lens:.2f}, {off:.3f} deg off at the end')
            close()
        check('T24 no console errors or warnings through the changes of shape', not logs, '; '.join(logs[:3]))
        ctx.close()

        # A machine too slow for its frame rate draws fewer pixels (main.js measure): the page it has open must not move for it.
        for name, spot in (('the About page', HIS_FACE), ('the Timeline', HIS_FACE), ('the books', PILE_SPOT), ('the CV folder', None)):
            ctx = browser.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=2)
            ctx.add_init_script(NO_LOCK)
            pg = ctx.new_page()
            pg.goto(URL)
            pg.wait_for_function("window.__pp && document.getElementById('go').textContent === 'Look around'", timeout=60000)
            pg.click('#go')
            frames(pg, 3)
            at = spot or folder_spot(pg)
            if name == 'the Timeline':
                click_to(pg, at)
            else:
                aim_at(pg, at)
            act = (lambda: pg.click('#tab-timeline')) if name == 'the Timeline' else (lambda: press(pg))
            record(pg, act)
            rest = pg.evaluate('__pp.view()')
            pg.evaluate(REC)
            frames(pg, 3)
            stepped = pg.evaluate('__pp.stepDown()')
            frames(pg, 6)
            shifted = max(apart(rest, v) for v in pg.evaluate('(cancelAnimationFrame(window.__raf), window.__rec)'))
            check(f'T24 the pixel ratio stepping down with {name} open leaves the view where it is', stepped and shifted < 0.01, f'moved {shifted:.3f} deg, stepped {stepped}')
            if name == 'the Timeline':
                record(pg, lambda: pg.click('#tab-about'))
            else:
                record(pg, lambda: pg.keyboard.press('Escape'))
                aim_at(pg, at)

            def down_on_the_way():
                pg.evaluate(ON_THE_WAY, [6, '__pp.stepDown()'])
                act()
                pg.wait_for_function('window.__done', timeout=20000)

            rec = record(pg, down_on_the_way)
            turn, lens = largest(rec)
            total = angle(rec[0]['dir'], rec[-1]['dir'])
            off = apart(rec[-1], rest)
            check(f'T24 and in the middle of the movement to {name} it carries on to the same place with no snap', pg.evaluate('__pp.info().pixelRatio') == 1 and off < 0.05 and turn <= 0.12 * total and lens <= 3,
                  f'largest step {turn:.2f} of {total:.1f} deg, lens {lens:.2f}, {off:.3f} deg off where it rested before')
            ctx.close()

        # And the same from a real slow machine: every frame held 40 ms until the page itself steps down.
        ctx = browser.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=2)
        ctx.add_init_script(NO_LOCK)
        pg = ctx.new_page()
        pg.goto(URL)
        pg.wait_for_function("window.__pp && document.getElementById('go').textContent === 'Look around'", timeout=60000)
        pg.click('#go')
        frames(pg, 3)
        rest = click_to(pg, HIS_FACE)
        was = info(pg)['pixelRatio']
        pg.evaluate(REC)
        pg.evaluate("(() => { const slow = () => { const t = performance.now(); while (performance.now() - t < 40); if (__pp.info().pixelRatio === %s) requestAnimationFrame(slow); }; requestAnimationFrame(slow); })()" % was)
        dropped = True
        try:
            pg.wait_for_function(f'__pp.info().pixelRatio < {was}', timeout=40000)
        except PlaywrightTimeout:
            dropped = False
        frames(pg, 6)
        shifted = max(apart(rest, v) for v in pg.evaluate('(cancelAnimationFrame(window.__raf), window.__rec)'))
        check('T24 a slow high-DPI machine stepping its pixel ratio down with his page open does not move the view', dropped and was > 1 and shifted < 0.01, f'ratio {was} to {info(pg)["pixelRatio"]}, moved {shifted:.3f} deg')
        ctx.close()

        # On a phone all of his glasses are on the screen, on both tabs.
        ctx, pg, logs = fresh(browser, 390, 844, init=NO_LOCK)
        click_to(pg, HIS_FACE)
        for tab in ('about', 'timeline'):
            if tab == 'timeline':
                record(pg, lambda: pg.click('#tab-timeline'))
            frames(pg, 45)  # his head has turned to her
            l, top, r, bottom = pg.evaluate('__pp.glassesBox()')
            sheet = pg.evaluate("document.getElementById('about').getBoundingClientRect().top")
            check(f'T24 at 390x844 both rims of his glasses are on the screen, above the sheet, on the {tab} tab', l >= 0 and r <= 390 and top >= 0 and bottom < sheet, f'x {l} to {r}, y {top} to {bottom}, sheet top {sheet:.0f}')
        ctx.close()

        # Eyes: the dark cat-eye lenses are hers alone, close enough to read as one pair; his clear glasses stay.
        ctx, pg, logs = open_page(browser)
        eyes = pg.evaluate('__pp.eyewear()')
        him, her = eyes['driver'], eyes['passenger']
        check('T24 the driver wears no dark lenses, and still wears his clear glasses', not him['dark'] and him['clear'], str(him))
        check('T24 she wears the dark lenses and no clear glasses', her['dark'] and not her['clear'], str(her))
        check('T24 her two lenses read as one pair: the gap over her nose is 10 to 20 mm, under 40 percent of a lens', 10 <= her.get('gap', 0) <= 20 and her['gap'] <= 0.4 * her['width'], f"gap {her.get('gap', 0):.1f} mm, lens {her.get('width', 0):.1f} mm")
        ctx.close()

    if wants('T25'):
        # The toon look's outline is faint on needles and floor plants, where a full line round each blade would blacken them, and full on
        # everything else: the car keeps its line in front of them. One still frame is taken twice, as it is and with the faint lines at
        # full strength: along the car's red parts the two must be the same, and among the plants they must not.
        ctx, pg, logs = open_page(browser, url=URL + ('&' if '?' in URL else '?') + 'style=toon')
        pg.evaluate("document.getElementById('card').hidden = true; document.getElementById('dot').style.visibility = 'hidden'; __pp.freeze(true); __pp.look(62, -4); __pp.step(3)")
        beside = lost = thinned = 0
        for spot in range(6):
            pg.evaluate('__pp.skip(1.3)')
            shots = []
            for strength in ('', '1'):  # with no value: the strength the page itself uses
                pg.evaluate(f'__pp.faint({strength}); __pp.step(0)')
                pg.wait_for_timeout(100)
                shots.append(Image.open(io.BytesIO(pg.screenshot())).convert('RGB').crop((0, 0, 1440, 560)))
            usual, full = (im.tobytes() for im in shots)
            w, h = shots[0].size
            red = {i // 3 for i in range(0, len(full), 3) if full[i] > 150 and full[i + 1] < 70 and full[i + 2] < 70}
            edge = {y * w + x for i in red for dx, dy in ((-2, 0), (-1, 0), (1, 0), (2, 0), (0, -1), (0, 1), (0, -2), (0, 2))
                    for x, y in ((i % w + dx, i // w + dy),) if 0 <= x < w and 0 <= y < h and max(full[(y * w + x) * 3:(y * w + x) * 3 + 3]) < 70}  # never round the picture's side to the next row
            changed = {i // 3 for i in range(0, len(full), 3) if max(abs(full[i + k] - usual[i + k]) for k in range(3)) > 24}
            beside, lost, thinned = beside + len(edge), lost + len(edge & changed), thinned + len(changed - edge)
            if spot == 0:
                shots[0].save(os.path.join(SHOTS, 't25-toon.png'))
        # The two pictures of a still frame are the same to the pixel: 0 at 70 spots of the road, and 7 or more in any six with the line of the surface behind.
        check('T25 toon look: the car keeps its outline in front of needles and plants (at most 2 pixels of it are thinned)', beside > 500 and lost <= 2, f'{lost} of {beside} pixels of its line')
        check('T25 toon look: the outline is thinned on the needles and plants themselves', thinned > 20000, f'{thinned} pixels')
        check('T25 no console errors or warnings', not logs, '; '.join(logs[:3]))
        ctx.close()

    if wants('T26'):
        phone_checks(browser)

    if wants('T27'):
        laptop_checks(browser)
        laptop_more(browser)

    if wants('T28'):
        load_checks(browser)
        scene_checks(browser)
    if wants('T29'):
        scene_changes(browser)
    if wants('T30'):
        scene_faults(browser)

    browser.close()


with sync_playwright() as p:
    run(p)
failed = [n for n, ok in results if not ok]
print(f"\n{len(results) - len(failed)} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
