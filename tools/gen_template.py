#!/usr/bin/env python3
"""Generates the demo template project (pixel art, sounds, project.json) into ../template.
Pure python, no dependencies."""
import json, math, os, random, struct, wave, zlib

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "template")
A = os.path.join(ROOT, "assets")
os.makedirs(A, exist_ok=True)
random.seed(7)


def png(path, w, h, px):
    raw = b"".join(b"\x00" + bytes(c for p in px[y * w:(y + 1) * w] for c in p) for y in range(h))
    def chunk(t, d):
        c = struct.pack(">I", len(d)) + t + d
        return c + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    data = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")
    open(path, "wb").write(data)


def hexc(s, a=255):
    s = s.lstrip("#")
    return (int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16), a)


T = (0, 0, 0, 0)


class Canvas:
    def __init__(self, w, h):
        self.w, self.h = w, h
        self.px = [T] * (w * h)

    def set(self, x, y, c):
        if 0 <= x < self.w and 0 <= y < self.h:
            self.px[y * self.w + x] = c

    def rect(self, x, y, w, h, c):
        for j in range(y, y + h):
            for i in range(x, x + w):
                self.set(i, j, c)

    def circle(self, cx, cy, r, c):
        for j in range(int(cy - r - 1), int(cy + r + 2)):
            for i in range(int(cx - r - 1), int(cx + r + 2)):
                if (i + 0.5 - cx) ** 2 + (j + 0.5 - cy) ** 2 <= r * r:
                    self.set(i, j, c)

    def save(self, name):
        png(os.path.join(A, name), self.w, self.h, self.px)


# ---------------------------------------------------------------- player (7 frames 32x32)
OUT = hexc("1b1b2f")
SKIN = hexc("ffcf9e")
SHIRT = hexc("ff7b3d")
SHIRT_D = hexc("d9562a")
PANTS = hexc("3b5bdb")
HAIR = hexc("5c3a21")
EYE = hexc("1b1b2f")

pl = Canvas(32 * 7, 32)


def hero(ox, leg_a, leg_b, arm, bob=0, jump=False):
    y = bob
    # legs
    for lx, off in ((12, leg_a), (17, leg_b)):
        pl.rect(ox + lx + off, 22 + y, 4, 7 - (1 if jump else 0), PANTS)
        pl.rect(ox + lx + off - (0 if off <= 0 else 0), 28 + y - (1 if jump else 0), 5, 2, OUT)
    # body
    pl.rect(ox + 10, 14 + y, 12, 9, SHIRT)
    pl.rect(ox + 10, 20 + y, 12, 3, SHIRT_D)
    # arms
    pl.rect(ox + 7, 15 + y + arm, 3, 7, SKIN)
    pl.rect(ox + 22, 15 + y - arm, 3, 7, SKIN)
    # head
    pl.rect(ox + 10, 4 + y, 12, 11, SKIN)
    pl.rect(ox + 9, 3 + y, 14, 4, HAIR)
    pl.rect(ox + 9, 3 + y, 3, 7, HAIR)
    pl.rect(ox + 17, 8 + y, 2, 3, EYE)
    pl.rect(ox + 20, 8 + y, 2, 3, EYE)


hero(0, 0, 0, 0)
hero(32, 0, 0, 1, bob=1)
hero(64, -2, 2, 2)
hero(96, 0, 0, 0, bob=-1)
hero(128, 2, -2, -2)
hero(160, 0, 0, 0, bob=-1)
hero(192, -2, 3, -3, jump=True)
pl.save("player.png")

# ---------------------------------------------------------------- slime (2 frames)
sl = Canvas(64, 32)
G1, G2, G3 = hexc("5ed16a"), hexc("3a9a4a"), hexc("b6f5a0")
for f, (w, h) in enumerate(((26, 18), (28, 15))):
    ox = f * 32
    cx, top = 16, 31 - h
    for j in range(h):
        k = j / h
        half = int(w / 2 * min(1, 0.55 + k * 1.2))
        pl_c = G2 if j > h - 4 else G1
        for i in range(cx - half, cx + half):
            sl.set(ox + i, top + j, pl_c)
    sl.rect(ox + cx - half, 31, half * 2, 1, G2)
    sl.rect(ox + cx - 7, top + 3, 3, 2, G3)
    sl.rect(ox + cx + 1, top + 6, 3, 4, OUT)
    sl.rect(ox + cx + 6, top + 6, 3, 4, OUT)
