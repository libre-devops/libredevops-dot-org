"""Draws the wallpapers. `uv run generate.py --help` lists the options."""

import argparse
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import scenes
from art import render
from palettes import GROUNDS, MATCH, PALETTES

DESKTOP = {'4k': (3840, 2160), '2k': (2560, 1440), '1080p': (1920, 1080), '720p': (1280, 720), 'surface-laptop': (2256, 1504)}
PHONE = {
    'pixel-11': (1080, 2424),
    'pixel-11-pro': (1280, 2856),
    'pixel-11-pro-xl': (1344, 2992),
    'iphone-18-pro': (1206, 2622),
    'iphone-18-pro-max': (1320, 2868),
}
# the same monitors, stood on their side
PORTRAIT = {f'{name}-portrait': (h, w) for name, (w, h) in DESKTOP.items()}
SIZES = DESKTOP | PORTRAIT | PHONE

DESIGNS = {
    'sunset': scenes.sunset,
    'galaxy': scenes.galaxy,
    'shards': scenes.shards,
    'echo': scenes.echo,
    'flow': scenes.flow,
    'pipes': scenes.pipes,
    'dots': scenes.dots,
    'code': scenes.code,
}


def drawing(design, width, height):
    """The layout of a design that suits a screen of this shape."""
    return DESIGNS[design](height > width)


def draw(job):
    design, ground, palette, size, folder, kind = job
    image = render(drawing(design, *SIZES[size]), *SIZES[size], ground, palette)
    target = Path(folder, f'libre-devops-{design}-{ground}-{palette}-{size}.{kind}')
    target.parent.mkdir(parents=True, exist_ok=True)
    image.save(target, **({'quality': 94, 'subsampling': 0, 'optimize': True} if kind == 'jpg' else {'optimize': True}))
    return target


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--design', nargs='*', choices=DESIGNS, default=['sunset'], help='default: sunset')
    parser.add_argument('--ground', nargs='*', choices=GROUNDS, default=['purple'], help='the background. Default: purple')
    parser.add_argument('--mane', nargs='*', choices=[*PALETTES, 'match'], default=['rainbow'], help='`match` takes the colours that go with the background. Default: rainbow')
    parser.add_argument('--size', nargs='*', choices=SIZES, default=['4k'], help='default: 4k')
    parser.add_argument('--out', default='out', help='folder to write to')
    parser.add_argument('--format', dest='kind', choices=['jpg', 'png'], default='png')
    parser.add_argument('--jobs', type=int, default=2)
    args = parser.parse_args()
    jobs = {
        (design, ground, MATCH[ground] if mane == 'match' else mane, size, args.out, args.kind)
        for design in args.design
        for ground in args.ground
        for mane in args.mane
        for size in args.size
    }
    with ProcessPoolExecutor(args.jobs) as pool:
        for written in pool.map(draw, sorted(jobs)):
            print(written, flush=True)


if __name__ == '__main__':
    main()
