#!/bin/bash
# Checked-against: r36s-image/ultra-splash.c update(), upStep(), upNext(). 29 Dec 2026.   bash build/test-splash-update.sh    (any Linux machine with gcc; 40 s)
# THE NUMBER ON AN UPDATE'S FIRST START: played through with the stages a real start writes (only quicker). It never goes back, never names a step that has not come, never stands still for 3 seconds before the menu,
# takes no jump of more than 9 in a tenth of a second, and ends at 96 with the menu. The trace is put into a copy, so the source the console's program is made from is not touched.
set -eu; D=$(cd "$(dirname "$0")" && pwd); T=$(mktemp -d); mkdir -p $T/run/r36-bring
sed 's/upNum(scr, stride, pic, w, d, nn, p); was = p; }/upNum(scr, stride, pic, w, d, nn, p); was = p; fprintf(stderr, "%.2f %.2f %.2f\\n", t - t0, p, step); }/' "$D/r36s-image/ultra-splash.c" > $T/traced.c
cmp -s $T/traced.c "$D/r36s-image/ultra-splash.c" && { echo "FAIL the trace found no place: update() has changed"; exit 1; }
cat > $T/h.c <<C
#define main us_main
#include "traced.c"
#undef main
int main(void) { int w = 640, h = 480; uint8_t *s = calloc((size_t)w * h, 4), *p = calloc((size_t)w * h, 4); update(s, w * 4, p, w, h, -1); return 0; }
C
gcc -O2 -w -o $T/us $T/h.c -lm; export R36_RUN=$T/run ULTRA_SPLASH_DIR=${1:-$D/r36s-image/overlay/opt/r36/splash}
$T/us 2> $T/said.txt & P=$!
at() { sleep "$1"; echo "$2" > "$T/run/$3"; }; at 4 1 r36-stage; at 3 2 r36-stage; for n in 5 20 45 70 100; do at .8 $n r36-bring/pct; done; at 2 3 r36-stage; at 1 4 r36-stage; at 8 1 r36-menu-up
for i in $(seq 60); do kill -0 $P 2>/dev/null || break; sleep .1; done; kill -0 $P 2>/dev/null && { echo "FAIL it does not end with the menu"; kill $P; exit 1; }
python3 -I - $T/said.txt <<'PY'
import sys
l = [tuple(map(float, x.split())) for x in open(sys.argv[1]) if x.strip()]; bad = 0
def ok(what, v, more=''):
    global bad; print(('ok   ' if v else 'FAIL ') + what, more); bad |= not v
nxt = lambda v: 64 if v < 64 else 68 if v < 68 else v + 1 if 68 < v < 86 else 87 if v < 87 else 88 if v < 88 else 96
ok('it begins at 60 and ends at 96', abs(l[0][1] - 60) < 1 and l[-1][1] == 96, '%s .. %s, %d pictures in %.1f s' % (l[0][1], l[-1][1], len(l), l[-1][0]))
ok('never back', all(b[1] >= a[1] for a, b in zip(l, l[1:])))
ok('never at a step that has not come', all(p < nxt(s) or s == 96 for _, p, s in l), str([x for x in l if x[1] >= nxt(x[2]) and x[2] < 96][:3]))
w = [(t, int(p + 1e-6)) for t, p, _ in l]; ch = [w[0][0]] + [b[0] for a, b in zip(w, w[1:]) if a[1] != b[1]]; gap = max(b - a for a, b in zip(ch, ch[1:]))
ok('the number never stands still for 3 s', gap < 3, 'longest %.1f s' % gap)
j = max([b[1] - a[1] for a in l for b in l if 0 < b[0] - a[0] <= .1] or [0]); ok('no jump', j <= 9, 'most in a tenth of a second %.1f' % j)
sys.exit(bad)
PY
