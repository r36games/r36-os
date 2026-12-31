/* TEST ONLY, never on a card: a stand-in for the few ALSA calls r36-landing makes. Checked-against: r36-landing.c, /etc/asound.conf (buffer 4096, period 1024, 48 kHz).
   A sound device that plays by the real clock. It writes down, by itself, the moment sound is really heard and at which level and route, so the
   test does not have to believe what r36-landing says about itself.
   SND_OUT=<file>  SND_SLOW_MS=<ms the device takes to open>  SND_CUT_AT=<s after it runs: it stops, as after an underrun>
   (29 Dec 2026) A CARD OF ITS OWN, without the mixer before it (HDMI on a Raspberry Pi):
   SND_QUEUE=<frames>  its queue, 4080 there; it begins only when that is full, or when it is told to   SND_NO_MIXER=1  no controls   SND_NEVER=1  it cannot be opened (no screen)
   SND_STILL_AT=<s>[,<s>]  so long after its first beginning it says that it runs and takes nothing more, until it is opened again   SND_GONE_AT=<s>[,<s>]  the same, and every call fails   SND_SHUT_MS=<ms>  after either it cannot be opened for so long
   SND_MARKS=1  the test's own sound file: a loud sample's left side is 1000 and the ms it has in the file; "mark MS at TIME" is written for the end of a piece, every 50 ms and after each beginning  */
