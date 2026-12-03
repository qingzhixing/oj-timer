"""Generate OJ Timer icons: a purple AE terminal tile with a pixel stopwatch.

The 16x16 tile and glyph rows are shared with popup.js (tileIcon/GLYPH), so the
browser action icon and the popup menu icons stay one visual family. Icons are
drawn at 1x, 2x, 3x and 8x with nearest-neighbour scaling: no anti-aliasing.
"""
import os
import struct
import zlib

TILE = [
    "DDDDDDDDDDDDDDDD",
    "DHPPPPPPPPPPPPPD",
    "DPPPPPPPPPPPPPPD",
    "DPPPPPPPPPPPPPPD",
    "DPPPPPPPPPPPPPPD",
    "DPPPPPPPPPPPPPPD",
    "DPPPPPPPPPPPPPPD",
    "DPPPPPPPPPPPPPPD",
    "DPPPPPPPPPPPPPPD",
    "DPPPPPPPPPPPPPPD",
    "DPPPPPPPPPPPPPPD",
    "DPPPPPPPPPPPPPPD",
    "DPPPPPPPPPPPPPPD",
    "DPPPPPPPPPPPPPPD",
    "DSPPPPPPPPPPPPSD",
    "DDDDDDDDDDDDDDDD",
]

CLOCK = [
    "................",
    ".......##.......",
    "......#..#......",
    ".....##..##.....",
    "....########....",
    "...#####x####...",
    "..######x#####..",
    "..######x#####..",
    "..######xxx###..",
    "..############..",
    "..############..",
    "...##########...",
    "....########....",
    "......####......",
    "................",
    "................",
]

COLORS = {
    "D": (28, 17, 41),
    "P": (107, 63, 160),
    "H": (168, 117, 224),
    "S": (59, 35, 86),
    "x": (28, 17, 41),
    "W": (246, 241, 255),
    "#": (246, 241, 255),
}

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "icons")


def crc_table():
    t = []
    for n in range(256):
        c = n
        for _ in range(8):
            c = (0xEDB88320 ^ (c >> 1)) if (c & 1) else (c >> 1)
        t.append(c)
    return t


CRC = crc_table()


def crc32(data):
    c = 0xFFFFFFFF
    for b in data:
        c = CRC[(c ^ b) & 0xFF] ^ (c >> 8)
    return c ^ 0xFFFFFFFF


def chunk(tag, data):
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc32(tag + data))


def write_png(path, w, h, rgba):
    stride = w * 4
    raw = bytearray()
    for y in range(h):
        raw.append(0)
        raw += rgba[y * stride:(y + 1) * stride]
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)
    data = (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr)
            + chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b""))
    with open(path, "wb") as f:
        f.write(data)


def cell(gx, gy):
    ch = CLOCK[gy][gx]
    if ch == ".":
        ch = TILE[gy][gx]
    return COLORS[ch]


def render(n):
    scale = n // 16
    out = bytearray()
    for gy in range(16):
        row = bytearray()
        for gx in range(16):
            r, g, b = cell(gx, gy)
            row += bytes((r, g, b, 255)) * scale
        for _ in range(scale):
            out += row
    return out


def main():
    os.makedirs(OUT, exist_ok=True)
    for n in (16, 32, 48, 128):
        path = os.path.join(OUT, "icon%d.png" % n)
        write_png(path, n, n, render(n))
        print("%s %d bytes" % (path, os.path.getsize(path)))


main()
