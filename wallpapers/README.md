# Wallpapers

The Libre DevOps unicorn as wallpapers, drawn by the Python in this folder. Seven designs, thirteen
backgrounds and eleven sets of colours, and any of each goes with any other.

## What you need

- [uv](https://docs.astral.sh/uv/) for Python and its packages.
- `rsvg-convert`, which turns the SVG into pixels: `sudo apt install librsvg2-bin`.
- The JetBrains Mono font, for the `code` design: `sudo apt install fonts-jetbrains-mono`.

## Draw them

```bash
uv run generate.py --design sunset --ground ember --mane fire --size 4k
uv run generate.py --design galaxy shards --ground purple ocean --mane rainbow match --size surface-laptop 4k-portrait
uv run stickers.py --design echo --mm 75
```

`--ground` is the background and `--mane` is the set of colours. `--mane match` takes the colours that
go with each background. Everything lands in `out/`.

## Change the art on the site

The wallpaper maker on the site draws in the browser, from the files in `public/assets/wallpapers/`.
Write them again after a change here, and commit both:

```bash
uv run export.py
```

## Where things are

| File | What it does |
| --- | --- |
| `art.py` | The unicorn, and the step from SVG to pixels |
| `palettes.py` | `GROUNDS`, the backgrounds, and `PALETTES`, the sets of colours |
| `scenes.py` | The designs, one function each |
| `generate.py` | `DESIGNS`, the screen sizes and the command line |
| `export.py` | The files for the site |
| `stickers.py`, `neon.py` | Print files for stickers. The site does not use them |
| `source.tf` | The text the `code` design is written in, from two of the public Terraform modules |

A design never names a colour. It writes `@edge@`, `@sky1@` or `@c4@`, and the colour goes in last.
To add a background, add a line to `GROUNDS`. To add a screen, add its size to `DESKTOP` in
`generate.py` and its name to `SCREENS` in `export.py`. Portrait sizes follow from the desktop ones.
