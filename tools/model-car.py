"""Builds src/car-model.js from ref/car-model.obj, the car model the owner supplied.

Run: uv run --with numpy python tools/model-car.py

The model is scaled round the game's cabin, its fused wheels are cut away (the game has its
own, which spin), openings are cut for the windows, and every surface is sorted into a part
by where it is, so the comic livery it came with is replaced by plain paint and trim.
Car space: +x right (the passenger's side), +y up, -z forward; u = -z is the forward distance.
"""
import base64
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
X0, SX, SY, SW = 0.063, 4.09, 4.5, 3.9  # model offset and scale: length, height, width
CREASE = np.cos(np.radians(40))  # edges sharper than this stay sharp
SOFTEN = 6  # rounds of normal smoothing
UNIT = 1 / 8000  # metres per step of the stored positions
# The game's wheels, which replace the model's: (u, height of the hub, radius).
FRONT, REAR = (0.71, 0.34, 0.34), (-1.63, 0.40, 0.40)
HOLE = {FRONT: (0.71, 0.42, 0.30), REAR: (-1.63, 0.41, 0.385)}  # the model's own tyres
# A small dome on each corner of the nose (x, y, u): painted one colour it reads as a dent.
KNOBS, KNOB_RADIUS = ((-0.78, 0.47, 1.74), (0.69, 0.47, 1.74)), 0.095
NOSE_X = -0.04  # the model's nose sits this far off the middle


def load():
    v, f = [], []
    for line in (ROOT / 'ref/car-model.obj').read_text().splitlines():
        parts = line.split()
        if line.startswith('v '):
            v.append([float(a) for a in parts[1:4]])
        elif line.startswith('f '):
            f.append([int(a.split('/')[0]) - 1 for a in parts[1:4]])
    v = np.array(v)
    car = np.c_[v[:, 2] * SW, v[:, 1] * SY, -(v[:, 0] - X0) * SX]
    return smooth_knobs(car, np.array(f)), np.array(f)


def smooth_knobs(car, tri):
    """Pull every vertex near a knob to the mean of its neighbours until the knob is gone."""
    _, first, same = np.unique(car.round(5), axis=0, return_index=True, return_inverse=True)
    p = car[first]
    around = [set() for _ in p]
    for a, b, c in same[tri]:
        around[a] |= {b, c}
        around[b] |= {a, c}
        around[c] |= {a, b}
    for x, y, u in KNOBS:
        near = np.where(np.linalg.norm(p - (x, y, -u), axis=1) < KNOB_RADIUS)[0]
        for _ in range(60):
            p[near] = [p[list(around[i])].mean(0) for i in near]
    return p[same]


def corner_normals(pos, tri):
    """Smooth normals per face corner, keeping edges sharper than the crease."""
    face = np.cross(pos[tri[:, 1]] - pos[tri[:, 0]], pos[tri[:, 2]] - pos[tri[:, 0]])
    unit = face / np.maximum(np.linalg.norm(face, axis=1), 1e-12)[:, None]
    # Vertices at the same place count as one.
    _, same = np.unique(pos.round(5), axis=0, return_inverse=True)
    around = {}
    for i, t in enumerate(same[tri]):
        for k in t:
            around.setdefault(k, []).append(i)
    out = np.zeros((len(tri), 3, 3))
    for i, t in enumerate(same[tri]):
        for c, k in enumerate(t):
            g = np.array(around[k])
            n = face[g[unit[g] @ unit[i] > CREASE]].sum(0)
            out[i, c] = n / max(np.linalg.norm(n), 1e-12)
    # Spread the normals over a few rings, so glossy paint does not show the model's lumps.
    area = np.linalg.norm(face, axis=1)[:, None]
    for _ in range(SOFTEN):
        soft = out.sum(1)
        soft = soft / np.maximum(np.linalg.norm(soft, axis=1), 1e-12)[:, None] * area
        for i, t in enumerate(same[tri]):
            for c, k in enumerate(t):
                g = np.array(around[k])
                n = soft[g[unit[g] @ unit[i] > CREASE]].sum(0)
                out[i, c] = n / max(np.linalg.norm(n), 1e-12)
    return unit, out


