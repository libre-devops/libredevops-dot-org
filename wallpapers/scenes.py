"""The other designs. Each one is a function that returns an `Art`, with colours written as `@name@`."""

import math
import random
from xml.sax.saxutils import escape

import numpy as np
from scipy.spatial import Delaunay
from shapely import union_all
from shapely.geometry import LineString, MultiLineString, Point, Polygon

from art import (
    BLEED,
    EYE,
    FACE,
    HEAD,
    HERE,
    HORN,
    JAW,
    LINES,
    PH,
    PW,
    Art,
    H,
    W,
    blur,
    distance,
    horn,
    mane,
    path,
    place,
    silhouette,
    smooth,
    unicorn,
)  # fmt: skip


def canvas(phone):
    return (PW, PH) if phone else (W, H)


def everywhere(phone):
    w, h = canvas(phone)
    return f'x="{-BLEED}" y="{-BLEED}" width="{w + 2 * BLEED}" height="{h + 2 * BLEED}"'


def gradient(name, stops, x1, y1, x2, y2):
    inner = ''.join(f'<stop offset="{o}" stop-color="{c}"/>' for o, c in stops)
    return f'<linearGradient id="{name}" gradientUnits="userSpaceOnUse" x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}">{inner}</linearGradient>'


def shade(light):
    """White or black at some strength, to put a facet in the light or in the shade."""
    return f'fill="{"#ffffff" if light > 0 else "#0a0418"}" fill-opacity="{abs(light):.2f}"'


def outline(logo):
    return MultiLineString([LineString(place(line, *logo)) for line in (HORN + HORN[:1], *LINES)])


def echo(phone=False, badge=False):
    """Bands of colour, one outside the other, to the edge of the screen. Each lies on the next like cut paper."""
    logo = (1.62, 40, 940) if phone else (1.38, 560, 250)
    head = Polygon(place(silhouette((610, 573)), *logo)).buffer(26, join_style='round')
    rings, offset, width = [], 0, 27 if badge else 38
    while offset < (195 if badge else 2600 if phone else 2100):
        rings.append(offset)
        offset += width
        width *= 1.035
    body = ''
    first = [1, 3, 5, 6, 8, 10, 12] if badge else [k % 13 for k in range(1, len(rings))]
    for i in reversed(range(len(rings))):
        ring = path(list(head.buffer(rings[i], join_style='round', quad_segs=24).simplify(0.2).exterior.coords), True)
        if i < len(rings) - 1:  # the shadow it throws on the band below, in three soft steps
            body += ''.join(f'<path d="{ring}" fill="none" stroke="#1a0530" stroke-width="{wide}" opacity=".07"/>' for wide in (26, 16, 8))
        body += f'<path d="{ring}" fill="@{f"c{first[(i - 1) % len(first)]}" if i else "edge"}@"/>'
    return Art(body + unicorn(*logo), horn(*logo), phone, {'shape': head.buffer(rings[-1], join_style='round')} if badge else {})


