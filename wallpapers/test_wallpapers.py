import re

import pytest

from art import BLEED, PH, PW, H, W, view
from export import NAMES, SCREENS, find_fonts
from generate import DESIGNS, DESKTOP, PHONE, PORTRAIT, SIZES
from palettes import GROUNDS, MATCH, PALETTES, tokens
from stickers import STICKERS


@pytest.mark.parametrize('size', SIZES)
def test_every_screen_is_covered_by_the_canvas(size):
    width, height = SIZES[size]
    phone = height > width
    x, y, w, h = view(phone, width, height)
    canvas = (PW, PH) if phone else (W, H)
    assert abs(w / h - width / height) < 0.001
    assert x >= -BLEED and x + w <= canvas[0] + BLEED
    assert y >= 0 and y + h <= canvas[1]


def test_sizes_are_the_right_way_up():
    assert all(w > h for w, h in DESKTOP.values())
    assert all(w < h for w, h in (PHONE | PORTRAIT).values())


def test_every_background_has_a_mane_and_every_name_is_there():
    assert set(MATCH) == set(GROUNDS)
    assert set(MATCH.values()) <= set(PALETTES)
    assert all(len(mane) == 13 for _, mane, _ in PALETTES.values())
    assert set(NAMES) == set(DESIGNS)
    assert set(SCREENS) == set(SIZES)


@pytest.mark.parametrize('phone', [False, True])
@pytest.mark.parametrize('design', DESIGNS)
def test_a_design_only_asks_for_colours_that_exist(design, phone):
    art = DESIGNS[design](phone)
    known = set(tokens('purple', 'rainbow'))
    assert set(re.findall(r'@(\w+)@', art.defs + art.body)) <= known


@pytest.mark.parametrize('name', STICKERS)
def test_a_sticker_is_one_piece_with_no_holes(name):
    shape = STICKERS[name]().extra['shape']
    assert shape.geom_type == 'Polygon' and not shape.interiors


def test_a_missing_font_stops_the_export_and_says_what_to_install(tmp_path):
    with pytest.raises(SystemExit, match='fonts-jetbrains-mono'):
        find_fonts(tmp_path)
