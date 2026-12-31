/* Source of overlay/usr/local/bin/ultra-splash (from ultra-run/splash/ultra-splash.c 2eba1a10; build: build-splash.sh).
   Checked-against: tools/experience/make_splash.mjs (writes the film: the format is there), the R36 Ultra's fb0 (720x720 mode in a 720x1440
   buffer, 32 bits, stride 2880), sway-config (its background is the film's last picture), the older ultra-splash (python: one still picture,
   1.1 s of start time on 13 Dec). 14 Dec 2026. NOT yet run at a real power-on.
   THE POWER-ON MOMENT. Plays splash-<W>x<H>.r36v on the framebuffer while the system starts beside it: it is never waited for.
     ultra-splash          the film: the road until the screen session is coming (or 3 s), then the pull back and the landing, with the sound
     ultra-splash still    one picture, off-<W>x<H>.r36v: the same handheld with the sun gone down (power off)
     ultra-splash          on a system's FIRST start after an update (its first program is try-init.sh, slot.sh trylabel): no film. The picture the update left on the
                           screen comes back at once and goes on from the same place, update() below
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
   the same picture), and the player ends. 90 s with no menu and no work on the games drive: it ends anyway and leaves the picture. */
static const char *rp(const char *n) { static char b[2][160]; static int k; const char *d = getenv("R36_RUN"); k ^= 1; snprintf(b[k], sizeof b[k], "%s/%s", d ? d : "/run", n); return b[k]; }
static int stageNow(void) { char b[8] = {0}; int f = open(rp("r36-stage"), O_RDONLY); if (f < 0) return 0; int n = read(f, b, 7); close(f); return n > 0 ? atoi(b) : 0; }
/* THE SIGN (20 Dec 2026): the first start makes the games drive as big as the card, about 45 s with nothing said. firstboot.sh writes the language into /run/r36-first-note while it does that; the words are a picture
   made beforehand (first-<language>-<w>x<h>.r36t: width, height, one byte of cover a dot), put under the bars, which stay as they are. No note, no words. */
static int num(const char *n) { char b[8] = {0}; int f = open(rp(n), O_RDONLY); if (f < 0) return -1; int k = read(f, b, 7); close(f); return k > 0 ? atoi(b) : -1; }
/* (28 Dec 2026) a drive with a person's things on it is copied to a bigger one, which takes minutes: firstboot.sh writes how far it is, 0 to 100, into /run/r36-grow.pct before the note. Then the words are grow-en, and the
   pills go by that number */
static uint8_t *noteRead(int w, int h, int *nw, int *nh) { char l[8] = {0}, p[256]; int f = open(rp("r36-first-note"), O_RDONLY); if (f < 0) return NULL; int n = read(f, l, 2); close(f); if (n != 2 || l[0] < 'a' || l[0] > 'z' || l[1] < 'a' || l[1] > 'z') return NULL;
  const char *dir = getenv("ULTRA_SPLASH_DIR"); int g = there(rp("r36-grow.pct")); snprintf(p, sizeof p, "%s/%s-%s-%dx%d.r36t", dir ? dir : "/opt/r36/splash", g ? "grow" : "first", g ? "en" : l, w, h); if ((f = open(p, O_RDONLY)) < 0) return NULL; uint8_t s[4]; uint8_t *a = NULL;
  if (read(f, s, 4) == 4) { *nw = s[0] | s[1] << 8; *nh = s[2] | s[3] << 8; size_t z = (size_t)*nw * *nh; if (*nw > 0 && *nh > 0 && *nw <= w && *nh <= h && (a = malloc(z)) && read(f, a, z) != (ssize_t)z) { free(a); a = NULL; } } close(f); return a; }
static void noteDraw(uint8_t *scr, int stride, const uint8_t *pic, int w, int h, int y0, const uint8_t *a, int nw, int nh, float k) { int x0 = (w - nw) / 2; for (int y = 0; y < nh && y0 + y < h; y++) for (int x = 0; x < nw; x++) { const uint8_t *b = pic + ((size_t)(y0 + y) * w + x0 + x) * 4; uint8_t *o = scr + (size_t)(y0 + y) * stride + (x0 + x) * 4; float c = a ? a[(size_t)y * nw + x] / 255.0f * k : 0;
    for (int i = 0; i < 3; i++) o[i] = (uint8_t)(b[i] + (215 - b[i]) * c); o[3] = 255; } }