def shards(phone=False, badge=False):
    """The head as a cut gem."""
    rng = random.Random(12)
    cx, cy, scale = (800, 800, 1.9) if badge else (720, 1560, 2.02) if phone else (1128, 745, 2.0)
    logo = (scale, cx - 418 * scale, cy - 318 * scale)
    head = Polygon(place([*HEAD[2:], (628, 540), (520, 590), *JAW], *logo))
    tooth = place(HORN, *logo)

    def facets(area, lines, apart):
        """Cuts an area into triangles that follow its edge and the lines drawn inside it."""
        fixed = []
        for line in (list(area.exterior.coords), *lines):
            for a, b in zip(line, line[1:], strict=False):
                steps = max(1, round(distance(a, b) / apart))
                fixed += [(a[0] + (b[0] - a[0]) * k / steps, a[1] + (b[1] - a[1]) * k / steps) for k in range(steps + 1)]
        points = []
        for p in fixed:
            if all(distance(p, q) > 1 for q in points):
                points.append(p)
        x0, y0, x1, y1 = area.bounds
        for _ in range(5000):
            p = (rng.uniform(x0, x1), rng.uniform(y0, y1))
            if area.contains(Point(p)) and all(distance(p, q) > apart * 0.82 for q in points):
                points.append(p)
        points = np.array(points)
        # how far each corner stands out: nothing at the edge, more towards the middle
        tall = [min(area.exterior.distance(Point(p)), 120) * 0.75 + rng.uniform(-14, 14) for p in points]
        wide = area.buffer(0.5)
        return [(points[t], [tall[k] for k in t]) for t in Delaunay(points).simplices if wide.contains(Point(points[t].mean(0)))]

    sun = np.array([-0.45, -0.62, 0.64])  # the light comes from the top left

    def lit(corners, tall):
        """How much light a facet catches, from which way it faces."""
        a, b, c = (np.array([*p, z]) for p, z in zip(corners, tall, strict=True))
        face = np.cross(b - a, c - a)
        face = face / (np.linalg.norm(face) or 1)
        return float(np.dot(face if face[2] > 0 else -face, sun))

    def piece(corners, light):
        d = path([tuple(p) for p in corners], True)
        light = max(-0.42, min(0.46, light))
        return f'<path d="{d}"/><path d="{d}" stroke="none" {shade(light)}/>'

    gem = ''
    for corners, tall in facets(head, [place(FACE, *logo), place(EYE, *logo)], 58 * scale):
        gem += piece(corners, (lit(corners, tall) - 0.62) * 1.15 + rng.uniform(-0.09, 0.09))
    # the horn: a ridge down the middle, and three cuts across it
    tip, right, left = (np.array(p) for p in tooth)
    ridge, spike = (right + left) / 2, ''
    cuts = [0, 0.30, 0.55, 0.78, 1]
    for a, b in zip(cuts, cuts[1:], strict=False):
        for side, light in ((left, 0.24), (right, -0.16)):
            corners = [tip + (ridge - tip) * a, tip + (side - tip) * a, tip + (side - tip) * b, tip + (ridge - tip) * b]
            spike += piece(corners, light + rng.uniform(-0.07, 0.07))
    group = 'stroke-width="1.4" stroke-linejoin="round"'
    glow = unicorn(*logo, horn='none', weight=8.6)
    body = f'<g fill="url(#m)" stroke="url(#m)" {group}>{gem}</g><g fill="url(#h)" stroke="url(#h)" {group}>{spike}</g>'
    body += f'<g filter="url(#b)" opacity=".45">{glow}</g>{unicorn(*logo, horn="none", weight=8.6)}'
    first, last = place([(140, 170), (760, 700)], *logo)
    defs = mane(*first, *last) + horn(*logo) + blur('b', 14, phone) + blur('far', 120, phone)
    if badge:
        shape = Polygon(union_all([head, Polygon(tooth)]).buffer(30, join_style='round').buffer(20).buffer(-20).exterior)
        back = f'<path d="{path(list(shape.exterior.coords), True)}" fill="@edge@"/>'
        return Art(back + body, defs, extra={'shape': shape})
    behind = f'<circle cx="{cx}" cy="{cy}" r="{430 * scale / 1.95:.0f}" fill="@sky2@" opacity=".50" filter="url(#far)"/>'
    return Art(behind + body, defs, phone)


def pine(x, y, height, rng):
    """A pine: a stack of branches that get wider towards the ground."""
    points, tiers = [(x, y - height)], 6
    right, left = [], []
    for i in range(1, tiers + 1):
        level = y - height * (1 - i / tiers) * 0.94
        spread = height * 0.21 * i / tiers * rng.uniform(0.86, 1.14)
        right += [(x + spread, level), (x + spread * 0.42, level - height * 0.022)]
        left += [(x - spread * rng.uniform(0.9, 1.1), level), (x - spread * 0.42, level - height * 0.022)]
    return path([*points, *right, *reversed(left)], True)


