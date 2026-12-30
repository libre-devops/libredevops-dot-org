"""Backgrounds and mane colours. Any design takes any of each."""

from dataclasses import dataclass, field

from art import mix, ramp


@dataclass
class Ground:
    """A background. `sky` runs from the top of the sky to the horizon, and the flow design uses it too."""

    name: str
    edge: str
    centre: str
    sky: tuple
    sun: tuple
    # soft light behind the art: x, y and radius as fractions of the screen, colour, strength
    pools: list = field(default_factory=list)

    def tokens(self):
        """Every colour a design can ask of a background, by name."""
        top, high, low, glow = self.sky
        haze = mix(low, glow, 0.35)
        return {
            'edge': self.edge,
            'centre': self.centre,
            'ink': mix(self.edge, '#000000', 0.15),
            'face': mix(low, '#ffffff', 0.32),
            'dim': mix(mix(self.edge, self.centre, 0.7), '#ffffff', 0.16),
            **{f'sky{i}': c for i, c in enumerate(self.sky)},
            **{f'sun{i}': c for i, c in enumerate(self.sun)},
            'hill0': mix(haze, high, 0.42),
            'hill1': mix(haze, high, 0.80),
            'hill2': mix(high, top, 0.55),
            'hill3': mix(top, '#000000', 0.22),
            'hill4': mix(top, '#000000', 0.55),
        }


def pools(*colours, strength=0.44):
    places = ((0.78, 0.26, 0.42), (0.68, 0.90, 0.42), (0.21, 0.50, 0.38))
    return [(*place, colour, strength) for place, colour in zip(places, colours, strict=True)]


GROUNDS = {
    'purple': Ground('Libre DevOps purple', '#180422', '#2b0a3d', ('#1a0630', '#4c1590', '#a03df0', '#ff9be8'), ('#fff6d8', '#ffc2ef', '#d66bff'), pools('#8b5cf6', '#7c3aed', '#7c3aed')),
    'midnight': Ground('Midnight', '#120a2e', '#2a0f5c', ('#0b0626', '#2b1479', '#c42aa8', '#ffa05c'), ('#fff25c', '#ffab2b', '#ff2e93')),
    'ultraviolet': Ground('Ultraviolet', '#1a0745', '#4a14a8', ('#1b0b5a', '#6a14b8', '#ff2e93', '#ffb45c'), ('#fff7a8', '#ffc23d', '#ff5a5f'), pools('#ff2ea6', '#1f6bff', '#7a2bff')),
    'ocean': Ground('Ocean', '#03143a', '#0a3c8c', ('#031238', '#0b3f9c', '#2aa7ff', '#d2f6ff'), ('#ffffff', '#e3f9ff', '#8bdcff'), pools('#6a3bff', '#00c2d9', '#0f6bff')),
    'teal': Ground('Teal', '#022b30', '#066a68', ('#012a30', '#04706f', '#1fd1b8', '#f0ffc9'), ('#fffbd0', '#ffe98a', '#ffb95c'), pools('#0a7bd1', '#12c98a', '#00a7a7', strength=0.4)),
    'emerald': Ground('Emerald', '#032417', '#0a5a36', ('#03210f', '#0a6a3c', '#5fd068', '#fbffb0'), ('#fffde0', '#fff07a', '#ffc24a'), pools('#0aa38c', '#5fae12', '#0f9d58', strength=0.38)),
    'magenta': Ground('Magenta', '#33052f', '#8a0f72', ('#2a0427', '#8a0f72', '#ff3f9d', '#ffc08a'), ('#fff0c0', '#ffb36b', '#ff5c8a'), pools('#ff4a2e', '#6a2bff', '#d61a9a', strength=0.42)),
    'ember': Ground('Ember', '#2e0711', '#8a1a24', ('#2a060d', '#8f1d22', '#ff5a2e', '#ffd36b'), ('#fff6c9', '#ffd24a', '#ff7a2e'), pools('#ff7a1a', '#c01a7a', '#d62f2f', strength=0.4)),
    'gold': Ground('Gold', '#2a1703', '#7a4808', ('#2a1703', '#8a5208', '#f0a21a', '#fff0b0'), ('#ffffff', '#fff3bf', '#ffd257'), pools('#ffb300', '#e0561a', '#c98a12', strength=0.36)),
    'aurora': Ground(
        'Aurora', '#071436', '#123a6e', ('#050f2e', '#123a7e', '#13b39a', '#c6ffd9'), ('#f2fff8', '#b8ffe6', '#5ff0c8'),
        [(0.66, 0.08, 0.42, '#00c98f', 0.5), (0.86, 0.70, 0.42, '#c22bff', 0.5), (0.22, 0.73, 0.40, '#2b4bff', 0.5)],
    ),
    'electric': Ground('Electric', '#4312f2', '#6f1fff', ('#2a08c9', '#5a1cff', '#b23dff', '#ff8fdc'), ('#fff04d', '#ffd000', '#ff9a1f')),
    'mocha': Ground('Mocha', '#1e1e2e', '#313244', ('#1e1e2e', '#453a68', '#b48be0', '#f5c2e7'), ('#f9e2af', '#fab387', '#f38ba8')),
    'black': Ground('Black', '#000000', '#000000', ('#000000', '#15151d', '#4b4b60', '#a9a9bd'), ('#ffffff', '#ececf4', '#b4b4c6')),
}  # fmt: skip


