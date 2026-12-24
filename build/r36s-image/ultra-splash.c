/* Source of overlay/usr/local/bin/ultra-splash (from ultra-run/splash/ultra-splash.c 2eba1a10; build: build-splash.sh).
   Checked-against: tools/experience/make_splash.mjs (writes the film: the format is there), the R36 Ultra's fb0 (720x720 mode in a 720x1440
   buffer, 32 bits, stride 2880), sway-config (its background is the film's last picture), the older ultra-splash (python: one still picture,
   1.1 s of start time on 13 Dec). 14 Dec 2026. NOT yet run at a real power-on.
   THE POWER-ON MOMENT. Plays splash-<W>x<H>.r36v on the framebuffer while the system starts beside it: it is never waited for.
     ultra-splash          the film: the road until the screen session is coming (or 3 s), then the pull back and the landing, with the sound
     ultra-splash still    one picture, off-<W>x<H>.r36v: the same handheld with the sun gone down (power off)
     ultra-splash test     the film to memory, no screen: prints the time each picture took
   The road repeats while it waits, so the landing runs straight into the menu's first picture, which is the same picture. The landing also
   waits for the sound card, inside the same limit; with no card, or the console muted, it lands silently. Any doubt: it ends, nothing else changes. */
#define _GNU_SOURCE
#include <fcntl.h>
#include <math.h>
#include <signal.h>
#include <linux/fb.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>
#define SESSION "/run/user/0"          /* the screen session's folder: made when tty1 logs in, about a second before sway draws */
#define CARD "/dev/snd/pcmC0D0p"
#define HOLD 3.0
#define SOUND "/usr/local/bin/r36-landing"   /* (0.3.10) the landing sound: started with the film, told the landing's moment, plays on the film's clock */
#define LEAD 8   /* pictures before the landing that it is told: the sound device has 85 ms queued */
static int word = -1;   /* the way to it */
static void tell(double t) { if (word >= 0 && write(word, &t, sizeof t) != sizeof t) { close(word); word = -1; } }
static void sound(const char *dir) { char p[300]; int q[2]; const char *s = getenv("R36_LANDING"); if (!s) s = SOUND; snprintf(p, sizeof p, "%s/landing.wav", dir); if (access(p, F_OK) || access(s, X_OK) || pipe(q)) return;
  signal(SIGPIPE, SIG_IGN); if (fork() == 0) { if (fork() == 0) { dup2(q[0], 0); close(q[0]); close(q[1]); execl(s, "r36-landing", p, (char *)0); _exit(0); } _exit(0); } close(q[0]); word = q[1]; }
static double now(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec + t.tv_nsec / 1e9; }
static int there(const char *p) { return access(p, F_OK) == 0; }
static uint16_t u16(const uint8_t *p) { return p[0] | p[1] << 8; }
/* one LZ4 block; 0 when it is not whole */
static int unlz(const uint8_t *s, size_t n, uint8_t *d, size_t cap) { const uint8_t *e = s + n; uint8_t *o = d, *oe = d + cap;
  while (s < e) { unsigned t = *s++, l = t >> 4, b; if (l == 15) do { if (s >= e) return 0; b = *s++; l += b; } while (b == 255);
    if (l > (size_t)(e - s) || l > (size_t)(oe - o)) return 0; memcpy(o, s, l); o += l; s += l; if (s >= e) break;
    if (e - s < 2) return 0; unsigned off = u16(s); s += 2; unsigned m = t & 15; if (m == 15) do { if (s >= e) return 0; b = *s++; m += b; } while (b == 255); m += 4;
    if (!off || off > (size_t)(o - d) || m > (size_t)(oe - o)) return 0; const uint8_t *f = o - off;
    if (off >= 16) { uint8_t *q = o; while (q + 16 <= oe && q < o + m) { memcpy(q, f, 16); q += 16; f += 16; } if (q < o + m) { size_t r = o + m - q; memmove(q, f, r); } o += m; } else while (m--) *o++ = *f++; }
  return o == oe; }
/* THE WHOLE BUFFER (17 Dec, 0.3.6: on an R36S at 0.3.4 the bottom of a boot screen showed old colour through the black). fb0's buffer can
   be taller than the panel (the Ultra: 720x720 shown from a 720x1440 buffer, two pan halves) and its rows longer than the picture
   (line_length). Every page of the buffer gets the whole picture, every byte of every row written (black past the picture's width,
   black rows past the last whole page), and the box updates go to the page the panel shows (the pan offset). */