# ---- Convex regions, as half-spaces a.p + d >= 0 --------------------------------

def plane(x=0.0, y=0.0, u=0.0, d=0.0):
    n = np.array([x, y, -u], float)
    length = np.linalg.norm(n)
    return n / length, d / length


def box(u=None, y=None, x=None):
    out = []
    for axis, span in (('u', u), ('y', y), ('x', x)):
        if span is None:
            continue
        lo, hi = span
        if lo is not None:
            out.append(plane(**{axis: 1}, d=-lo))
        if hi is not None:
            out.append(plane(**{axis: -1}, d=hi))
    return out


def polygon(pts, a='u', b='y'):
    """A convex polygon in two axes, its corners counter-clockwise (a right, b up)."""
    out = []
    for (a0, b0), (a1, b1) in zip(pts, pts[1:] + pts[:1]):
        na, nb = -(b1 - b0), a1 - a0
        out.append(plane(**{a: na, b: nb}, d=-(na * a0 + nb * b0)))
    return out


def disc(ca, cb, r, a='u', b='y', n=20):
    t = np.linspace(0, 2 * np.pi, n, endpoint=False)
    return polygon([(ca + r * np.cos(k), cb + r * np.sin(k)) for k in t], a, b)


def grow(planes, by):
    return [(n, d + by) for n, d in planes]


def sides(planes, lo):
    """The region on each side of the car, at least `lo` from the middle."""
    return [planes + box(x=(lo, None)), planes + box(x=(None, -lo))]