def tonal(*stops):
    return [ramp(stops, i / 12) for i in range(13)]


# name, thirteen colours for the mane, two for the horn
PALETTES = {
    'rainbow': ('Rainbow', ['#ffe600', '#ffb700', '#ff8a00', '#ff5a36', '#ff2e63', '#ff2ea6', '#e83bff', '#a45bff', '#5b6bff', '#1fa2ff', '#00d9ff', '#00f5b8', '#8dff3a'], ('#ffe600', '#ff2ea6')),
    'candy': ('Candy', ['#fff04d', '#ffd000', '#ffa51f', '#ff7a3d', '#ff5c7a', '#ff5cc8', '#ff9be6', '#8ff5ff', '#29e7ff', '#00d0ff', '#3dffcf', '#9dff5c', '#e4ff3d'], ('#fff04d', '#ff9a1f')),
    'catppuccin': ('Catppuccin', ['#f38ba8', '#eba0ac', '#fab387', '#f9e2af', '#a6e3a1', '#94e2d5', '#89dceb', '#74c7ec', '#89b4fa', '#b4befe', '#cba6f7', '#f5c2e7', '#f2cdcd'], ('#f5c2e7', '#cba6f7')),
    'purples': ('Purples', ['#ffffff', '#efe9ff', '#ddd3ff', '#c4b5fd', '#a78bfa', '#8b5cf6', '#7c3aed', '#9a4dff', '#b44dff', '#c86bff', '#d98cff', '#e9b3ff', '#f6dcff'], ('#efe9ff', '#8b5cf6')),
    'blues': ('Blues', tonal('#ffffff', '#b8dcff', '#4aa0ff', '#1565ff', '#12a5ff', '#5fe0ff', '#d5fbff'), ('#e2f3ff', '#1f8bff')),
    'teals': ('Teals', tonal('#ffffff', '#b5fff0', '#3df0d0', '#00b8a8', '#0ad6c8', '#6ffbe0', '#dcfff6'), ('#d8fff6', '#08c2b0')),
    'greens': ('Greens', tonal('#fbffe0', '#d4ff8a', '#8df04a', '#22c45a', '#12d68a', '#7dffc0', '#e0ffef'), ('#f0ffb8', '#22c45a')),
    'pinks': ('Pinks', tonal('#ffffff', '#ffd0ea', '#ff7ac4', '#ff2e93', '#ff4fb4', '#ff9ad8', '#ffe3f4'), ('#ffe0f0', '#ff2e93')),
    'fire': ('Fire', tonal('#fffbd6', '#ffe14d', '#ffab1f', '#ff5a1f', '#ff2e4d', '#ff7a5c', '#ffd0b0'), ('#fff3a0', '#ff4a1f')),
    'golds': ('Golds', tonal('#ffffff', '#fff0b8', '#ffd95c', '#f7ae1a', '#ffc63d', '#ffe596', '#fff8e0'), ('#fff6d0', '#f7a81a')),
    'whites': ('Whites', tonal('#ffffff', '#dcdce8', '#a8a8bd', '#8a8aa2', '#b4b4c8', '#e4e4ee', '#ffffff'), ('#ffffff', '#a0a0b8')),
}  # fmt: skip

# the mane that belongs to each background
MATCH = {
    'purple': 'purples', 'midnight': 'pinks', 'ultraviolet': 'candy', 'ocean': 'blues', 'teal': 'teals', 'emerald': 'greens', 'magenta': 'pinks',
    'ember': 'fire', 'gold': 'golds', 'aurora': 'teals', 'electric': 'candy', 'mocha': 'catppuccin', 'black': 'whites',
}  # fmt: skip


def tokens(ground, palette):
    _, mane, horn = PALETTES[palette]
    return GROUNDS[ground].tokens() | {f'c{i}': c for i, c in enumerate(mane)} | {'h0': horn[0], 'h1': horn[1]}


def backdrop(ground, width, height, bleed):
    """The background as SVG: gradients for `<defs>`, and the shapes that use them."""
    g, across, down = GROUNDS[ground], width + 2 * bleed, height + 2 * bleed
    box = f'x="{-bleed}" y="{-bleed}" width="{across}" height="{down}"'
    span = 2256 if width > height else 1.25 * height
    defs = (
        f'<radialGradient id="g" gradientUnits="userSpaceOnUse" cx="{width * 0.66:.0f}" cy="{height * 0.5:.0f}" r="1500">'
        f'<stop offset="0" stop-color="{g.centre}"/><stop offset="1" stop-color="{g.edge}"/></radialGradient>'
    )
    body = f'<rect {box} fill="url(#g)"/>'
    for i, (x, y, r, colour, strength) in enumerate(g.pools):
        defs += (
            f'<radialGradient id="p{i}" gradientUnits="userSpaceOnUse" cx="{x * width:.0f}" cy="{y * height:.0f}" r="{r * span:.0f}">'
            f'<stop offset="0" stop-color="{colour}" stop-opacity="{strength}"/>'
            f'<stop offset=".5" stop-color="{colour}" stop-opacity="{strength * 0.38:.3f}"/>'
            f'<stop offset="1" stop-color="{colour}" stop-opacity="0"/></radialGradient>'
        )
        body += f'<rect {box} fill="url(#p{i})"/>'
    return defs, body
