"""Shared parts of the Libre DevOps wallpapers: the unicorn, the wordmark, the colours, the canvas.

Desktop art is drawn on a 2256 x 1504 canvas that carries on past both sides, so a 16:9 screen
sees more of it and a 3:2 screen loses nothing. Phone art is drawn on 1440 x 3200.
"""

import math
import re
import subprocess
import tempfile
from dataclasses import dataclass, field
from pathlib import Path

from PIL import Image

HERE = Path(__file__).parent
W, H = 2256, 1504
PW, PH = 1440, 3200
BLEED = 260

# The unicorn, traced from the logo.
HORN = [(135, 73), (352, 239), (298, 292)]
FACE = [(282, 310), (133, 459), (219, 542), (347, 476), (459, 446), (503, 350), (457, 274)]
MANE = [(377, 232), (377, 114), (437, 174), (426, 200), (702, 445)]
EYE = [(298, 325), (352, 325), (319, 368)]
NOSTRIL = [(164, 460), (187, 460)]
THROAT = [(419, 476), (438, 573)]
LINES = [FACE, MANE, EYE, NOSTRIL, THROAT]
HEAD = [HORN[0], HORN[1], *MANE]
# a neck that widens into a chest and a back, in the same straight cuts as the head
NECK = ((764, 530), (800, 650), (872, 790), (985, 960), (300, 960), (378, 800), (424, 690))
JAW = [(438, 573), (419, 476), (347, 476), (219, 542), (133, 459), (282, 310), (298, 292)]


@dataclass
class Art:
    """One drawing, in one layout. Colours are written as `@name@` and filled in by `svg`.

    `extra` is what the live version needs to know.
    """

    body: str
    defs: str = ''
    phone: bool = False
    extra: dict = field(default_factory=dict)


def colours(text, names):
    return re.sub(r'@(\w+)@', lambda m: names[m[1]], text)


def silhouette(*neck):
    """The outline of the head, with the neck closed through the points given."""
    return [*HEAD, *neck, *JAW]


def place(points, scale, dx, dy):
    return [(x * scale + dx, y * scale + dy) for x, y in points]


def path(points, close=False):
    return 'M' + ' L'.join(f'{x:.1f},{y:.1f}' for x, y in points) + (' Z' if close else '')


def smooth(points):
    """A curve through every point (Catmull-Rom, written as cubic Beziers)."""
    out = f'M{points[0][0]:.1f},{points[0][1]:.1f}'
    last = len(points) - 1
    for i in range(last):
        p0, p1, p2, p3 = points[max(i - 1, 0)], points[i], points[i + 1], points[min(i + 2, last)]
        # fmt: off
        out += (
            f' C{p1[0] + (p2[0] - p0[0]) / 6:.1f},{p1[1] + (p2[1] - p0[1]) / 6:.1f}'
            f' {p2[0] - (p3[0] - p1[0]) / 6:.1f},{p2[1] - (p3[1] - p1[1]) / 6:.1f}'
            f' {p2[0]:.1f},{p2[1]:.1f}'
        )
        # fmt: on
    return out


def unicorn(scale, dx, dy, colour='#ffffff', horn='url(#h)', weight=11.2):
    width = f'{weight * scale:.2f}'
    parts = [f'<path d="{path(place(HORN, scale, dx, dy), True)}" fill="{horn}" stroke="{colour}" stroke-width="{width}"/>']
    parts += [f'<path d="{path(place(line, scale, dx, dy))}" fill="none" stroke="{colour}" stroke-width="{width}"/>' for line in LINES]
    return f'<g stroke-linejoin="miter" stroke-miterlimit="6">{"".join(parts)}</g>'


def horn(scale, dx, dy):
    """The gradient that fills the horn. Goes in `defs` of any design that draws the unicorn."""
    (x1, y1), (x2, y2) = place([HORN[0], (325, 266)], scale, dx, dy)
    return (
        f'<linearGradient id="h" gradientUnits="userSpaceOnUse" x1="{x1:.0f}" y1="{y1:.0f}" x2="{x2:.0f}" y2="{y2:.0f}">'
        '<stop offset="0" stop-color="@h0@"/><stop offset="1" stop-color="@h1@"/></linearGradient>'
    )


def mane(x1, y1, x2, y2):
    """All thirteen mane colours as one gradient, for designs that spread them over the whole picture."""
    stops = ''.join(f'<stop offset="{i / 12:.3f}" stop-color="@c{i}@"/>' for i in range(13))
    return f'<linearGradient id="m" gradientUnits="userSpaceOnUse" x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}">{stops}</linearGradient>'


def blur(name, amount, phone=False):
    w, h = (PW, PH) if phone else (W, H)
    return (
        f'<filter id="{name}" filterUnits="userSpaceOnUse" x="{-BLEED}" y="{-BLEED}" width="{w + 2 * BLEED}" height="{h + 2 * BLEED}">'
        f'<feGaussianBlur stdDeviation="{amount}"/></filter>'
    )


def mix(a, b, amount):
    first, second = ([int(c[i : i + 2], 16) for i in (1, 3, 5)] for c in (a, b))
    return '#' + ''.join(f'{round(p + (q - p) * amount):02x}' for p, q in zip(first, second, strict=True))


def ramp(colours, position):
    scaled = max(0, min(0.99999, position)) * (len(colours) - 1)
    i = int(scaled)
    return mix(colours[i], colours[i + 1], scaled - i)


def view(phone, width, height):
    """The part of the canvas that a screen of this shape shows: x, y, width, height."""
    w, h = (PW, PH) if phone else (W, H)
    shown, widest = h * width / height, w + 2 * BLEED
    if shown > widest:  # wider than the art: lose some of the top and bottom
        tall = widest * height / width
        return -BLEED, (h - tall) / 2, widest, tall
    return ((w - shown) / 2 if phone or shown >= w else 0), 0, shown, h


def svg(art, ground='purple', palette='rainbow'):
    from palettes import backdrop, tokens

    w, h = (PW, PH) if art.phone else (W, H)
    box = (-BLEED, -BLEED, w + 2 * BLEED, h + 2 * BLEED)
    defs, body = backdrop(ground, w, h, BLEED)
    names = tokens(ground, palette)
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{box[2]}" height="{box[3]}" viewBox="{" ".join(map(str, box))}">'
        f'<defs>{defs}{colours(art.defs, names)}</defs>{body}{colours(art.body, names)}</svg>'
    )


def render(art, width, height, ground='purple', palette='rainbow', oversample=2):
    """Draws the art larger than it is needed, then scales it down for clean edges."""
    x, y, w, h = view(art.phone, width, height)
    zoom = oversample * height / h
    with tempfile.TemporaryDirectory() as folder:
        source, target = Path(folder, 'art.svg'), Path(folder, 'art.png')
        source.write_text(svg(art, ground, palette), encoding='utf-8')
        full = (PW if art.phone else W) + 2 * BLEED
        subprocess.run(['rsvg-convert', '--unlimited', '-w', str(round(full * zoom)), str(source), '-o', str(target)], check=True)
        image = Image.open(target).convert('RGB')
    left, top = (x + BLEED) * zoom, (y + BLEED) * zoom
    cut = image.crop((round(left), round(top), round(left + w * zoom), round(top + h * zoom)))
    return cut if cut.size == (width, height) else cut.resize((width, height), Image.LANCZOS)


def distance(a, b):
    return math.dist(a, b)
