#!/usr/bin/env python3
"""Deterministic pixel-texture generator for Rubblekin (task T-211).

Python 3 standard library only (no third-party packages, no image libraries).
Run from any working directory:

    python3 tools/assetgen/generate_textures.py

The script resolves the project root as the parent of ``tools/`` and writes
opaque 32x32 RGBA PNG tiles plus one 128x32 shimmer sheet into ``<root>/assets/textures``.
All randomness comes from ``random.Random`` instances seeded with SHA-256 of
``SEED`` + tile name, so repeated runs are byte-identical.
"""
import hashlib
import math
import os
import random
import struct
import zlib

SEED = 2112027
TILE = 32
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT_DIR = os.path.join(ROOT, "assets", "textures")

# ---------------------------------------------------------------------------
# Palettes (fixed RGB triples; every planetoid palette has exactly 16 colors)
# ---------------------------------------------------------------------------


def hx(value):
    """'#rrggbb' -> (r, g, b)."""
    value = value.lstrip("#")
    return (int(value[0:2], 16), int(value[2:4], 16), int(value[4:6], 16))


# Shared role names for the four planetoid palettes:
#   deep..lightest      : 8-step body ramp (dark -> light)
#   accent_dark..bright : 4-step accent family A
#   alt_dark..bright    : 4-step accent family B
PALETTES = {
    # Greys, pale tan, dull blue shadows.
    "grey_dust_moon": {
        "deep": hx("22242c"), "shadow": hx("2e323d"),
        "dark": hx("3b4050"), "mid_dark": hx("4a5061"),
        "mid": hx("5c6374"), "mid_light": hx("727988"),
        "light": hx("8b919b"), "lightest": hx("aeb1b4"),
        "accent_dark": hx("7d7461"), "accent": hx("a39a83"),
        "accent_light": hx("c6bda5"), "accent_bright": hx("e4e0cf"),
        "alt_dark": hx("2a3342"), "alt": hx("3d4a60"),
        "alt_light": hx("53657e"), "alt_bright": hx("6d829c"),
    },
    # Deep violet and teal rock, bright cyan crystal veins.
    "crystal_world": {
        "deep": hx("0e0a22"), "shadow": hx("17112f"),
        "dark": hx("221846"), "mid_dark": hx("2d205f"),
        "mid": hx("3b2a7b"), "mid_light": hx("4f389e"),
        "light": hx("674dc2"), "lightest": hx("8a6ee6"),
        "accent_dark": hx("14717d"), "accent": hx("1fb0bb"),
        "accent_light": hx("5fe4e6"), "accent_bright": hx("c8fdf8"),
        "alt_dark": hx("0b2730"), "alt": hx("123e49"),
        "alt_light": hx("1b5b65"), "alt_bright": hx("29838a"),
    },
    # Bone white, ochre, rust.
    "bone_ruin_world": {
        "deep": hx("231710"), "shadow": hx("322218"),
        "dark": hx("44301f"), "mid_dark": hx("5a3e28"),
        "mid": hx("724f31"), "mid_light": hx("8d643e"),
        "light": hx("aa8053"), "lightest": hx("c8a273"),
        "accent_dark": hx("8c8165"), "accent": hx("b0a585"),
        "accent_light": hx("d5cbae"), "accent_bright": hx("f4eddb"),
        "alt_dark": hx("6b3719"), "alt": hx("983f1f"),
        "alt_light": hx("c9782f"), "alt_bright": hx("e3a844"),
    },
    # Dark basalt, cold steel, warning red accents.
    "finale": {
        "deep": hx("0a0c11"), "shadow": hx("11141b"),
        "dark": hx("191e27"), "mid_dark": hx("232a35"),
        "mid": hx("2f3846"), "mid_light": hx("3f4a5b"),
        "light": hx("536074"), "lightest": hx("6c7a8e"),
        "accent_dark": hx("4b596b"), "accent": hx("738298"),
        "accent_light": hx("a0aebe"), "accent_bright": hx("d0d9e5"),
        "alt_dark": hx("531116"), "alt": hx("871a21"),
        "alt_light": hx("bb2b2a"), "alt_bright": hx("ea5c3c"),
    },
}

# Rubblekin hero stone: warm browns/ochres/tans + friendly green/gold glow.
RUBBLEKIN_PALETTE = {
    "deep": hx("2a1c14"), "shadow": hx("3f2c1d"), "dark": hx("573b25"),
    "mid_dark": hx("6f4d2c"), "mid": hx("8a6336"), "mid_light": hx("a57c45"),
    "light": hx("c09757"), "lightest": hx("dbb77c"), "hi": hx("f2d8a4"),
    "green_dark": hx("356b26"), "green": hx("5aa233"),
    "green_light": hx("9adc4b"), "green_bright": hx("d8f78e"),
    "gold_dark": hx("a8781a"), "gold": hx("e0ac2e"),
    "gold_bright": hx("ffdc5c"),
}

# Shared 16-color shimmer palette (frames + sheet all draw from this set).
SHIMMER_PALETTE = {
    "n0": hx("081422"), "n1": hx("0e2036"), "n2": hx("16324e"),
    "n3": hx("1f4a66"), "deep_teal": hx("123a50"), "aqua_deep": hx("0c2638"),
    "teal": hx("2c7688"), "cyan": hx("46b6c7"), "cyan_light": hx("7fe4ed"),
    "cyan_white": hx("c6fbfd"), "white": hx("ffffff"),
    "gold_dark": hx("6b4a16"), "gold": hx("b8861f"),
    "gold_light": hx("f0be3c"), "gold_pale": hx("ffe58a"),
    "steel": hx("4c8ea0"),
}

# ---------------------------------------------------------------------------
# Deterministic RNG + tiny pixel canvas
# ---------------------------------------------------------------------------


def rng_for(name):
    """Deterministic RNG per tile; never uses Python's salted hash()."""
    digest = hashlib.sha256(("%d:%s" % (SEED, name)).encode("utf-8")).digest()
    return random.Random(int.from_bytes(digest[:8], "big"))


class Canvas:
    """32x32 grid of palette keys. Coordinates wrap toroidally (seamless tiles)."""

    def __init__(self, fill):
        self.w = self.h = TILE
        self.px = [[fill] * self.w for _ in range(self.h)]

    def set(self, x, y, key):
        self.px[y % self.h][x % self.w] = key

    def get(self, x, y):
        return self.px[y % self.h][x % self.w]

    def rect(self, x, y, w, h, key):
        for yy in range(y, y + h):
            for xx in range(x, x + w):
                self.px[yy % self.h][xx % self.w] = key

    def hline(self, x, y, w, key):
        self.rect(x, y, w, 1, key)

    def vline(self, x, y, h, key):
        self.rect(x, y, 1, h, key)

    def keys_used(self):
        return {k for row in self.px for k in row}

    def rows(self, palette):
        return [[palette[k] for k in row] for row in self.px]


# ---------------------------------------------------------------------------
# Drawing helpers (all hard-edged, palette-index based; no blending)
# ---------------------------------------------------------------------------


def torus_d2(x, y, px, py, size=TILE):
    dx = abs(x - px)
    dy = abs(y - py)
    dx = min(dx, size - dx)
    dy = min(dy, size - dy)
    return dx * dx + dy * dy