sl.save("slime.png")

# ---------------------------------------------------------------- coin (6 frames 16x16)
co = Canvas(16 * 6, 16)
GOLD, GOLD_D, GOLD_L = hexc("ffd23f"), hexc("d99a1e"), hexc("fff4b0")
for f in range(6):
    ox = f * 16
    wf = abs(math.cos(f / 6 * math.pi)) * 6 + 1
    for j in range(16):
        for i in range(16):
            dx = (i + 0.5 - 8) / wf
            dy = (j + 0.5 - 8) / 7
            d = dx * dx + dy * dy
            if d <= 1:
                c = GOLD_D if d > 0.6 else GOLD
                if dx < -0.2 and dy < -0.2 and d < 0.5:
                    c = GOLD_L
                co.set(ox + i, j, c)
co.save("coin.png")

# ---------------------------------------------------------------- tileset 32x32 (8 tiles in a row)
ts = Canvas(32 * 8, 32)
GRASS, GRASS_D = hexc("6bd04f"), hexc("3f9a36")
DIRT, DIRT_D, DIRT_L = hexc("a0663a"), hexc("7a4a2a"), hexc("bf8150")
STONE, STONE_D, STONE_L = hexc("8a8fa3"), hexc("60657a"), hexc("aeb3c4")
WOOD, WOOD_D = hexc("c48a4a"), hexc("8c5a2b")


def dirt(ox):
    ts.rect(ox, 0, 32, 32, DIRT)
    for _ in range(18):
        x, y = random.randrange(32), random.randrange(32)
        ts.rect(ox + x, y, 2, 2, random.choice((DIRT_D, DIRT_L)))


# 0 grass top
dirt(0)
ts.rect(0, 0, 32, 8, GRASS)
for i in range(0, 32, 4):
    ts.rect(i, 8, 2, 2 + (i * 7) % 3, GRASS)
ts.rect(0, 0, 32, 2, hexc("9be87a"))
# 1 dirt
dirt(32)
# 2 stone block
ts.rect(64, 0, 32, 32, STONE)
for (x, y, w, h) in ((0, 0, 15, 15), (16, 0, 16, 15), (0, 16, 8, 16), (9, 16, 23, 16)):
    ts.rect(64 + x, y, w, 1, STONE_L)
    ts.rect(64 + x, y + h - 1, w, 1, STONE_D)
    ts.rect(64 + x + w - 1, y, 1, h, STONE_D)
# 3 wooden bridge (thin)
ts.rect(96, 0, 32, 10, WOOD)
ts.rect(96, 9, 32, 2, WOOD_D)
for i in range(0, 32, 8):
    ts.rect(96 + i, 0, 1, 10, WOOD_D)
# 4 grass left edge, 5 grass right edge
for k, side in ((4, 0), (5, 1)):
    ox = k * 32
    dirt(ox)
    ts.rect(ox, 0, 32, 8, GRASS)
    ts.rect(ox, 0, 32, 2, hexc("9be87a"))
    ts.rect(ox + (0 if side == 0 else 29), 0, 3, 32, GRASS_D)
# 6 bush (decor, non-solid)
ts.circle(6 * 32 + 10, 22, 9, GRASS_D)
ts.circle(6 * 32 + 21, 20, 10, GRASS)
ts.circle(6 * 32 + 14, 18, 7, hexc("8be06a"))
ts.rect(6 * 32, 30, 32, 2, GRASS_D)
# 7 flower (decor)
ts.rect(7 * 32 + 15, 18, 2, 14, GRASS_D)
for a in range(5):
    ts.circle(7 * 32 + 16 + math.cos(a * 1.256) * 4, 14 + math.sin(a * 1.256) * 4, 3, hexc("ff6fa8"))
