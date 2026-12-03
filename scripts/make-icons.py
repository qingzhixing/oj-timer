"""Generate OJ Timer icons (rounded-square + stopwatch glyph), pure stdlib."""
import os
import struct
import zlib

S = 4  # supersampling factor
TOP = (52, 211, 153)     # emerald 400
BOTTOM = (5, 150, 105)   # emerald 600
WHITE = (255, 255, 255)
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


def in_round_rect(x, y, rx, ry, rw, rh, r):
    dx = abs(x - (rx + rw / 2.0)) - (rw / 2.0 - r)
    dy = abs(y - (ry + rh / 2.0)) - (rh / 2.0 - r)
    return (max(dx, 0.0) ** 2 + max(dy, 0.0) ** 2) <= r * r


def in_circle(x, y, cx, cy, r):
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r


def seg_dist(x, y, ax, ay, bx, by):
    vx, vy = bx - ax, by - ay
    wx, wy = x - ax, y - ay
    L = vx * vx + vy * vy
    t = 0.0 if L == 0 else max(0.0, min(1.0, (wx * vx + wy * vy) / L))
    px, py = ax + t * vx, ay + t * vy
    return ((x - px) ** 2 + (y - py) ** 2) ** 0.5


def glyph(x, y):
    cx, cy = 0.5, 0.555
    ring_r = 0.255
    ring_w = 0.072
    if in_round_rect(x, y, cx - 0.055, 0.135, 0.11, 0.105, 0.028):
        return True
    d = ((x - cx) ** 2 + (y - cy) ** 2) ** 0.5
    if ring_r - ring_w <= d <= ring_r:
        return True
    if seg_dist(x, y, cx, cy, cx + 0.185 * 0.5, cy - 0.185 * 0.866) <= 0.036:
        return True
    if in_circle(x, y, cx, cy, 0.042):
        return True
    return False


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
            if glyph(px, py):
                r, g, b = WHITE
            else:
                t = py
                r = int(TOP[0] + (BOTTOM[0] - TOP[0]) * t + 0.5)
                g = int(TOP[1] + (BOTTOM[1] - TOP[1]) * t + 0.5)
                b = int(TOP[2] + (BOTTOM[2] - TOP[2]) * t + 0.5)
            o = base + x * 4
            hi[o] = r
            hi[o + 1] = g
            hi[o + 2] = b
            hi[o + 3] = 255
    # box filter down (premultiplied averaging; alpha only matters at edges)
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