static const uint32_t PILL[5] = {0xff5fa2, 0xff9a3c, 0xffd23f, 0x39c6ff, 0xa78bfa};
static void loader(uint8_t *scr, int stride, const uint8_t *pic, int w, int h, int once) {
  const int seg = 5, bw = w * 36 / 640, bh = h * 8 / 480 < 6 ? 6 : h * 8 / 480, gap = w * 10 / 640, tot = seg * bw + (seg - 1) * gap;
  const int x0 = (w - tot) / 2, y0 = h * 408 / 480, pad = 6; const float r = bh / 2.0f;
  double t0 = now(), p = 0, doneAt = 0, g0 = -1, busy = 0; int last = -1; uint8_t *note = NULL; int nw = 0, nh = 0, ny = y0 + bh + h * 9 / 480; float nk = 0;
  for (;;) { double t = now() - t0; int st = stageNow(), up = there(rp("r36-menu-up"));
    double target = up ? seg : (st < 0 ? 0 : st > 4 ? 4 : st) + .82;   /* (inside the stage that is running, short of the next) */
    if (there(rp("r36-first-note"))) { int g = num("r36-grow.pct"); busy = t; if (g >= 0) { if (g0 < 0) g0 = once ? target : p; double to = g0 + (4.6 - g0) * (g > 100 ? 100 : g) / 100; if (to > target || !once) target = to; } }   /* (the copy's own number and nothing else, while it runs) */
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
      uint32_t c = PILL[k]; float cr = c >> 16 & 255, cg = c >> 8 & 255, cb = c & 255;
      float a = cover * (on ? 1 : .2f) * fade; float s = 0;
      if (on) { double at = (k + fx) / seg; s = (float)exp(-pow((at - shine) * 9, 2)) * .45f; double head = k + lit; if (lit < 1 && x - sx < lit * bw + 1 && x - sx > lit * bw - 4) s += .25f * (float)(.5 + .5 * sin(t * 6)); }
      float oR = R + (cr + (255 - cr) * s - R) * a, oG = G + (cg + (255 - cg) * s - G) * a, oB = B + (cb + (255 - cb) * s - B) * a;
      if (on && glow > 0) { float g = glow * glow * .35f * fade; oR += (cr - oR) * g; oG += (cg - oG) * g; oB += (cb - oB) * g; }
      uint8_t *o = scr + (size_t)y * stride + x * 4; o[0] = (uint8_t)oB; o[1] = (uint8_t)oG; o[2] = (uint8_t)oR; o[3] = 255; }
    if (once) return; if (doneAt && fade <= 0) break; if (t - busy > 90 || t > 3600) break; (void)last;   /* (90 s from when the drive was ready: it left a dark wait of two minutes, 28 Dec) */
    struct timespec s = {0, 33 * 1000000L}; nanosleep(&s, NULL); }
  if (note) noteDraw(scr, stride, pic, w, h, ny, NULL, nw, nh, 0);
  for (int y = y0 - pad; y < y0 + bh + pad && y < h; y++) memcpy(scr + (size_t)y * stride + (x0 - pad) * 4, pic + ((size_t)y * w + x0 - pad) * 4, (size_t)(tot + 2 * pad) * 4); }
/* AN UPDATE'S FIRST START (25 Dec 2026, our notes "Updates and downloads show live progress"): the same picture, pills and places as kit/shell/progress-look.mjs whole(), which drew it on the old side until the
   restart. That side ends at UP_FROM (ultra_update_state.mjs RESTART_AT); here it goes on by what has really happened: a stage begun, the player's things copied over (bring-over.sh writes /run/r36-bring/pct).
   Smooth between two steps. Inside a step it goes on slowly towards the next one and stops short of it, so the number neither stands still nor names a step that has not come (29 Dec 2026). It never goes back. It ends at UP_TO when the menu draws: the last bit, the lights and the sound are the menu's. */