def regions():
    """(part, planes, face test) in order: the first region that holds a point takes it."""
    always = lambda n, c: True
    up = lambda n, c: n[1] > 0.5
    over = lambda n, c: n[1] > -0.1  # anything that is not an underside
    out = []

    def add(part, planes, test=always):
        out.append((part, planes, test))

    for wheel in (FRONT, REAR):
        for planes in sides(disc(*HOLE[wheel], n=24), 0.62):
            add(None, planes)

    # Windscreen: wrapped round the front, from the roof's edge down to a curved base.
    base = [(-0.86, 0.08), (-0.75, 0.24), (-0.55, 0.40), (-0.3, 0.49), (0, 0.52),
            (0.3, 0.49), (0.55, 0.40), (0.75, 0.24), (0.86, 0.08)]
    screen = box(y=(0.935, None), u=(-0.12, None), x=(-0.86, 0.86))
    screen.append(plane(u=1, y=0.615, d=-0.656))  # the line of the windscreen pillar
    for (x0, u0), (x1, u1) in zip(base, base[1:]):
        m = (u1 - u0) / (x1 - x0)
        screen.append(plane(x=m, u=-1, d=u0 - m * x0))
    forward = lambda n, c: n[1] - n[2] > -0.35
    door = polygon([(-0.74, 0.915), (-0.045, 0.93), (-0.205, 1.29), (-0.665, 1.272)])
    door_l, door_r = sides(door, 0.5)[1], sides(door, 0.5)[0]
    rear = box(u=(-1.46, -0.82), x=(-0.46, 0.46), y=(0.95, None))  # down to the first vent, so the mirror sees the road
    roof = box(u=(-0.72, -0.34), x=(-0.42, 0.42), y=(1.2, None))
    add('windscreen', screen, forward)
    add('glassL', door_l)
    add('glassR', door_r)
    add('rearWindow', rear, over)
    add('roofGlass', roof, over)

    # A bright line under the side windows, then the black rubber round every opening.
    for planes in sides(box(u=(-0.76, 0.02), y=(0.89, 0.912)), 0.6):
        add('chrome', planes)
    add('trim', grow(screen, 0.025), forward)
    for planes in sides(grow(door, 0.026), 0.5):
        add('trim', planes)
    add('trim', grow(rear, 0.025), over)
    add('trim', grow(roof, 0.025), over)

    # Vents: on the bonnet, over the engine, and in the panels behind the doors.
    for u in ((1.38, 1.45), (1.51, 1.58), (1.64, 1.71)):
        for x in ((-0.31, -0.03), (0.03, 0.31)):
            add('trim', box(u=u, x=x, y=(0.4, None)), up)
    for u in ((-1.96, -1.89), (-1.82, -1.75), (-1.68, -1.61), (-1.54, -1.47)):
        for x in ((-0.52, -0.04), (0.04, 0.52)):
            add('trim', box(u=u, x=x, y=(0.8, None)), up)
    for k in range(4):
        u = -1.24 + 0.11 * k
        slat = polygon([(u, 0.99), (u + 0.05, 0.99), (u + 0.12, 1.17), (u + 0.07, 1.17)])
        for planes in sides(slat, 0.56):
            add('trim', planes)

    # Nose: lamps and a black grille in a bright frame.
    nose = lambda n, c: n[2] < -0.3 and c[2] < -1.7
    across = lambda lo, hi: (NOSE_X + lo, NOSE_X + hi)
    for lo, hi in ((0.40, 0.62), (-0.62, -0.40)):
        add('lamp', box(x=across(lo, hi), y=(0.43, 0.52)), nose)
    add('trim', box(x=across(-0.34, 0.34), y=(0.43, 0.52)), nose)
    add('chrome', box(x=across(-0.68, 0.68), y=(0.405, 0.545)), nose)

    # Tail: two round lamps a side and a number plate on a black panel.
    tail = lambda n, c: n[2] > 0.5 and c[2] > 2.2
    for x in (-0.65, -0.47, 0.47, 0.65):
        add('tail', disc(x, 0.77, 0.07, 'x', 'y', n=14), tail)
    add('plate', box(x=(-0.19, 0.19), y=(0.84, 0.94)), tail)
    add('trim', box(x=(-0.8, 0.8), y=(0.58, 0.96)), tail)

    # Door shut lines.
    for planes in (box(u=(0.016, 0.028), y=(0.36, 0.89)), box(u=(-0.772, -0.76), y=(0.36, 0.89)),
                   box(u=(-0.772, 0.028), y=(0.36, 0.372))):
        for side in sides(planes, 0.7):
            add('seam', side)

    # Dark lips round the wheel arches, the sills, and everything underneath.
    for wheel in (FRONT, REAR):
        u, y, r = HOLE[wheel]
        for planes in sides(disc(u, y, r + 0.055, n=24), 0.7):
            add('trim', planes)
    add('trim', box(y=(None, 0.345)))
    add('trim', box(u=(None, -2.2), y=(None, 0.56)))
    add('trim', [], lambda n, c: n[1] < -0.6 and c[1] < 0.5)
    return out


# ---- Cutting the triangles along the regions' edges -----------------------------

def clip(poly, values):
    """Split a polygon (barycentric rows) by the sign of `values` at its corners."""
    inside, outside = [], []
    for i in range(len(poly)):
        p, q = poly[i], poly[(i + 1) % len(poly)]
        a, b = values[i], values[(i + 1) % len(poly)]
        (inside if a >= 0 else outside).append(p)
        if (a >= 0) != (b >= 0):
            m = p + (q - p) * (a / (a - b))
            inside.append(m)
            outside.append(m)
    return inside, outside


def split(poly, corners, planes):
    """The part of `poly` inside every plane, and the convex pieces outside."""
    pieces, cur = [], poly
    for n, d in planes:
        values = (np.array(cur) @ corners) @ n + d
        if (values >= 0).all():
            continue
        cur, out = clip(cur, values)
        if len(out) >= 3:
            pieces.append(out)
        if len(cur) < 3:
            return None, pieces
    return cur, pieces


