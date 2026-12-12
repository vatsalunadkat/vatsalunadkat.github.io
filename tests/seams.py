"""Seam check for the canvas tiles drawn in src/world.js. It needs no browser.

A shape that reaches past the edge of a tile is drawn again a tile over, so the tile repeats with no seam:
by wrapped(), tiled() or at(), or by a loop over [-h, 0, h]. Every copy must come out the same, so no
rand() or pick() may be called inside one: draw the random values once, before the copies.

Run:  python3 tests/seams.py [path/to/world.js]
Prints each offending line and exits 1, or prints the count of copies it read and exits 0.
"""
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

CALL = re.compile(r'(?<![\w.])(?:wrapped|tiled|at)\(')
LOOP = re.compile(r'for \(const \w+ of (?:\[-h, 0, h\]|across \? \[-w, 0, w\] : \[0\])\)')
RANDOM = re.compile(r'\b(?:rand|pick)\(')


def span(src, i):
    """The text from the opening bracket at src[i] to its closing one."""
    depth = 0
    for j in range(i, len(src)):
        if src[j] in '([{':
            depth += 1
        elif src[j] in ')]}':
            depth -= 1
            if depth == 0:
                return src[i:j + 1]
    return src[i:]


def copies(src):
    """Every call or loop that draws the copies of a shape: (line, text)."""
    found = []
    for m in CALL.finditer(src):
        if src[max(0, m.start() - 9):m.start()] == 'function ':
            continue  # the definition of wrapped itself
        found.append((src.count('\n', 0, m.start()) + 1, span(src, m.end() - 1)))
    for m in LOOP.finditer(src):
        i = src.index(')', m.start()) + 1
        while src[i] == ' ':
            i += 1
        end = src.find('\n', i)
        body = span(src, i) if src[i] == '{' else src[i:len(src) if end < 0 else end]
        found.append((src.count('\n', 0, m.start()) + 1, body))
    return found


def offenders(src):
    return [(line, text) for line, text in copies(src) if RANDOM.search(text)]


def self_test():
    """The check must see a bad copy and pass a good one: zero hits alone would prove nothing."""
    bad = {
        'call': "at(x, y, 4, (px, py) => { ctx.strokeStyle = pick(greens); });",
        'tiled': "tiled(y, 4, (dy) => { ctx.globalAlpha = 0.3 + rand() * 0.4; });",
        'loop': "for (const dy of [-h, 0, h]) ctx.fillRect(x, y + dy, 2, 3 * rand());",
        'block': "for (const o of [-h, 0, h]) {\n  ctx.fillStyle = `rgba(1,2,3,${rand()})`;\n}",
    }
    good = "const a = rand();\nat(x, y, 4, (px, py) => { ctx.globalAlpha = a; });\nfunction wrapped(w, h) { return rand(); }"
    for name, text in bad.items():
        assert offenders(text), f'the check missed a bad {name}'
    assert not offenders(good), 'the check flagged a good copy'


def main():
    path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'src', 'world.js')
    self_test()
    src = open(path).read()
    bad = offenders(src)
    for line, text in bad:
        print(f'FAIL {os.path.basename(path)}:{line} random value drawn inside a tile copy: {" ".join(text.split())[:90]}')
    n = len(copies(src))
    print(f'{n} tile copies read, {len(bad)} with a random value inside')
    if not n:
        print('FAIL no tile copies found: the check is reading the wrong file')
    sys.exit(1 if bad or not n else 0)


main()