def voronoi(rng, count):
    """Chunky faceted cells on a 32x32 torus. Returns (seeds, owner_grid)."""
    seeds = [(rng.randrange(TILE), rng.randrange(TILE)) for _ in range(count)]
    owner = [[0] * TILE for _ in range(TILE)]
    for y in range(TILE):
        for x in range(TILE):
            best_i, best_d = 0, 1 << 30
            for i, (px, py) in enumerate(seeds):
                d = torus_d2(x, y, px, py)
                if d < best_d:
                    best_i, best_d = i, d
            owner[y][x] = best_i
    return seeds, owner


def owner_at(owner, x, y):
    return owner[y % TILE][x % TILE]


def draw_line(c, x0, y0, x1, y1, key):
    """Integer Bresenham line; Canvas handles wrapping."""
    dx = abs(x1 - x0)
    sx = 1 if x0 < x1 else -1
    dy = -abs(y1 - y0)
    sy = 1 if y0 < y1 else -1
    err = dx + dy
    while True:
        c.set(x0, y0, key)
        if x0 == x1 and y0 == y1:
            break
        e2 = 2 * err
        if e2 >= dy:
            err += dy
            x0 += sx
        if e2 <= dx:
            err += dx
            y0 += sy


def draw_path(c, pts, key):
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        draw_line(c, x0, y0, x1, y1, key)


def jagged_path(rng, x, y, steps, dirs):
    pts = [(x, y)]
    for _ in range(steps):
        dx, dy = rng.choice(dirs)
        x += dx
        y += dy
        pts.append((x, y))
    return pts


def fill_disc(c, cx, cy, r, key):
    for y in range(cy - r, cy + r + 1):
        for x in range(cx - r, cx + r + 1):
            if (x - cx) ** 2 + (y - cy) ** 2 <= r * r:
                c.set(x, y, key)


def scatter(c, rng, n, keys, region=None, size=1):
    """Scatter small pixel clusters (size x size) inside an optional box."""
    for _ in range(n):
        x = rng.randrange(TILE) if region is None else rng.randrange(region[0], region[0] + region[2])
        y = rng.randrange(TILE) if region is None else rng.randrange(region[1], region[1] + region[3])
        c.rect(x, y, size, size, rng.choice(keys))


def point_in_poly(px, py, poly):
    inside = False
    n = len(poly)
    j = n - 1
    for i in range(n):
        xi, yi = poly[i]
        xj, yj = poly[j]
        if (yi > py) != (yj > py) and px < (xj - xi) * (py - yi) / (yj - yi) + xi:
            inside = not inside
        j = i
    return inside


def luminance(palette, grid_keys):
    total = 0.0
    for row in grid_keys:
        for key in row:
            r, g, b = palette[key]
            total += 0.2126 * r + 0.7152 * g + 0.0722 * b
    return total / (TILE * TILE)


# ---------------------------------------------------------------------------
# PNG encoder (stdlib zlib/struct only, deterministic bytes, no metadata)
# ---------------------------------------------------------------------------


def _chunk(tag, data):
    crc = zlib.crc32(tag + data) & 0xFFFFFFFF
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)


def encode_png(width, height, rgb_rows):
    """rgb_rows: list of `height` rows, each a list of `width` (r, g, b) tuples."""
    raw = bytearray()
    for row in rgb_rows:
        raw.append(0)  # filter type 0 (None)
        for (r, g, b) in row:
            raw.extend((r, g, b, 255))  # fully opaque RGBA
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + _chunk(b"IHDR", ihdr)
        + _chunk(b"IDAT", zlib.compress(bytes(raw), 9))
        + _chunk(b"IEND", b"")
    )


# ---------------------------------------------------------------------------
# Planetoid tile 1: surface rock (walkable outer crust, faceted chunky cells)
# ---------------------------------------------------------------------------

SURFACE_CELL_TONES = {
    "grey_dust_moon": [
        ("mid", "light", "mid_dark"), ("mid_light", "lightest", "mid"),
        ("mid_dark", "mid", "dark"), ("light", "lightest", "mid_light"),
    ],
    "crystal_world": [
        ("mid", "light", "dark"), ("mid_light", "lightest", "mid_dark"),
        ("mid_dark", "mid", "shadow"), ("alt", "alt_bright", "alt_dark"),
        ("alt_light", "lightest", "alt"), ("alt_dark", "alt", "deep"),
    ],
    "bone_ruin_world": [
        ("mid", "mid_light", "mid_dark"), ("mid_light", "light", "mid"),
        ("mid_dark", "mid", "dark"), ("light", "lightest", "mid_light"),
        ("alt_light", "alt_bright", "alt"), ("mid", "alt_light", "alt_dark"),
    ],
    "finale": [
        ("mid_dark", "mid_light", "dark"), ("mid", "light", "mid_dark"),
        ("dark", "mid", "shadow"), ("mid_light", "lightest", "mid"),
        ("shadow", "mid_dark", "deep"),
    ],
}

# Cells in a surface tile that prefer accent/alt palettes (rest use body ramp).
SURFACE_ACCENT_CELLS = {
    "grey_dust_moon": set(),
    "crystal_world": {3, 4, 5},
    "bone_ruin_world": {4, 5},
    "finale": set(),
}


def faceted_base(c, rng, n_cells, tones, accent_cells, rim_hi, rim_lo):
    """Fill canvas with Voronoi rock facets: lit upper-left, shaded lower-right,
    hard 1px rim highlights/shadows at facet boundaries."""
    seeds, owner = voronoi(rng, n_cells)
    chosen = []
    for i in range(n_cells):
        if i in accent_cells:
            chosen.append(tones[rng.randrange(len(tones) - 2, len(tones))])
        else:
            chosen.append(tones[rng.randrange(0, max(1, len(tones) - 2))])
    for y in range(TILE):
        for x in range(TILE):
            o = owner[y][x]
            base, hi, lo = chosen[o]
            px, py = seeds[o]
            dx = (x - px + 16) % TILE - 16
            dy = (y - py + 16) % TILE - 16
            lit = -dx - dy
            key = hi if lit > 3 else lo if lit < -4 else base
            if owner_at(owner, x + 1, y) != o or owner_at(owner, x, y + 1) != o:
                key = rim_lo
            elif owner_at(owner, x - 1, y) != o or owner_at(owner, x, y - 1) != o:
                key = rim_hi
            c.set(x, y, key)
    return owner


def crack(c, rng, x, y, steps, dirs, key, glint_key=None):
    """Jagged crack line with optional offset chipped-edge highlight."""
    pts = jagged_path(rng, x, y, steps, dirs)
    if glint_key:
        draw_path(c, [(px + 1, py + 1) for px, py in pts], glint_key)
    draw_path(c, pts, key)
    return pts


