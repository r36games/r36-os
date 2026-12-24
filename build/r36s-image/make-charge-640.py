"""Checked-against: tools/experience/make_splash.py (origin/main d9cd83f8: the R36 Ultra's charging pictures, sky(),
charge_picture(), digits(), the R36D digit sheet format), devices/r36-ultra/overlay/opt/r36/splash/charge-720x720-*.bgra.gz, the R36S
framebuffer as one tested console reports it (fb0 640x480, 32 bits, BGRA, virtual 640x960). 17 Dec 2026.
THE R36S CHARGING PICTURES (0.3.6.2), in the Ultra's design, laid out for 640x480 (text never under 19 px at this size):
  charge-640x480-0..5.bgra.gz      the battery filling, "Charging", "Hold the power button to play"
  charge-low-640x480-0..2.bgra.gz  the same battery, "Charging", "Not enough charge to play yet" (the start is held: battery too low)
  empty-640x480.bgra.gz            no charger and the battery too low to start: "Battery empty", "Plug in the charger"
  charge-digits-640x480.r36d       0..9 and % as alpha cells (R36D), drawn by r36s-charge between the battery and "Charging"
Run: python3 build/r36s-image/make-charge-640.py devices/r36s/overlay/opt/r36/splash   (PNG proofs go to $PNG when it is set)"""
import gzip, os, struct, sys
from PIL import Image, ImageDraw, ImageFilter, ImageFont
OUT = sys.argv[1]; os.makedirs(OUT, exist_ok=True); PNG = os.environ.get('PNG')
FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'; FONTR = FONT.replace('-Bold', '')
W, H, K = 640, 480, 4
TEXT, LAV, MUTED, DIMC = (250, 248, 255), (200, 182, 255), (211, 201, 234), (157, 143, 194)
SUN = [(123, 92, 255), (224, 85, 155), (255, 154, 90)]
# the layout at 640x480 (r36s-charge draws the percent at PCT_Y): the battery, the percent, "Charging", the way on at the foot
BX, BY, BW, BH, BR, LW = 206, 104, 228, 108, 24, 8
PCT_Y, LABEL_Y, HINT_Y = 276, 350, 430

def sky(w, h):
    g = Image.radial_gradient('L').resize((int(w * 1.6), int(h * 1.6)), Image.BICUBIC).crop((int(w * .3), int(h * .38), int(w * .3) + w, int(h * .38) + h))
    return Image.composite(Image.new('RGB', (w, h), (11, 11, 24)), Image.new('RGB', (w, h), (36, 23, 70)), g.point(lambda v: min(255, int(v * 1.25))))

def sunset_at(t):
    t = max(0.0, min(1.0, t)) * 2; i = min(1, int(t)); f = t - i
    return tuple(round(a + (b - a) * f) for a, b in zip(SUN[i], SUN[i + 1]))

def picture(frac, label, hint, bolt=True):
    big = sky(W, H).resize((W * K, H * K), Image.BICUBIC)
    bx, by, bw, bh, r, lw = BX * K, BY * K, BW * K, BH * K, BR * K, LW * K
    glow = Image.new('L', big.size, 0); ImageDraw.Draw(glow).rounded_rectangle([bx, by, bx + bw, by + bh], radius=r, fill=120)
    glow = glow.filter(ImageFilter.GaussianBlur(26 * K)); big = Image.composite(Image.new('RGB', big.size, (123, 92, 255)), big, glow.point(lambda v: int(v * .45 * max(.25, frac))))
    d = ImageDraw.Draw(big); d.rounded_rectangle([bx, by, bx + bw, by + bh], radius=r, outline=LAV, width=lw)
    d.rounded_rectangle([bx + bw + 8 * K, by + 34 * K, bx + bw + 22 * K, by + bh - 34 * K], radius=5 * K, fill=LAV)
    gap = 9 * K; ix, iy, iw, ih = bx + lw + gap, by + lw + gap, bw - 2 * (lw + gap), bh - 2 * (lw + gap); fw = int(iw * frac)
    if fw > 0:
        fill = Image.new('RGB', (iw, ih)); fd = ImageDraw.Draw(fill)
        for x in range(iw): fd.line([x, 0, x, ih], fill=sunset_at(x / iw))
        m = Image.new('L', (iw, ih), 0); ImageDraw.Draw(m).rounded_rectangle([0, 0, max(fw, 24 * K), ih], radius=11 * K, fill=255)
        if fw < iw: ImageDraw.Draw(m).rectangle([fw, 0, iw, ih], fill=0)
        big.paste(fill, (ix, iy), m)
    if bolt:
        cx, cy, s = bx + bw / 2, by + bh / 2, 39 * K
        pts = [(cx + .12 * s, cy - .95 * s), (cx - .55 * s, cy + .14 * s), (cx - .06 * s, cy + .14 * s), (cx - .16 * s, cy + .95 * s), (cx + .55 * s, cy - .16 * s), (cx + .06 * s, cy - .16 * s)]
        d.polygon(pts, fill=TEXT, outline=(28, 18, 54), width=4 * K)
    d.text((W * K / 2, LABEL_Y * K), label, font=ImageFont.truetype(FONTR, 26 * K), fill=MUTED, anchor='mm')
    d.text((W * K / 2, HINT_Y * K), hint, font=ImageFont.truetype(FONTR, 20 * K), fill=DIMC, anchor='mm')
    return big.resize((W, H), Image.LANCZOS)

def bgra(im): r, g, b = im.split(); return Image.merge('RGBA', (b, g, r, Image.new('L', im.size, 255))).tobytes()
def save(im, name):
    with gzip.GzipFile(os.path.join(OUT, name), 'wb', mtime=0) as z: z.write(bgra(im))
    if PNG: os.makedirs(PNG, exist_ok=True); im.save(os.path.join(PNG, name.replace('.bgra.gz', '.png')))

def digits(path, size=60):
    """R36D: u16 cell w, cell h, 11 x u16 advance, then 11 alpha cells (a byte a pixel): 0..9 and %"""
    f = ImageFont.truetype(FONT, size); cs = '0123456789%'; cw = max(int(f.getlength(c)) for c in cs) + 4; ch = size + 14; out = b''
    for c in cs: m = Image.new('L', (cw, ch), 0); ImageDraw.Draw(m).text((2, ch / 2), c, font=f, fill=255, anchor='lm'); out += m.tobytes()
    open(path, 'wb').write(b'R36D' + struct.pack('<13H', cw, ch, *[int(round(f.getlength(c))) for c in cs]) + out)

for i in range(6): save(picture(i / 5, 'Charging', 'Hold the power button to play'), 'charge-640x480-%d.bgra.gz' % i)
for i in range(3): save(picture(i / 5, 'Charging', 'Not enough charge to play yet'), 'charge-low-640x480-%d.bgra.gz' % i)
save(picture(0, 'Battery empty', 'Plug in the charger', bolt=False), 'empty-640x480.bgra.gz')
digits(os.path.join(OUT, 'charge-digits-640x480.r36d'))
print('R36S charging pictures in', OUT)