#define _GNU_SOURCE
#include <errno.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>
#include <alsa/asoundlib.h>
#define BUF (env("SND_QUEUE") ? (long)env("SND_QUEUE") : 4096)
static double now(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec + t.tv_nsec / 1e9; }
static void note(const char *f, double a, double b) { FILE *h = fopen(getenv("SND_OUT"), "a"); if (h) { fprintf(h, f, a, b); fclose(h); } }
static int run, cut, loud; static double t0; static long wrote; static int level = 255; static int item; static char nm[64]; static long val_;
static double env(const char *k) { const char *v = getenv(k); return v ? atof(v) : 0; }
static double began, shut, stood; static int stop /* 1 stands still, 2 gone */, stops; static struct { int mark; double v; long pos; } later[64]; static int nl;
static void sounds(int mark, double v, long pos) { if (!run) { if (nl < 64) { later[nl].mark = mark; later[nl].v = v; later[nl++].pos = pos; } return; } if (mark) note("mark %.0f at %.4f\n", v, t0 + pos / 48000.); else note("heard at %.4f level %.0f\n", t0 + pos / 48000., v); }
static void begin(void) { run = 1; t0 = now(); if (!began) began = t0; for (int i = 0; i < nl; i++) sounds(later[i].mark, later[i].v, later[i].pos); nl = 0; }
/* the next of the stops asked for, once each */
static void due(void) { for (int w = 1; w < 3 && run && !stop; w++) { const char *v = getenv(w == 1 ? "SND_STILL_AT" : "SND_GONE_AT"); for (int i = 0; v && *v; i++) { char *e; double at = strtod(v, &e); if (now() - began > at && !(stops & 1 << (w * 8 + i))) { stops |= 1 << (w * 8 + i); stop = w; stood = now(); shut = stood + env("SND_SHUT_MS") / 1000; note(w == 1 ? "still at %.4f\n" : "gone at %.4f\n", stood, 0); return; } v = *e == ',' ? e + 1 : NULL; } } }
/* ---- the mixer */
int snd_ctl_open(snd_ctl_t **c, const char *n, int m) { *c = (snd_ctl_t *)&run; return 0; } int snd_ctl_close(snd_ctl_t *c) { return 0; }
size_t snd_ctl_elem_info_sizeof(void) { return 64; } size_t snd_ctl_elem_value_sizeof(void) { return 64; } size_t snd_ctl_elem_id_sizeof(void) { return 64; }
void snd_ctl_elem_id_set_interface(snd_ctl_elem_id_t *i, snd_ctl_elem_iface_t v) {} void snd_ctl_elem_id_set_name(snd_ctl_elem_id_t *i, const char *n) { snprintf(nm, sizeof nm, "%s", n); }
void snd_ctl_elem_info_set_id(snd_ctl_elem_info_t *i, const snd_ctl_elem_id_t *d) {} void snd_ctl_elem_info_get_id(const snd_ctl_elem_info_t *i, snd_ctl_elem_id_t *d) {} void snd_ctl_elem_value_set_id(snd_ctl_elem_value_t *v, const snd_ctl_elem_id_t *d) {}
int snd_ctl_elem_info(snd_ctl_t *c, snd_ctl_elem_info_t *i) { return env("SND_NO_MIXER") ? -ENOENT : 0; } unsigned snd_ctl_elem_info_get_count(const snd_ctl_elem_info_t *i) { return 1; }
snd_ctl_elem_type_t snd_ctl_elem_info_get_type(const snd_ctl_elem_info_t *i) { return strstr(nm, "Mux") ? SND_CTL_ELEM_TYPE_ENUMERATED : strstr(nm, "Switch") ? SND_CTL_ELEM_TYPE_BOOLEAN : SND_CTL_ELEM_TYPE_INTEGER; }
unsigned snd_ctl_elem_info_get_items(const snd_ctl_elem_info_t *i) { return 2; } void snd_ctl_elem_info_set_item(snd_ctl_elem_info_t *i, unsigned k) { item = k; } const char *snd_ctl_elem_info_get_item_name(const snd_ctl_elem_info_t *i) { return item ? "HP" : "SPK"; }
long snd_ctl_elem_info_get_min(const snd_ctl_elem_info_t *i) { return 0; } long snd_ctl_elem_info_get_max(const snd_ctl_elem_info_t *i) { return 255; }
void snd_ctl_elem_value_set_enumerated(snd_ctl_elem_value_t *v, unsigned x, unsigned k) { val_ = k; } void snd_ctl_elem_value_set_boolean(snd_ctl_elem_value_t *v, unsigned x, long k) { val_ = k; } void snd_ctl_elem_value_set_integer(snd_ctl_elem_value_t *v, unsigned x, long k) { val_ = k; }
int snd_ctl_elem_write(snd_ctl_t *c, snd_ctl_elem_value_t *v) { if (strstr(nm, "Volume")) { level = val_; note("level %.0f\n", level, 0); } else if (strstr(nm, "Mux")) note(val_ ? "path HP at level %.0f\n" : "path SPK at level %.0f\n", level, 0); else note("speaker %.0f\n", val_, 0); return 0; }
/* ---- the device */
int snd_pcm_open(snd_pcm_t **p, const char *n, snd_pcm_stream_t s, int m) { usleep((useconds_t)(env("SND_SLOW_MS") * 1000)); if (env("SND_NEVER") || now() < shut) return env("SND_NEVER") ? -524 : -EBUSY; if (shut) note("opened at %.4f\n", now(), 0); *p = (snd_pcm_t *)&run; return 0; }
int snd_pcm_get_params(snd_pcm_t *p, snd_pcm_uframes_t *b, snd_pcm_uframes_t *n) { *b = BUF; *n = BUF / 4; return 0; } int snd_pcm_start(snd_pcm_t *p) { if (stop == 2) return -ENODEV; if (!run) begin(); return 0; }
int snd_pcm_set_params(snd_pcm_t *p, snd_pcm_format_t f, snd_pcm_access_t a, unsigned ch, unsigned rate, int so, unsigned us) { return ch == 2 && rate == 48000 ? 0 : -EINVAL; }
int snd_pcm_close(snd_pcm_t *p) { run = stop = nl = 0; wrote = 0; return 0; } int snd_pcm_drop(snd_pcm_t *p) { return 0; } const char *snd_strerror(int e) { return "error"; }
static long played(void) { return run ? (long)(((stop ? stood : now()) - t0) * 48000) : 0; }
int snd_pcm_prepare(snd_pcm_t *p) { if (stop == 2) return -ENODEV; run = nl = 0; wrote = 0; return 0; } snd_pcm_state_t snd_pcm_state(snd_pcm_t *p) { return run ? SND_PCM_STATE_RUNNING : SND_PCM_STATE_PREPARED; }
snd_pcm_sframes_t snd_pcm_avail_update(snd_pcm_t *p) { double c = env("SND_CUT_AT"); due(); if (stop == 2) return -ENODEV; if (run && ((c && !cut && now() - t0 > c) || played() > wrote)) { if (c && !cut) { cut = 1; usleep(50000); } note("cut at %.4f\n", now(), 0); return -EPIPE; } return BUF - (wrote - played()); }
int snd_pcm_delay(snd_pcm_t *p, snd_pcm_sframes_t *d) { *d = wrote - played(); return run ? 0 : -EPIPE; }
snd_pcm_sframes_t snd_pcm_writei(snd_pcm_t *p, const void *b, snd_pcm_uframes_t n) { const int16_t *s = b; const long own = env("SND_QUEUE"); static double marked; if (stop == 2) return -ENODEV; if (!run && !own) { wrote = 0; begin(); } if (own && n > own - (wrote - played())) return -EAGAIN;
  for (unsigned i = 0; i < n; i++) {
    int l = abs(s[i * 2]) >= 300 || abs(s[i * 2 + 1]) >= 300;
    if (l && !loud) {
      static int retry;
      if (!retry && env("SND_RETRY_MS")) {
        retry = 1; note("retry at %.4f\n", now(), 0);
        usleep((useconds_t)(env("SND_RETRY_MS") * 1000)); return -EAGAIN;
      }
      loud = 1; sounds(0, level, wrote + i);
    }
  }
  if (env("SND_MARKS") && n > 240 && s[n * 2 - 2] > 1000 && (!run || now() - marked > .05)) { if (run) marked = now(); sounds(1, s[n * 2 - 2] - 1000, wrote + n - 1); }
  wrote += n; if (own && !run && wrote >= own) begin(); return n; }
