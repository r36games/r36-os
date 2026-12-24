# Checked-against: fontTools 4.65, shapely 2.2 (14 Dec 2026)
# Builds R36 Sans, the player's own font: a rounded monoline sans drawn here from stroke skeletons.
# No outside font is used or copied. Output: fonts/R36Sans-Regular.ttf and fonts/R36Sans-Bold.ttf.
#   python tools/make-font.py
import math, os, sys
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

X, C, A, D = 500, 700, 740, -200   # x-height, cap height, ascender, descender
SB = 60                            # side bearing beyond the stroke edge


def arc(cx, cy, rx, ry, a0, a1, n=28):
    return [(cx + rx * math.cos(math.radians(a0 + (a1 - a0) * i / n)), cy + ry * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


def ell(cx, cy, rx, ry):
    return arc(cx, cy, rx, ry, 0, 360, 56)


def dot(x, y):
    return ('dot', x, y)


def fill(*pts):
    return ('fill', pts)


G = {}  # char -> list of strokes (point lists), dots or fills

# ---- lowercase (bowls are 440 wide, 500 tall) ----
R, H = 210, 250
G['o'] = [ell(R, H, R, H)]
G['a'] = [ell(R, H, R, H), [(2 * R, X), (2 * R, 0)]]
G['d'] = [ell(R, H, R, H), [(2 * R, A), (2 * R, 0)]]
G['b'] = [ell(R, H, R, H), [(0, A), (0, 0)]]
G['p'] = [ell(R, H, R, H), [(0, X), (0, D)]]
G['q'] = [ell(R, H, R, H), [(2 * R, X), (2 * R, D)]]
G['g'] = [ell(R, H, R, H), [(2 * R, X), (2 * R, 0)] + arc(R, 0, R, 170, 0, -150)]
G['c'] = [arc(R, H, R, H, 40, 320)]
G['e'] = [[(0, H), (2 * R, H)] + arc(R, H, R, H, 0, 320)]
G['n'] = [[(0, X), (0, 0)], [(0, 280)] + arc(190, 280, 190, 220, 180, 0) + [(380, 0)]]
G['h'] = [[(0, A), (0, 0)], [(0, 280)] + arc(190, 280, 190, 220, 180, 0) + [(380, 0)]]
G['u'] = [[(380, X), (380, 0)], [(0, X), (0, 220)] + arc(190, 220, 190, 220, 180, 360) + [(380, 220)]]
G['m'] = [[(0, X), (0, 0)], [(0, 300)] + arc(160, 300, 160, 200, 180, 0) + [(320, 0)], [(320, 300)] + arc(480, 300, 160, 200, 180, 0) + [(640, 0)]]
G['r'] = [[(0, X), (0, 0)], [(0, 260)] + arc(220, 260, 220, 240, 180, 80)]
G['i'] = [[(0, X), (0, 0)], dot(0, 660)]
G['j'] = [[(120, X), (120, -60)] + arc(0, -60, 120, 140, 0, -150), dot(120, 660)]
G['l'] = [[(0, A), (0, 0)]]
G['f'] = [arc(250, 600, 140, 140, 30, 180) + [(110, 0)], [(0, X), (280, X)]]
G['t'] = [[(100, 680), (100, 110)] + arc(210, 110, 110, 110, 180, 300), [(0, X), (300, X)]]
G['k'] = [[(0, A), (0, 0)], [(360, X), (0, 180)], [(140, 290), (370, 0)]]
G['v'] = [[(0, X), (210, 0), (420, X)]]
G['w'] = [[(0, X), (150, 0), (300, X), (450, 0), (600, X)]]
G['x'] = [[(0, X), (400, 0)], [(400, X), (0, 0)]]
G['y'] = [[(0, X), (210, 30)], [(420, X), (150, D + 40), (60, D + 40)]]
G['z'] = [[(0, X), (380, X), (0, 0), (390, 0)]]
G['s'] = [arc(185, 375, 185, 125, 20, 270) + arc(185, 125, 185, 125, 90, -160)]

# ---- capitals ----
G['O'] = [ell(320, 350, 320, 350)]
G['Q'] = [ell(320, 350, 320, 350), [(380, 150), (620, -60)]]
G['C'] = [arc(320, 350, 320, 350, 45, 315)]
G['G'] = [arc(320, 350, 320, 350, 45, 360) + [(640, 300), (380, 300)]]
G['D'] = [[(0, 0), (0, C), (230, C)] + arc(230, 350, 330, 350, 90, -90) + [(0, 0)]]
G['B'] = [[(0, 0), (0, C), (300, C)] + arc(300, 530, 170, 170, 90, -90) + [(0, 360)], [(320, 360)] + arc(320, 180, 190, 180, 90, -90) + [(0, 0)]]
G['P'] = [[(0, 0), (0, C), (310, C)] + arc(310, 510, 190, 190, 90, -90) + [(0, 320)]]
G['R'] = [[(0, 0), (0, C), (310, C)] + arc(310, 510, 190, 190, 90, -90) + [(0, 320)], [(260, 320), (500, 0)]]
G['E'] = [[(460, C), (0, C), (0, 0), (460, 0)], [(0, 360), (400, 360)]]
G['F'] = [[(460, C), (0, C), (0, 0)], [(0, 360), (400, 360)]]
G['H'] = [[(0, C), (0, 0)], [(500, C), (500, 0)], [(0, 360), (500, 360)]]
G['I'] = [[(0, C), (0, 0)]]
G['J'] = [[(380, C), (380, 200)] + arc(190, 200, 190, 200, 0, -180)]
G['K'] = [[(0, C), (0, 0)], [(480, C), (0, 250)], [(170, 400), (500, 0)]]
G['L'] = [[(0, C), (0, 0), (420, 0)]]
G['M'] = [[(0, 0), (0, C), (330, 180), (660, C), (660, 0)]]
G['N'] = [[(0, 0), (0, C), (520, 0), (520, C)]]
G['A'] = [[(0, 0), (290, C), (580, 0)], [(100, 230), (480, 230)]]
G['V'] = [[(0, C), (290, 0), (580, C)]]
G['W'] = [[(0, C), (200, 0), (420, C), (640, 0), (840, C)]]
G['X'] = [[(0, C), (520, 0)], [(520, C), (0, 0)]]
G['Y'] = [[(0, C), (270, 360), (540, C)], [(270, 360), (270, 0)]]
G['Z'] = [[(0, C), (500, C), (0, 0), (510, 0)]]
G['T'] = [[(0, C), (540, C)], [(270, C), (270, 0)]]
G['U'] = [[(0, C), (0, 250)] + arc(260, 250, 260, 250, 180, 360) + [(520, C)]]
G['S'] = [arc(250, 530, 240, 170, 25, 270) + arc(250, 180, 260, 180, 90, -155)]

# ---- digits (all 500 wide where possible, so scores do not jump) ----
G['0'] = [ell(250, 350, 250, 350)]
G['1'] = [[(60, 560), (250, C), (250, 0)], [(70, 0), (430, 0)]]
G['2'] = [arc(240, 500, 220, 200, 160, -30) + [(10, 0), (480, 0)]]
G['3'] = [arc(240, 530, 210, 170, 150, -90) + [(180, 360)], [(180, 360)] + arc(240, 190, 230, 190, 90, -150)]
G['4'] = [[(380, 0), (380, C), (0, 200), (500, 200)]]
G['5'] = [[(440, C), (80, C), (50, 400)] + arc(250, 230, 230, 230, 140, -150)]
G['6'] = [ell(250, 230, 230, 230), arc(250, 230, 230, 230, 180, 180) + [(20, 230)] + arc(330, 280, 310, 420, 180, 95)]
G['7'] = [[(0, C), (480, C), (170, 0)]]
G['8'] = [ell(250, 540, 190, 160), ell(250, 200, 230, 200)]
G['9'] = [ell(250, 470, 230, 230), [(480, 470)] + arc(170, 420, 310, 420, 0, -85)]

# ---- punctuation and symbols ----
G['.'] = [dot(0, 0)]
G[','] = [[(20, 30), (-30, -120)]]
G[':'] = [dot(0, 0), dot(0, X - 40)]
G[';'] = [[(20, 30), (-30, -120)], dot(20, X - 40)]
G['!'] = [[(0, C), (0, 200)], dot(0, 0)]
G['?'] = [arc(200, 520, 190, 180, 160, -60) + [(200, 340), (200, 200)], dot(200, 0)]
G["'"] = [[(0, C), (0, 520)]]
G['’'] = [[(20, C), (-20, 520)]]
G['‘'] = [[(-20, C), (20, 520)]]
G['"'] = [[(0, C), (0, 520)], [(140, C), (140, 520)]]
G['“'] = [[(-20, C), (20, 520)], [(120, C), (160, 520)]]
G['”'] = [[(20, C), (-20, 520)], [(160, C), (120, 520)]]
G['-'] = [[(0, 300), (260, 300)]]
G['–'] = [[(0, 300), (500, 300)]]
G['—'] = [[(0, 300), (900, 300)]]
G['_'] = [[(0, -100), (500, -100)]]
G['+'] = [[(0, 300), (440, 300)], [(220, 80), (220, 520)]]
G['='] = [[(0, 210), (440, 210)], [(0, 390), (440, 390)]]
G['<'] = [[(420, 520), (0, 300), (420, 80)]]
G['>'] = [[(0, 520), (420, 300), (0, 80)]]
G['/'] = [[(0, -80), (360, 760)]]
G['\\'] = [[(360, -80), (0, 760)]]
G['|'] = [[(0, 760), (0, -160)]]
G['('] = [arc(260, 300, 260, 470, 120, 240)]
G[')'] = [arc(0, 300, 260, 470, 60, -60)]
G['['] = [[(180, 760), (0, 760), (0, -160), (180, -160)]]
G[']'] = [[(0, 760), (180, 760), (180, -160), (0, -160)]]
G['{'] = [[(200, 760), (100, 760), (100, 360), (0, 300), (100, 240), (100, -160), (200, -160)]]
G['}'] = [[(0, 760), (100, 760), (100, 360), (200, 300), (100, 240), (100, -160), (0, -160)]]
G['*'] = [[(200, 700), (200, 380)], [(50, 610), (350, 470)], [(50, 470), (350, 610)]]
G['#'] = [[(150, 0), (230, C)], [(370, 0), (450, C)], [(40, 230), (540, 230)], [(70, 470), (570, 470)]]
G['%'] = [ell(130, 560, 120, 140), ell(530, 140, 120, 140), [(80, 0), (580, C)]]
G['&'] = [[(560, 0)] + [(140, 470)] + arc(260, 560, 130, 140, 220, -40) + [(90, 230)] + arc(260, 200, 220, 200, 150, 300) + [(560, 320)]]
G['@'] = [ell(330, 310, 140, 170), [(470, 470), (470, 200)] + arc(560, 200, 90, 90, 180, 360) + arc(370, 260, 280, 360, 15, 330)]
G['$'] = [arc(250, 530, 230, 160, 25, 270) + arc(250, 180, 250, 160, 90, -155), [(250, 780), (250, -80)]]
G['°'] = [ell(110, 600, 100, 100)]
G['·'] = [dot(0, 300)]
G['•'] = [fill(*ell(110, 300, 110, 110))]
G['…'] = [dot(0, 0), dot(260, 0), dot(520, 0)]
G['×'] = [[(0, 100), (400, 500)], [(400, 100), (0, 500)]]
G['‹'] = [[(220, 480), (0, 280), (220, 80)]]
G['›'] = [[(0, 480), (220, 280), (0, 80)]]
G['«'] = [[(220, 480), (0, 280), (220, 80)], [(440, 480), (220, 280), (440, 80)]]
G['»'] = [[(0, 480), (220, 280), (0, 80)], [(220, 480), (440, 280), (220, 80)]]
G['←'] = [[(700, 300), (0, 300)], [(250, 520), (0, 300), (250, 80)]]
G['→'] = [[(0, 300), (700, 300)], [(450, 520), (700, 300), (450, 80)]]
G['↑'] = [[(300, -50), (300, 700)], [(80, 450), (300, 700), (520, 450)]]
G['↓'] = [[(300, 700), (300, -50)], [(80, 200), (300, -50), (520, 200)]]
G['↔'] = [[(0, 300), (800, 300)], [(230, 500), (0, 300), (230, 100)], [(570, 500), (800, 300), (570, 100)]]
G['↕'] = [[(250, -80), (250, 730)], [(50, 520), (250, 730), (450, 520)], [(50, 130), (250, -80), (450, 130)]]
G['▶'] = [fill((0, 0), (560, 330), (0, 660))]
G['◀'] = [fill((560, 0), (0, 330), (560, 660))]
G['▸'] = [fill((0, 120), (360, 330), (0, 540))]
G['◂'] = [fill((360, 120), (0, 330), (360, 540))]
G['▲'] = [fill((0, 0), (640, 0), (320, 600))]
G['▼'] = [fill((0, 600), (640, 600), (320, 0))]
G['★'] = [fill(*[(330 + (330 if i % 2 == 0 else 135) * math.cos(math.radians(90 + 36 * i)), 330 + (330 if i % 2 == 0 else 135) * math.sin(math.radians(90 + 36 * i))) for i in range(10)])]
G['⌫'] = [[(240, 600), (900, 600), (900, 0), (240, 0), (0, 300), (240, 600)], [(450, 420), (720, 180)], [(720, 420), (450, 180)]]
G['⇧'] = [[(170, 0), (170, 300), (0, 300), (300, 680), (600, 300), (430, 300), (430, 0), (170, 0)]]
G['⇪'] = [[(170, 160), (170, 360), (0, 360), (300, 720), (600, 360), (430, 360), (430, 160), (170, 160)], [(170, 0), (430, 0)]]
SPACES = {' ': 260, ' ': 260, ' ': 60, ' ': 120}

# accented letters by composing a base and a mark
MARKS = {'acute': [[(-60, 0), (60, 120)]], 'grave': [[(60, 0), (-60, 120)]], 'uml': [dot(-90, 60), dot(90, 60)],
         'circ': [[(-110, 0), (0, 110), (110, 0)]], 'tilde': [arc(-60, 40, 60, 60, 180, 0, 10) + arc(60, 40, 60, 60, 180, 360, 10)],
         'ring': [ell(0, 60, 70, 70)], 'cedil': [[(0, 0), (60, -110), (-40, -170)]]}
for base, kinds in {'a': 'acute grave uml circ tilde ring', 'e': 'acute grave uml circ', 'i': 'acute grave uml circ', 'o': 'acute grave uml circ tilde',
                    'u': 'acute grave uml circ', 'n': 'tilde', 'c': 'cedil', 'y': 'acute uml', 'A': 'acute grave uml circ tilde ring',
                    'E': 'acute grave uml circ', 'I': 'acute grave uml circ', 'O': 'acute grave uml circ tilde', 'U': 'acute grave uml circ',
                    'N': 'tilde', 'C': 'cedil'}.items():
    for k in kinds.split():
        import unicodedata
        name = {'acute': 'ACUTE', 'grave': 'GRAVE', 'uml': 'DIAERESIS', 'circ': 'CIRCUMFLEX', 'tilde': 'TILDE', 'ring': 'RING ABOVE', 'cedil': 'CEDILLA'}[k]
        try:
            ch = unicodedata.lookup('LATIN %s LETTER %s WITH %s' % ('SMALL' if base.islower() else 'CAPITAL', base.upper(), name))
        except KeyError:
            continue
        pts = [p for s in G[base] if isinstance(s, list) for p in s] or [(0, 0)]
        cx = (min(p[0] for p in pts) + max(p[0] for p in pts)) / 2
        if base == 'i':
            body = [G['i'][0]]
        else:
            body = list(G[base])
        y0 = -10 if k == 'cedil' else ((C if base.isupper() else X) + 90)
        mark = []
        for s in MARKS[k]:
            if isinstance(s, tuple) and s[0] == 'dot':
                mark.append(dot(cx + s[1], y0 + s[2]))
            else:
                mark.append([(cx + x, y0 + y) for x, y in s])
        G[ch] = body + mark


def outline(strokes, sw):
    shapes = []
    for s in strokes:
        if isinstance(s, tuple) and s[0] == 'dot':
            shapes.append(Point(s[1], s[2]).buffer(sw * 0.62, 32))
        elif isinstance(s, tuple) and s[0] == 'fill':
            shapes.append(Polygon(s[1]).buffer(sw * 0.15, 8))
        else:
            shapes.append(LineString(s).buffer(sw / 2, 12, cap_style='round', join_style='round'))
    return unary_union(shapes).simplify(2)


def ring_to_pen(pen, coords, clockwise, dx):
    pts = [(round(x + dx), round(y)) for x, y in list(coords)[:-1]]
    area = sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1] for i in range(len(pts)))
    if (area < 0) != clockwise:
        pts.reverse()
    clean = [p for i, p in enumerate(pts) if p != pts[i - 1]]
    if len(clean) < 3:
        return
    pen.moveTo(clean[0])
    for p in clean[1:]:
        pen.lineTo(p)
    pen.closePath()


