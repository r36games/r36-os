/* Checked-against: tools/experience/make_splash.mjs (writes the film: the format is there), the R36 Ultra's fb0 (720x720 mode in a 720x1440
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
#include <linux/fb.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>
#include <math.h>
#define SESSION "/run/user/0"          /* the screen session's folder: made when tty1 logs in, about a second before sway draws */
#define CARD "/dev/snd/pcmC0D0p"
#define HOLD 3.0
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
static int muted(void) { char b[8192]; int f = open("/opt/ultra-run/state/settings.json", O_RDONLY); if (f < 0) return 0; int n = read(f, b, sizeof b - 1); close(f); if (n < 0) n = 0; b[n] = 0; char *p = strstr(b, "\"sound.mute\""); return p && !strncmp(p + 12 + strspn(p + 12, ": "), "true", 4); }
/* THE LOADER under the handheld (15 Dec 2026).
   Five rounded bars in the handheld's own button colours, under the r36sgames.com word. Each start-up stage writes its number to
   /run/r36-stage (setup 1, first start 2, keys 3, menu program 4); the bars fill toward that stage and creep within it, never past it,
   so nothing freezes and nothing claims a stage that has not happened. A light runs along the lit part. When the menu has drawn
   (/run/r36-menu-up) the last bar fills, the bars fade, the picture is left exactly as the film ended (the menu's first picture is
   the same picture), and the player ends. 90 s with no menu: it ends anyway and leaves the picture. */
static const char *rp(const char *n) { static char b[2][160]; static int k; const char *d = getenv("R36_RUN"); k ^= 1; snprintf(b[k], sizeof b[k], "%s/%s", d ? d : "/run", n); return b[k]; }
static int stageNow(void) { char b[8] = {0}; int f = open(rp("r36-stage"), O_RDONLY); if (f < 0) return 0; int n = read(f, b, 7); close(f); return n > 0 ? atoi(b) : 0; }
static void loader(uint8_t *scr, int stride, const uint8_t *pic, int w, int h) {
  static const uint32_t col[5] = {0xff5fa2, 0xff9a3c, 0xffd23f, 0x39c6ff, 0xa78bfa};
  const int seg = 5, bw = w * 36 / 640, bh = h * 8 / 480 < 6 ? 6 : h * 8 / 480, gap = w * 10 / 640, tot = seg * bw + (seg - 1) * gap;
  const int x0 = (w - tot) / 2, y0 = h * 408 / 480, pad = 6; const float r = bh / 2.0f;
  double t0 = now(), p = 0, doneAt = 0; int last = -1;
  for (;;) { double t = now() - t0; int st = stageNow(), up = there(rp("r36-menu-up"));
    double target = up ? seg : (st < 0 ? 0 : st > 4 ? 4 : st) + .82;   /* (inside the stage that is running, short of the next) */
    if (p < target) { double v = (target - p) * .06; if (v < .004) v = .004; p += v; if (p > target) p = target; }
    if (up && p >= seg - .001 && !doneAt) doneAt = t;
    double fade = doneAt ? 1 - (t - doneAt) / .35 : 1; if (fade < 0) fade = 0;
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
    if (doneAt && fade <= 0) break; if (t > 90) break; (void)last;
    struct timespec s = {0, 33 * 1000000L}; nanosleep(&s, NULL); }
  for (int y = y0 - pad; y < y0 + bh + pad && y < h; y++) memcpy(scr + (size_t)y * stride + (x0 - pad) * 4, pic + ((size_t)y * w + x0 - pad) * 4, (size_t)(tot + 2 * pad) * 4); }
