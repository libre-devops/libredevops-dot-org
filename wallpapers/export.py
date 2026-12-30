"""Writes what the wallpaper maker on the site needs: every design as SVG with the colours left open.

`catalogue.json` has the backgrounds, the mane colours and the screens. `<design>-<layout>.json` has one
drawing. The page puts the two together in the browser, so no finished picture is ever stored.
"""

import argparse
import base64
import io
import json
import subprocess
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

from art import BLEED, PH, PW, H, W
from generate import DESIGNS, DESKTOP, PHONE, PORTRAIT
from palettes import GROUNDS, MATCH, PALETTES, backdrop

NAMES = {
    'sunset': ('Sunset', 'The unicorn on a hill over a lake, in front of a low sun'),
    'galaxy': ('Galaxy', 'The unicorn in lines of light, with a galaxy across the sky behind it'),
    'shards': ('Shards', 'The unicorn as a cut gem'),
    'echo': ('Echo', 'Bands of colour that spread out from the unicorn'),
    'flow': ('Flow', 'The unicorn in loose dark lines on a bright sky'),
    'pipes': ('Pipes', 'Dark pipes round the unicorn, with a few of them lit up'),
    'dots': ('Dots', 'The unicorn in halftone dots'),
    'code': ('Code', 'The unicorn written in Terraform'),
}
SCREENS = {
    '4k': '4K',
    '2k': '2K',
    '1080p': '1080p',
    '720p': '720p',
    'surface-laptop': 'Surface Laptop',
    '4k-portrait': '4K portrait',
    '2k-portrait': '2K portrait',
    '1080p-portrait': '1080p portrait',
    '720p-portrait': '720p portrait',
    'surface-laptop-portrait': 'Surface Laptop portrait',
    'pixel-11': 'Pixel 11',
    'pixel-11-pro': 'Pixel 11 Pro',
    'pixel-11-pro-xl': 'Pixel 11 Pro XL',
    'iphone-18-pro': 'iPhone 18 Pro',
    'iphone-18-pro-max': 'iPhone 18 Pro Max',
}


WEIGHTS = {500: 'JetBrainsMono-Medium.ttf', 800: 'JetBrainsMono-ExtraBold.ttf'}


def find_fonts(folder=None):
    """Where the two weights of JetBrains Mono are, in `folder` or else among the installed fonts."""
    if folder:
        files = list(Path(folder).glob('*.ttf'))
    else:
        listed = subprocess.run(['fc-list', '--format', '%{file}\n'], capture_output=True, text=True, check=True).stdout
        files = [Path(line) for line in listed.splitlines()]
    found = {file.name: file for file in files}
    missing = [name for name in WEIGHTS.values() if name not in found]
    if missing:
        raise SystemExit(f'Could not find {" or ".join(missing)}. Run `sudo apt install fonts-jetbrains-mono`, or pass --fonts and a folder.')
    return {weight: found[name] for weight, name in WEIGHTS.items()}


def font_faces(fonts):
    """JetBrains Mono cut down to the characters on a keyboard, for the design that is made of text."""
    faces = ''
    for weight, file in fonts.items():
        font = TTFont(file, recalcTimestamp=False)  # the same font in gives the same file out
        options = subset.Options(flavor='woff2', layout_features=[], hinting=False)
        cutter = subset.Subsetter(options)
        cutter.populate(unicodes=range(0x20, 0x7F))
        cutter.subset(font)
        font.flavor = 'woff2'
        buffer = io.BytesIO()
        font.save(buffer)
        data = base64.b64encode(buffer.getvalue()).decode()
        faces += f"@font-face{{font-family:'JetBrains Mono';font-weight:{weight};src:url(data:font/woff2;base64,{data})}}"
    return f'<style>{faces}</style>'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', default='../public/assets/wallpapers')
    parser.add_argument('--phones', action='store_true', help='list the phones as well. The site only lists monitors')
    parser.add_argument('--fonts', help='folder with the JetBrains Mono files. Default: the installed fonts')
    args = parser.parse_args()
    fonts = find_fonts(args.fonts)  # first, so that a missing font stops it before it writes anything
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    layouts = {'desktop': (W, H), 'phone': (PW, PH)}
    screens = DESKTOP | PORTRAIT | (PHONE if args.phones else {})
    catalogue = {
        'bleed': BLEED,
        'layouts': {name: {'width': w, 'height': h} for name, (w, h) in layouts.items()},
        'designs': [{'id': key, 'name': NAMES[key][0], 'alt': NAMES[key][1]} for key in DESIGNS],
        'grounds': [
            {
                'id': key,
                'name': g.name,
                'mane': MATCH[key],
                'colours': g.tokens(),
                'back': {n: ''.join(('<defs>', *backdrop(key, w, h, BLEED)[:1], '</defs>', *backdrop(key, w, h, BLEED)[1:])) for n, (w, h) in layouts.items()},
            }
            for key, g in GROUNDS.items()
        ],
        'manes': [{'id': key, 'name': name, 'colours': mane, 'horn': horn} for key, (name, mane, horn) in PALETTES.items()],
        'screens': [{'id': key, 'name': SCREENS[key], 'width': w, 'height': h} for key, (w, h) in screens.items()],
    }
    (out / 'catalogue.json').write_text(json.dumps(catalogue, separators=(',', ':')), encoding='utf-8')
    for key, design in DESIGNS.items():
        for layout in layouts:
            art = design(layout == 'phone')
            defs = art.defs + (font_faces(fonts) if key == 'code' else '')
            file = out / f'{key}-{layout}.json'
            file.write_text(json.dumps({'defs': defs, 'body': art.body}, separators=(',', ':')), encoding='utf-8')
            print(file, f'{file.stat().st_size / 1024:.0f} KB')


if __name__ == '__main__':
    main()