ts.circle(7 * 32 + 16, 14, 2.5, hexc("ffe066"))
ts.save("tiles.png")

# ---------------------------------------------------------------- crate, flag
cr = Canvas(32, 32)
cr.rect(0, 0, 32, 32, WOOD_D)
cr.rect(2, 2, 28, 28, WOOD)
for i in range(28):
    cr.set(2 + i, 2 + i, WOOD_D)
    cr.set(3 + i, 2 + i, WOOD_D)
cr.rect(2, 2, 28, 3, WOOD_D)
cr.rect(2, 27, 28, 3, WOOD_D)
cr.save("crate.png")

fl = Canvas(32, 64)
fl.rect(4, 4, 3, 60, hexc("d8dde8"))
fl.rect(4, 4, 1, 60, hexc("ffffff"))
fl.circle(5.5, 4, 3, GOLD)
for j in range(18):
    w = 22 - abs(j - 9)
    fl.rect(7, 7 + j, w, 1, hexc("ff4d6d") if j % 6 < 5 else hexc("d62f50"))
fl.save("flag.png")

# ---------------------------------------------------------------- sky & hills (tiled backgrounds)
sky = Canvas(64, 540)
top, bot = hexc("4aa8ff"), hexc("bfe6ff")
for y in range(540):
    k = y / 539
    c = tuple(int(top[i] + (bot[i] - top[i]) * k) for i in range(3)) + (255,)
    sky.rect(0, y, 64, 1, c)
sky.save("sky.png")

hills = Canvas(512, 256)
H1, H2 = hexc("8fd3a8"), hexc("6fbf8f")
for x in range(512):
    h1 = 120 + math.sin(x / 512 * math.tau * 2) * 40 + math.sin(x / 512 * math.tau * 5) * 10
    h2 = 170 + math.sin(x / 512 * math.tau * 3 + 1) * 30
    for y in range(int(h1), 256):
        hills.set(x, y, H1)
    for y in range(int(h2), 256):
        hills.set(x, y, H2)
hills.save("hills.png")

clouds = Canvas(256, 128)
for (cx, cy, r) in ((40, 60, 18), (62, 52, 24), (88, 62, 16), (180, 40, 12), (196, 34, 16), (214, 42, 11)):
    clouds.circle(cx, cy, r, (255, 255, 255, 230))
clouds.save("clouds.png")