#define UP_FROM 60.0
#define UP_TO 96.0
static int trial(void) { if (getenv("R36_UPDATE")) return 1; char b[4096]; int f = open("/proc/cmdline", O_RDONLY); if (f < 0) return 0; int n = read(f, b, sizeof b - 1); close(f); if (n < 0) n = 0; b[n] = 0; return strstr(b, "init=/usr/local/lib/r36/try-init.sh") != NULL; }
static double upStep(void) { static double best = UP_FROM; int st = stageNow(), b = num("r36-bring/pct"); double v = there(rp("r36-menu-up")) ? UP_TO : st >= 4 ? 88 : st == 3 ? 87 : st == 2 ? 68 : st == 1 ? 64 : UP_FROM;
  if (st < 3 && b >= 0) { double c = 68 + (b > 100 ? 100 : b) * .18; if (c > v) v = c; } if (v > best) best = v; return best; }
/* the step after v. The last one is the menu program's own start, the longest: it has the most room. While things are copied over the place is known, so the number stays within one of it */
static double upNext(double v) { return v < 64 ? 64 : v < 68 ? 68 : v < 86 && num("r36-bring/pct") >= 0 ? v + 1 : v < 87 ? 87 : v < 88 ? 88 : UP_TO; }
/* THE NUMBER (29 Dec 2026): "60%" to "96%" as pictures made beforehand (updpct-<w>x<h>.r36t, make-update-words.mjs of the menu's kit, the same letters): width and height of one, its left and top on the screen, then the 37 of them */
static uint8_t *upNums(int w, int h, int n[4]) { char p[256]; const char *dir = getenv("ULTRA_SPLASH_DIR"); snprintf(p, sizeof p, "%s/updpct-%dx%d.r36t", dir ? dir : "/opt/r36/splash", w, h); int f = open(p, O_RDONLY); if (f < 0) return NULL; uint8_t s[8], *a = NULL;
  if (read(f, s, 8) == 8) { for (int i = 0; i < 4; i++) n[i] = u16(s + 2 * i); size_t z = (size_t)n[0] * n[1] * 37; if (n[0] > 0 && n[1] > 0 && n[2] + n[0] <= w && n[3] + n[1] <= h && (a = malloc(z)) && read(f, a, z) != (ssize_t)z) { free(a); a = NULL; } } close(f); return a; }
static void upNum(uint8_t *scr, int stride, const uint8_t *pic, int w, const uint8_t *a, const int n[4], double pct) { if (!a) return; int k = (int)(pct + 1e-6) - 60; if (k < 0) k = 0; if (k > 36) k = 36; a += (size_t)k * n[0] * n[1]; static const float TX[3] = {255, 248, 250};
  for (int y = 0; y < n[1]; y++) for (int x = 0; x < n[0]; x++) { const uint8_t *b = pic + ((size_t)(n[3] + y) * w + n[2] + x) * 4; uint8_t *q = scr + (size_t)(n[3] + y) * stride + (n[2] + x) * 4; float c = a[(size_t)y * n[0] + x] / 255.0f; for (int i = 0; i < 3; i++) q[i] = (uint8_t)(b[i] + (TX[i] - b[i]) * c + .5f); q[3] = 255; } }
/* the words under the pills, a picture made beforehand (update-en-<w>x<h>.r36t; English only since 29 Dec 2026, as the menu's half) */
static uint8_t *upWords(int w, int h, int *nw, int *nh) { char p[256]; const char *dir = getenv("ULTRA_SPLASH_DIR"); int f;
  snprintf(p, sizeof p, "%s/update-en-%dx%d.r36t", dir ? dir : "/opt/r36/splash", w, h); if ((f = open(p, O_RDONLY)) < 0) return NULL; uint8_t s[4], *a = NULL; if (read(f, s, 4) == 4) { *nw = u16(s); *nh = u16(s + 2); size_t z = (size_t)*nw * *nh; if (*nw > 0 && *nh > 0 && *nw <= w && *nh <= h && (a = malloc(z)) && read(f, a, z) != (ssize_t)z) { free(a); a = NULL; } } close(f); return a; }