static void whole(uint8_t *scr, size_t stride, int vh, int w, int h, int oy, const uint8_t *pic) {
  int pages = vh / h; for (int r = 0; r < vh; r++) { uint8_t *d = scr + (size_t)r * stride; int pr = r - oy >= 0 && r - oy < h ? r - oy : r < pages * h ? r % h : -1;
    if (pr < 0) { memset(d, 0, stride); continue; } memcpy(d, pic + (size_t)pr * w * 4, (size_t)w * 4); memset(d + (size_t)w * 4, 0, stride - (size_t)w * 4); } }
/* (0.3.7, 17 Dec 2026: THE APPROVED PILL LOADER, BACK ON THE CARD. It was written in splash/ultra-splash.c (58eeafa) and shipped in the
   binary until f82f052 rebuilt the binary from this file, which never had it; 0.3.5 and 0.3.6 booted with no pill loader, and once
   be8fbf3a took the menu's gold bar away 0.3.6 showed no progress at all between the film and the menu (a real Ultra, 0.3.6).
   The code below is splash/ultra-splash.c's, its look unchanged; the only additions: it draws on the page the panel shows (the pan
   offset of the whole-buffer change, 14bb792), and "once" draws one frame for the render check (splash-fb-check.sh). */
/* THE LOADER under the handheld (15 Dec 2026).
   Five rounded bars in the handheld's own button colours, under the r36sgames.com word. Each start-up stage writes its number to
   /run/r36-stage (setup 1, first start 2, keys 3, menu program 4); the bars fill toward that stage and creep within it, never past it,
   so nothing freezes and nothing claims a stage that has not happened. A light runs along the lit part. When the menu has drawn
   (/run/r36-menu-up) the last bar fills, the bars fade, the picture is left exactly as the film ended (the menu's first picture is
   the same picture), and the player ends. 90 s with no menu: it ends anyway and leaves the picture. */
static const char *rp(const char *n) { static char b[2][160]; static int k; const char *d = getenv("R36_RUN"); k ^= 1; snprintf(b[k], sizeof b[k], "%s/%s", d ? d : "/run", n); return b[k]; }
static int stageNow(void) { char b[8] = {0}; int f = open(rp("r36-stage"), O_RDONLY); if (f < 0) return 0; int n = read(f, b, 7); close(f); return n > 0 ? atoi(b) : 0; }
/* THE SIGN (20 Dec 2026): the first start makes the games drive as big as the card, about 45 s with nothing said. firstboot.sh writes the language into /run/r36-first-note while it does that; the words are a picture
   made beforehand (first-<language>-<w>x<h>.r36t: width, height, one byte of cover a dot), put under the bars, which stay as they are. No note, no words. */
static uint8_t *noteRead(int w, int h, int *nw, int *nh) { char l[8] = {0}, p[256]; int f = open(rp("r36-first-note"), O_RDONLY); if (f < 0) return NULL; int n = read(f, l, 2); close(f); if (n != 2 || l[0] < 'a' || l[0] > 'z' || l[1] < 'a' || l[1] > 'z') return NULL;
  const char *dir = getenv("ULTRA_SPLASH_DIR"); snprintf(p, sizeof p, "%s/first-%s-%dx%d.r36t", dir ? dir : "/opt/r36/splash", l, w, h); if ((f = open(p, O_RDONLY)) < 0) return NULL; uint8_t s[4]; uint8_t *a = NULL;
  if (read(f, s, 4) == 4) { *nw = s[0] | s[1] << 8; *nh = s[2] | s[3] << 8; size_t z = (size_t)*nw * *nh; if (*nw > 0 && *nh > 0 && *nw <= w && *nh <= h && (a = malloc(z)) && read(f, a, z) != (ssize_t)z) { free(a); a = NULL; } } close(f); return a; }
static void noteDraw(uint8_t *scr, int stride, const uint8_t *pic, int w, int h, int y0, const uint8_t *a, int nw, int nh, float k) { int x0 = (w - nw) / 2; for (int y = 0; y < nh && y0 + y < h; y++) for (int x = 0; x < nw; x++) { const uint8_t *b = pic + ((size_t)(y0 + y) * w + x0 + x) * 4; uint8_t *o = scr + (size_t)(y0 + y) * stride + (x0 + x) * 4; float c = a ? a[(size_t)y * nw + x] / 255.0f * k : 0;
    for (int i = 0; i < 3; i++) o[i] = (uint8_t)(b[i] + (215 - b[i]) * c); o[3] = 255; } }
