#!/bin/bash
# Checked-against: r36s-image/ultra-splash.c main(), update(), loader(), whole(); home.sh (/run/r36-menu-up). 29 Dec 2026.   bash build/test-splash-left.sh FILM_FOLDER [PICTURE_FOLDER]    (any Linux machine with gcc; 40 s)
# WHAT STAYS IN THE SCREEN'S OWN MEMORY WHEN THE MENU IS UP. The panel shows it between two programs, so at every start of a game. The real program runs on a buffer of the console's shape, once as a normal start and once as an
# update's first start: both must leave the same picture, the film's last, on every page, with no number, no words and no pills. While the update's start is still going its picture must be there, or the test sees nothing.
set -u; D=$(cd "$(dirname "$0")" && pwd); FILM=$(cd "$1" && pwd); SHOW=${2:-}; T=$(mktemp -d); bad=0
cat > $T/fb.c <<'C'
#define _GNU_SOURCE
#include <dlfcn.h>
#include <fcntl.h>
#include <linux/fb.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
static int at = -1;
int open(const char *p, int f, ...) { static int (*o)(const char *, int, ...); if (!o) o = dlsym(RTLD_NEXT, "open"); va_list a; va_start(a, f); int m = va_arg(a, int); va_end(a);
  if (!strncmp(p, "/dev/tty", 8)) return -1; if (strcmp(p, "/dev/fb0")) return o(p, f, m); return at = o(getenv("FB_FILE"), O_RDWR); }
FILE *fopen(const char *p, const char *m) { static FILE *(*o)(const char *, const char *); if (!o) o = dlsym(RTLD_NEXT, "fopen"); return !strncmp(p, "/sys/class/graphics", 19) || !strcmp(p, "/run/r36-splash-end") ? NULL : o(p, m); }
int ioctl(int d, unsigned long r, ...) { static int (*k)(int, unsigned long, void *); if (!k) k = dlsym(RTLD_NEXT, "ioctl"); va_list a; va_start(a, r); void *p = va_arg(a, void *); va_end(a); if (d < 0 || d != at) return k(d, r, p);
  int w = atoi(getenv("FB_W")), h = atoi(getenv("FB_H")), v2 = atoi(getenv("FB_V"));
  if (r == FBIOGET_VSCREENINFO) { struct fb_var_screeninfo *v = p; memset(v, 0, sizeof *v); v->xres = v->xres_virtual = w; v->yres = h; v->yres_virtual = v2; v->bits_per_pixel = 32; return 0; }
  if (r == FBIOGET_FSCREENINFO) { struct fb_fix_screeninfo *x = p; memset(x, 0, sizeof *x); x->line_length = w * 4; x->smem_len = w * 4 * v2; return 0; } return -1; }
C
# (BIN=<a built ultra-splash>: that very program, on a machine it runs on; SRC=<another source>)
gcc -O2 -w -shared -fPIC -o $T/fb.so $T/fb.c -ldl && if [ -n "${BIN:-}" ]; then cp "$BIN" $T/us && chmod 755 $T/us; else gcc -O2 -w -o $T/us "${SRC:-$D/r36s-image/ultra-splash.c}" -lm; fi || exit 1
while read -r W H V; do
  for how in normal update; do N=$T/$how-$W; mkdir -p $N; head -c $((W * 4 * V)) /dev/zero > $N/fb; echo 4 > $N/r36-stage; [ $how = update ] && E=R36_UPDATE=1 || E=R36_LOADER=1
    env $E FB_FILE=$N/fb FB_W=$W FB_H=$H FB_V=$V R36_RUN=$N ULTRA_SPLASH_DIR=$FILM LD_PRELOAD=$T/fb.so timeout 60 $T/us > $N/said 2>&1 < /dev/null & P=$!
    for i in $(seq 300); do grep -q "last picture at" $N/said && break; sleep .1; done; sleep 2; cp $N/fb $N/during; touch $N/r36-menu-up
    wait $P || { echo "FAIL $how ${W}x$H: the program ended with a fault"; bad=1; }; grep -q ended $N/said || { echo "FAIL $how ${W}x$H: it did not play to its end"; bad=1; }; done
  if cmp -s $T/update-$W/during $T/normal-$W/fb; then echo "FAIL ${W}x$H: nothing was seen of the update's picture while it stood"; bad=1; fi
  if cmp -s $T/normal-$W/fb $T/update-$W/fb; then echo "ok   ${W}x$H: an update's first start leaves the same picture behind as every other start"; else echo "FAIL ${W}x$H: an update's first start leaves another picture behind"; bad=1; fi
  if [ -n "$SHOW" ]; then for f in normal-$W/fb update-$W/during update-$W/fb; do cp $T/$f "$SHOW/$(echo $f | tr / -)-${W}x$H.raw"; done; fi
done <<< $'720 720 1440\n640 480 480'
exit $bad