static float edge(float d) { return d < -.5f ? 1 : d > .5f ? 0 : .5f - d; }
static float boxd(float x, float y, float cx, float cy, float hw, float hh, float r) { float qx = fabsf(x - cx) - (hw - r), qy = fabsf(y - cy) - (hh - r); float ox = qx > 0 ? qx : 0, oy = qy > 0 ? qy : 0, in = qx > qy ? qx : qy; return sqrtf(ox * ox + oy * oy) + (in < 0 ? in : 0) - r; }
/* wa: the words' cover, nw x nh, their middle at 432/480: laid over the pills' soft light, which reaches into their first rows at 640x480 */
static void upDraw(uint8_t *scr, int stride, const uint8_t *pic, int w, int h, double pct, const uint8_t *wa, int nw, int nh) { static const float TX[3] = {255, 248, 250}; const int wx = (w - nw) / 2, wy = h * 432 / 480 - nh / 2;
  /* the handheld: brand/splash.mjs REST and logo.mjs stackAt and handheld, 100x120 turned by 10 degrees; its little screen is 22,16 59x42 */
  const float H = roundf((w < h ? w : h) * .5f), k = H / 120, gap = H * .15f, px = H * .225f, left = w / 2.0f - H * .83f / 2 - H * .02f, top = h * .46f - (H + gap + px) / 2, ca = cosf(10 * (float)M_PI / 180), sa = sinf(10 * (float)M_PI / 180), ly = 16 + 42 * (float)(1 - pct / 100);
  int x0 = left - 2, x1 = left + 100 * k + 2, y0 = top - 2, y1 = top + 80 * k + 2; if (x0 < 0) x0 = 0; if (y0 < 0) y0 = 0;
  for (int y = y0; y < y1 && y < h; y++) for (int x = x0; x < x1 && x < w; x++) { float a = (x + .5f - left) / k - 50, b = (y + .5f - top) / k - 60, u = 50 + a * ca + b * sa, v = 60 - a * sa + b * ca, c = edge(boxd(u, v, 51.5f, 37, 29.5f, 21, 3) * k); if (c <= 0) continue;
    const uint8_t *s = pic + ((size_t)y * w + x) * 4; float o[3] = {s[0], s[1], s[2]}, d = c * .74f * edge((v - ly) * k), g = pct > 0 && pct < 100 && v > ly - 1 && v < ly + 9 ? c * .75f * (1 - (v < ly ? 0 : v - ly) / 9) * edge((ly - v) * k) : 0; static const float D[3] = {30, 7, 12}, G[3] = {190, 240, 255};
    uint8_t *q = scr + (size_t)y * stride + x * 4; for (int i = 0; i < 3; i++) { o[i] += (D[i] - o[i]) * d; o[i] += (G[i] - o[i]) * g; q[i] = (uint8_t)(o[i] + .5f); } q[3] = 255; }
  /* THE FIVE PILLS (28 Dec 2026): the ones of loader() above, same place, size and colours, drawn as brand/splash.mjs drawPillRow draws them (the glow: the
     lit part's shape, softened as a canvas softens a shadow of 6). They stand still: nothing here moves but the work */
  const int bw = w * 36 / 640, bh = h * 8 / 480 < 6 ? 6 : h * 8 / 480, gp = w * 10 / 640, bx = (w - 5 * bw - 4 * gp) / 2, by = h * 408 / 480, pad = 9; const float r = bh / 2.0f, q2 = 3 * (float)M_SQRT2;
  for (int y = by - pad; y < by + bh + pad && y < h; y++) for (int x = bx - pad; x < bx + 5 * bw + 4 * gp + pad && x < w; x++) { const uint8_t *s = pic + ((size_t)y * w + x) * 4; float o[3] = {s[0], s[1], s[2]}, X = x + .5f, Y = y + .5f;
    for (int k = 0; k < 5; k++) { const float sx = bx + k * (bw + gp), c[3] = {PILL[k] & 255, PILL[k] >> 8 & 255, PILL[k] >> 16 & 255}; float lw = (float)(pct / 20 - k) * bw; if (lw > bw) lw = bw; if (X < sx - pad || X > sx + bw + pad) continue;
      float a = .2f * edge(boxd(X, Y, sx + bw / 2.0f, by + r, bw / 2.0f, r, r)), g = 0, l = 0; if (lw > 0) { g = .25f * (erff((X - sx) / q2) - erff((X - sx - lw) / q2)) * (erff((Y - by) / q2) - erff((Y - by - bh) / q2)); l = edge(boxd(X, Y, sx + lw / 2, by + r, lw / 2, r, lw / 2 < r ? lw / 2 : r)); }
      for (int i = 0; i < 3; i++) { o[i] += (c[i] - o[i]) * a; o[i] += (c[i] - o[i]) * g; o[i] += (c[i] - o[i]) * l; } }
    if (wa && y >= wy && y < wy + nh && x >= wx && x < wx + nw) { const float c = wa[(size_t)(y - wy) * nw + x - wx] / 255.0f; for (int i = 0; i < 3; i++) o[i] += (TX[i] - o[i]) * c; }
    uint8_t *q = scr + (size_t)y * stride + x * 4; for (int i = 0; i < 3; i++) q[i] = (uint8_t)(o[i] + .5f); q[3] = 255; } }