def sunset(phone=False, badge=False):
    """The unicorn coming up behind the hills with the sun, over a lake with pines round it."""
    rng, extra = random.Random(9), random.Random(41)
    cw, ch = (1600, 1600) if badge else canvas(phone)
    cx, cy, r, shore, near = (800, 660, 430, 1000, 1170) if badge else (720, 1330, 560, 1900, 2330) if phone else (1128, 590, 480, 960, 1190)
    scale = 1.05 if badge else 1.3 if phone else 1.1
    logo = (scale, cx - 408 * scale, cy - 318 * scale)
    big = 1.25 if phone else 1
    edges = range(-BLEED, cw + BLEED + 1, 12)

    def ridge(base, height, wave, seed, dip=0.0, slide=0):
        """A line of hills, lower in the middle by `dip` and moved along by `slide`."""
        roll = random.Random(seed)
        waves = [(roll.uniform(0.6, 1.5) * wave / 2**k, roll.uniform(0, 6.3), 0.5**k) for k in range(5)]
        out = []
        for x in edges:
            up = sum(a * abs(math.sin((x - slide) / w + p)) if k > 1 else a * math.sin((x - slide) / w + p) for k, (w, p, a) in enumerate(waves))
            side = min(1, abs(x - cx) / (cw * 0.56))
            out.append((x, base - height * (0.55 + 0.32 * up) * (1 - dip * (1 - side**1.5))))
        return out

    def ground(points, *fills):
        shape = path([*points, (cw + BLEED, ch + BLEED), (-BLEED, ch + BLEED)], True)
        return ''.join(f'<path d="{shape}" fill="{fill}"/>' for fill in fills)

    def lit(points, colour, width, opacity):
        """The light that catches the top edge of a hill."""
        return f'<path d="{path(points)}" fill="none" stroke="{colour}" stroke-width="{width}" stroke-linejoin="round" opacity="{opacity}"/>'

    def grass(points, low, high, every=1):
        """Blades along the top of a hill, drawn as one shape."""
        blades = ''
        for (x0, y0), (x1, y1) in zip(points[::every], points[1::every], strict=False):
            for _ in range(3):
                t = extra.random()
                x, y, tall, lean = x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, extra.uniform(low, high), extra.uniform(-0.35, 0.35)
                blades += f'M{x - 2.2:.1f},{y + 5:.1f} L{x + lean * tall:.1f},{y - tall:.1f} L{x + 2.2:.1f},{y + 5:.1f} Z'
        return blades

    def mist(name, colour, top, bottom, strength):
        return (
            f'<linearGradient id="{name}" gradientUnits="userSpaceOnUse" x1="0" y1="{top}" x2="0" y2="{bottom}">'
            f'<stop offset="0" stop-color="{colour}" stop-opacity="0"/><stop offset="1" stop-color="{colour}" stop-opacity="{strength}"/></linearGradient>'
        )

    defs = (
        gradient('sky', [(0, '@sky0@'), (0.42, '@sky1@'), (0.8, '@sky2@'), (1, '@sky3@')], 0, 0, 0, shore)
        + gradient('sun', [(0, '@sun0@'), (0.5, '@sun1@'), (1, '@sun2@')], 0, cy - r, 0, shore - 20)
        + gradient('lake', [(0, '@sky3@'), (0.3, '@sky2@'), (1, '@sky1@')], 0, shore, 0, near + 120)
        + mist('m0', '@sky3@', shore - 250 * big, shore, 0.55)
        + mist('m1', '@sky3@', shore - 130 * big, shore, 0.42)
        + blur('b', 46, phone)
        + blur('b2', 9, phone)
        + horn(*logo)
    )
    # sky: stars, a few of them bright
    body = f'<rect x="{-BLEED}" y="{-BLEED}" width="{cw + 2 * BLEED}" height="{ch + 2 * BLEED}" fill="url(#sky)"/>'
    for _ in range(330):
        x, y = rng.uniform(-BLEED, cw + BLEED), rng.uniform(0, shore * 0.66) * rng.random() ** 0.4
        if distance((x, y), (cx, cy)) > r + 60:
            fade = max(0.12, 1 - y / (shore * 0.8))
            tint = rng.choice(['#ffffff', '#ffffff', '#ffffff', '@sky3@', '@sun0@'])
            body += f'<circle cx="{x:.0f}" cy="{y:.0f}" r="{rng.choice([1.1, 1.4, 1.8, 2.4, 3.2])}" fill="{tint}" opacity="{rng.uniform(0.35, 1) * fade:.2f}"/>'
    sparkles = 0
    while sparkles < 5 and not badge:
        x, y = extra.uniform(20, cw - 20), extra.uniform(70, shore * 0.42)
        if distance((x, y), (cx, cy)) > r + 130:
            a, b = extra.uniform(9, 19), 1.7
            points = [(x, y - a), (x + b, y - b), (x + a, y), (x + b, y + b), (x, y + a), (x - b, y + b), (x - a, y), (x - b, y - b)]
            body += f'<circle cx="{x:.0f}" cy="{y:.0f}" r="{a * 0.8:.0f}" fill="@sun1@" opacity=".35" filter="url(#b2)"/><path d="{path(points, True)}" fill="#ffffff"/>'
            sparkles += 1

    # the sun, and a little thin cloud either side of it
    body += f'<circle cx="{cx}" cy="{cy}" r="{r + 40}" fill="@sun1@" opacity=".5" filter="url(#b)"/><circle cx="{cx}" cy="{cy}" r="{r}" fill="url(#sun)"/>'

    def cloud(x, y, width, colour, opacity):
        """A bank of cloud: flat bars with round ends, longest at the bottom."""
        bars, thick, rows = '', 13 * big, extra.choice([2, 3, 3])
        for row in range(rows):
            wide = width * (1 - 0.30 * row) * extra.uniform(0.88, 1)
            at = x + extra.uniform(-0.12, 0.12) * width
            bars += f'<rect x="{at - wide / 2:.0f}" y="{y - row * thick * 0.86:.0f}" width="{wide:.0f}" height="{thick:.0f}" rx="{thick / 2:.0f}"/>'
        return f'<g fill="{colour}" opacity="{opacity}">{bars}</g>'

    for dx, dy, width in ((-1.62, 0.10, 0.52), (-2.05, 0.44, 0.62), (1.72, 0.30, 0.60), (2.15, -0.02, 0.46)):
        body += cloud(cx + dx * r, cy + dy * r, width * r, '@sky3@', 0.34)

    # the unicorn. The hills hide its neck
    head = path(place(silhouette((830, 660), (450, 660)), *logo), True)
    body += f'<path d="{head}" fill="@hill4@"/>'
    planes = [
        ([(282, 310), (298, 292), (352, 239), (400, 226), (457, 274), (400, 330)], 0.20),
        ([(133, 459), (282, 310), (400, 330), (347, 476), (219, 542)], 0.10),
        ([(400, 330), (457, 274), (503, 350), (459, 446), (347, 476)], 0.30),
        ([(426, 200), (702, 445), (830, 660), (640, 660), (503, 350), (457, 274)], 0.16),
    ]
    for plane, strength in planes:  # flat planes of a slightly lighter tone, so the head is not one black shape
        body += f'<path d="{path(place(plane, *logo), True)}" fill="@hill1@" opacity="{strength}"/>'
    outline_ = unicorn(*logo)
    body += f'<g filter="url(#b2)" opacity=".55">{outline_}</g>{outline_}'

    # birds, off to the side of the head
    flock = [(0.62, -0.50, 1), (0.73, -0.41, 0.78), (0.53, -0.41, 0.66)]
    wings = ''
    for dx, dy, size in flock:
        x, y, w = cx + dx * r, cy + dy * r, 21 * size * big
        wings += f'M{x - w:.1f},{y - w * 0.42:.1f} Q{x - w * 0.4:.1f},{y - w * 0.52:.1f} {x:.1f},{y:.1f} Q{x + w * 0.4:.1f},{y - w * 0.52:.1f} {x + w:.1f},{y - w * 0.42:.1f}'
    body += f'<path d="{wings}" fill="none" stroke="@hill3@" stroke-width="{4.2 * big:.1f}" stroke-linecap="round" stroke-linejoin="round"/>'

    # hills, with mist lying in them
    far = ridge(shore, 330 if not phone else 420, 330, 3, 0.62)
    middle = ridge(shore, 210 if not phone else 280, 210, 12, 0.30, 0 if phone else 250 if badge else 520)
    body += ground(far, '@hill0@', 'url(#m0)') + lit(far, '@sky3@', 3, 0.55)
    body += ground(middle, '@hill1@', 'url(#m1)') + lit(middle, '@sky3@', 2.4, 0.35)

    # the lake
    body += f'<rect x="{-BLEED}" y="{shore}" width="{cw + 2 * BLEED}" height="{ch - shore + BLEED}" fill="url(#lake)"/>'
    body += f'<rect x="{-BLEED}" y="{shore - 2}" width="{cw + 2 * BLEED}" height="5" fill="@sun0@" opacity=".55"/>'
    for _ in range(70):  # ripples right across it
        t = extra.random()
        x, y, wide = extra.uniform(-BLEED, cw + BLEED), shore + 12 + t * (near - shore + 60), extra.uniform(24, 90) * (0.6 + t)
        body += f'<rect x="{x:.0f}" y="{y:.0f}" width="{wide:.0f}" height="{2.4 + 2.4 * t:.1f}" rx="2" fill="@sky3@" opacity="{0.42 - 0.2 * t:.2f}"/>'
    y, k = shore + 10, 0
    while y < near + 90:  # the sun on the water, in broken strips
        t = (y - shore) / (near - shore)
        half = r * (0.80 - 0.42 * t) * rng.uniform(0.6, 1)
        for side in (0,) if k % 2 == 0 else (-1, 1):
            wide = half * (1 if side == 0 else rng.uniform(0.25, 0.5))
            x = cx + rng.uniform(-40, 40) * (1 + t) + side * half * 0.55
            body += (
                f'<rect x="{x - wide:.0f}" y="{y:.0f}" width="{2 * wide:.0f}" height="{5 + 7 * t:.1f}" rx="4" fill="@sun{0 if t < 0.35 else 1}@" opacity="{0.92 - 0.42 * t:.2f}"/>'
            )
        y += 13 + 13 * t
        k += 1

    # the far bank, with small trees
    bank = ridge(shore + (90 if not phone else 130), 120, 260, 31, 1.1)
    trees = ''.join(pine(x, y + 8, rng.uniform(50, 105), rng) for x, y in bank[::3] if abs(x - cx) > cw * 0.30 + rng.uniform(-40, 60))
    shores = []
    for side in (-1, 1):
        part = [(x, y) for x, y in bank if (x - cx) * side > cw * 0.27]
        inner = min(part, key=lambda p: abs(p[0] - cx))
        outer = (cx + side * (cw + 2 * BLEED), shore + 150)
        toe = (inner[0] - side * 150, shore + 150)
        shores.append(path([*part, outer, toe] if side > 0 else [*part, toe, outer], True))
    body += f'<path d="{" ".join(shores)} {trees}" fill="@hill2@"/>'

    # the near hill and the ground in front of it
    front = ridge(near + 40, 130, 420, 40, -0.25)
    tall = ''.join(pine(x, y + 14, rng.uniform(150, 300) * big, rng) for x, y in front[::5] if abs(x - cx) > cw * (0.40 if phone else 0.29) + rng.uniform(-30, 80))
    body += f'<path d="{tall}" fill="@hill3@"/>{ground(front, "@hill3@")}<path d="{grass(front, 7, 20)}" fill="@hill3@"/>'
    last = ridge(ch - (260 if phone or badge else 70), 130, 300, 52, 0.7)
    dark = ''.join(pine(x, y + 20, rng.uniform(260, 470) * (1.2 if phone else 1), rng) for x, y in last[::7] if abs(x - cx) > cw * (0.36 if phone else 0.40) + rng.uniform(-20, 90))
    body += f'<path d="{dark}" fill="@hill4@"/>{ground(last, "@hill4@")}<path d="{grass(last, 12, 38)}" fill="@hill4@"/>'
    if not badge:
        return Art(body, defs, phone)
    # the sticker: a round patch
    disc = Point(800, 800).buffer(600, quad_segs=64)
    defs += '<clipPath id="disc"><circle cx="800" cy="800" r="600"/></clipPath>'
    body = f'<g clip-path="url(#disc)">{body}</g><circle cx="800" cy="800" r="592" fill="none" stroke="@hill4@" stroke-width="16"/>'
    return Art(body, defs, extra={'shape': disc})