static void loader(uint8_t *scr, int stride, const uint8_t *pic, int w, int h, int once) {
  static const uint32_t col[5] = {0xff5fa2, 0xff9a3c, 0xffd23f, 0x39c6ff, 0xa78bfa};
  const int seg = 5, bw = w * 36 / 640, bh = h * 8 / 480 < 6 ? 6 : h * 8 / 480, gap = w * 10 / 640, tot = seg * bw + (seg - 1) * gap;
  const int x0 = (w - tot) / 2, y0 = h * 408 / 480, pad = 6; const float r = bh / 2.0f;
  double t0 = now(), p = 0, doneAt = 0; int last = -1; uint8_t *note = NULL; int nw = 0, nh = 0, ny = y0 + bh + h * 9 / 480; float nk = 0;
  for (;;) { double t = now() - t0; int st = stageNow(), up = there(rp("r36-menu-up"));
    double target = up ? seg : (st < 0 ? 0 : st > 4 ? 4 : st) + .82;   /* (inside the stage that is running, short of the next) */
    if (once) p = target; else if (p < target) { double v = (target - p) * .06; if (v < .004) v = .004; p += v; if (p > target) p = target; }
    if (up && p >= seg - .001 && !doneAt) doneAt = t;
    double fade = doneAt ? 1 - (t - doneAt) / .35 : 1; if (fade < 0) fade = 0;
    if (!note && !up) note = noteRead(w, h, &nw, &nh);
    if (note) { if (there(rp("r36-first-note")) && !up) { nk += once ? 1 : .08f; if (nk > 1) nk = 1; } else nk -= .12f; if (nk <= 0) { noteDraw(scr, stride, pic, w, h, ny, NULL, nw, nh, 0); free(note); note = NULL; nk = 0; } else noteDraw(scr, stride, pic, w, h, ny, note, nw, nh, nk); }
    double shine = fmod(t * .9, 1.6) - .3;   /* (where the light is along the lit bars, 0..1, looping) */
    for (int y = y0 - pad; y < y0 + bh + pad && y < h; y++) for (int x = x0 - pad; x < x0 + tot + pad && x < w; x++) {
      const uint8_t *b = pic + ((size_t)y * w + x) * 4; float R = b[2], G = b[1], B = b[0];
      int k = (x - x0) / (bw + gap); if (k < 0) k = 0; if (k > seg - 1) k = seg - 1; int sx = x0 + k * (bw + gap);
      /* distance outside a rounded bar: < 0 inside; one pixel of soft edge */
      float qx = fabsf(x + .5f - (sx + bw / 2.0f)) - (bw / 2.0f - r), qy = fabsf(y + .5f - (y0 + bh / 2.0f)), d = (qx > 0 ? sqrtf(qx * qx + qy * qy) : qy) - r;
      float cover = d < -.5f ? 1 : d > .5f ? 0 : .5f - d, glow = d > 0 && d < pad ? (1 - d / pad) : 0;
      double lit = p - k; if (lit < 0) lit = 0; if (lit > 1) lit = 1; float fx = (x - sx + .5f) / bw, on = fx <= lit ? 1 : 0;
      uint32_t c = col[k]; float cr = c >> 16 & 255, cg = c >> 8 & 255, cb = c & 255;
      float a = cover * (on ? 1 : .2f) * fade; float s = 0;
      if (on) { double at = (k + fx) / seg; s = (float)exp(-pow((at - shine) * 9, 2)) * .45f; double head = k + lit; if (lit < 1 && x - sx < lit * bw + 1 && x - sx > lit * bw - 4) s += .25f * (float)(.5 + .5 * sin(t * 6)); }
      float oR = R + (cr + (255 - cr) * s - R) * a, oG = G + (cg + (255 - cg) * s - G) * a, oB = B + (cb + (255 - cb) * s - B) * a;
      if (on && glow > 0) { float g = glow * glow * .35f * fade; oR += (cr - oR) * g; oG += (cg - oG) * g; oB += (cb - oB) * g; }
      uint8_t *o = scr + (size_t)y * stride + x * 4; o[0] = (uint8_t)oB; o[1] = (uint8_t)oG; o[2] = (uint8_t)oR; o[3] = 255; }
    if (once) return; if (doneAt && fade <= 0) break; if (t > 90) break; (void)last;
    struct timespec s = {0, 33 * 1000000L}; nanosleep(&s, NULL); }
  if (note) noteDraw(scr, stride, pic, w, h, ny, NULL, nw, nh, 0);
  for (int y = y0 - pad; y < y0 + bh + pad && y < h; y++) memcpy(scr + (size_t)y * stride + (x0 - pad) * 4, pic + ((size_t)y * w + x0 - pad) * 4, (size_t)(tot + 2 * pad) * 4); }