/* once: one picture at this place (the render check); else until the menu draws, or 20 minutes (the copy may be long; the guard decides about a system that does not come) */
static void update(uint8_t *scr, int stride, const uint8_t *pic, int w, int h, double once) { int nw = 0, nh = 0, nn[4]; uint8_t *d = upNums(w, h, nn); uint8_t *a = upWords(w, h, &nw, &nh); static const float TX[3] = {255, 248, 250};
  for (int y = 0, yo = h * 432 / 480 - nh / 2; a && y < nh && yo + y < h; y++) for (int x = 0; x < nw; x++) { int X = (w - nw) / 2 + x; const uint8_t *b = pic + ((size_t)(yo + y) * w + X) * 4; uint8_t *q = scr + (size_t)(yo + y) * stride + X * 4; float c = a[(size_t)y * nw + x] / 255.0f; for (int i = 0; i < 3; i++) q[i] = (uint8_t)(b[i] + (TX[i] - b[i]) * c + .5f); q[3] = 255; }
  if (once >= 0) { upDraw(scr, stride, pic, w, h, once, a, nw, nh); upNum(scr, stride, pic, w, d, nn, once); free(a); free(d); return; }
  double p = UP_FROM, was = -1, t0 = now(), last = t0, step = -1, at = t0; for (;;) { double t = now(), dt = t - last, to = upStep(); last = t; if (to != step) { step = to; at = t; } if (!there(rp("r36-menu-up"))) to += (upNext(to) - to) * .9 * (1 - exp(-(t - at) / 6)); if (dt > .25) dt = .25; if (p < to) { double v = (to - p) * (1 - exp(-dt / .22)); if (v < dt * 4) v = dt * 4; p += v; if (p > to) p = to; }
    if (fabs(p - was) >= .2 || (p == to && p != was)) { upDraw(scr, stride, pic, w, h, p, a, nw, nh); upNum(scr, stride, pic, w, d, nn, p); was = p; } if ((p >= UP_TO && there(rp("r36-menu-up"))) || t - t0 > 1200) break; struct timespec s = {0, (p < to ? 33 : 120) * 1000000L}; nanosleep(&s, NULL); } free(a); free(d); }