def gen_surface_rock(pal, rng, style):
    cells = {"grey_dust_moon": 10, "crystal_world": 9, "bone_ruin_world": 10, "finale": 12}[style]
    c = Canvas("mid")
    owner = faceted_base(
        c, rng, cells, SURFACE_CELL_TONES[style], SURFACE_ACCENT_CELLS[style],
        rim_hi="lightest", rim_lo="dark",
    )

    if style == "grey_dust_moon":
        # Two impact craters with lit rims and dull-blue shadow bowls.
        for (cx, cy, r) in ((rng.randrange(TILE), rng.randrange(TILE), 4),
                            (rng.randrange(TILE), rng.randrange(TILE), 2)):
            for y in range(cy - r - 1, cy + r + 2):
                for x in range(cx - r - 1, cx + r + 2):
                    dx, dy = x - cx, y - cy
                    d2 = dx * dx + dy * dy
                    if (r * r) < d2 <= (r + 1) * (r + 1):
                        c.set(x, y, "accent_light" if dx + dy <= 0 else "mid_dark")
                    elif d2 <= r * r:
                        c.set(x, y, "alt" if r > 2 else "alt_light")
                    if r > 2 and d2 <= max(1, (r - 1) * (r - 1)):
                        c.set(x, y, "alt_dark")
                    if r > 2 and d2 <= 2 and dx + dy > 0:
                        c.set(x, y, "deep")
            c.set(cx - r + 1, cy - 1, "accent")  # tiny inner shelf glint
        # Dust drifts (pale tan), blue-shadow pits and brightest dust motes.
        scatter(c, rng, 7, ["accent", "accent_dark"], size=2)
        scatter(c, rng, 9, ["accent_light", "accent_dark", "accent"])
        scatter(c, rng, 7, ["alt", "alt_dark", "alt_light"])
        crack(c, rng, rng.randrange(TILE), rng.randrange(TILE), 14,
              [(1, 0), (0, 1), (1, 1), (1, -1)], "deep", glint_key="light")
        crack(c, rng, rng.randrange(TILE), rng.randrange(TILE), 9,
              [(1, 0), (0, 1), (-1, 1)], "deep", glint_key="light")
        scatter(c, rng, 5, ["accent_bright"])

    elif style == "crystal_world":
        crack(c, rng, rng.randrange(TILE), rng.randrange(TILE), 14,
              [(1, 1), (1, 0), (0, 1)], "deep")
        # Bright cyan crystal veins: dark teal outline, cyan core, white-hot nodes.
        for _ in range(3):
            diag = rng.choice([[(1, 1), (1, 1), (1, 0)], [(1, -1), (1, -1), (1, 0)]])
            pts = jagged_path(rng, rng.randrange(TILE), rng.randrange(TILE), 20, diag)
            for (x, y) in pts:
                for ox, oy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    c.set(x + ox, y + oy, "accent_dark")
            for i, (x, y) in enumerate(pts):
                c.set(x, y, "accent_light" if i % 4 == 2 else "accent")
            for i in (3, 9, 15):
                c.set(pts[i][0], pts[i][1], "accent_bright")
            bx, by = pts[7]
            for (dx, dy) in ((1, 1), (2, 2), (3, 2)):
                c.set(bx + dx, by + dy, "accent")
                c.set(bx + dx + 1, by + dy, "accent_dark")
            c.set(bx + 3, by + 1, "accent_bright")
        # Small crystal buds.
        for _ in range(2):
            gx, gy = rng.randrange(TILE), rng.randrange(TILE)
            c.set(gx, gy - 2, "accent_light")
            c.hline(gx - 1, gy - 1, 3, "accent")
            c.hline(gx - 2, gy, 5, "accent_dark")
            c.set(gx, gy, "accent_bright")
            c.set(gx, gy + 1, "accent")

    elif style == "bone_ruin_world":
        # Rust fissures.
        crack(c, rng, rng.randrange(TILE), rng.randrange(TILE), 14,
              [(1, 1), (1, 0), (0, 1)], "alt_dark", glint_key="mid_light")
        crack(c, rng, rng.randrange(TILE), rng.randrange(TILE), 12,
              [(1, -1), (1, 0), (0, 1)], "alt")
        # Embedded bone shards: dark outline, bone body, bright core strip.
        for _ in range(3):
            cx, cy = rng.randrange(TILE), rng.randrange(TILE)
            ang = rng.choice([0.7, -0.7, 0.5, -0.5])
            half_len, thick = rng.choice([3.5, 4.5]), 1.15
            ux, uy = math.cos(ang), math.sin(ang)
            vx, vy = -uy, ux
            for extra, key in ((-0.85, "accent_dark"), (0.0, "accent_light"), (0.8, "accent_bright")):
                th = max(0.3, thick - extra)
                poly = []
                for su, sv in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                    a = su * (half_len - extra)
                    b = sv * th
                    poly.append((cx + ux * a + vx * b, cy + uy * a + vy * b))
                for y in range(int(cy - 9), int(cy + 10)):
                    for x in range(int(cx - 9), int(cx + 10)):
                        if point_in_poly(x + 0.5, y + 0.5, poly):
                            c.set(x, y, key)
        # Ochre / rust chips.
        scatter(c, rng, 8, ["alt_light", "alt_bright", "alt_light"])
        scatter(c, rng, 6, ["alt", "alt_dark"])
        scatter(c, rng, 5, ["accent", "accent_dark"], size=2)

    else:  # finale
        # Basalt cracks plus one glowing warning-red fissure.
        crack(c, rng, rng.randrange(TILE), rng.randrange(TILE), 15,
              [(1, 1), (1, 0), (0, 1)], "deep", glint_key="mid_light")
        pts = crack(c, rng, rng.randrange(TILE), rng.randrange(TILE), 16,
                    [(1, 1), (1, 0), (0, 1), (1, -1)], "alt_dark")
        for i, (x, y) in enumerate(pts):
            if i % 3 == 1:
                c.set(x, y, "alt")
            elif i in (6, 7, 13):
                c.set(x, y, "alt_light")
        c.set(pts[9][0], pts[9][1], "alt_bright")
        # Cold steel ore chips and rivets.
        for _ in range(4):
            x, y = rng.randrange(TILE), rng.randrange(TILE)
            c.rect(x, y, 2, 2, "accent")
            c.set(x, y, "accent_light")
            c.set(x + 1, y + 1, "accent_dark")
        for _ in range(2):
            x, y = rng.randrange(TILE), rng.randrange(TILE)
            c.set(x, y, "accent_bright")
            for ox, oy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                c.set(x + ox, y + oy, "accent_light")
            for ox, oy in ((1, 1), (-1, -1), (1, -1), (-1, 1)):
                c.set(x + ox, y + oy, "accent_dark")
        scatter(c, rng, 6, ["accent_dark", "mid_light"])
    return c


# ---------------------------------------------------------------------------
# Planetoid tile 2: inner rock (darker carved-hole rock)
# ---------------------------------------------------------------------------

INNER_CELL_TONES = {
    "grey_dust_moon": [
        ("dark", "mid_dark", "shadow"), ("shadow", "dark", "deep"),
        ("dark", "mid_dark", "deep"), ("mid_dark", "mid", "shadow"),
        ("shadow", "alt", "deep"),
    ],
    "crystal_world": [
        ("dark", "mid_dark", "deep"), ("shadow", "dark", "deep"),
        ("mid_dark", "mid", "dark"), ("alt_dark", "alt", "deep"),
        ("shadow", "mid_dark", "deep"),
    ],
    "bone_ruin_world": [
        ("dark", "mid_dark", "shadow"), ("shadow", "dark", "deep"),
        ("mid_dark", "mid", "dark"), ("alt_dark", "alt", "deep"),
        ("shadow", "dark", "deep"),
    ],
    "finale": [
        ("dark", "mid_dark", "shadow"), ("shadow", "dark", "deep"),
        ("mid_dark", "mid", "dark"), ("shadow", "mid_dark", "deep"),
        ("deep", "shadow", "deep"),
    ],
}


