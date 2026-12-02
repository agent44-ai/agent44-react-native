#!/usr/bin/env python3
"""Draws the masks behind BrandBackdrop (src/ui/backdrop.tsx): white with alpha, tinted
with the brand colour at runtime (Image's tintColor), so they need no SVG library.

  python3 scripts/brand-backdrop.py

Writes src/ui/assets/brand-gradient@3x.png and brand-dots-<n>@3x.png, one per layer of
the Flutter SDK's BrandDots (lib/src/ui/messenger/messenger_style.dart): change both.
Each is drawn for a 440×440pt box anchored at the top end corner.
"""
import math
import os
import struct
import zlib

SCALE = 3
BOX = 440  # pt
REACH = 420  # pt, the gradient's reach
OUT = os.path.join(os.path.dirname(__file__), '..', 'src', 'ui', 'assets')

# dx, dy, cell width, cell height, alpha (the twinkle lives in backdrop.tsx)
LAYERS = [
    (0, 0, 24, 36, 0.3),
    (12, 12, 36, 24, 0.3),
    (24, 24, 36, 60, 0.3),
    (12, 0, 60, 36, 0.3),
    (36, 12, 48, 84, 0.3),
    (0, 36, 84, 60, 0.3),
    (48, 48, 60, 84, 0.3),
    (0, 0, 12, 12, 0.16),
]
INSET = 6
RADIUS = 1.4


def write_png(path, width, height, alpha):
    """alpha: bytearray of width*height values 0..255; colour is white."""
    raw = bytearray()
    for y in range(height):
        raw.append(0)
        row = alpha[y * width:(y + 1) * width]
        for a in row:
            raw += bytes((255, 255, 255, a))

    def chunk(kind, data):
        return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data) & 0xFFFFFFFF)

    with open(path, 'wb') as f:
        f.write(b'\x89PNG\r\n\x1a\n')
        f.write(chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 6, 0, 0, 0)))
        f.write(chunk(b'IDAT', zlib.compress(bytes(raw), 9)))
        f.write(chunk(b'IEND', b''))


def gradient():
    # Full strength in the top right corner; BrandBackdrop sets the opacity (0.2, 0.24 dark).
    size = BOX * SCALE
    reach = REACH * SCALE
    stops = [(0, 1.0), (0.3, 0.55), (0.65, 0.18), (1, 0.0)]
    alpha = bytearray(size * size)
    for y in range(size):
        for x in range(size):
            t = math.hypot(size - x - 0.5, y + 0.5) / reach
            if t >= 1:
                continue
            for (a, va), (b, vb) in zip(stops, stops[1:]):
                if t <= b:
                    v = va + (vb - va) * (t - a) / (b - a)
                    break
            alpha[y * size + x] = round(v * 255)
    write_png(os.path.join(OUT, 'brand-gradient@3x.png'), size, size, alpha)


def dots():
    size = BOX * SCALE
    fade = 0.8 * math.hypot(BOX, BOX)
    r = RADIUS * SCALE
    for n, (dx, dy, w, h, layer_alpha) in enumerate(LAYERS):
        alpha = bytearray(size * size)
        y = dy + INSET
        while y < BOX + RADIUS:
            x = dx + INSET
            while x < BOX + RADIUS:
                strength = 1 - math.hypot(BOX - x, y) / fade
                if strength > 0:
                    cx, cy = x * SCALE, y * SCALE
                    for py in range(int(cy - r) - 1, int(cy + r) + 2):
                        for px in range(int(cx - r) - 1, int(cx + r) + 2):
                            if not (0 <= px < size and 0 <= py < size):
                                continue
                            # 4×4 supersampled coverage, for a smooth edge.
                            hits = sum(
                                1
                                for sy in range(4)
                                for sx in range(4)
                                if math.hypot(px + (sx + 0.5) / 4 - cx, py + (sy + 0.5) / 4 - cy) <= r
                            )
                            if hits:
                                alpha[py * size + px] = round(255 * layer_alpha * strength * hits / 16)
                x += w
            y += h
        write_png(os.path.join(OUT, f'brand-dots-{n}@3x.png'), size, size, alpha)


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    gradient()
    dots()