/* which source this program was made from: image-gate.sh lets no card go whose program is older than this file (28 Dec 2026; 0.3.5 to 0.3.6 went out with an old one) */
#ifndef BUILT_FROM
#define BUILT_FROM "?"
#endif
__attribute__((used)) static const char MADE[] = "ultra-splash made from " BUILT_FROM;
int main(int argc, char **argv) {
  /* ultra-splash say NAME (28 Dec 2026): the words NAME-en-<w>x<h>.r36t alone on a dark screen, for a menu that cannot start (menu-mend.sh). It needs nothing but this program and that picture. saytest OUT W H NAME: the same into a file */
  if (argc > 2 && (!strcmp(argv[1], "say") || !strcmp(argv[1], "saytest"))) { int t = !strcmp(argv[1], "saytest"), w, h, st, all, fb = -1; uint8_t *s; if (t) { if (argc < 6) return 2; w = atoi(argv[3]); h = atoi(argv[4]); st = w * 4; all = h; if (w < 1 || h < 1 || w > 4096 || h > 4096 || !(s = malloc((size_t)st * all))) return 2; }
    else { struct fb_var_screeninfo v; struct fb_fix_screeninfo x; if ((fb = open("/dev/fb0", O_RDWR)) < 0 || ioctl(fb, FBIOGET_VSCREENINFO, &v) || ioctl(fb, FBIOGET_FSCREENINFO, &x) || v.bits_per_pixel != 32) return 1; w = v.xres; h = v.yres; st = x.line_length; if (w < 1 || h < 1 || st < w * 4 || (all = x.smem_len / st) < h) return 1;
      if ((s = mmap(NULL, (size_t)st * all, PROT_READ | PROT_WRITE, MAP_SHARED, fb, 0)) == MAP_FAILED) return 1; ioctl(fb, FBIOBLANK, 0); }
    char p[256]; const char *d = getenv("ULTRA_SPLASH_DIR"); snprintf(p, sizeof p, "%s/%s-en-%dx%d.r36t", d ? d : "/opt/r36/splash", argv[t ? 5 : 2], w, h); uint8_t z[4], *a = NULL; int nw = 0, nh = 0, f = open(p, O_RDONLY); if (f >= 0 && read(f, z, 4) == 4) { nw = u16(z); nh = u16(z + 2); if (nw > 0 && nh > 0 && nw <= w && nh <= h && (a = malloc((size_t)nw * nh)) && read(f, a, (size_t)nw * nh) != (ssize_t)nw * nh) { free(a); a = NULL; } }
    for (int y = 0; y < all; y++) for (int x = 0; x < w; x++) { uint8_t *o = s + (size_t)y * st + x * 4; int Y = y % h - (h - nh) / 2, X = x - (w - nw) / 2; float c = a && X >= 0 && X < nw && Y >= 0 && Y < nh ? a[(size_t)Y * nw + X] / 255.0f : 0; o[0] = 18 + (255 - 18) * c; o[1] = 12 + (250 - 12) * c; o[2] = 14 + (250 - 14) * c; o[3] = 255; }
    if (t) { FILE *o = fopen(argv[2], "wb"); int k = o && fwrite(s, 1, (size_t)st * all, o) == (size_t)st * all; if (o) fclose(o); return k && a ? 0 : 1; } return a ? 0 : 1; }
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
  posix_fadvise(f, 0, 0, POSIX_FADV_WILLNEED); int upd = !still && !test && trial();   /* (an update: only the film's last picture is wanted, without the road, the sound or a wait) */
  int fps = u16(film + 8), n = u16(film + 10), la = u16(film + 12), lb = u16(film + 14); if (fps < 1 || fps > 60 || n < 1 || n > 1000 || (!still && (la >= lb || lb >= n))) return 0;
  uint8_t **at = calloc(n, sizeof *at), *q = film + 18, *pic = calloc((size_t)w * h, 4), *box = malloc((size_t)w * h * 4); if (!at || !pic || !box) return 0;
  for (int i = 0; i < n; i++) { if (end - q < 12) return 0; at[i] = q; uint32_t l; memcpy(&l, q + 8, 4); if (l > (size_t)(end - q - 12) || u16(q) + u16(q + 4) > w || u16(q + 2) + u16(q + 6) > h) return 0; q += 12 + l; }
  if ((!test && !still && !fbtest && !upd) || beat) sound(dir);
  double t0 = now(), worst = 0, sum = 0; int shown = 0, landing = 0, i = 0; double due = t0;
  for (;;) { double a = now(); uint8_t *r = at[i]; int x = u16(r), y = u16(r + 2), bw = u16(r + 4), bh = u16(r + 6); uint32_t l; memcpy(&l, r + 8, 4);
    if (bw) { if (!unlz(r + 12, l, box, (size_t)bw * bh * 4)) break;
      for (int j = 0; j < bh; j++) { uint32_t *d = (uint32_t *)(pic + ((size_t)(y + j) * w + x) * 4), *s = (uint32_t *)(box + (size_t)j * bw * 4); for (int k = 0; k < bw; k++) d[k] ^= s[k];
        if (scr && !still && !upd && shown) memcpy(scr + (size_t)(oy + y + j) * stride + x * 4, d, (size_t)bw * 4); } }
    if (scr && !still && !upd && !shown) whole(scr, stride, vh, w, h, oy, pic);   /* (the first picture: the whole buffer, both halves) */
    double took = now() - a; sum += took; if (took > worst) worst = took; shown++;
    if (test && argc > 3) printf("%d %.1f ms\n", i, took * 1000);
    /* ONE CLOCK (0.3.10): the landing is settled LEAD pictures ahead, so the sound knows its moment before it comes, and is told again when the picture is really up.
       Not ready by then: the road goes round as before, and a start that gets ready just before the landing still lands at once (the sound then has only its quiet first part to catch up) */
    if (!landing && !still && !upd && (i == lb || (i == lb - LEAD && i > la))) { int ready = there(SESSION) && there(CARD); if (test || fbtest || ready || now() - t0 > HOLD) { landing = 1; tell(now() + (double)(lb - i) / fps); } else if (i == lb) i = la; }
    if (landing == 1 && i == lb) { landing = 2; tell(now()); if (beat) { printf("landing picture at %.4f\n", now()); fflush(stdout); } }
    if (++i >= n) break;
    if ((!still && !test && !fbtest && !upd) || beat) { due += 1.0 / fps; double d = due - now(); if (d > 0) { struct timespec s = {0, (long)(d * 1e9)}; nanosleep(&s, NULL); } else if (d < -.25) due = now(); } }
  if (upd && scr) { const char *u = getenv("R36_UPDATE"); double at = fbtest && u ? atof(u) : UP_FROM; uint8_t *c = malloc((size_t)w * h * 4); if (c) { memcpy(c, pic, (size_t)w * h * 4); update(c, w * 4, pic, w, h, at); whole(scr, stride, vh, w, h, oy, c); free(c); } }   /* (complete before the panel sees it) */
  else if (scr) whole(scr, stride, vh, w, h, oy, pic);   /* (the last picture, or the still one, on every page: whichever the panel or the next program shows) */
  if (fbtest && getenv("R36_LOADER")) loader(scr + (size_t)oy * stride, stride, pic, w, h, 1);   /* (the render check: one loader frame at the stage in R36_RUN) */
  if (fbtest) { FILE *o = fopen(argv[2], "wb"); int ok = o && fwrite(scr, 1, mapped, o) == mapped; if (o) fclose(o); printf("fbtest %dx%d in %d rows of %d bytes, page at row %d: %d pictures\n", w, h, vh, stride, oy, shown); return ok ? 0 : 1; }
  /* (17 Dec, 0.3.6: the handoff's timing. The last picture stays on the panel until the menu's first frame replaces it; the seconds since
     power-on of the film's first and last pictures go to the journal and /run/r36-splash-end, beside the runtime's "on screen: first
     picture" line, which carries its own seconds since power-on, so a gap between them shows) */
  if (!test && !still && !fbtest) { struct timespec b; clock_gettime(CLOCK_BOOTTIME, &b); double up = b.tv_sec + b.tv_nsec / 1e9, a0 = up - (now() - t0);
    printf("ultra-splash: first picture at %.2f s, last picture at %.2f s since power-on, %d pictures\n", a0, up, shown); fflush(stdout);
    FILE *e = fopen("/run/r36-splash-end", "w"); if (e) { fprintf(e, "%.3f %.3f %d\n", a0, up, shown); fclose(e); } }
  /* THE PILL LOADER, every boot, from the film's last picture until the menu has drawn (/run/r36-menu-up), filled by real stages */
  if (upd && scr && !fbtest) { update(scr + (size_t)oy * stride, stride, pic, w, h, -1); whole(scr, stride, vh, w, h, oy, pic);   /* (29 Dec 2026: the plain picture stays behind, without pills, words or number, as after every other start: the panel shows this buffer whenever one program has let go of the screen and the next has not drawn yet, so at every start of a game) */
    printf("ultra-splash: the update's picture ended\n"); fflush(stdout); }
  else if (scr && !still && !test && !fbtest && getenv("R36_LOADER")) { loader(scr + (size_t)oy * stride, stride, pic, w, h, 0); printf("ultra-splash: pill loader ended\n"); fflush(stdout); }
  if (test) { uint32_t c = 0; for (size_t k = 0; k < (size_t)w * h; k++) c = c * 31 + (((uint32_t *)pic)[k] & 0xffffff); printf("%d pictures, %.2f ms each, longest %.2f ms, last picture %08x\n", shown, sum * 1000 / shown, worst * 1000, c); }
  return 0; }
