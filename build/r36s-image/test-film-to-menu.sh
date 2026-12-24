#!/bin/bash
# Checked-against: ultra-splash.c (the film, the bars, /run/r36-stage and /run/r36-menu-up through R36_RUN), the runtime's tools/splash-corner (panel.sh the empty HDMI socket as a 720x720 screen, watch.c what the screen's own mouse layer
# does, start.mjs the shortest program that opens the screen with the real add-on), home.sh SDL_VIDEODRIVER=kmsdrm. 23 Dec 2026.
# THE POWER-ON FILM HANDING OVER TO THE MENU, with the card's own two programs: the film and its bars play on the framebuffer to the last stage, the add-on takes the screen while they still run, then the bars end. Passes when the film
# played whole, SDL's mouse arrow is never put on the screen, and what the screen showed when the add-on took it is the film's last picture with the bars (not black, nothing white in the corner).
# The Pi's own framebuffer has 16 bits a dot and the film player asks for 32, as the console has: the player is given a buffer of the Ultra's shape (720x720 shown out of 720x1440), and what it draws is copied to the real one all the time.
#   on an arm64 computer (a Pi with nothing in its HDMI socket, sudo, gcc): bash test-film-to-menu.sh RUNTIME_TREE ADDON FILM_FOLDER      RUNTIME_TREE has ultra-run (with node_modules) and tools; NODE=node
set -u; H=$(cd "$(dirname "$0")" && pwd); RT=$(cd "$1" && pwd); AD=$(readlink -f "$2"); FILM=$(cd "$3" && pwd); T=$(mktemp -d); K=$RT/tools/splash-corner; bad=0
cat > "$T/fb.c" <<'C_END'
#define _GNU_SOURCE
#include <dlfcn.h>
#include <fcntl.h>
#include <linux/fb.h>
#include <stdarg.h>
#include <stdlib.h>
#include <string.h>
static int at = -1;
int open(const char *p, int f, ...) { static int (*o)(const char *, int, ...); if (!o) o = dlsym(RTLD_NEXT, "open"); va_list a; va_start(a, f); int m = va_arg(a, int); va_end(a); if (strcmp(p, "/dev/fb0")) return o(p, f, m); return at = o(getenv("FB_FILE"), O_RDWR); }
int ioctl(int d, unsigned long r, ...) { static int (*k)(int, unsigned long, void *); if (!k) k = dlsym(RTLD_NEXT, "ioctl"); va_list a; va_start(a, r); void *p = va_arg(a, void *); va_end(a); if (d < 0 || d != at) return k(d, r, p);
  if (r == FBIOGET_VSCREENINFO) { struct fb_var_screeninfo *v = p; memset(v, 0, sizeof *v); v->xres = v->xres_virtual = v->yres = 720; v->yres_virtual = 1440; v->bits_per_pixel = 32; return 0; }
  if (r == FBIOGET_FSCREENINFO) { struct fb_fix_screeninfo *x = p; memset(x, 0, sizeof *x); x->line_length = 2880; x->smem_len = 2880 * 1440; return 0; } return -1; }
C_END
cat > "$T/copy.py" <<'PY_END'
import sys, time, os, numpy as np
s = np.memmap(sys.argv[1], np.uint8, 'r', shape=(1440, 720, 4)); f = os.open('/dev/fb0', os.O_WRONLY)
while not os.path.exists(sys.argv[2]):
    p = s[:720].astype(np.uint16); os.pwrite(f, ((p[..., 2] >> 3) << 11 | (p[..., 1] >> 2) << 5 | p[..., 0] >> 3).astype('<u2').tobytes(), 0); time.sleep(.03)
