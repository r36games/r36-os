#!/usr/bin/env python3
# Checked-against: ultra-splash.c (noteRead, say: width, height, one byte of cover a dot), overlay/opt/r36/splash/first-en-*.r36t (DejaVu Sans, white over grey, made the same way without a tool). 28 Dec 2026.
# The words the loading screen shows without the menu's program: grow (a games drive is being copied to a bigger one) and stuck (the menu cannot start). English only.
#   python make-words.py FONT_DIR        writes overlay/opt/r36/splash/{grow,stuck}-en-{720x720,640x480}.r36t
import os, struct, sys
from PIL import Image, ImageDraw, ImageFont
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, 'overlay/opt/r36/splash')
GROW = [('Moving your games to the whole card', 1, 255), ('Takes a few minutes. Please leave it on', 0, 190)]
STUCK = [('The menu could not start', 2, 255), ('', 0, 0), ('Hold the power button to switch off,', 1, 230), ('then switch it on again.', 1, 230), ('', 0, 0),
         ('If this comes back, put the card in a computer', 0, 230), ('and open the R36 Games app.', 0, 230), ('', 0, 0), ('Your games and saves are still on the card.', 0, 170)]
def make(name, lines, wh, sizes, room):
    fonts = [ImageFont.truetype(os.path.join(sys.argv[1], 'DejaVuSans.ttf'), s) for s in sizes]; rows = []
    for text, k, light in lines: rows.append((text, fonts[k], light, int(sizes[k] * (1.5 if text else .7))))
    w = max(int(f.getlength(t)) for t, f, _, _ in rows) + 8; w += w % 2; h = sum(r[3] for r in rows); assert w <= wh[0] - 16 and h <= room, (name, wh, w, h)
    im = Image.new('L', (w, h)); d = ImageDraw.Draw(im); y = 0
    for t, f, light, high in rows: d.text((w / 2, y + high / 2), t, font=f, fill=light, anchor='mm'); y += high
    open(os.path.join(OUT, '%s-en-%dx%d.r36t' % (name, *wh)), 'wb').write(struct.pack('<HH', w, h) + im.tobytes()); print(name, wh, w, h)
for wh, g, s in (((720, 720), (20, 24, 34), (23, 27, 38)), ((640, 480), (15, 18, 26), (20, 23, 32))):
    make('grow', GROW, wh, g, 74 if wh[0] == 720 else 54); make('stuck', STUCK, wh, s, wh[1] - 40)