int main(int argc, char **argv) {
  int still = argc > 1 && !strcmp(argv[1], "still"), test = argc > 1 && !strcmp(argv[1], "test"), w = 720, h = 720, stride = 2880, fb = -1; uint8_t *scr = NULL; size_t mapped = 0; char p[256];
  const char *dir = getenv("ULTRA_SPLASH_DIR"); if (!dir) dir = "/opt/ultra-run/splash";
  if (!test) { struct fb_var_screeninfo v; struct fb_fix_screeninfo fx; if ((fb = open("/dev/fb0", O_RDWR)) < 0 || ioctl(fb, FBIOGET_VSCREENINFO, &v) || ioctl(fb, FBIOGET_FSCREENINFO, &fx) || v.bits_per_pixel != 32) return 0;
    w = v.xres; stride = fx.line_length; h = v.yres; FILE *m = fopen("/sys/class/graphics/fb0/modes", "r"); int mw, mh; char c; if (m) { if (fscanf(m, "%c:%dx%d", &c, &mw, &mh) == 3) { w = mw; h = mh; } fclose(m); }
    mapped = (size_t)stride * h; if (stride < w * 4 || mapped > fx.smem_len) return 0; scr = mmap(NULL, mapped, PROT_READ | PROT_WRITE, MAP_SHARED, fb, 0); if (scr == MAP_FAILED) return 0;
    for (int i = 0; i < 10; i++) { snprintf(p, sizeof p, "/dev/tty%d", i); int t = open(p, O_WRONLY | O_NOCTTY | O_NONBLOCK); if (t >= 0) { if (write(t, "\033[?25l\033[2J", 10) < 0) {} close(t); } } }
  else if (argc > 2) sscanf(argv[2], "%dx%d", &w, &h);
  if (test) stride = w * 4;
  snprintf(p, sizeof p, "%s/%s-%dx%d.r36v", dir, still ? "off" : "splash", w, h); int f = open(p, O_RDONLY); struct stat st; if (f < 0 || fstat(f, &st) || st.st_size < 18) return 0;
  uint8_t *film = mmap(NULL, st.st_size, PROT_READ, MAP_PRIVATE, f, 0), *end = film + st.st_size; if (film == MAP_FAILED || memcmp(film, "R36V", 4) || u16(film + 4) != w || u16(film + 6) != h) return 0;
  posix_fadvise(f, 0, 0, POSIX_FADV_WILLNEED);
  int fps = u16(film + 8), n = u16(film + 10), la = u16(film + 12), lb = u16(film + 14); if (fps < 1 || fps > 60 || n < 1 || n > 1000 || (!still && (la >= lb || lb >= n))) return 0;
  uint8_t **at = calloc(n, sizeof *at), *q = film + 18, *pic = calloc((size_t)w * h, 4), *box = malloc((size_t)w * h * 4); if (!at || !pic || !box) return 0;
  for (int i = 0; i < n; i++) { if (end - q < 12) return 0; at[i] = q; uint32_t l; memcpy(&l, q + 8, 4); if (l > (size_t)(end - q - 12) || u16(q) + u16(q + 4) > w || u16(q + 2) + u16(q + 6) > h) return 0; q += 12 + l; }
  double t0 = now(), worst = 0, sum = 0; int shown = 0, landing = 0, i = 0; double due = t0;
  for (;;) { double a = now(); uint8_t *r = at[i]; int x = u16(r), y = u16(r + 2), bw = u16(r + 4), bh = u16(r + 6); uint32_t l; memcpy(&l, r + 8, 4);
    if (bw) { if (!unlz(r + 12, l, box, (size_t)bw * bh * 4)) break;
      for (int j = 0; j < bh; j++) { uint32_t *d = (uint32_t *)(pic + ((size_t)(y + j) * w + x) * 4), *s = (uint32_t *)(box + (size_t)j * bw * 4); for (int k = 0; k < bw; k++) d[k] ^= s[k];
        if (scr && !still) memcpy(scr + (size_t)(y + j) * stride + x * 4, d, (size_t)bw * 4); } }
    double took = now() - a; sum += took; if (took > worst) worst = took; shown++;
    if (test && argc > 3) printf("%d %.1f ms\n", i, took * 1000);
    if (i == lb && !landing && !still) { int ready = there(SESSION) && there(CARD); if (test || ready || now() - t0 > HOLD) { landing = 1;
        if (!test && there(CARD) && !muted()) { snprintf(p, sizeof p, "%s/landing.wav", dir); if (there(p) && fork() == 0) { if (fork() == 0) { int z = open("/dev/null", O_RDWR); dup2(z, 0); dup2(z, 1); dup2(z, 2); execlp("aplay", "aplay", "-q", p, (char *)0); } _exit(0); } } }
      else i = la; }
    if (++i >= n) break;
    if (!still && !test) { due += 1.0 / fps; double d = due - now(); if (d > 0) { struct timespec s = {0, (long)(d * 1e9)}; nanosleep(&s, NULL); } else if (d < -.25) due = now(); } }
  if (scr && !still && !test && getenv("R36_LOADER")) loader(scr, stride, pic, w, h);
  if (scr && still) for (int j = 0; j < h; j++) memcpy(scr + (size_t)j * stride, pic + (size_t)j * w * 4, (size_t)w * 4);
  if (test) { uint32_t c = 0; for (size_t k = 0; k < (size_t)w * h; k++) c = c * 31 + (((uint32_t *)pic)[k] & 0xffffff); printf("%d pictures, %.2f ms each, longest %.2f ms, last picture %08x\n", shown, sum * 1000 / shown, worst * 1000, c); }
  return 0; }

void loaderShotsRun(uint8_t *s, int st, const uint8_t *p, int w, int h) { loader(s, st, p, w, h); }