# ---------------------------------------------------------------- sounds
def wav(name, samples, rate=22050):
    with wave.open(os.path.join(A, name), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(b"".join(struct.pack("<h", int(max(-1, min(1, s)) * 30000)) for s in samples))


def tone(f0, f1, dur, vol=0.5, square=True, rate=22050):
    out, ph = [], 0.0
    n = int(dur * rate)
    for i in range(n):
        k = i / n
        f = f0 + (f1 - f0) * k
        ph += f / rate
        s = (1 if (ph % 1) < 0.5 else -1) if square else math.sin(ph * math.tau)
        out.append(s * vol * (1 - k) ** 1.5)
    return out


wav("jump.wav", tone(280, 720, 0.16, 0.35))
wav("coin.wav", tone(988, 988, 0.06, 0.3) + tone(1319, 1319, 0.22, 0.3))
noise = [random.uniform(-1, 1) * 0.5 * (1 - i / 6000) ** 2 for i in range(6000)]
wav("hit.wav", [a + b for a, b in zip(noise, tone(300, 60, 0.28, 0.4, square=False))])
wav("win.wav", tone(523, 523, 0.12, 0.3) + tone(659, 659, 0.12, 0.3) + tone(784, 784, 0.12, 0.3) + tone(1047, 1047, 0.4, 0.3))

# ---------------------------------------------------------------- level tilemap
COLS, ROWS = 90, 17
tiles = [-1] * (COLS * ROWS)


def put(c, r, v):
    if 0 <= c < COLS and 0 <= r < ROWS:
        tiles[r * COLS + c] = v


ground = 14
gaps = [(18, 20), (38, 41), (60, 62)]
for c in range(COLS):
    if any(a <= c <= b for a, b in gaps):
        continue
    left_edge = any(c == b + 1 for a, b in gaps)
    right_edge = any(c == a - 1 for a, b in gaps)
    put(c, ground, 4 if left_edge else 5 if right_edge else 0)
    for r in range(ground + 1, ROWS):
        put(c, r, 1)
# hills of stone
for c in range(26, 30):
    put(c, ground - 1, 2)
for c in range(27, 29):
    put(c, ground - 2, 2)
for c in range(70, 74):
    for r in range(ground - 3, ground):
        if c - 70 >= ground - 1 - r:
            put(c, r, 2)
# floating bridges (jump-thru tilemap is separate; here: stone platforms)
for c in range(9, 13):
    put(c, 10, 2)
for c in range(44, 48):
    put(c, 10, 2)
for c in range(50, 54):
    put(c, 7, 2)
# decor
for c in (3, 15, 33, 55, 66, 80):
    put(c, ground - 1, 6)
for c in (6, 24, 49, 77):
    put(c, ground - 1, 7)

bridge = [-1] * (COLS * ROWS)
for c in range(18, 21):
    bridge[11 * COLS + c] = 3
for c in range(31, 36):
    bridge[10 * COLS + c] = 3
for c in range(59, 64):
    bridge[11 * COLS + c] = 3

GY = ground * 32

coins = [(11 * 32 + 16, 9 * 32 - 4), (10 * 32 + 16, 9 * 32 - 4), (12 * 32 + 16, 9 * 32 - 4)]
coins += [(c * 32 + 16, GY - 40) for c in (22, 23, 24)]
coins += [(c * 32 + 16, 9 * 32 - 4) for c in (32, 33, 34)]
coins += [(c * 32 + 16, 6 * 32 - 4) for c in (50, 51, 52, 53)]
coins += [(c * 32 + 16, GY - 40) for c in (64, 65, 66, 67, 82, 83)]

inst = []
inst.append({"type": "Sky", "x": 0, "y": 0, "width": 2880, "height": 540, "layer": "Background"})
inst.append({"type": "Clouds", "x": 0, "y": 20, "width": 2880, "height": 128, "layer": "Background"})
inst.append({"type": "Hills", "x": 0, "y": 300, "width": 2880, "height": 256, "layer": "Background"})
inst.append({"type": "Ground", "x": 0, "y": 0, "layer": "Main", "tiles": {"cols": COLS, "rows": ROWS, "data": tiles}})
inst.append({"type": "Bridges", "x": 0, "y": 0, "layer": "Main", "tiles": {"cols": COLS, "rows": ROWS, "data": bridge}})
for (x, y) in coins:
    inst.append({"type": "Coin", "x": x, "y": y, "layer": "Main"})
for c in (14, 35, 52, 68, 78):
    inst.append({"type": "Slime", "x": c * 32 + 16, "y": GY - 16, "layer": "Main"})
for k in range(4):
    inst.append({"type": "Crate", "x": 56 * 32 + 16 + (k % 2) * 6, "y": GY - 16 - k * 40 - 120, "layer": "Main"})
inst.append({"type": "Crate", "x": 57 * 32 + 20, "y": GY - 300, "layer": "Main"})
inst.append({"type": "Flag", "x": 86 * 32, "y": GY, "layer": "Main"})
inst.append({"type": "Player", "x": 80, "y": GY - 16, "layer": "Main", "name": "player"})
inst.append({"type": "Hud", "x": 16, "y": 12, "layer": "UI", "width": 400, "height": 40})

level_layers = [
    {"name": "Background", "parallax": [0.3, 0.1]},
    {"name": "Main"},
    {"name": "UI", "parallax": [0, 0], "zoomRate": 0},
]


def anim(name, image, fw, fh, frames, speed=8, loop=True):
    return {"name": name, "image": image, "frameWidth": fw, "frameHeight": fh, "frames": frames, "speed": speed, "loop": loop}


project = {
    "name": "demo-platformer",
    "version": 1,
    "settings": {
        "title": "Iskra — демо платформер",
        "width": 960, "height": 540, "scaleMode": "letterbox", "pixelArt": True,
        "background": "#000000", "startScene": "Menu", "mainScript": "scripts/main.js", "gravity": 1000,
    },
    "assets": {
        "images": [{"name": n, "file": f"assets/{n}.png"} for n in ("player", "slime", "coin", "tiles", "crate", "flag", "sky", "hills", "clouds")],
        "sounds": [{"name": n, "file": f"assets/{n}.wav"} for n in ("jump", "coin", "hit", "win")],
        "fonts": [],
    },
    "objects": [
        {"name": "Player", "kind": "sprite", "width": 32, "height": 32, "origin": [0.5, 0.5], "collision": "box", "collisionScale": 0.75,
         "animations": [anim("idle", "player", 32, 32, [0, 1], 3), anim("run", "player", 32, 32, [2, 3, 4, 5], 12), anim("jump", "player", 32, 32, [6], 0)],
         "behaviors": [{"type": "platform", "maxSpeed": 260, "jumpStrength": 560, "gravity": 1500, "doubleJumps": 1}],
         "vars": {}, "script": "scripts/Player.js", "tags": []},
        {"name": "Slime", "kind": "sprite", "width": 32, "height": 32, "origin": [0.5, 0.5], "collision": "box", "collisionScale": 0.8,
         "animations": [anim("walk", "slime", 32, 32, [0, 1], 4)],
         "behaviors": [{"type": "platform", "maxSpeed": 60, "defaultControls": False}],
         "vars": {"dir": -1}, "script": "scripts/Slime.js", "tags": ["Enemy"]},
        {"name": "Coin", "kind": "sprite", "width": 16, "height": 16, "origin": [0.5, 0.5], "collision": "circle",
         "animations": [anim("spin", "coin", 16, 16, [0, 1, 2, 3, 4, 5], 10)],
         "behaviors": [{"type": "sine", "movement": 1, "period": 1.6, "magnitude": 4}], "vars": {}, "tags": ["Pickup"]},
        {"name": "Crate", "kind": "sprite", "width": 32, "height": 32, "origin": [0.5, 0.5], "collision": "box",
         "animations": [anim("default", "crate", 0, 0, [0], 0)],
         "behaviors": [{"type": "physics", "density": 1, "friction": 0.6, "elasticity": 0.1}, {"type": "solid"}], "vars": {}, "tags": []},
        {"name": "Flag", "kind": "sprite", "width": 32, "height": 64, "origin": [0.15, 1], "collision": "box",
         "animations": [anim("default", "flag", 0, 0, [0], 0)], "behaviors": [], "vars": {}, "tags": []},
        {"name": "Ground", "kind": "tilemap", "width": 640, "height": 320, "origin": [0, 0], "collision": "box", "image": "tiles",
         "tileWidth": 32, "tileHeight": 32, "nonSolidTiles": [6, 7], "behaviors": [{"type": "solid"}], "vars": {}, "tags": []},
        {"name": "Bridges", "kind": "tilemap", "width": 640, "height": 320, "origin": [0, 0], "collision": "box", "image": "tiles",
         "tileWidth": 32, "tileHeight": 32, "nonSolidTiles": [], "behaviors": [{"type": "jumpthru"}], "vars": {}, "tags": []},
        {"name": "Sky", "kind": "tiled", "width": 256, "height": 540, "origin": [0, 0], "collision": "none", "image": "sky", "behaviors": [], "vars": {}, "tags": []},
        {"name": "Hills", "kind": "tiled", "width": 512, "height": 256, "origin": [0, 0], "collision": "none", "image": "hills", "behaviors": [], "vars": {}, "tags": []},
        {"name": "Clouds", "kind": "tiled", "width": 512, "height": 128, "origin": [0, 0], "collision": "none", "image": "clouds", "behaviors": [], "vars": {}, "tags": [], "script": "scripts/Clouds.js"},
        {"name": "Hud", "kind": "text", "width": 400, "height": 40, "origin": [0, 0], "collision": "none", "text": "Монеты: 0", "font": "monospace",
         "fontSize": 24, "color": "#ffffff", "align": "left", "valign": "top", "bold": True, "italic": False, "outline": 3, "outlineColor": "#1b1b2f",
         "lineHeight": 1.2, "behaviors": [], "vars": {}, "tags": [], "script": "scripts/Hud.js"},
        {"name": "Title", "kind": "text", "width": 960, "height": 80, "origin": [0.5, 0.5], "collision": "none", "text": "ИСКРА", "font": "monospace",
         "fontSize": 64, "color": "#ffd23f", "align": "center", "valign": "middle", "bold": True, "italic": False, "outline": 6, "outlineColor": "#1b1b2f",
         "lineHeight": 1.2, "behaviors": [], "vars": {}, "tags": []},
        {"name": "Label", "kind": "text", "width": 960, "height": 40, "origin": [0.5, 0.5], "collision": "none", "text": "", "font": "monospace",
         "fontSize": 22, "color": "#ffffff", "align": "center", "valign": "middle", "bold": False, "italic": False, "outline": 3, "outlineColor": "#1b1b2f",
         "lineHeight": 1.3, "behaviors": [{"type": "sine", "movement": 7, "period": 1.5, "magnitude": 40}], "vars": {}, "tags": []},
        {"name": "Sparkle", "kind": "particles", "width": 16, "height": 16, "origin": [0.5, 0.5], "collision": "none", "image": "",
         "particles": {"rate": 0, "lifeMin": 0.3, "lifeMax": 0.6, "speedMin": 60, "speedMax": 180, "spread": 360, "gravity": 300, "drag": 1,
                       "sizeStart": 10, "sizeEnd": 0, "alphaStart": 1, "alphaEnd": 0, "colorStart": "#fff4b0", "colorEnd": "#ff9d2e",
                       "rotationSpeed": 0, "duration": 0.1, "burst": 18, "destroyWhenDone": True, "additive": True, "maxParticles": 200},
         "behaviors": [], "vars": {}, "tags": []},
    ],
    "scenes": [
        {"name": "Menu", "width": 960, "height": 540, "background": "#4aa8ff", "script": "scripts/scenes/Menu.js",
         "layers": [{"name": "Background", "parallax": [1, 1]}, {"name": "Main"}],
         "instances": [
             {"type": "Sky", "x": 0, "y": 0, "width": 960, "height": 540, "layer": "Background"},
             {"type": "Hills", "x": 0, "y": 300, "width": 960, "height": 256, "layer": "Background"},
             {"type": "Clouds", "x": 0, "y": 30, "width": 960, "height": 128, "layer": "Background"},
             {"type": "Title", "x": 480, "y": 190, "layer": "Main"},
             {"type": "Label", "x": 480, "y": 300, "layer": "Main", "text": "Нажмите любую клавишу"},
             {"type": "Label", "x": 480, "y": 480, "layer": "Main", "text": "←→/AD — бег, пробел — прыжок (двойной!), R — заново", "props": {"fontSize": 16}},
         ]},
        {"name": "Level1", "width": COLS * 32, "height": 540, "background": "#4aa8ff", "script": "scripts/scenes/Level1.js",
         "layers": level_layers, "instances": inst},
        {"name": "Win", "width": 960, "height": 540, "background": "#1b1b2f", "script": "scripts/scenes/Win.js",
         "layers": [{"name": "Main"}],
         "instances": [
             {"type": "Title", "x": 480, "y": 200, "layer": "Main", "text": "ПОБЕДА!"},
             {"type": "Label", "x": 480, "y": 300, "layer": "Main", "name": "result", "text": ""},
         ]},
    ],
}
json.dump(project, open(os.path.join(ROOT, "project.json"), "w"), ensure_ascii=False, indent=1)
print("template generated in", os.path.normpath(ROOT))