def carved_hole(c, cx, cy, r, rim_hi, bowl, core):
    """Recessed carved hollow: lit upper-left rim, deep shadow bowl."""
    for y in range(cy - r - 1, cy + r + 2):
        for x in range(cx - r - 1, cx + r + 2):
            dx, dy = x - cx, y - cy
            d2 = dx * dx + dy * dy
            if (r * r) < d2 <= (r + 1) * (r + 1):
                c.set(x, y, rim_hi if dx + dy <= 0 else core)
            elif d2 <= r * r:
                c.set(x, y, bowl)
            if d2 <= max(1, (r - 1) * (r - 1)) - 1:
                c.set(x, y, core)


def gen_inner_rock(pal, rng, style):
    c = Canvas("deep")
    n = 14
    faceted_base(c, rng, n, INNER_CELL_TONES[style], set(),
                 rim_hi="mid_dark", rim_lo="deep")

    # Four carved hollows, kept apart with a simple rejection loop.
    holes = []
    tries = 0
    while len(holes) < 4 and tries < 200:
        tries += 1
        hx_, hy_ = rng.randrange(TILE), rng.randrange(TILE)
        if any(torus_d2(hx_, hy_, ox, oy) < 8 * 8 for ox, oy, _ in holes):
            continue
        holes.append((hx_, hy_, rng.choice([2, 3, 3, 4])))
    for i, (hx_, hy_, r) in enumerate(holes):
        carved_hole(c, hx_, hy_, r, "mid_dark" if i % 2 else "dark", "shadow", "deep")

    if style == "grey_dust_moon":
        # Dull blue shadow pockets + pale dust settled in hollows.
        for (hx_, hy_, r) in holes[:2]:
            c.hline(hx_ - r + 1, hy_ + r - 1, 3, "alt_dark")
            c.set(hx_ - r + 2, hy_ + r - 1, "alt")
        for _ in range(3):
            x, y = rng.randrange(TILE), rng.randrange(TILE)
            c.set(x, y, "alt_dark")
            c.set(x + 1, y, "alt")
            c.set(x + 1, y + 1, "accent_dark")
            c.set(x + 2, y + 1, "accent")
        crack(c, rng, rng.randrange(TILE), rng.randrange(TILE), 13,
              [(1, 1), (1, 0), (0, 1), (1, -1)], "deep", glint_key="mid_dark")
        for (hx_, hy_, r) in holes:
            c.set(hx_ - 1, hy_ - 1, "accent_light")
        scatter(c, rng, 6, ["accent_dark", "light"])

    elif style == "crystal_world":
        # Dim teal seams and small cyan glints inside hollows.
        crack(c, rng, rng.randrange(TILE), rng.randrange(TILE), 16,
              [(1, 1), (1, 0), (0, 1)], "alt_dark", glint_key="alt")
        for (hx_, hy_, r) in holes:
            c.set(hx_ - 1, hy_ - 1, "accent_dark")
            c.set(hx_, hy_ - 1, "accent")
            c.set(hx_ - 1, hy_, "accent_light")
            c.set(hx_ + 1, hy_ + 1, "accent_bright")
            c.set(hx_ - 2, hy_ + 1, "alt_light")
        for _ in range(3):
            x, y = rng.randrange(TILE), rng.randrange(TILE)
            c.hline(x, y, 3, "alt_dark")
            c.hline(x + 1, y - 1, 2, "alt")
            c.set(x + 2, y - 1, "alt_light")
            c.set(x + 3, y, "accent_dark")
        scatter(c, rng, 4, ["accent", "accent_light"])

    elif style == "bone_ruin_world":
        # Rust seams and bone chips wedged in the hollows.
        crack(c, rng, rng.randrange(TILE), rng.randrange(TILE), 15,
              [(1, 1), (1, -1), (1, 0)], "alt_dark", glint_key="mid_dark")
        for (hx_, hy_, r) in holes:
            c.set(hx_ - 1, hy_, "accent_dark")
            c.set(hx_, hy_, "accent")
            c.set(hx_, hy_ - 1, "accent_light")
            c.set(hx_ + 1, hy_ - 1, "accent_bright")
            c.set(hx_ + 1, hy_ + 1, "alt")
        for _ in range(3):
            x, y = rng.randrange(TILE), rng.randrange(TILE)
            c.rect(x, y, 2, 1, "alt")
            c.set(x, y, "alt_dark")
            c.set(x + 1, y, "alt_light")
        scatter(c, rng, 5, ["accent_dark", "mid"])

    else:  # finale
        # Steel ore flecks and smouldering red embers in the hollows.
        crack(c, rng, rng.randrange(TILE), rng.randrange(TILE), 14,
              [(1, 1), (1, 0), (0, 1)], "deep", glint_key="dark")
        for (hx_, hy_, r) in holes[:3]:
            c.set(hx_, hy_ + 1, "alt_dark")
            c.set(hx_ + 1, hy_ + 1, "alt")
            c.set(hx_, hy_ + 2, "alt_light")
            c.set(hx_ - 1, hy_ - 1, "accent_dark")
            c.set(hx_ - 2, hy_ - 1, "accent")
        for _ in range(3):
            x, y = rng.randrange(TILE), rng.randrange(TILE)
            c.set(x, y, "accent_dark")
            c.set(x + 1, y, "accent")
            c.set(x + 1, y - 1, "accent_light")
            c.set(x + 2, y, "mid_light")
        scatter(c, rng, 4, ["accent_dark", "mid"])
    return c


# ---------------------------------------------------------------------------
# Planetoid tile 3: ruin stone (constructed broken masonry, running bond)
# ---------------------------------------------------------------------------

# Each block spec: (face, top/left highlight, bottom/right shade, dither tone)
RUIN_BLOCK_SPECS = {
    "grey_dust_moon": [
        ("mid", "light", "mid_dark", "mid_light"),
        ("mid_light", "lightest", "mid", "mid_dark"),
        ("accent", "accent_light", "accent_dark", "accent_dark"),
        ("mid_dark", "mid", "dark", "alt"),
    ],
    "crystal_world": [
        ("mid", "light", "dark", "mid_light"),
        ("mid_light", "lightest", "mid", "mid"),
        ("alt", "alt_bright", "alt_dark", "alt_light"),
        ("mid_dark", "mid_light", "dark", "mid"),
    ],
    "bone_ruin_world": [
        ("mid_light", "light", "mid", "mid_dark"),
        ("accent", "accent_light", "accent_dark", "accent_light"),
        ("accent_light", "accent_bright", "accent", "accent"),
        ("alt_light", "alt_bright", "alt", "alt"),
        ("mid", "mid_light", "mid_dark", "mid_dark"),
    ],
    "finale": [
        ("mid", "light", "mid_dark", "mid_light"),
        ("accent_dark", "accent", "dark", "mid_dark"),
        ("mid_dark", "mid_light", "dark", "dark"),
        ("accent_dark", "accent_light", "mid_dark", "mid_dark"),
    ],
}

# 8 blocks in course order (course 0 block 0, course 0 block 1, ...).
RUIN_BLOCK_PATTERN = {
    "grey_dust_moon": [0, 2, 1, 3, 0, 1, 2, 0],
    "crystal_world": [0, 2, 1, 3, 2, 0, 3, 1],
    "bone_ruin_world": [1, 3, 2, 0, 1, 2, 4, 3],
    "finale": [0, 1, 2, 3, 1, 0, 3, 2],
}


def block_origin(idx):
    """Block index 0..7 -> (x0, y0) top-left of its 16x8 cell."""
    course, blk = divmod(idx, 2)
    offset = 0 if course % 2 == 0 else 8
    return (offset + blk * 16) % TILE, course * 8


