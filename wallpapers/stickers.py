"""The designs as die-cut stickers: a transparent PNG with a white border, and the cut line as SVG."""

import argparse
import subprocess
import tempfile
from functools import partial
from pathlib import Path

from PIL import Image

from art import colours, path
from neon import neon_sticker
from palettes import GROUNDS, PALETTES, tokens
from scenes import echo, galaxy, pipes, shards, sunset

STICKERS = {'neon': neon_sticker} | {design.__name__: partial(design, badge=True) for design in (sunset, galaxy, shards, echo, pipes)}
BORDER = 34  # white all the way round, in canvas units


def sheet(art, ground, palette, millimetres):
    """The sticker as SVG, `millimetres` along its longest side, its cut line as a second SVG, and its size."""
    cut = art.extra['shape'].buffer(BORDER, quad_segs=24).simplify(0.4)
    x0, y0, x1, y1 = cut.bounds
    pad = 6
    x, y, w, h = x0 - pad, y0 - pad, x1 - x0 + 2 * pad, y1 - y0 + 2 * pad
    scale = millimetres / max(x1 - x0, y1 - y0)
    names = tokens(ground, palette)
    head = f'<svg xmlns="http://www.w3.org/2000/svg" width="{w * scale:.2f}mm" height="{h * scale:.2f}mm" viewBox="{x:.1f} {y:.1f} {w:.1f} {h:.1f}">'
    line = path(list(cut.exterior.coords), True)
    picture = f'{head}<defs>{colours(art.defs, names)}</defs><path d="{line}" fill="#ffffff"/>{colours(art.body, names)}</svg>'
    return picture, f'{head}<path d="{line}" fill="none" stroke="#ff00ff" stroke-width="1"/></svg>', (w * scale, h * scale)


def raster(svg, width):
    with tempfile.TemporaryDirectory() as folder:
        source, target = Path(folder, 'a.svg'), Path(folder, 'a.png')
        source.write_text(svg, encoding='utf-8')
        subprocess.run(['rsvg-convert', '--unlimited', '-w', str(width), str(source), '-o', str(target)], check=True)
        return Image.open(target).convert('RGBA')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--design', nargs='*', choices=STICKERS, default=list(STICKERS))
    parser.add_argument('--ground', choices=GROUNDS, default='purple')
    parser.add_argument('--mane', choices=PALETTES, default='rainbow')
    parser.add_argument('--mm', type=float, default=75, help='longest side, in millimetres. Default: 75')
    parser.add_argument('--dpi', type=int, default=600)
    parser.add_argument('--out', default='out/stickers')
    args = parser.parse_args()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    for design in args.design:
        picture, cut, (wide, _) = sheet(STICKERS[design](), args.ground, args.mane, args.mm)
        name = f'libre-devops-sticker-{design}-{args.ground}-{args.mane}-{args.mm:g}mm'
        raster(picture, round(wide / 25.4 * args.dpi)).save(out / f'{name}.png', dpi=(args.dpi, args.dpi), optimize=True)
        (out / f'{name}-cut.svg').write_text(cut, encoding='utf-8')
        print(out / name)


if __name__ == '__main__':
    main()