int main(int argc, char **argv) {
  int still = argc > 1 && !strcmp(argv[1], "still"), test = argc > 1 && !strcmp(argv[1], "test"), fbtest = argc > 1 && !strcmp(argv[1], "fbtest"), w = 720, h = 720, stride = 2880, fb = -1, vh = 0, oy = 0, ox = 0; uint8_t *scr = NULL; size_t mapped = 0; char p[256];
  const char *dir = getenv("ULTRA_SPLASH_DIR"); if (!dir) dir = "/opt/ultra-run/splash";
  /* ultra-splash fbtest OUT W H VH STRIDE YOFF [still]: the same drawing into a buffer of that shape filled with 0x5a, written to OUT (the render check) */
  if (fbtest) { if (argc < 8) return 2; w = atoi(argv[3]); h = atoi(argv[4]); vh = atoi(argv[5]); stride = atoi(argv[6]); oy = atoi(argv[7]); still = argc > 8 && !strcmp(argv[8], "still");
    if (w < 1 || h < 1 || vh < h || stride < w * 4 || oy < 0 || oy + h > vh) return 2; mapped = (size_t)stride * vh; if (!(scr = malloc(mapped))) return 2; memset(scr, 0x5a, mapped); }
  else if (!test) { struct fb_var_screeninfo v; struct fb_fix_screeninfo fx; if ((fb = open("/dev/fb0", O_RDWR)) < 0 || ioctl(fb, FBIOGET_VSCREENINFO, &v) || ioctl(fb, FBIOGET_FSCREENINFO, &fx) || v.bits_per_pixel != 32) return 0;
    w = v.xres; stride = fx.line_length; h = v.yres; vh = v.yres_virtual > v.yres ? v.yres_virtual : v.yres; FILE *m = fopen("/sys/class/graphics/fb0/modes", "r"); int mw, mh; char c;
    if (m) { if (fscanf(m, "%c:%dx%d", &c, &mw, &mh) == 3 && mw > 0 && mh > 0 && mw <= (int)v.xres_virtual && mh <= vh) { w = mw; h = mh; } fclose(m); }   /* (the panel's own mode, inside the buffer) */
    if (stride < 1 || fx.smem_len < (size_t)stride * h) return 0; if ((size_t)stride * vh > fx.smem_len) vh = fx.smem_len / stride;   /* (never past the buffer) */
    oy = v.yoffset; ox = v.xoffset; if (oy + h > vh || ox) oy = 0;   /* (the page the panel shows; an x pan is not used by these panels: the first page then) */
    mapped = (size_t)stride * vh; if (stride < w * 4) return 0; scr = mmap(NULL, mapped, PROT_READ | PROT_WRITE, MAP_SHARED, fb, 0); if (scr == MAP_FAILED) return 0;
    for (int i = 0; i < 10; i++) { snprintf(p, sizeof p, "/dev/tty%d", i); int t = open(p, O_WRONLY | O_NOCTTY | O_NONBLOCK); if (t >= 0) { if (write(t, "\033[?25l\033[2J", 10) < 0) {} close(t); } } }
  else if (argc > 2) sscanf(argv[2], "%dx%d", &w, &h);
  int beat = test && getenv("R36_BEAT") != NULL; if (test) stride = w * 4; (void)ox;
  snprintf(p, sizeof p, "%s/%s-%dx%d.r36v", dir, still ? "off" : "splash", w, h); int f = open(p, O_RDONLY); struct stat st; if (f < 0 || fstat(f, &st) || st.st_size < 18) return 0;
  uint8_t *film = mmap(NULL, st.st_size, PROT_READ, MAP_PRIVATE, f, 0), *end = film + st.st_size; if (film == MAP_FAILED || memcmp(film, "R36V", 4) || u16(film + 4) != w || u16(film + 6) != h) return 0;
  posix_fadvise(f, 0, 0, POSIX_FADV_WILLNEED);
  int fps = u16(film + 8), n = u16(film + 10), la = u16(film + 12), lb = u16(film + 14); if (fps < 1 || fps > 60 || n < 1 || n > 1000 || (!still && (la >= lb || lb >= n))) return 0;
  uint8_t **at = calloc(n, sizeof *at), *q = film + 18, *pic = calloc((size_t)w * h, 4), *box = malloc((size_t)w * h * 4); if (!at || !pic || !box) return 0;
  for (int i = 0; i < n; i++) { if (end - q < 12) return 0; at[i] = q; uint32_t l; memcpy(&l, q + 8, 4); if (l > (size_t)(end - q - 12) || u16(q) + u16(q + 4) > w || u16(q + 2) + u16(q + 6) > h) return 0; q += 12 + l; }
  if ((!test && !still && !fbtest) || beat) sound(dir);
  double t0 = now(), worst = 0, sum = 0; int shown = 0, landing = 0, i = 0; double due = t0;
  for (;;) { double a = now(); uint8_t *r = at[i]; int x = u16(r), y = u16(r + 2), bw = u16(r + 4), bh = u16(r + 6); uint32_t l; memcpy(&l, r + 8, 4);
    if (bw) { if (!unlz(r + 12, l, box, (size_t)bw * bh * 4)) break;
      for (int j = 0; j < bh; j++) { uint32_t *d = (uint32_t *)(pic + ((size_t)(y + j) * w + x) * 4), *s = (uint32_t *)(box + (size_t)j * bw * 4); for (int k = 0; k < bw; k++) d[k] ^= s[k];
        if (scr && !still && shown) memcpy(scr + (size_t)(oy + y + j) * stride + x * 4, d, (size_t)bw * 4); } }
    if (scr && !still && !shown) whole(scr, stride, vh, w, h, oy, pic);   /* (the first picture: the whole buffer, both halves) */
    double took = now() - a; sum += took; if (took > worst) worst = took; shown++;
    if (test && argc > 3) printf("%d %.1f ms\n", i, took * 1000);
    /* ONE CLOCK (0.3.10): the landing is settled LEAD pictures ahead, so the sound knows its moment before it comes, and is told again when the picture is really up.
       Not ready by then: the road goes round as before, and a start that gets ready just before the landing still lands at once (the sound then has only its quiet first part to catch up) */
    if (!landing && !still && (i == lb || (i == lb - LEAD && i > la))) { int ready = there(SESSION) && there(CARD); if (test || fbtest || ready || now() - t0 > HOLD) { landing = 1; tell(now() + (double)(lb - i) / fps); } else if (i == lb) i = la; }
    if (landing == 1 && i == lb) { landing = 2; tell(now()); if (beat) { printf("landing picture at %.4f\n", now()); fflush(stdout); } }
    if (++i >= n) break;
    if ((!still && !test && !fbtest) || beat) { due += 1.0 / fps; double d = due - now(); if (d > 0) { struct timespec s = {0, (long)(d * 1e9)}; nanosleep(&s, NULL); } else if (d < -.25) due = now(); } }
  if (scr) whole(scr, stride, vh, w, h, oy, pic);   /* (the last picture, or the still one, on every page: whichever the panel or the next program shows) */
  if (fbtest && getenv("R36_LOADER")) loader(scr + (size_t)oy * stride, stride, pic, w, h, 1);   /* (the render check: one loader frame at the stage in R36_RUN) */
  if (fbtest) { FILE *o = fopen(argv[2], "wb"); int ok = o && fwrite(scr, 1, mapped, o) == mapped; if (o) fclose(o); printf("fbtest %dx%d in %d rows of %d bytes, page at row %d: %d pictures\n", w, h, vh, stride, oy, shown); return ok ? 0 : 1; }
  /* (17 Dec, 0.3.6: the handoff's timing. The last picture stays on the panel until the menu's first frame replaces it; the seconds since
     power-on of the film's first and last pictures go to the journal and /run/r36-splash-end, beside the runtime's "on screen: first
     picture" line, which carries its own seconds since power-on, so a gap between them shows) */
  if (!test && !still && !fbtest) { struct timespec b; clock_gettime(CLOCK_BOOTTIME, &b); double up = b.tv_sec + b.tv_nsec / 1e9, a0 = up - (now() - t0);
    printf("ultra-splash: first picture at %.2f s, last picture at %.2f s since power-on, %d pictures\n", a0, up, shown); fflush(stdout);
    FILE *e = fopen("/run/r36-splash-end", "w"); if (e) { fprintf(e, "%.3f %.3f %d\n", a0, up, shown); fclose(e); } }
  /* THE PILL LOADER, every boot, from the film's last picture until the menu has drawn (/run/r36-menu-up), filled by real stages */
  if (scr && !still && !test && !fbtest && getenv("R36_LOADER")) { loader(scr + (size_t)oy * stride, stride, pic, w, h, 0); printf("ultra-splash: pill loader ended\n"); fflush(stdout); }
  if (test) { uint32_t c = 0; for (size_t k = 0; k < (size_t)w * h; k++) c = c * 31 + (((uint32_t *)pic)[k] & 0xffffff); printf("%d pictures, %.2f ms each, longest %.2f ms, last picture %08x\n", shown, sum * 1000 / shown, worst * 1000, c); }
  return 0; }