def draw_ruin_block(c, rng, x0, y0, spec):
    face, hi, lo, dither = spec
    c.rect(x0, y0, 16, 8, face)
    # mortar joints: 1px on the top row and left column of the block cell
    c.hline(x0, y0, 16, "deep")
    c.vline(x0, y0, 8, "deep")
    # blocky diagonal dither + 2x2 chip spots
    for yy in range(y0 + 2, y0 + 6):
        for xx in range(x0 + 2, x0 + 14):
            if ((xx - x0) + (yy - y0)) % 5 == 0:
                c.set(xx, yy, dither)
            elif ((xx - x0) * 2 + (yy - y0)) % 11 == 0:
                c.set(xx, yy, dither)
    for _ in range(rng.choice([1, 2])):
        px = x0 + rng.randrange(3, 12)
        py = y0 + rng.randrange(2, 5)
        c.set(px, py, dither)
        c.set(px + 1, py, dither)
    # bevel: lit top/left edge, shaded bottom/right edge
    c.hline(x0 + 1, y0 + 1, 14, hi)
    c.vline(x0 + 1, y0 + 1, 6, hi)
    c.hline(x0 + 1, y0 + 6, 14, lo)
    c.vline(x0 + 14, y0 + 1, 6, lo)
    c.set(x0 + 14, y0 + 6, "deep")
    # worn chips in the bevel
    for _ in range(rng.choice([1, 2])):
        px = x0 + rng.randrange(3, 12)
        c.set(px, y0 + 1, lo)
    # hairline crack in some blocks
    if rng.random() < 0.6:
        px = x0 + rng.randrange(4, 12)
        py = y0 + 1
        for _ in range(rng.randrange(3, 6)):
            c.set(px, py, "deep" if rng.random() < 0.4 else lo)
            py += 1
            px += rng.choice([-1, 0, 0, 1])


def carve_notch(c, x0, y0, corner, size):
    """Knock a jagged dark chunk out of a block corner (broken masonry)."""
    face_x0, face_y0, face_w, face_h = x0 + 1, y0 + 1, 14, 6
    for i in range(size):
        run = size - i
        if run <= 0:
            continue
        for j in range(run):
            if corner == "tr":
                xx, yy = face_x0 + face_w - 1 - j, face_y0 + i
            elif corner == "bl":
                xx, yy = face_x0 + j, face_y0 + face_h - 1 - i
            elif corner == "br":
                xx, yy = face_x0 + face_w - 1 - j, face_y0 + face_h - 1 - i
            else:  # tl
                xx, yy = face_x0 + j, face_y0 + i
            c.set(xx, yy, "deep" if (i == 0 or j == run - 1) else "shadow")
    # chipped light lip beside the break
    if corner == "tr":
        c.set(face_x0 + face_w - size - 1, face_y0 + 1, "mid_light")
    elif corner == "bl":
        c.set(face_x0 + 1, face_y0 + face_h - size - 1, "mid_light")


def gen_ruin_stone(pal, rng, style):
    c = Canvas("deep")
    specs = RUIN_BLOCK_SPECS[style]
    pattern = RUIN_BLOCK_PATTERN[style]
    for idx in range(8):
        x0, y0 = block_origin(idx)
        draw_ruin_block(c, rng, x0, y0, specs[pattern[idx]])

    # One or two broken corners with knocked-out masonry.
    for idx in rng.sample(range(8), 2):
        x0, y0 = block_origin(idx)
        carve_notch(c, x0, y0, rng.choice(["tr", "tr", "bl", "br"]), rng.choice([3, 4]))

    if style == "grey_dust_moon":
        # Loose pale chips and dull-blue shadow stones in the joints.
        scatter(c, rng, 6, ["accent_bright", "accent_light", "accent"])
        for _ in range(4):
            x, y = rng.randrange(TILE), rng.randrange(TILE)
            c.rect(x, y, 2, 1, "alt")
            c.set(x + 1, y, "alt_light")
            c.set(x, y + 1, "alt_dark")

    elif style == "crystal_world":
        # Cyan crystals sprouting from mortar joints.
        for (jx, jy) in ((16, 8), (24, 24), (9, 17)):
            c.set(jx, jy - 2, "accent_light")
            c.set(jx - 1, jy - 1, "accent")
            c.set(jx, jy - 1, "accent_light")
            c.set(jx + 1, jy - 1, "accent_dark")
            c.hline(jx - 2, jy, 5, "accent_dark")
            c.set(jx - 1, jy, "accent")
            c.set(jx, jy, "accent_bright")
            c.set(jx + 1, jy, "accent")
            c.set(jx, jy + 1, "accent_dark")
        crack(c, rng, 8, 9, 8, [(1, 0), (1, 1), (0, 1)], "accent")
        scatter(c, rng, 4, ["accent_bright", "accent_light", "accent"])

    elif style == "bone_ruin_world":
        # Rust drips down from joints and loose bone chips.
        for _ in range(3):
            x = rng.randrange(TILE)
            y = rng.randrange(TILE)
            for k in range(rng.randrange(3, 6)):
                c.set(x, y + k, "alt_dark" if k == 0 else "alt" if k < 3 else "alt_light")
                if k == 1:
                    c.set(x + 1, y + k, "alt_dark")
        crack(c, rng, 5, 12, 9, [(1, 1), (1, 0), (0, 1)], "alt")
        scatter(c, rng, 6, ["accent_bright", "accent_light"])

    else:  # finale
        # Steel rivets on steel plates, red warning stripe on one basalt block.
        for idx in range(8):
            x0, y0 = block_origin(idx)
            spec = specs[pattern[idx]]
            if spec[0].startswith("accent"):
                for (rx, ry) in ((x0 + 3, y0 + 2), (x0 + 12, y0 + 2)):
                    c.set(rx, ry, "accent_bright")
                    c.set(rx, ry + 1, "mid_dark")
        wx, wy = block_origin(4)
        c.hline(wx + 2, wy + 3, 12, "alt_dark")
        c.hline(wx + 2, wy + 4, 12, "alt")
        c.hline(wx + 3, wy + 5, 11, "alt_light")
        c.set(wx + 3, wy + 4, "alt_bright")
        c.set(wx + 8, wy + 4, "alt_bright")
        c.set(wx + 13, wy + 5, "alt_bright")
        c.vline(wx + 6, wy + 2, 3, "alt")  # paint run
        c.set(wx + 6, wy + 1, "alt_light")
    return c


# ---------------------------------------------------------------------------
# Planetoid tile 4: rubble cube (loose faceted iso cubes, lighter than ground)
# ---------------------------------------------------------------------------

