/* Checked-against: alsa-lib 1.2.14 pcm.h (the 20 calls native/ultra_sound.h makes), alsa-lib's dmix (it starts at the start threshold and stops with -EPIPE when the queue has run dry). 24 Dec 2026.
 * A PRETEND SOUND CARD for native/sound-queue.test.mjs: it plays by the clock and writes what it is given to PRETEND_OUT (float, two channels) and what happened to PRETEND_LOG. PRETEND_DO holds the faults, "at s:what:ms" parted by commas:
 *   slow  one look at the queue takes ms    sleep  the next look says the machine was suspended    gone  the card is away for ms */
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>
static double now(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec + t.tv_nsec * 1e-9; }
static double born, startAt, back; static unsigned long B = 4096, start = 1; static long put, all /* frames given to it since it was made */; static int state /* 0 ready, 1 plays, 2 ran dry, 3 slept */, done[64]; static FILE *lg, *out; static char mem[8];
static void say(const char *what, double v) { if (!lg) { const char *f = getenv("PRETEND_LOG"); lg = fopen(f ? f : "/dev/null", "w"); born = now(); } fprintf(lg, "%.4f %s %g\n", now() - born, what, v); fflush(lg); }
static double fault(const char *kind) { const char *s = getenv("PRETEND_DO"); int i = 0; while (s && *s) { double at, ms; char k[16]; if (sscanf(s, "%lf:%15[a-z]:%lf", &at, k, &ms) == 3 && !strcmp(k, kind) && !done[i] && now() - born >= at) { done[i] = 1; return ms; } s = strchr(s, ','); if (s) s++; i++; } return -1; }
int snd_pcm_open(void **p, const char *n, int dir, int mode) { (void)n; (void)dir; (void)mode; if (getenv("PRETEND_NONE") || now() < back) return -ENODEV; say("open", all); state = 0; put = 0; *p = mem; return 0; }
int snd_pcm_close(void *p) { (void)p; say("close", state == 1 ? (put - (now() - startAt) * 48000) / 48 : 0); if (out) fflush(out); return 0; }
int snd_pcm_hw_params_malloc(void **p) { *p = mem; return 0; } void snd_pcm_hw_params_free(void *p) { (void)p; }
int snd_pcm_hw_params_any(void *p, void *h) { (void)p; (void)h; return 0; }
int snd_pcm_hw_params_set_access(void *p, void *h, int v) { (void)p; (void)h; return v == 3 ? 0 : -EINVAL; }
int snd_pcm_hw_params_set_format(void *p, void *h, int v) { (void)p; (void)h; return v == 14 ? 0 : -EINVAL; }
int snd_pcm_hw_params_set_channels(void *p, void *h, unsigned v) { (void)p; (void)h; return v == 2 ? 0 : -EINVAL; }
int snd_pcm_hw_params_set_rate_near(void *p, void *h, unsigned *r, int *d) { (void)p; (void)h; (void)d; *r = 48000; return 0; }
int snd_pcm_hw_params_set_buffer_size_near(void *p, void *h, unsigned long *b) { (void)p; (void)h; say("buffer", *b); B = *b; return 0; }
int snd_pcm_hw_params_set_period_size_near(void *p, void *h, unsigned long *b, int *d) { (void)p; (void)h; (void)d; const char *s = getenv("PRETEND_PERIOD"); *b = s ? atoi(s) : 1024; say("period", *b); return 0; }
int snd_pcm_hw_params(void *p, void *h) { (void)p; (void)h; return 0; }
int snd_pcm_sw_params_malloc(void **p) { *p = mem; return 0; } void snd_pcm_sw_params_free(void *p) { (void)p; }
int snd_pcm_sw_params_current(void *p, void *s) { (void)p; (void)s; return 0; }
int snd_pcm_sw_params_set_start_threshold(void *p, void *s, unsigned long v) { (void)p; (void)s; start = v; say("threshold", v); return 0; }
int snd_pcm_sw_params(void *p, void *s) { (void)p; (void)s; return 0; }
static long level(void) { if (state != 1) return put; long l = put - (long)((now() - startAt) * 48000); if (l <= 0) { state = 2; say("dry", 0); return 0; } return l; }
long snd_pcm_avail(void *p) { (void)p; double ms = fault("slow"); if (ms > 0) { say("slow", ms); usleep(ms * 1000); } if (fault("sleep") >= 0) { say("slept", 0); state = 3; } ms = fault("gone"); if (ms > 0) { say("gone", ms); back = now() + ms / 1000; return -ENODEV; }
  long l = level(); return state == 2 ? -EPIPE : state == 3 ? -ESTRPIPE : (long)B - l; }
long snd_pcm_writei(void *p, const void *d, unsigned long n) { (void)p; long l = level(); if (state == 2) return -EPIPE; if (state == 3) return -ESTRPIPE; if (l + (long)n > (long)B) return -EAGAIN;
  if (!out) { const char *f = getenv("PRETEND_OUT"); out = fopen(f ? f : "/dev/null", "wb"); } fwrite(d, 8, n, out); put += n; all += n; if (state == 0 && put >= (long)start) { state = 1; startAt = now(); say("plays", put); } return n; }
int snd_pcm_recover(void *p, int e, int quiet) { (void)p; if (e != -EPIPE && e != -ESTRPIPE) return e; if (e == -EPIPE && !quiet) fprintf(stderr, "ALSA lib pcm.c:8772:(snd_pcm_recover) underrun occurred\n"); say("again", put); state = 0; put = 0; return 0; }