def build(style, sw, out):
    order = ['.notdef'] + [c for c in SPACES] + sorted(G)
    names = {c: ('uni%04X' % ord(c)) for c in order if c != '.notdef'}
    glyphs, metrics, cmap = {}, {}, {}
    pen = TTGlyphPen(None)
    for r in ([(0, 0), (0, C), (450, C), (450, 0)], [(60, 60), (390, 60), (390, C - 60), (60, C - 60)]):
        pen.moveTo(r[0]); [pen.lineTo(p) for p in r[1:]]; pen.closePath()
    glyphs['.notdef'] = pen.glyph(); metrics['.notdef'] = (550, 0)
    for c, w in SPACES.items():
        glyphs[names[c]] = TTGlyphPen(None).glyph(); metrics[names[c]] = (w, 0); cmap[ord(c)] = names[c]
    for c in sorted(G):
        geo = outline(G[c], sw)
        minx, _, maxx, _ = geo.bounds
        dx = SB - minx
        pen = TTGlyphPen(None)
        for poly in getattr(geo, 'geoms', [geo]):
            ring_to_pen(pen, poly.exterior.coords, True, dx)
            for hole in poly.interiors:
                ring_to_pen(pen, hole.coords, False, dx)
        g = pen.glyph()
        glyphs[names[c]] = g
        metrics[names[c]] = (round(maxx - minx + 2 * SB), SB)
        cmap[ord(c)] = names[c]
    fb = FontBuilder(1000, isTTF=True)
    fb.setupGlyphOrder(['.notdef'] + [names[c] for c in order[1:]])
    fb.setupCharacterMap(cmap)
    fb.setupGlyf(glyphs)
    fb.setupHorizontalMetrics(metrics)
    fb.setupHorizontalHeader(ascent=900, descent=-260)
    fam = 'R36 Sans'
    fb.setupNameTable({'familyName': fam, 'styleName': style, 'uniqueFontIdentifier': fam + ' ' + style,
                       'fullName': fam + ' ' + style, 'psName': 'R36Sans-' + style, 'version': 'Version 1.000',
                       'copyright': 'R36 Sans, drawn for R36 Games OS (2026)'})
    fb.setupOS2(sTypoAscender=900, sTypoDescender=-260, sTypoLineGap=0, usWinAscent=1000, usWinDescent=300,
                sxHeight=X, sCapHeight=C, usWeightClass=700 if style == 'Bold' else 400,
                fsSelection=0x20 if style == 'Bold' else 0x40, achVendID='R36G')
    fb.setupPost()
    fb.font['head'].macStyle = 1 if style == 'Bold' else 0
    fb.save(out)
    print(out, len(cmap), 'characters')


if __name__ == '__main__':
    root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'fonts')
    os.makedirs(root, exist_ok=True)
    build('Regular', 78, os.path.join(root, 'R36Sans-Regular.ttf'))
    build('Bold', 124, os.path.join(root, 'R36Sans-Bold.ttf'))