CUBE_TONES = {
    "grey_dust_moon": [
        dict(top="light", top_hi="lightest", left="mid_light", left_hi="light",
             right="mid", right_lo="mid_dark", outline="deep", speck="lightest", crack="dark"),
        dict(top="accent_light", top_hi="accent_bright", left="accent", left_hi="accent_light",
             right="accent_dark", right_lo="mid", outline="deep", speck="accent_bright", crack="alt_dark"),
        dict(top="lightest", top_hi="lightest", left="light", left_hi="lightest",
             right="mid_light", right_lo="mid_dark", outline="deep", speck="accent_bright", crack="mid_dark"),
    ],
    "crystal_world": [
        dict(top="light", top_hi="lightest", left="mid_light", left_hi="light",
             right="mid", right_lo="mid_dark", outline="deep", speck="accent_bright", crack="mid_dark"),
        dict(top="alt_bright", top_hi="accent_light", left="alt_light", left_hi="alt_bright",
             right="alt", right_lo="alt_dark", outline="deep", speck="accent_bright", crack="accent_dark"),
        dict(top="accent_light", top_hi="accent_bright", left="accent", left_hi="accent_light",
             right="accent_dark", right_lo="alt", outline="deep", speck="accent_bright", crack="alt_dark"),
    ],
    "bone_ruin_world": [
        dict(top="accent_light", top_hi="accent_bright", left="accent", left_hi="accent_light",
             right="accent_dark", right_lo="mid_light", outline="deep", speck="accent_bright", crack="alt_dark"),
        dict(top="alt_bright", top_hi="accent_bright", left="alt_light", left_hi="alt_bright",
             right="alt", right_lo="alt_dark", outline="deep", speck="accent_bright", crack="alt_dark"),
        dict(top="lightest", top_hi="accent_bright", left="light", left_hi="lightest",
             right="mid_light", right_lo="mid", outline="deep", speck="accent_bright", crack="mid_dark"),
    ],
    "finale": [
        dict(top="light", top_hi="lightest", left="mid_light", left_hi="light",
             right="mid", right_lo="dark", outline="deep", speck="accent_light", crack="deep"),
        dict(top="accent_light", top_hi="accent_bright", left="accent", left_hi="accent_light",
             right="accent_dark", right_lo="mid_dark", outline="deep", speck="accent_bright", crack="deep"),
        dict(top="lightest", top_hi="lightest", left="light", left_hi="lightest",
             right="mid_light", right_lo="mid", outline="deep", speck="accent_bright", crack="deep"),
    ],
}

# Geometry in draw order (far -> near): (cx, cy, half_width, top_half_height, side_height)
CUBE_GEOMETRY = [
    (10, 9, 8, 4, 10),   # big upper-left cube
    (24, 9, 7, 4, 9),    # upper-right cube
    (16, 21, 8, 4, 6),   # big lower-centre (squat) cube
    (5, 24, 4, 2, 5),    # small lower-left cube
    (28, 22, 4, 2, 5),   # small right cube (wraps 1px to the left edge)
]

# Style-specific cube variants, warning-mark cube, and crumb bed tones.
RUBBLE_STYLE = {
    "grey_dust_moon": dict(
        variants=[2, 1, 1, 2, 2], mark=-1, bg="mid",
        pebbles=["mid_light", "mid", "mid_dark", "dark", "alt", "mid_light"],
        crumbs=["accent_dark", "alt_light"]),
    "crystal_world": dict(
        variants=[0, 1, 2, 1, 0], mark=-1, bg="mid_light",
        pebbles=["mid", "alt_light", "mid_dark", "alt", "light", "mid"],
        crumbs=["accent", "accent_light", "accent_dark"]),
    "bone_ruin_world": dict(
        variants=[0, 1, 2, 0, 0], mark=-1, bg="mid",
        pebbles=["mid_light", "mid_light", "light", "mid", "alt_light", "mid_dark"],
        crumbs=["alt", "alt_light", "accent_dark"]),
    "finale": dict(
        variants=[2, 0, 1, 0, 0], mark=2, bg="mid_dark",
        pebbles=["mid", "dark", "deep", "shadow", "mid_light", "accent_dark"],
        crumbs=["alt", "alt_dark", "accent_light"]),
}