def pack(positions, normals):
    """The corners of one part as text, made small for the page's download; src/pack.js reads it back, bit for bit.
    A corner met before is named by how many new corners ago it came (1 is the last one), in 7-bit groups, low first; 0 is a new corner. A new
    corner's position is its step from the new corner before it, folded so that small steps either way are small numbers. Each kind of byte
    stands together, which is what lets gzip find the pattern: the names, then the low and the high bytes of x, y and z, then the normals' x, y, z."""
    names, planes, seen, last = bytearray(), [bytearray() for _ in range(9)], {}, (0, 0, 0)
    for p, n in zip(positions.tolist(), normals.tolist()):
        key = (*p, *n)
        if key in seen:
            back = len(seen) - seen[key]
            while back > 127:
                names.append(back & 127 | 128)
                back >>= 7
            names.append(back)
            continue
        seen[key] = len(seen)
        names.append(0)
        for c in range(3):
            step = (p[c] - last[c] + 32768) % 65536 - 32768
            step = (step << 1 ^ step >> 31) & 65535
            planes[c * 2].append(step & 255)
            planes[c * 2 + 1].append(step >> 8)
            planes[6 + c].append(n[c] & 255)
        last = p
    return base64.b64encode(names + b''.join(planes)).decode()


def main():
    pos, tri = load()
    # Faces must wind outward: the enclosed volume of a closed mesh is then positive.
    if np.einsum('ij,ij->', pos[tri[:, 0]], np.cross(pos[tri[:, 1]], pos[tri[:, 2]])) < 0:
        tri = tri[:, ::-1]
    unit, normals = corner_normals(pos, tri)
    todo = regions()
    out = {}

    def emit(part, poly, i):
        if part is None:
            return
        bary = np.array(poly)
        p = bary @ pos[tri[i]]
        n = bary @ normals[i]
        n /= np.maximum(np.linalg.norm(n, axis=1), 1e-12)[:, None]
        if part == 'lamp':
            n[:] = (0, 0, -1)  # flat glass: the model's lumps under it would show
        for k in range(1, len(p) - 1):
            if np.linalg.norm(np.cross(p[k] - p[0], p[k + 1] - p[0])) > 2e-6:
                out.setdefault(part, []).append((p[[0, k, k + 1]], n[[0, k, k + 1]]))

    for i in range(len(tri)):
        corners = pos[tri[i]]
        centre = corners.mean(0)
        pieces = [list(np.eye(3))]
        for part, planes, test in todo:
            # Quick way out: the whole triangle is beyond one of the planes.
            if any(((corners @ n + d) < 0).all() for n, d in planes) or not test(unit[i], centre):
                continue
            left = []
            for poly in pieces:
                inside, outside = split(poly, corners, planes)
                left += outside
                if inside is not None:
                    emit(part, inside, i)
            pieces = left
            if not pieces:
                break
        for poly in pieces:
            emit('paint', poly, i)

    lines = ['// Generated by tools/model-car.py from ref/car-model.obj. Do not edit by hand.',
             f'export const UNIT = {UNIT};',
             '// [u of the hub, its height, the radius]',
             f'export const FRONT_WHEEL = {list(FRONT)};',
             f'export const REAR_WHEEL = {list(REAR)};',
             '// part: [corners, packed] (src/pack.js): positions (int16, in UNITs) and normals (int8, over 127), three corners per triangle',
             'export const PARTS = {']
    for part, faces in sorted(out.items()):
        p = np.round(np.array([f[0] for f in faces]) / UNIT).astype('<i2')
        n = np.round(np.array([f[1] for f in faces]) * 127).astype(np.int8)
        lines.append(f"  {part}: [{len(faces) * 3}, '{pack(p.reshape(-1, 3), n.reshape(-1, 3))}'],")
        print(f'{part:11} {len(faces):6} triangles')
    lines.append('};')
    (ROOT / 'src/car-model.js').write_text('\n'.join(lines) + '\n')
    total = sum(map(len, out.values()))
    print(f'src/car-model.js: {total} triangles, {(ROOT / "src/car-model.js").stat().st_size // 1024} KB')


if __name__ == '__main__':
    main()
