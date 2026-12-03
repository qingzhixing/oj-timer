"""Generate OJ Timer icons in the AE (Applied Energistics) style, pure stdlib.

A light AE panel frame holds a purple terminal tile with the "AE" wordmark in
pixel letters. Everything is drawn with 4x supersampling and box-filtered down.
"""
import os
import struct
import zlib

S = 4  # supersampling factor
PANEL = (198, 198, 207)      # AE light panel #c6c6cf
EDGE = (52, 52, 62)          # #34343e
PURPLE_TOP = (128, 84, 186)  # #8054ba
PURPLE_BOT = (94, 56, 143)   # #5e388f
PURPLE_HI = (160, 118, 214)  # bevel highlight
LETTER = (246, 241, 255)     # #f6f1ff
LETTER_SH = (66, 38, 95)     # letter drop shadow
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "icons")

A = ("00100", "01110", "10001", "11111", "10001", "10001", "10001")
E = ("11111", "10000", "10000", "11110", "10000", "10000", "11111")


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


def in_round_rect(x, y, rx, ry, rw, rh, r):
    dx = abs(x - (rx + rw / 2.0)) - (rw / 2.0 - r)
    dy = abs(y - (ry + rh / 2.0)) - (rh / 2.0 - r)
    return (max(dx, 0.0) ** 2 + max(dy, 0.0) ** 2) <= r * r


def letter_mask(ch):
    return A if ch == "A" else E


def in_letter(px, py, ox, oy):
    """ox, oy = top-left of the 5x7 letter cell grid, in 0..1 units."""
    for ch, bx in (("A", ox), ("E", ox + 5 * CELL + GAP)):
        col = int((px - bx) / CELL)
        row = int((py - oy) / CELL)
        if 0 <= col < 5 and 0 <= row < 7:
            if letter_mask(ch)[row][col] == "1":
                return True
    return False


CELL = 0.060
GAP = 0.080
LETTER_W = 10 * CELL + GAP
LETTER_X = (1.0 - LETTER_W) / 2.0 - 0.005
LETTER_Y = (1.0 - 7 * CELL) / 2.0 + 0.01


def glyph(x, y):
    return in_letter(x, y - 0.012, LETTER_X, LETTER_Y)


def tile(x, y):
    return in_letter(x, y, LETTER_X, LETTER_Y)


def render(n):
    hs = n * S
    hi = bytearray(hs * hs * 4)
    for y in range(hs):
        py = (y + 0.5) / hs
        base = y * hs * 4
        for x in range(hs):
            px = (x + 0.5) / hs
            if not in_round_rect(px, py, 0.0, 0.0, 1.0, 1.0, 0.225):
                continue
            # outer AE panel
            if not in_round_rect(px, py, 0.0, 0.0, 1.0, 1.0, 0.225):
                continue
            inside_frame = in_round_rect(px, py, 0.085, 0.085, 0.83, 0.83, 0.10)
            if not inside_frame:
                r, g, b = PANEL
                # 1px dark rim just inside the window edge
                if not in_round_rect(px, py, 0.03, 0.03, 0.94, 0.94, 0.20):
                    r, g, b = EDGE
            else:
                t = (py - 0.085) / 0.83
                r = int(PURPLE_TOP[0] + (PURPLE_BOT[0] - PURPLE_TOP[0]) * t + 0.5)
                g = int(PURPLE_TOP[1] + (PURPLE_BOT[1] - PURPLE_TOP[1]) * t + 0.5)
                b = int(PURPLE_TOP[2] + (PURPLE_BOT[2] - PURPLE_TOP[2]) * t + 0.5)
                if py < 0.085 + 0.012:
                    r, g, b = PURPLE_HI
                if tile(px, py):
                    r, g, b = LETTER
                elif glyph(px, py):
                    r, g, b = LETTER_SH
            o = base + x * 4
            hi[o] = r
            hi[o + 1] = g
            hi[o + 2] = b
            hi[o + 3] = 255
    out = bytearray(n * n * 4)
    area = S * S
    for y in range(n):
        for x in range(n):
            ar = ag = ab = aa = 0
            for sy in range(S):
                row = ((y * S + sy) * hs + x * S) * 4
                for sx in range(S):
                    o = row + sx * 4
                    a = hi[o + 3]
                    ar += hi[o] * a
                    ag += hi[o + 1] * a
                    ab += hi[o + 2] * a
                    aa += a
            o = (y * n + x) * 4
            if aa:
                out[o] = ar // aa
                out[o + 1] = ag // aa
                out[o + 2] = ab // aa
                out[o + 3] = aa // area
    return out


def main():
    os.makedirs(OUT, exist_ok=True)
    for n in (16, 32, 48, 128):
        path = os.path.join(OUT, "icon%d.png" % n)
        write_png(path, n, n, render(n))
        print("%s %d bytes" % (path, os.path.getsize(path)))


main()
