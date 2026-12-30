"""The mane as a git graph. A sticker only: each of the thirteen branches ends in a commit."""

import math

from shapely import union_all
from shapely.geometry import LineString, Polygon

from art import Art, horn, path, place, silhouette, unicorn

LANES = 13


def neon_sticker():
    logo = (1.72, -20, 96)
    head = Polygon(place(silhouette((610, 573)), *logo))
    (ax, ay), (bx, by) = place([(426, 200), (702, 445)], *logo)
    commits, body, solid = '', '', [head.buffer(36)]
    for i in range(LANES):
        u = 0.03 + 0.95 * i / (LANES - 1)
        x, y = ax + (bx - ax) * u, ay + (by - ay) * u
        target = 268 + i * 66
        target = y if abs(target - y) < 20 else target
        turn = x + 24 if target < y else bx + 24 + (LANES - 1 - i) * 16
        end = turn + (abs(target - y) or 50)
        tip = max(end + 80, 1500 + 150 * math.sin(math.pi * (i + 0.5) / LANES) + (46 if i % 2 else -46))
        points = [(x, y), (turn, y), (end, target), (tip, target)]
        solid.append(LineString(points).buffer(34))
        body += f'<path d="{path(points)}" fill="none" stroke="@c{i}@" stroke-width="30"/>'
        for at in [tip, (end + tip) / 2 + (40 if i % 2 else -40)][: 2 if tip - end > 330 else 1]:
            commits += f'<circle cx="{at:.0f}" cy="{target:.0f}" r="25" fill="@edge@" stroke="@c{i}@" stroke-width="13"/>'
    shape = Polygon(union_all(solid).buffer(60).buffer(-60).exterior)
    base = f'<path d="{path(list(shape.exterior.coords), True)}" fill="@edge@"/>'
    return Art(base + body + commits + unicorn(*logo, weight=13), horn(*logo), extra={'shape': shape})
