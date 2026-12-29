#!/usr/bin/env python3
# Checked-against: kit/shell/one-look.mjs SKY (dusk.webp for a square screen, dusk-wide.webp for 4:3, dusk-16x9.webp for a television; the side menu covers the left part). 25 Dec 2026.
# DRAWS THE MENU'S SUNSET from nothing: a striped sun, clouds, hills, a town by a lake and pines. No picture is read, so it is ours whole.
#   python3 tools/make-dusk.py [OUT_DIR]      needs Pillow and numpy. The same picture every time
import os, sys, numpy as np
from PIL import Image, ImageDraw, ImageFilter
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'kit', 'shell', 'brand')
rgb = lambda h: np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], float)
def ramp(stops, t):   # stops: [(0..1, colour)], t: any shape
    xs = [s for s, _ in stops]; return np.stack([np.interp(t, xs, [rgb(c)[k] for _, c in stops]) for k in range(3)], -1)
def line(rng, n, octaves, rough=.5):   # a hill's edge, 0..1
    y, x = np.zeros(n), np.linspace(0, 1, n)
    for o, a in octaves: p = rng.random(o + 2); y += a * np.interp(x * o, np.arange(o + 2), p)
    y -= y.min(); return y / max(y.max(), 1e-6)
def draw(W, H, side, name):
    rng = np.random.default_rng(36); S = 2; w, h = W * S, H * S; yy, xx = np.mgrid[0:h, 0:w].astype(float)
    hz = .56 * h; cx, cy, r = (side + (W - side) * .46) * S, .335 * h, min((W - side) * S * .37, h * .27)
    a = ramp([(0, '0d0526'), (.45, '34105a'), (.78, '7a1f63'), (1, 'b43a4c')], np.clip(yy / hz, 0, 1))
    d = np.hypot(xx - cx, yy - cy); glow = np.exp(-np.maximum(0, d - r) / (r * .38))[..., None]; a = a * (1 - .5 * glow) + rgb('c23a3c') * .5 * glow
    t = (yy - (cy - r)) / (2 * r); sun = ramp([(0, 'ffd23c'), (.45, 'ff9a2e'), (1, 'e8333f')], np.clip(t, 0, 1)); band = (t * 13) % 1; gap = np.clip((t - .12) * .62, 0, .5); on = (d < r) & (band > gap); a[on] = sun[on]
    for _ in range(46):
        x, y = rng.integers(0, w), rng.integers(0, int(hz * .55)); s = rng.integers(1, 3)
        if np.hypot(x - cx, y - cy) > r * 1.15: a[y:y + s, x:x + s] = rgb('ffe6b0')
    # clouds: heaps of discs, lit from the sun's side
    for bx, by, bw in ((.10, .27, .30), (.93, .18, .26), (.30, .435, .36), (.97, .40, .30), (.62, .47, .22)):
        im = Image.new('L', (w, h)); q = ImageDraw.Draw(im); X, Y, B = bx * w, by * h, bw * w; discs = []
        for i in range(34): u = rng.random() * 2 - 1; R = B * (.05 + .11 * (1 - u * u) * rng.random()); x = X + u * B * .5; y = Y - R * .6 * rng.random() * (1 - u * u) * 2; discs.append((x, y, R)); q.ellipse((x - R, y - R, x + R, y + R), fill=255)
        q.rectangle((0, Y + B * .035, w, h), fill=0); m = np.asarray(im).astype(float) / 255; hi = Image.new('L', (w, h)); q = ImageDraw.Draw(hi); sx = 1 if cx > X else -1
        for x, y, R in discs: q.ellipse((x - R + sx * R * .22, y - R * 1.02, x + R * .78 + sx * R * .22, y + R * .55), fill=int(120 + 110 * rng.random()))
        L = np.asarray(hi.filter(ImageFilter.GaussianBlur(3 * S))).astype(float)[..., None] / 255; c = rgb('4a1656') * (1 - L) + rgb('f0704a') * L; a = np.where(m[..., None] > .5, c, a)
    # hills, far to near
    for k, (top, amp, col, edge) in enumerate(((.43, .085, '3b1560', '8a3568'), (.485, .055, '2a1050', '5a2160'))):
        e = (top * h + (1 - line(rng, w, ((9, 1), (22, .38), (60, .12)))) * amp * h)[None]; a = np.where((yy > e)[..., None], rgb(col) + (rgb(edge) - rgb(col)) * np.clip(1 - (yy - e) / (.03 * h), 0, 1)[..., None], a)
    # the lake: what stands above it, upside down, darker and drawn out
    depth = (yy - hz) / (.17 * h); src = np.clip(hz - (yy - hz) * 1.7 + 2.5 * S * np.sin(yy / (1.3 * S)) , 0, hz - 1).astype(int); jig = np.clip(xx + 5 * S * np.sin(yy / (2.1 * S) + xx / (60 * S)) * np.clip(depth, 0, 1), 0, w - 1).astype(int); wat = a[src, jig] * .62 + rgb('241058') * .22; a = np.where((yy > hz)[..., None], wat, a)
    # the town: small blocks with lit windows, and their light on the water
    im = Image.fromarray(a.clip(0, 255).astype('uint8')); q = ImageDraw.Draw(im); x = 0
    while x < w:
        bw = int(rng.integers(5, 12)) * S; far = abs(x / w - .5); bh = int((rng.random() ** 2 * .052 + .010) * h); q.rectangle((x, hz - bh, x + bw, hz), fill='#220c45')
        for yy1 in range(int(hz - bh + 2 * S), int(hz - S), 4 * S):
            for x1 in range(x + 2 * S, x + bw - S, 3 * S):
                if rng.random() < .5: q.rectangle((x1, yy1, x1 + S - 1, yy1 + S), fill=('#ffcf5a', '#ff9440', '#ffe6a0')[int(rng.integers(3))])
        if rng.random() < .8:
            for j in range(int(rng.integers(5, 16))): y = hz + 3 * S + j * 5 * S; o = int(rng.integers(-2, 3)) * S; q.rectangle((x + bw / 2 + o - (3 - j * .14) * S, y, x + bw / 2 + o + (3 - j * .14) * S, y + S), fill=('#c8703c', '#a8504a', '#7a3450')[min(2, j // 5)])
        x += bw + int(rng.integers(0, 5)) * S
    q.line((0, hz, w, hz), fill='#ff9440', width=S)
    # the near shore and the pines
    e = .735 * h - line(rng, w, ((5, 1), (30, .22), (160, .10))) * .05 * h - np.clip((np.arange(w) / w - .55) / .45, 0, 1) ** 1.5 * .10 * h; q.polygon([(0, h)] + [(i, e[i]) for i in range(0, w, 2)] + [(w, h)], fill='#0d0626')
    def pine(x, base, tall):
        q.rectangle((x - tall * .012, base - tall * .2, x + tall * .012, base + 4 * S), fill='#0a041e')
        for i in range(15): f = i / 14; y = base - tall * (1 - f * .9); half = tall * (.018 + .19 * f) * (.82 + .3 * rng.random()); q.polygon([(x, y - tall * .06), (x - half, y + tall * .035), (x - half * .4, y + tall * .02), (x, y + tall * .045), (x + half * .4, y + tall * .02), (x + half, y + tall * .035)], fill='#0a041e')
    for fx, tall in ((.945, .37), (.865, .27), (.995, .30), (.80, .16), (.755, .11), (.70, .07), (.03, .10), (.075, .07), (.22, .05)): i = min(w - 1, int(fx * w)); pine(i, e[i] + 3 * S, tall * h)
    b = np.asarray(im.resize((W, H), Image.LANCZOS)).astype(float); y = np.arange(H) / H; g = np.clip((y - .74) / .2, 0, 1)[:, None, None]; b = b * (1 - g) + rgb('1a0f38') * g
    b *= (.68 * (1 - .5 * np.clip((.21 - y) / .13, 0, 1)))[:, None, None]; Image.fromarray(b.clip(0, 255).astype('uint8')).save(os.path.join(OUT, name), 'WEBP', quality=88, method=6); print(name, W, H)
draw(720, 720, 207, 'dusk.webp'); draw(640, 480, 190, 'dusk-wide.webp'); draw(1920, 1080, 310, 'dusk-16x9.webp')
