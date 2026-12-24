/* Checked-against: native/audio-fx.test.mjs times the echoes inside the real mixer on the PC; nothing timed them on the
 * console. This times native/ultra_fx.h by itself, the way the mixer runs it (64-frame blocks), on the machine it runs on:
 *   aarch64-linux-gnu-gcc -O2 -o fx-bench native/fx-bench.c -lm     (the same -O2 as ultra_run_build.sh), then on the console:
 *   nice -n 19 ./fx-bench            prints ms per block and % of one core for each case, at 24 and 48 kHz
 * Cases: a feedback delay; a 2 s hall at the shipped exact part (REVERB_TAPS 2048) with the fitted tail; and, for the record,
 * the same hall convolved exactly all the way (what the tail network saves). */
#include <stdio.h>
#include <time.h>
#ifndef M_PI
#define M_PI 3.14159265358979323846
#endif
#include "ultra_fx.h"
static double now(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec + t.tv_nsec * 1e-9; }
static unsigned seed = 1; static float rnd(void) { seed = seed * 1664525u + 1013904223u; return seed / 4294967296.0f - .5f; }
static void report(const char *what, double sr, double secs, int blocks) { double per = secs / blocks * 1e3, share = secs / (blocks * (double)FX_B / sr) * 100;
  printf("%-44s %5.0f Hz  %.4f ms a block  %6.2f %% of one core\n", what, sr, per, share); }
int main(void) { const double rates[2] = {24000, 48000};
  for (int r = 0; r < 2; r++) { double sr = rates[r]; int blocks = (int)(10 * sr / FX_B);   /* 10 s of sound */
    { FxDelay *d = fx_delay_new(1, sr); double t0 = now();
      for (int b = 0; b < blocks; b++) { fx_delay_read(d, .33 * sr, .33 * sr, FX_B); for (int k = 0; k < FX_B; k++) d->in[k] = .3f * rnd() + .6f * d->out[k]; fx_delay_write(d, FX_B); }
      report("delay 0.33 s, feedback 0.6", sr, now() - t0, blocks); fx_delay_free(d); }
    int L = (int)(2 * sr); float *h = malloc(sizeof(float) * L); for (int i = 0; i < L; i++) h[i] = rnd() * powf(10, -3.0f * i / (float)sr / 1.5f) * .05f;
    for (int mode = 0; mode < 2; mode++) { int head = mode ? L : 2048; double e = 0; for (int i = head; i < L; i++) e += (double)h[i] * h[i];
      double t1 = now(); FxConv *c = fx_conv_new(h, head, L - head, e, 1.5, 1.0, sr); double setup = now() - t1, t0 = now();
      for (int b = 0; b < blocks; b++) { for (int k = 0; k < FX_B; k++) c->in[k] = .3f * rnd(); fx_conv_run(c, FX_B); }
      char what[96]; if (mode) snprintf(what, sizeof what, "2 s hall, all exact (%d partitions)", c->P); else snprintf(what, sizeof what, "2 s hall, 2048 exact + tail (setup %.0f ms)", setup * 1e3);
      report(what, sr, now() - t0, blocks); fx_conv_free(c); }
    free(h); }
  return 0; }