PY_END
cat > "$T/look.py" <<'PY_END'
import sys
b, r = open(sys.argv[1] + '/before.raw', 'rb').read(), open(sys.argv[1] + '/real.raw', 'rb').read(); px = lambda x, y: b[(y * 720 + x) * 4:(y * 720 + x) * 4 + 3]
if len(b) != 2073600 or len(r) != 1036800: print('FAIL the framebuffer could not be read: %d and %d bytes' % (len(b), len(r))); sys.exit(1)
lit = sum(max(px(x, y)) > 40 for x in range(0, 720, 8) for y in range(0, 720, 8)); bars = len({px(x, 612) for x in range(200, 520)}); white = sum(min(px(x, y)) > 200 for x in range(64) for y in range(64))
real = sum((r[i] | r[i + 1] << 8) >> 11 > 4 for i in ((y * 720 + x) * 2 for x in range(0, 720, 8) for y in range(0, 720, 8)))
ok = lit > 200 and real > 200 and bars > 20 and not white
print('%s the last picture before the menu: %d of 8100 spots lit (%d on the real screen), %d colours across the bars, %d white dots in the top left corner' % ('ok  ' if ok else 'FAIL', lit, real, bars, white)); sys.exit(not ok)
PY_END
cat > "$T/run.sh" <<'SH_END'
cd "$FT_T"; W=$LD_PRELOAD; unset LD_PRELOAD; mkdir run; for i in 1 2 3 4 5 6 7 8 9 10; do [ "$(cat /sys/class/graphics/fb0/virtual_size)" = 720,720 ] && break; sleep .3; done; echo "framebuffer $(cat /sys/class/graphics/fb0/virtual_size), $(cat /sys/class/graphics/fb0/bits_per_pixel) bits a dot"
truncate -s 4147200 fb.raw; python3 copy.py fb.raw copy-end & c=$!; echo 1 > run/r36-stage
LD_PRELOAD=$FT_T/fb.so FB_FILE=$FT_T/fb.raw R36_LANDING=/none R36_LOADER=1 R36_RUN=$FT_T/run ULTRA_SPLASH_DIR=$FT_FILM "$FT_SPLASH" > film.txt 2>&1 & f=$!
for i in $(seq 120); do grep -q "last picture at" film.txt && break; sleep .1; done; echo 4 > run/r36-stage; sleep 1; head -c 2073600 fb.raw > before.raw; head -c 1036800 /dev/fb0 > real.raw
LD_PRELOAD=$W "$FT_N" "$FT_K/start.mjs" "$FT_AD" 30 Menu; echo "start rc $?"; touch run/r36-menu-up; wait $f; echo "film rc $?"; touch copy-end; wait $c
SH_END
gcc -shared -fPIC -O2 "$T/fb.c" -o "$T/fb.so" -ldl && gcc -shared -fPIC -I/usr/include/libdrm "$K/watch.c" -o "$T/watch.so" -ldl && python3 "$K/edid.py" 720 720 "$T/e720.bin" || exit 1
export FT_T=$T FT_FILM=$FILM FT_N=${NODE:-node} FT_K=$K FT_AD=$AD FT_SPLASH=$H/overlay/usr/local/bin/ultra-splash
PANEL_EDID=$T XDG_RUNTIME_DIR=$T SDL_VIDEODRIVER=kmsdrm WATCH_OUT=$T/w LD_PRELOAD=$T/watch.so timeout 90 bash "$K/panel.sh" 720 bash "$T/run.sh" > "$T/out.txt" 2>&1; cat "$T/out.txt" "$T/film.txt"; cat "$T"/w.*.log > "$T/all.log" 2>/dev/null
grep -q "screen 720x720" "$T/out.txt" && grep -q "start rc 0" "$T/out.txt" || { echo "FAIL the add-on did not take the 720x720 screen"; bad=1; }
grep -q "last picture at" "$T/film.txt" && grep -q "pill loader ended" "$T/film.txt" || { echo "FAIL the film or its bars did not play to the end"; bad=1; }
if grep -q "setcrtc" "$T/all.log"; then a=$(awk '/cursor flags/ {split($3,f,"="); for (i=4;i<=NF;i++) if ($i ~ /^handle=/) {split($i,h,"="); if (f[2]%2==1 && h[2]!=0) n++}} END {print n+0}' "$T/all.log"); [ "$a" = 0 ] && echo "ok   the mouse arrow was never on the screen" || { echo "FAIL the mouse arrow was put on the screen $a times"; bad=1; }
else echo "FAIL nothing was seen of the screen: the watcher did not run"; bad=1; fi
python3 "$T/look.py" "$T" || bad=1; head -4 "$T/all.log"
[ $bad = 0 ] && echo "film to menu: passed" || echo "film to menu: FAILED (kept: $T)"; exit $bad