def pipes(phone=False, badge=False):
    """The old terminal screensaver with the lights off, and a few of the pipes still lit."""
    step = 47
    logo = (1.42, 206, 350) if badge else (1.75, -10, 960) if phone else (1.62, 450, 200)
    cw, ch = (1600, 1600) if badge else canvas(phone)
    head = Polygon(place(silhouette((628, 540), (520, 590)), *logo)).buffer(58)
    tile = Polygon([(200, 200), (1400, 200), (1400, 1400), (200, 1400)]).buffer(-150).buffer(150)

    def at(i, j):
        return (i * step - step / 2, j * step - step / 2)

    free = {(i, j) for i in range(-5, cw // step + 7) for j in range(-1, ch // step + 3)}
    free = {c for c in free if not head.contains(Point(at(*c)))}
    if badge:
        free = {c for c in free if tile.buffer(60).contains(Point(at(*c)))}
    rng, runs = random.Random(21), []
    ways = [(1, 0), (-1, 0), (0, 1), (0, -1)]
    while free:
        start = rng.choice(sorted(free))
        free.discard(start)
        cells, first = [start], rng.choice(ways)
        for end in (0, 1):  # grow the pipe from both ends
            here, way, run = start, first if end == 0 else (-first[0], -first[1]), 0
            while len(cells) < 90:
                options = [v for v in ways if (here[0] + v[0], here[1] + v[1]) in free]
                if not options:
                    break
                if way in options and (run < 2 or rng.random() < 0.84):
                    run += 1
                else:
                    way, run = rng.choice(options), 0
                here = (here[0] + way[0], here[1] + way[1])
                free.discard(here)
                cells.insert(len(cells) if end == 0 else 0, here)
        if len(cells) >= 4:
            runs.append(cells)

    def draw(cells):
        points, bend = [at(*c) for c in cells], 17
        line = f'M{points[0][0]:g},{points[0][1]:g}'
        for a, b, c in zip(points, points[1:], points[2:], strict=False):
            u, v = [((q[0] - p[0]) / step, (q[1] - p[1]) / step) for p, q in ((a, b), (b, c))]
            if u != v:
                line += f' L{b[0] - u[0] * bend:g},{b[1] - u[1] * bend:g} Q{b[0]:g},{b[1]:g} {b[0] + v[0] * bend:g},{b[1] + v[1] * bend:g}'
        return line + f' L{points[-1][0]:g},{points[-1][1]:g}', (points[0], points[-1])

    # the lit ones are long, and spread out: the longest first, then any that keep their distance
    lit = []
    for cells in sorted(runs, key=len, reverse=True):
        middle = at(*cells[len(cells) // 2])
        if len(lit) < (6 if badge else 9) and len(cells) > 16 and all(distance(middle, at(*other[len(other) // 2])) > (240 if badge else 430) for other in lit):
            lit.append(cells)
    dark, joints = '', ''
    for cells in runs:
        if cells not in lit:
            line, ends = draw(cells)
            dark += line
            joints += ''.join(f'<circle cx="{x:g}" cy="{y:g}" r="15"/>' for x, y in ends)
    body = '<g fill="none" stroke-linecap="round" stroke-linejoin="round">'
    body += f'<path d="{dark}" stroke="@edge@" stroke-width="25" opacity=".55"/><path d="{dark}" stroke="@centre@" stroke-width="20"/><path d="{dark}" stroke="@dim@" stroke-width="20" opacity=".55"/>'
    body += f'<path d="{dark}" stroke="#ffffff" stroke-width="3.5" opacity=".10" transform="translate(-4.5,-4.5)"/></g><g fill="@dim@">{joints}</g>'
    glow, bright = '', ''
    for k, cells in enumerate(sorted(lit, key=lambda c: at(*c[len(c) // 2])[0])):
        colour = f'@c{round(k * 12 / max(1, len(lit) - 1))}@'
        line, ends = draw(cells)
        glow += f'<path d="{line}" stroke="{colour}"/>'
        bright += f'<path d="{line}" stroke="{colour}" stroke-width="20"/><path d="{line}" stroke="#ffffff" stroke-width="4.5" opacity=".55" transform="translate(-4,-4)"/>'
        for x, y in ends:
            bright += f'<circle cx="{x:g}" cy="{y:g}" r="15" fill="{colour}" stroke="none"/><circle cx="{x:g}" cy="{y:g}" r="6" fill="@edge@" stroke="none"/>'
    line_group = 'fill="none" stroke-linecap="round" stroke-linejoin="round"'
    body += f'<g {line_group} stroke-width="26" filter="url(#b)" opacity=".75">{glow}</g><g {line_group}>{bright}</g>'
    mark = unicorn(*logo)
    body += f'<g filter="url(#b)" opacity=".40">{mark}</g>{mark}'
    defs = horn(*logo) + blur('b', 18, phone)
    if not badge:
        return Art(body, defs, phone)
    edge = path(list(tile.exterior.coords), True)
    defs += f'<clipPath id="tile"><path d="{edge}"/></clipPath>'
    body = f'<g clip-path="url(#tile)"><rect width="1600" height="1600" fill="@edge@"/>{body}</g><path d="{edge}" fill="none" stroke="@edge@" stroke-width="22"/>'
    return Art(body, defs, extra={'shape': tile})


def flow(phone=False):
    """Loose lines, tone on tone."""
    rng = random.Random(8)
    logo = (1.75, 20, 1220) if phone else (1.62, 70, 250)
    cw, ch = canvas(phone)
    (ax, ay), (bx, by) = place([(426, 200), (702, 445)], *logo)
    strands, dots, count = '', '', 17

    def ease(t):
        return t * t * (3 - 2 * t)

    for i in range(count):
        u = i / (count - 1)
        x0, y0 = ax + (bx - ax) * (0.02 + 0.96 * u), ay + (by - ay) * (0.02 + 0.96 * u)
        width = 9 if i % 3 == 0 else rng.choice([3.2, 3.2, 5, 7])
        waves, phase, swing = rng.uniform(0.9, 1.6), rng.uniform(-0.5, 0.5), rng.uniform(60, 125)
        points = []
        for k in range(61):
            t = k / 60
            wave = swing * math.sin(2 * math.pi * waves * t + phase) * ease(min(1, t * 3.4))
            if phone:  # the wind blows up the screen
                points.append((x0 + (180 + u * 1180 - x0) * ease(t) + 1.2 * wave + 210 * math.sin(math.pi * ease(min(1, t * 1.6))), y0 - (y0 + BLEED) * t))
            else:
                target = -200 + u * 1560
                y = y0 + (target + swing - 90 - y0) * ease(t) + wave
                points.append((x0 + (W + BLEED - x0) * t, y - 95 * math.sin(math.pi * ease(min(1, t * 1.8))) * (1 - u)))
        strands += f'<path d="{smooth(points)}" stroke-width="{width}"/>'
        for _ in range(rng.choice([2, 3, 3, 4])):
            x, y = points[rng.randrange(5, 56)]
            dots += f'<circle cx="{x:.0f}" cy="{y:.0f}" r="{width * 1.1 + rng.uniform(5, 15):.0f}"/>'
            if rng.random() < 0.4:
                for _ in range(2):
                    dots += f'<circle cx="{x + rng.uniform(-60, 60):.0f}" cy="{y + rng.choice([-1, 1]) * rng.uniform(34, 60):.0f}" r="{rng.uniform(5, 10):.0f}"/>'
    # lines that come in from the left, so that the head does not sit in a void
    low, high = (2560, 1180) if phone else (1330, 330)
    for y0, slope, swing, wave, width in ((high, -0.38, 46, 190, 6), (high - 140, -0.30, 40, 240, 3.5), (low, -0.05, 70, 250, 5), (low - 90, -0.12, 55, 210, 3.5)):
        points = [(x, y0 + slope * (x + BLEED) + swing * math.sin(x / wave)) for x in range(-BLEED, 1100, 40)]
        strands += f'<path d="{smooth(points)}" stroke-width="{width}"/>'
        for q in (6, 11, 17):
            dots += f'<circle cx="{points[q][0]:.0f}" cy="{points[q][1]:.0f}" r="{rng.uniform(8, 16):.0f}"/>'
    neck = ((760, 1330), (430, 1330)) if phone else ((770, 960), (515, 960))
    body = f'<rect {everywhere(phone)} fill="url(#sky)"/>'
    body += f'<g fill="none" stroke="@ink@" stroke-linecap="round">{strands}</g><g fill="@ink@">{dots}</g>'
    body += f'<path d="{path(place(silhouette(*neck), *logo), True)}" fill="@face@"/>{unicorn(*logo, "@ink@")}'
    sky = gradient('sky', [(0, '@sky3@'), (0.38, '@sky2@'), (0.8, '@sky1@'), (1, '@sky0@')], 0, ch, cw, 0)
    return Art(body, sky + horn(*logo), phone)


def code(phone=False):
    """The head written in Terraform: the text of source.tf, one character to a cell."""
    lines = (line.strip() for line in (HERE / 'source.tf').read_text(encoding='utf-8').splitlines())
    text = ' '.join(' '.join(line for line in lines if line and not line.startswith('#')).split())
    logo = (1.9, -120, 860) if phone else (2.02, 40, 60)
    cw, ch = canvas(phone)
    neck = ((760, 1250), (510, 1250)) if phone else ((765, 960), (512, 960))
    head, marks = Polygon(place(silhouette(*neck), *logo)), outline(logo)
    across, down = 13.8, 26.4  # JetBrains Mono at 23 is 13.8 wide
    out = {'#ffffff': '', 'url(#m)': '', '@dim@': ''}
    k, y = 0, -20.0

    def put(x, run, fill):
        if run.strip():
            out[fill] += f'<text x="{x:.1f}" y="{y:.1f}">{escape(run)}</text>'

    while y < ch + 30:
        x = x_run = -BLEED
        run, fill = '', None
        while x < cw + BLEED:
            middle = Point(x + across / 2, y - 8)
            now = '#ffffff' if marks.distance(middle) < 11.5 else 'url(#m)' if head.contains(middle) else '@dim@'
            if now != fill:
                if fill:
                    put(x_run, run, fill)
                run, x_run, fill = '', x, now
            run += text[k % len(text)]
            k += 1
            x += across
        put(x_run, run, fill)
        y += down
    body = ''.join(f'<g fill="{fill}" font-weight="{500 if fill == "@dim@" else 800}">{texts}</g>' for fill, texts in out.items())
    body = f'<g font-family="JetBrains Mono" font-size="23" xml:space="preserve" style="white-space:pre;font-variant-ligatures:none">{body}</g>'
    return Art(body, mane(100, 900, 1100, 3000) if phone else mane(500, 120, 1300, 1560), phone)


def galaxy(phone=False, badge=False, weight=11.2):
    """The unicorn in lines of light, with the Milky Way across the sky behind it."""
    rng = random.Random(23)
    cw, ch = (1600, 1600) if badge else canvas(phone)
    logo = (1.4, 216, 416) if badge else (1.95, -92, 1330) if phone else (1.85, 40, 170)
    # the middle of the galaxy: from one point to another, with a slight bend, and how wide it is
    start, bend, end, spread = (
        ((-200, 760), (900, 600), (1700, -100), 150) if badge else ((-420, 1290), (720, 1010), (1880, -120), 200) if phone else ((1020, 1790), (1760, 1010), (2420, -260), 185)
    )

    def along(t, off=0.0):
        """A point `t` of the way along the galaxy and `off` to the side of its middle, and its direction there."""
        x = (1 - t) ** 2 * start[0] + 2 * t * (1 - t) * bend[0] + t * t * end[0]
        y = (1 - t) ** 2 * start[1] + 2 * t * (1 - t) * bend[1] + t * t * end[1]
        dx = 2 * (1 - t) * (bend[0] - start[0]) + 2 * t * (end[0] - bend[0])
        dy = 2 * (1 - t) * (bend[1] - start[1]) + 2 * t * (end[1] - bend[1])
        size = math.hypot(dx, dy)
        return x - dy / size * off, y + dx / size * off, math.degrees(math.atan2(dy, dx))

    def cloud(t, off, long, short, fill, opacity):
        x, y, turn = along(t, off)
        return f'<ellipse cx="{x:.0f}" cy="{y:.0f}" rx="{long:.0f}" ry="{short:.0f}" transform="rotate({turn:.0f} {x:.0f} {y:.0f})" fill="{fill}" opacity="{opacity:.2f}"/>'

    gas = ''
    for k in range(64):  # the colours change along the galaxy, never across it, so that it cannot look like hair
        t = (k + rng.random()) / 64
        shade_ = max(0, min(12, round(t * 12 + rng.gauss(0, 1.3))))
        gas += cloud(t, rng.gauss(0, spread * 0.62), rng.uniform(0.7, 1.5) * spread, rng.uniform(0.35, 0.8) * spread, f'@c{shade_}@', rng.uniform(0.35, 0.8))
    heart = ''.join(cloud((k + 0.5) / 26, rng.gauss(0, spread * 0.16), spread * 0.9, spread * 0.20, '#ffffff', rng.uniform(0.25, 0.6)) for k in range(26))
    dust = ''.join(
        cloud(rng.uniform(0.05, 0.95), rng.gauss(spread * 0.10, spread * 0.34), rng.uniform(0.35, 1.0) * spread, rng.uniform(0.05, 0.13) * spread, '@edge@', rng.uniform(0.5, 0.9))
        for _ in range(34)
    )

    points = ''
    for _ in range(1500 if not badge else 700):
        x, y, _turn = along(rng.random(), rng.gauss(0, spread * 0.85))
        tint = f'@c{rng.randrange(13)}@' if rng.random() < 0.18 else '#ffffff'
        points += f'<circle cx="{x:.0f}" cy="{y:.0f}" r="{rng.choice([0.9, 1.1, 1.3, 1.6, 2.1])}" fill="{tint}" opacity="{rng.uniform(0.35, 1):.2f}"/>'
    for _ in range(420 if not badge else 170):
        x, y = rng.uniform(-BLEED, cw + BLEED), rng.uniform(0, ch)
        points += f'<circle cx="{x:.0f}" cy="{y:.0f}" r="{rng.choice([1, 1.2, 1.5, 2, 2.8])}" fill="#ffffff" opacity="{rng.uniform(0.2, 0.8):.2f}"/>'

    body = f'<g filter="url(#gas)" opacity=".95">{gas}</g><g filter="url(#soft)" opacity=".34">{heart}</g><g filter="url(#dust)" opacity=".62">{dust}</g>{points}'
    # white lines that throw a coloured light
    lines = ''.join(f'<path d="{path(place(line, *logo))}"/>' for line in LINES) + f'<path d="{path(place(HORN, *logo), True)}"/>'
    width = weight * logo[0]
    body += f'<g fill="none" stroke="url(#m)" stroke-width="{width * 1.5:.1f}" stroke-linejoin="round" opacity=".75" filter="url(#dust)">{lines}</g>'
    body += unicorn(*logo, weight=weight)
    size = everywhere(phone)
    defs = (
        # the noise tears holes in the colour, which is what turns a blur into a cloud
        f'<filter id="gas" filterUnits="userSpaceOnUse" {size} color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="{spread * 0.24:.0f}" result="a"/>'
        '<feTurbulence type="fractalNoise" baseFrequency=".0036" numOctaves="5" seed="11"/>'
        '<feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  3.4 0 0 0 -1.02" result="b"/><feComposite in="a" in2="b" operator="in"/></filter>'
        + blur('soft', round(spread * 0.17), phone)
        + blur('dust', 15, phone)
        + horn(*logo)
        + mane(*place([HORN[0]], *logo)[0], *place([(702, 520)], *logo)[0])
    )
    if not badge:
        return Art(body, defs, phone)
    # the sticker: a hexagon, the shape that developer stickers come in
    hexagon = Polygon([(800 + 640 * math.sin(math.radians(60 * k)), 800 - 640 * math.cos(math.radians(60 * k))) for k in range(6)])
    edge = path(list(hexagon.exterior.coords)[:-1], True)
    inside = path(list(hexagon.buffer(-9, join_style='mitre').exterior.coords)[:-1], True)
    defs += f'<clipPath id="hex"><path d="{edge}"/></clipPath><radialGradient id="night" gradientUnits="userSpaceOnUse" cx="800" cy="860" r="720"><stop offset="0" stop-color="@sky1@"/><stop offset="1" stop-color="@edge@"/></radialGradient>'
    body = f'<g clip-path="url(#hex)"><rect width="1600" height="1600" fill="url(#night)"/>{body}</g><path d="{inside}" fill="none" stroke="@edge@" stroke-width="18"/>'
    return Art(body, defs, extra={'shape': hexagon})


def dots(phone=False):
    """Halftone: the head is where the dots are big."""
    logo = (1.95, -130, 1000) if phone else (1.9, 330, 110)
    cw, ch = canvas(phone)
    neck = ((740, 1250), (470, 1250)) if phone else ((740, 900), (490, 900))
    head, marks, step = Polygon(place(silhouette(*neck), *logo)), outline(logo), 25
    bright, white, small = '', '', ''
    for j in range(-2, ch // step + 3):
        for i in range(-BLEED // (2 * step) - 1, (cw + BLEED) // (2 * step) + 2):
            x, y = i * 2 * step + (step if j % 2 else 0), j * step
            here = Point(x, y)
            near = marks.distance(here)
            if near < 13:
                white += f'<circle cx="{x}" cy="{y}" r="15.5"/>'
            elif head.contains(here):
                bright += f'<circle cx="{x}" cy="{y}" r="{min(15.5, 9 + near / 9):.1f}"/>'
            else:
                r = 2.4 + 9.5 * math.exp(-head.distance(here) / 230)
                small += f'<circle cx="{x}" cy="{y}" r="{r:.1f}"/>'
    body = f'<g fill="url(#m)"><g opacity=".5">{small}</g>{bright}</g><g fill="#ffffff">{white}</g>'
    return Art(body, mane(100, 900, 1200, 2700) if phone else mane(400, 200, 1900, 1400), phone)
