#!/usr/bin/env python3
"""Generates cli/iskra.ico (spark logo) — PNG-compressed ICO, pure python."""
import os, struct, zlib
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "cli", "iskra.ico")

def inside(px, py):
    # 4-point star: |x|^0.5 + |y|^0.5 <= 1 (astroid-like spark), centered
    x, y = abs(px), abs(py)
    return (x ** 0.55 + y ** 0.55) <= 1.0

def png(size):
    rows = []
    ss = 4
    for j in range(size):
        row = bytearray(b"\x00")
        for i in range(size):
            hit = 0
            for sy in range(ss):
                for sx in range(ss):
                    u = ((i + (sx + 0.5) / ss) / size) * 2 - 1
                    v = ((j + (sy + 0.5) / ss) / size) * 2 - 1
                    if inside(u / 0.86, v / 0.86):
                        hit += 1
            a = hit / (ss * ss)
            bg = (26, 27, 30)
            fg = (255, 138, 61)
            c = [round(bg[k] + (fg[k] - bg[k]) * a) for k in range(3)]
            row += bytes(c + [255])
        rows.append(bytes(row))
    raw = b"".join(rows)
    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")

sizes = [16, 24, 32, 48, 64, 128, 256]
imgs = [png(s) for s in sizes]
head = struct.pack("<HHH", 0, 1, len(sizes))
off = 6 + 16 * len(sizes)
dirs = b""
for s, d in zip(sizes, imgs):
    dirs += struct.pack("<BBBBHHII", s % 256, s % 256, 0, 0, 1, 32, len(d), off)
    off += len(d)
open(OUT, "wb").write(head + dirs + b"".join(imgs))
print("icon:", os.path.normpath(OUT))
