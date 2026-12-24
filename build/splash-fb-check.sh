#!/bin/bash
# Checked-against: r36s-image/ultra-splash.c (fbtest: the same drawing into a buffer of a given shape, filled with 0x5a first), the
# R36 Ultra's fb0 (720x720 shown from a 720x1440 buffer, 32 bits, line_length 2880), the R36S (640x480, one or two pages). 17 Dec 2026.
# THE BOOT SCREEN RENDER CHECK (0.3.6: on an R36S the bottom of a boot screen showed old colour through the black). For every film in the
# folders given (splash-WxH.r36v, the power-on film; off-WxH.r36v, the power-off picture) and every buffer shape that size can come in
# (one page, two pages shown from either, a longer line than the picture), ultra-splash draws into the buffer and this asserts: every
# byte of every row was written (no 0x5a fill left), nothing outside the picture's width or past the last whole page is anything but
# black, and the page the panel shows holds the picture.   bash splash-fb-check.sh DIR [DIR...]    (exit 1 on any failure)
set -u; D=$(cd "$(dirname "$0")" && pwd); T=$(mktemp -d); B=$T/us; bad=0; DIRS="$*"
gcc -O2 -w -o $B $D/r36s-image/ultra-splash.c -lm || { echo "FAIL: ultra-splash does not build"; exit 1; }
for dir in "$@"; do for f in "$dir"/splash-*.r36v "$dir"/off-*.r36v; do [ -f "$f" ] || continue
  n=$(basename $f .r36v); kind=${n%%-*}; wh=${n#*-}; w=${wh%x*}; h=${wh#*x}; ex=""; [ $kind = off ] && ex=still
  for shape in "$h $((w*4)) 0" "$((2*h)) $((w*4)) 0" "$((2*h)) $((w*4)) $h" "$((2*h)) $((w*4+256)) $h" "$((2*h+7)) $((w*4)) 0"; do set -- $shape
    out=$T/fb; ULTRA_SPLASH_DIR=$dir $B fbtest $out $w $h $1 $2 $3 $ex >/dev/null || { echo "FAIL $n $shape: ultra-splash fbtest failed"; bad=1; continue; }
    r=$(python3 -I - $out $w $h $1 $2 $3 <<'PY'
import sys
f, w, h, vh, st, oy = sys.argv[1], *map(int, sys.argv[2:])
b = open(f, 'rb').read(); assert len(b) == vh * st, 'size'
left = sum(1 for r in range(vh) if b'\x5a\x5a\x5a\x5a' in b[r * st:(r + 1) * st])
pages = vh // h; outside = 0
for r in range(vh):
    row = b[r * st:(r + 1) * st]
    if any(row[w * 4:]): outside += 1
    elif not (oy <= r < oy + h) and r >= pages * h and any(row): outside += 1
vis = b[oy * st:(oy + h) * st]; lit = sum(1 for r in range(h) if any(vis[r * st:r * st + w * 4]))
print('ok' if not left and not outside and lit == h else 'rows with fill left %d, rows with colour outside the picture %d, shown rows with the picture %d of %d' % (left, outside, lit, h))
PY
)
    [ "$r" = ok ] && echo "ok   $n in $1 rows of $2 bytes, page at row $3" || { echo "FAIL $n in $1 rows of $2 bytes, page at row $3: $r"; bad=1; }
  done; done; done
# THE PILL LOADER FRAME (0.3.7: 0.3.5 and 0.3.6 shipped a splash with no pill loader and nothing failed). For every power-on film, one loader
# frame at stage 2 (R36_RUN with r36-stage 2, R36_LOADER=1, as r36-splash.service runs it) on the page the panel shows: the first three
# pills are their colours at the centre (pink, orange, yellow; the third is 82 % filled), the last two are dim, the row is otherwise the film.
mkdir -p $T/run; echo 2 > $T/run/r36-stage
for dir in $DIRS; do for f in $dir/splash-*.r36v; do [ -f "$f" ] || continue; n=$(basename $f .r36v); wh=${n#*-}; w=${wh%x*}; h=${wh#*x}
  for shape in "$h $((w*4)) 0" "$((2*h)) $((w*4)) $h"; do set -- $shape
    R36_RUN=$T/run R36_LOADER=1 ULTRA_SPLASH_DIR=$dir $B fbtest $T/fbl $w $h $1 $2 $3 >/dev/null && ULTRA_SPLASH_DIR=$dir $B fbtest $T/fb0 $w $h $1 $2 $3 >/dev/null || { echo "FAIL $n pill loader: fbtest failed"; bad=1; continue; }
    r=$(python3 -I - $T/fbl $T/fb0 $w $h $2 $3 <<'PY'
import sys
fl, f0, w, h, st, oy = sys.argv[1], sys.argv[2], *map(int, sys.argv[3:])
L, Z = open(fl, 'rb').read(), open(f0, 'rb').read()
col = [0xff5fa2, 0xff9a3c, 0xffd23f, 0x39c6ff, 0xa78bfa]
bw, bh, gap = w * 36 // 640, max(6, h * 8 // 480), w * 10 // 640; tot = 5 * bw + 4 * gap; x0, y0 = (w - tot) // 2, h * 408 // 480
px = lambda b, x, y: (b[(oy + y) * st + x * 4 + 2], b[(oy + y) * st + x * 4 + 1], b[(oy + y) * st + x * 4])
bad = []
for k in range(5):
    x, y = x0 + k * (bw + gap) + (bw // 4 if k == 2 else bw // 2), y0 + bh // 2; c = ((col[k] >> 16) & 255, (col[k] >> 8) & 255, col[k] & 255); got, film = px(L, x, y), px(Z, x, y)
    if k < 3 and max(abs(a - b) for a, b in zip(got, c)) > 6: bad.append('pill %d is %s, not its colour %s' % (k + 1, got, c))
    if k >= 3 and (got == film or max(abs(a - b) for a, b in zip(got, c)) <= 6): bad.append('pill %d is not dim (%s)' % (k + 1, got))
far = [(x, y0 + bh // 2) for x in (2, w - 3)]
if any(px(L, x, y) != px(Z, x, y) for x, y in far): bad.append('the loader row changed outside the pills')
print('ok' if not bad else '; '.join(bad))
PY
)
    [ "$r" = ok ] && echo "ok   $n pill loader frame at stage 2, page at row $3" || { echo "FAIL $n pill loader frame: $r"; bad=1; }
  done; done; done
# THE ENTRY LOADER, RENDERED (18 Dec 2026; the check above passed while
# the film drew a gold line under the word where the pills sit). Every power-on film is played picture by picture: no gold in the pill
# row from the word landing on; and the stage 2 loader frame must equal the approved pill look (splash-look/pill-stage2-WxH.png).
for dir in $DIRS; do for f in $dir/splash-*.r36v; do [ -f "$f" ] || continue; n=$(basename $f .r36v); wh=${n#*-}; w=${wh%x*}; h=${wh#*x}
  r=$(python3 -I $D/splash-look/film_check.py scan $f) && echo "ok   $n: no gold in the pill row in any picture" || { echo "FAIL $n film: $r"; bad=1; }
  echo 2 > $T/run/r36-stage; R36_RUN=$T/run R36_LOADER=1 ULTRA_SPLASH_DIR=$dir $B fbtest $T/fbl $w $h $h $((w*4)) 0 >/dev/null
  r=$(python3 -I $D/splash-look/film_check.py look $T/fbl $w $h $((w*4)) 0 $D/splash-look/pill-stage2-${w}x${h}.png ${SPLASH_LOOK_WRITE:+--write}) && echo "ok   $n: the loader frame is the approved pill look" || { echo "FAIL $n loader look: $r"; bad=1; }
done; done
rm -f $T/fbl $T/fb0 $T/run/r36-stage; rmdir $T/run
rm -f $T/us $T/fb; rmdir $T; [ $bad = 0 ] && echo "every boot screen fills every row of the buffer, nothing outside the picture" || exit 1