def iso_cube(c, cx, cy, s, hh, h, t, mark=False):
    """Chunky isometric cube: diamond top, lit left face, shaded right face,
    hard pixel outline and stepped facet bevels."""
    w_, e_ = (cx - s, cy), (cx + s, cy)
    n_, s_ = (cx, cy - hh), (cx, cy + hh)
    w2, e2, s2 = (cx - s, cy + h), (cx + s, cy + h), (cx, cy + hh + h)
    top_poly = [n_, e_, s_, w_]
    left_poly = [w_, s_, s2, w2]
    right_poly = [s_, e_, e2, s2]

    def face_at(x, y):
        px, py = x + 0.5, y + 0.5
        if point_in_poly(px, py, top_poly):
            return "top"
        if point_in_poly(px, py, left_poly):
            return "left"
        if point_in_poly(px, py, right_poly):
            return "right"
        return None

    painted = {}
    for y in range(cy - hh - 1, cy + hh + h + 2):
        for x in range(cx - s - 1, cx + s + 2):
            f = face_at(x, y)
            if f:
                painted[(x, y)] = f
    fill = {"top": t["top"], "left": t["left"], "right": t["right"]}
    for (x, y), f in painted.items():
        c.set(x, y, fill[f])
    # Bevels + silhouette outline.
    for (x, y), f in painted.items():
        up = painted.get((x, y - 1))
        down = painted.get((x, y + 1))
        left_n = painted.get((x - 1, y))
        right_n = painted.get((x + 1, y))
        key = None
        if f == "top":
            if up is None or left_n is None:
                key = t["top_hi"]
            elif right_n is None or down is None:
                key = t["outline"]
        elif f == "left":
            if up is None or up == "top":
                key = t["left_hi"]
            elif left_n is None or down is None:
                key = t["outline"]
        else:
            if right_n is None or down is None:
                key = t["outline"]
            elif up is None or up == "top":
                key = t["right_lo"]
                if mark and abs(y - (cy + hh + h // 2 + 1)) <= 1 and x >= cx + 1:
                    key = "alt" if y < cy + hh + h // 2 + 1 else "alt_light"
        if key:
            c.set(x, y, key)
    # Facet specks and hairline cracks, only on interior pixels of each face.
    for (x, y), f in painted.items():
        if any(painted.get((x + ox, y + oy)) != f for ox, oy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
            continue
        if f == "top" and (x * 3 + y * 5) % 7 == 0:
            c.set(x, y, t["speck"])
        elif f == "left" and (x * 2 + y * 3) % 9 == 0:
            c.set(x, y, t["crack"])
        elif f == "right" and (x + y * 3) % 8 == 0:
            c.set(x, y, t["crack"])
        if mark and f == "left" and abs(y - (cy + hh + h // 2)) <= 1 and x < cx - 1:
            c.set(x, y, "alt_light" if y == cy + hh + h // 2 else "alt")
            if x == cx - 3:
                c.set(x, y, "alt_bright")


def gen_rubble_cube(pal, rng, style):
    cfg = RUBBLE_STYLE[style]
    c = Canvas(cfg["bg"])
    # Crumb bed: chunky 2x2 pebbles with a dark notch, plus 1px grit.
    for _ in range(16):
        x, y = rng.randrange(TILE), rng.randrange(TILE)
        c.rect(x, y, 2, 2, rng.choice(cfg["pebbles"]))
        c.set(x + 1, y + 1, rng.choice([cfg["bg"], "deep"]))
    scatter(c, rng, 26, cfg["pebbles"])

    tones = CUBE_TONES[style]
    for i, (cx, cy, s, hh, h) in enumerate(CUBE_GEOMETRY):
        # Hard 1px contact shadow peeking out below/right of each cube.
        for k in range(1, s + 1):
            c.set(cx + k, cy + hh + h + 1, "deep")
        iso_cube(c, cx, cy, s, hh, h, tones[cfg["variants"][i]], mark=(i == cfg["mark"]))

    # Style accent chips on the crumb bed.
    scatter(c, rng, 7, cfg["crumbs"])
    if style == "crystal_world":
        scatter(c, rng, 3, ["accent_bright"])
    return c


# ---------------------------------------------------------------------------
# Rubblekin hero stone (warm rounded boulder with friendly green/gold eyes)
# ---------------------------------------------------------------------------

EYE_ROWS = [
    ".GG.",
    "GYBG",
    "GOLG",
    "GLBG",
    ".GG.",
]
EYE_KEYS = {"G": "green", "L": "green_light", "B": "green_bright",
            "Y": "gold_bright", "O": "gold"}


def gen_rubblekin(rng):
    c = Canvas("dark")
    # Dark cobble backdrop so the friendly warm boulder pops.
    faceted_base(
        c, rng, 13,
        [("dark", "mid_dark", "shadow"), ("mid_dark", "mid", "dark"),
         ("shadow", "dark", "deep"), ("dark", "mid_dark", "shadow")],
        set(), rim_hi="mid_dark", rim_lo="deep",
    )

    cx, cy, rx, ry, power = 16.0, 16.5, 11.6, 11.2, 2.8

    def inside(x, y):
        return (abs(x + 0.5 - cx) / rx) ** power + (abs(y + 0.5 - cy) / ry) ** power <= 1.0

    mask = {(x, y) for y in range(TILE) for x in range(TILE) if inside(x, y)}
    edge = {(x, y) for (x, y) in mask
            if any((x + ox, y + oy) not in mask for ox, oy in ((1, 0), (-1, 0), (0, 1), (0, -1)))}
    inner = mask - edge

    # Hard 5-band diagonal light ramp (no gradients) with a deep outline.
    for (x, y) in sorted(mask):
        if (x, y) in edge:
            c.set(x, y, "deep")
            continue
        s = (x - 15.5) + (y - 16.5)
        if s <= -13.5:
            key = "lightest"
        elif s <= -6.5:
            key = "light"
        elif s <= 1.5:
            key = "mid_light"
        elif s <= 8.5:
            key = "mid"
        else:
            key = "mid_dark"
        c.set(x, y, key)

    # Chunky 2x2 / 3x1 facet patches to break the bands into stone blocks.
    for _ in range(9):
        x0, y0 = rng.randrange(6, 25), rng.randrange(8, 26)
        if x0 + y0 < 31:
            key = rng.choice(["light", "lightest", "hi"])
        else:
            key = rng.choice(["mid_dark", "dark", "shadow"])
        offsets = ((0, 0), (1, 0), (0, 1), (1, 1)) if rng.random() < 0.6 else ((0, 0), (1, 0), (2, 0))
        for ox, oy in offsets:
            if (x0 + ox, y0 + oy) in inner:
                c.set(x0 + ox, y0 + oy, key)
    c.set(8, 9, "hi")
    c.set(9, 9, "hi")
    c.set(8, 10, "hi")
    if (22, 24) in inner:
        c.rect(22, 24, 2, 2, "shadow")

    # Side cracks, kept clear of the face.
    for (sx, sy) in ((6, 13), (24, 14)):
        x, y = sx, sy
        for _ in range(rng.randrange(4, 7)):
            if (x, y) in inner:
                c.set(x, y, "dark" if rng.random() < 0.6 else "shadow")
            x += rng.choice([-1, 1, 0])
            y += 1

    # Moss / warm-gold lichen tufts on the boulder's shoulders.
    for (px, py, key) in ((22, 8, "green_dark"), (23, 8, "green"), (24, 8, "green_light"),
                          (24, 9, "green"), (25, 9, "green_dark"), (23, 7, "gold"),
                          (6, 20, "green_dark"), (5, 21, "green"), (6, 21, "green_light"),
                          (5, 22, "green_dark"), (7, 22, "green"), (4, 20, "gold_bright")):
        c.set(px, py, key)

    # Friendly round eyes: soft green socket halo + bright green eye + gold glint.
    for ex in (10, 18):
        for yy in range(13, 20):
            for xx in range(ex - 1, ex + 5):
                if xx in (ex - 1, ex + 4) and yy in (13, 19):
                    continue
                c.set(xx, yy, "green_dark")
        for ry_, row in enumerate(EYE_ROWS):
            for rx_, ch in enumerate(row):
                if ch != ".":
                    c.set(ex + rx_, 14 + ry_, EYE_KEYS[ch])

    # Gentle golden-green smile.
    for (px, py, key) in ((11, 22, "green_dark"), (20, 22, "green_dark"),
                          (12, 23, "green_dark"), (13, 23, "green"), (14, 23, "green_light"),
                          (15, 23, "gold_bright"), (16, 23, "gold_bright"),
                          (17, 23, "green_light"), (18, 23, "green"), (19, 23, "green_dark")):
        c.set(px, py, key)

    # Forehead rune: small gold diamond star with dark outline.
    for (px, py, key) in ((16, 6, "gold_dark"), (16, 10, "gold_dark"),
                          (14, 8, "gold_dark"), (18, 8, "gold_dark"),
                          (16, 7, "gold"), (15, 8, "gold"), (16, 8, "gold_bright"),
                          (17, 8, "gold"), (16, 9, "gold")):
        c.set(px, py, key)
    return c


# ---------------------------------------------------------------------------
# Rubble-wake shimmer: 4 frames + 128x32 sheet, all from one 16-color palette
# ---------------------------------------------------------------------------


def draw_sparkle(c, cx, cy, arm_h, arm_v, h_cols, v_cols, diag=0, diag_cols=None,
                 core=None, core_hi=None, block_core=False, halo=None, dashed=False):
    """Four-point pixel sparkle: cyan horizontal arms, gold vertical arms,
    optional diagonal glints, bright core and a 1px halo cross."""
    if halo:
        for d in range(1, max(arm_h, arm_v) + 2):
            if d <= arm_h + 1:
                c.set(cx - d, cy, halo)
                c.set(cx + d, cy, halo)
            if d <= arm_v + 1:
                c.set(cx, cy - d, halo)
                c.set(cx, cy + d, halo)
    for d in range(1, arm_h + 1):
        if dashed and d > 2 and d % 2 == 0:
            continue
        k = h_cols[min(len(h_cols) - 1, (d - 1) * len(h_cols) // arm_h)]
        c.set(cx - d, cy, k)
        c.set(cx + d, cy, k)
    for d in range(1, arm_v + 1):
        if dashed and d > 2 and d % 2 == 0:
            continue
        k = v_cols[min(len(v_cols) - 1, (d - 1) * len(v_cols) // arm_v)]
        c.set(cx, cy - d, k)
        c.set(cx, cy + d, k)
    if diag and diag_cols:
        for d in range(1, diag + 1):
            k = diag_cols[min(len(diag_cols) - 1, d - 1)]
            for sx in (-1, 1):
                for sy in (-1, 1):
                    c.set(cx + sx * d, cy + sy * d, k)
    if core:
        if block_core:
            for ox in (-1, 0, 1):
                for oy in (-1, 0, 1):
                    c.set(cx + ox, cy + oy, core)
        else:
            for ox, oy in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, 1), (1, -1), (-1, -1)):
                c.set(cx + ox, cy + oy, core)
        c.set(cx, cy, core_hi or core)


def shimmer_background(c, frame, rng):
    """Opaque night-water backdrop: 4 wavy hard bands with checker dither at the
    seams, plus horizontal glint dashes. Phase shifts 90 degrees per frame."""
    band_keys = ["n0", "n1", "aqua_deep", "n2"]
    shift = frame * 4
    for x in range(TILE):
        wave = int(round(2.6 * math.sin(2.0 * math.pi * (x + shift) / 16.0)))
        for y in range(TILE):
            v = (y + wave) % TILE
            band = v // 8
            pos = v % 8
            key = band_keys[band]
            checker = ((x + y + frame) & 1) == 0
            if pos in (0, 1) and band > 0 and checker:
                key = band_keys[band - 1]
            elif pos in (6, 7) and band < 3 and checker:
                key = band_keys[band + 1]
            c.set(x, y, key)
    # Water glint dashes shifting with the frame.
    for _ in range(7):
        x, y = rng.randrange(TILE), rng.randrange(TILE)
        length = rng.choice([2, 3, 4])
        k = rng.choice(["n3", "deep_teal", "teal", "steel", "deep_teal"])
        c.hline(x, y, length, k)
        c.set(x + length - 1, y, "n3" if k != "steel" else "cyan")


SHIMMER_SPECS = [
    # frame 0: dim, tiny sparkle; small orbiting glints.
    dict(arm_h=3, arm_v=3, diag=1, core="cyan_light", core_hi="cyan_white",
         halo="n3", block_core=False, dashed=False,
         h_cols=["cyan", "cyan_light", "cyan_white"],
         v_cols=["gold", "gold_light", "gold_pale"],
         diag_cols=["steel"]),
    # frame 1: growing.
    dict(arm_h=6, arm_v=6, diag=2, core="cyan_white", core_hi="white",
         halo="teal", block_core=False, dashed=False,
         h_cols=["cyan", "cyan", "cyan_light", "cyan_light", "cyan_white"],
         v_cols=["gold", "gold", "gold_light", "gold_light", "gold_pale"],
         diag_cols=["steel", "cyan"]),
    # frame 2: peak flash, 3x3 white core.
    dict(arm_h=9, arm_v=9, diag=3, core="white", core_hi="white",
         halo="teal", block_core=True, dashed=False,
         h_cols=["cyan", "cyan", "cyan_light", "cyan_light", "cyan_white", "cyan_white", "white"],
         v_cols=["gold", "gold", "gold_light", "gold_light", "gold_light", "gold_pale", "gold_pale"],
         diag_cols=["teal", "cyan", "cyan_white"]),
    # frame 3: fading, expanding dashed halo.
    dict(arm_h=8, arm_v=8, diag=2, core="cyan_light", core_hi="cyan_white",
         halo="deep_teal", block_core=False, dashed=True,
         h_cols=["cyan", "cyan", "cyan_light", "cyan_light", "cyan_light"],
         v_cols=["gold_dark", "gold", "gold", "gold_light", "gold_light"],
         diag_cols=["steel", "teal"]),
]


def gen_shimmer_frame(rng, frame):
    c = Canvas("n0")
    shimmer_background(c, frame, rng)
    spec = SHIMMER_SPECS[frame]
    # Orbiting mini glints rotate clockwise by 90 degrees each frame.
    orbits = [
        # (dx, dy, colour family, arm length, core, core_hi, cols)
        (8, -7, "gold", [1, 2, 3, 2][frame], "gold_pale", "white",
         ["gold", "gold_light", "gold_pale"]),
        (-9, 6, "cyan", [2, 3, 1, 2][frame], "cyan_white", "white",
         ["cyan", "cyan_light", "cyan_white"]),
        (-4, -13, "white", [1, 1, 2, 3][frame], "cyan_light", "white",
         ["cyan", "cyan_light", "cyan_white"]),
    ]
    for (dx, dy, family, arm, core, core_hi, cols) in orbits:
        cx, cy = 15 + dx, 15 + dy
        h_cols = cols if family != "gold" else ["gold_light", "gold_pale"]
        v_cols = cols if family == "gold" else ["steel", "cyan_light"]
        draw_sparkle(c, cx, cy, arm, arm, h_cols, v_cols,
                     diag=1 if arm >= 2 else 0, diag_cols=["cyan_light"] if family == "gold" else ["gold_light"],
                     core=core, core_hi=core_hi)
    # Central star.
    draw_sparkle(c, 15, 15, spec["arm_h"], spec["arm_v"], spec["h_cols"], spec["v_cols"],
                 diag=spec["diag"], diag_cols=spec["diag_cols"],
                 core=spec["core"], core_hi=spec["core_hi"],
                 block_core=spec["block_core"], halo=spec["halo"], dashed=spec["dashed"])
    if frame == 2:
        # Peak flash: extra hot tips on both axes.
        c.set(15 - 10, 15, "cyan_white")
        c.set(15 + 10, 15, "cyan_white")
        c.set(15 - 2, 15, "white")
        c.set(15 + 2, 15, "white")
        c.set(15, 15 - 2, "white")
        c.set(15, 15 + 2, "white")
    elif frame == 0:
        # Sparks just kindling around the core.
        for (px, py) in ((9, 9), (21, 9), (9, 21), (21, 21)):
            c.set(px, py, "cyan")
            c.set(px + 1, py, "gold_light")
    elif frame == 3:
        # Dissipating outer ring glints.
        for (px, py) in ((15, 4), (26, 15), (15, 26), (4, 15)):
            c.set(px, py, "teal")
    return c


# ---------------------------------------------------------------------------
# Registry + PNG writing
# ---------------------------------------------------------------------------

PLANETOID_ORDER = ["grey_dust_moon", "crystal_world", "bone_ruin_world", "finale"]
TILE_GENERATORS = [
    ("surface_rock", gen_surface_rock),
    ("inner_rock", gen_inner_rock),
    ("ruin_stone", gen_ruin_stone),
    ("rubble_cube", gen_rubble_cube),
]
SHIMMER_FRAMES = 4


def build_all():
    """Return {filename: png_bytes} for every deliverable texture."""
    files = {}
    for style in PLANETOID_ORDER:
        pal = PALETTES[style]
        for suffix, fn in TILE_GENERATORS:
            name = "%s_%s" % (style, suffix)
            canvas = fn(pal, rng_for(name), style)
            files[name + ".png"] = encode_png(TILE, TILE, canvas.rows(pal))

    canvas = gen_rubblekin(rng_for("rubblekin_stone"))
    files["rubblekin_stone.png"] = encode_png(TILE, TILE, canvas.rows(RUBBLEKIN_PALETTE))

    frame_rows = []
    for frame in range(SHIMMER_FRAMES):
        name = "rubble_wake_shimmer_%02d" % frame
        canvas = gen_shimmer_frame(rng_for(name), frame)
        rows = canvas.rows(SHIMMER_PALETTE)
        frame_rows.append(rows)
        files[name + ".png"] = encode_png(TILE, TILE, rows)
    sheet_rows = [
        [px for frame in frame_rows for px in frame[y]]
        for y in range(TILE)
    ]
    files["rubble_wake_shimmer_sheet.png"] = encode_png(TILE * SHIMMER_FRAMES, TILE, sheet_rows)
    return files


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    files = build_all()
    for name in sorted(files):
        with open(os.path.join(OUT_DIR, name), "wb") as fh:
            fh.write(files[name])
    print("wrote %d PNG files to %s" % (len(files), OUT_DIR))


if __name__ == "__main__":
    main()
