/* Checked-against: native/ultra_audio.c mixed no echoes before 0.3.7 (DelayNode and ConvolverNode were silent stand-ins in
 * ultra_audio.mjs); nothing else in ultra-run does delay or reverb. This is the effects half of the mixer, plain C with no
 * SDL or node, so native/fx-bench.c can time it on the console by itself.
 *
 * DELAY: a ring of the node's maxDelayTime, read with a straight-line step between samples at a delay time that glides
 *   across each block (a-rate in Web Audio, per block here). The shortest delay is one mixer block (FX_B frames, 2.7 ms at
 *   24 kHz), because a block's input is written after its output is read: that is what lets a delay sit in a feedback loop
 *   (delay -> gain -> delay), which Web Audio also only allows through a delay, and also clamps (to its 128-frame quantum).
 * CONVOLVER (reverb): the impulse response's first `head` samples are convolved exactly, uniformly partitioned overlap-save
 *   (FX_B-frame partitions, a 2*FX_B real FFT, one spectrum multiply-add per partition per block). A longer response's
 *   tail is an 8-line feedback delay network (Householder mix, one-pole damping in each line) whose decay, high-frequency
 *   decay and level are fitted to that tail (ultra_audio.mjs measures them, fx_conv_new calibrates the level by running the
 *   network once), so a 3 s hall costs about what a 0.08 s room does. Output comes FX_B frames late (2.7 ms at 24 kHz).
 */
#ifndef ULTRA_FX_H
#define ULTRA_FX_H
#include <math.h>
#include <stdlib.h>
#include <string.h>

#define FX_B 64                 /* one mixer block, one partition */
#define FX_N (2 * FX_B)         /* the FFT size */
#define FX_K (FX_B + 1)         /* bins of a real FFT of FX_N */
#define FX_L 8                  /* tail network lines */

/* ---- FFT: complex radix 2 of FX_N/2 = 64 points, used as a real FFT of 128 (pack even/odd, then split) ---- */
static float fx_tw[FX_N / 2][2], fx_rt[FX_N / 2 + 1][2]; static int fx_br[FX_N / 2], fx_ready;
static void fx_init(void) { if (fx_ready) return; const int M = FX_N / 2; int bits = 0; while ((1 << bits) < M) bits++;
  for (int i = 0; i < M; i++) { int r = 0; for (int b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b); fx_br[i] = r;
    fx_tw[i][0] = (float)cos(-2 * M_PI * i / M); fx_tw[i][1] = (float)sin(-2 * M_PI * i / M); }
  for (int k = 0; k <= M; k++) { fx_rt[k][0] = (float)cos(-2 * M_PI * k / FX_N); fx_rt[k][1] = (float)sin(-2 * M_PI * k / FX_N); }
  fx_ready = 1; }
/* in place complex FFT of 64 (re, im separate), forward when inv == 0 */
static void fx_cfft(float *re, float *im, int inv) { const int M = FX_N / 2;
  for (int i = 0; i < M; i++) { int j = fx_br[i]; if (j > i) { float t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (int len = 2; len <= M; len <<= 1) { int half = len >> 1, step = M / len;
    for (int i = 0; i < M; i += len) for (int k = 0; k < half; k++) { float wr = fx_tw[k * step][0], wi = inv ? -fx_tw[k * step][1] : fx_tw[k * step][1];
      int a = i + k, b = a + half; float xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr;
      re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi; } } }
/* real FFT of x[FX_N] into bins 0..FX_B (FX_K of them) */
static void fx_rfft(const float *x, float *Xr, float *Xi) { const int M = FX_N / 2; float zr[FX_N / 2], zi[FX_N / 2];
  for (int i = 0; i < M; i++) { zr[i] = x[2 * i]; zi[i] = x[2 * i + 1]; }
  fx_cfft(zr, zi, 0);
  for (int k = 0; k <= M; k++) { int a = k % M, b = (M - k) % M;
    float er = .5f * (zr[a] + zr[b]), ei = .5f * (zi[a] - zi[b]), or_ = .5f * (zi[a] + zi[b]), oi = -.5f * (zr[a] - zr[b]);
    float wr = fx_rt[k][0], wi = fx_rt[k][1]; Xr[k] = er + wr * or_ - wi * oi; Xi[k] = ei + wr * oi + wi * or_; } }
/* inverse of fx_rfft: bins 0..FX_B back to x[FX_N], scaled by 1/FX_N */
static void fx_irfft(const float *Xr, const float *Xi, float *x) { const int M = FX_N / 2; float zr[FX_N / 2], zi[FX_N / 2];
  for (int k = 0; k < M; k++) { float ar = Xr[k], ai = Xi[k], br = Xr[M - k], bi = -Xi[M - k];
    float er = .5f * (ar + br), ei = .5f * (ai + bi), dr = .5f * (ar - br), di = .5f * (ai - bi);
    float wr = fx_rt[k][0], wi = -fx_rt[k][1]; float or_ = dr * wr - di * wi, oi = dr * wi + di * wr;
    zr[k] = er - oi; zi[k] = ei + or_; }
  fx_cfft(zr, zi, 1); const float s = 1.0f / M;
  for (int i = 0; i < M; i++) { x[2 * i] = zr[i] * s; x[2 * i + 1] = zi[i] * s; } }

/* ---- DELAY ---- */
typedef struct { float *ring; int mask, w, hot; float in[FX_B], out[FX_B]; } FxDelay;
static FxDelay *fx_delay_new(double maxSeconds, double sr) { if (!(maxSeconds > 0)) maxSeconds = 1; if (maxSeconds > 30) maxSeconds = 30;
  int need = (int)(maxSeconds * sr) + 3 * FX_B + 4, size = 1; while (size < need) size <<= 1;
  FxDelay *d = calloc(1, sizeof *d); if (!d) return NULL; d->ring = calloc((size_t)size, sizeof(float)); if (!d->ring) { free(d); return NULL; } d->mask = size - 1; return d; }
static void fx_delay_free(FxDelay *d) { if (d) { free(d->ring); free(d); } }
/* the block's output, from what was written before it; d0, d1: delay in frames at its start and end */
static void fx_delay_read(FxDelay *d, double d0, double d1, int n) { const double lo = FX_B, hi = d->mask - 2 * FX_B;
  if (d->hot <= 0) { memset(d->out, 0, sizeof(float) * n); return; }
  d0 = d0 < lo ? lo : d0 > hi ? hi : d0; d1 = d1 < lo ? lo : d1 > hi ? hi : d1;
  for (int k = 0; k < n; k++) { double at = d->w + k - (d0 + (d1 - d0) * k / n); int i = (int)floor(at); float fr = (float)(at - i);
    float a = d->ring[i & d->mask], b = d->ring[(i + 1) & d->mask]; d->out[k] = a + (b - a) * fr; } }
/* the block's input (everything sent to the delay this block) into the ring */
static void fx_delay_write(FxDelay *d, int n) { int any = 0;
  for (int k = 0; k < n; k++) { float x = d->in[k]; if (x > 1e-9f || x < -1e-9f) any = 1; d->ring[(d->w + k) & d->mask] = x; }
  d->w = (d->w + n) & d->mask; memset(d->in, 0, sizeof d->in);
  if (any) d->hot = d->mask + 1; else if (d->hot > 0) d->hot -= n; }

/* ---- CONVOLVER ---- */
typedef struct {
  int P, xp, fill, hot, hotLen;             /* partitions, newest spectrum slot, frames in the input block so far */
  float *Hr, *Hi, *Xr, *Xi;                 /* P x FX_K each: the response's partition spectra and the input's (a ring) */
  float prev[FX_B], ib[FX_B], ob[FX_B];     /* last input block, the one filling, the last output block */
  float in[FX_B], out[FX_B];                /* the mixer's per-block input and output */
  /* tail network: pre-delay, 8 lines */
  int tail, preLen, prePos, len[FX_L], pos[FX_L]; float *pre, *line[FX_L], g[FX_L], lp[FX_L], z[FX_L], tailGain;
} FxConv;
static void fx_conv_free(FxConv *c) { if (!c) return; free(c->Hr); free(c->Hi); free(c->Xr); free(c->Xi); free(c->pre); for (int i = 0; i < FX_L; i++) free(c->line[i]); free(c); }
static inline float fx_tail_step(FxConv *c, float x) {
  float xin = 0; if (c->preLen > 0) { xin = c->pre[c->prePos]; c->pre[c->prePos] = x; if (++c->prePos >= c->preLen) c->prePos = 0; } else xin = x;
  float s[FX_L], sum = 0, y = 0;
  for (int i = 0; i < FX_L; i++) { float o = c->line[i][c->pos[i]]; c->z[i] = o + (c->z[i] - o) * c->lp[i]; s[i] = c->z[i] * c->g[i]; sum += s[i]; y += (i & 1) ? -s[i] : s[i]; }
  sum *= 2.0f / FX_L;
  for (int i = 0; i < FX_L; i++) { c->line[i][c->pos[i]] = s[i] - sum + ((i & 2) ? -xin : xin); if (++c->pos[i] >= c->len[i]) c->pos[i] = 0; }
  return y * c->tailGain; }
/* h: the response's head (headLen frames, already scaled and mono, at the mixer rate). With tailLen > 0 the response went on
 * for tailLen frames more: tailE is the energy of that part, rt and rtHi its decay times (s) overall and in the top band. */
static FxConv *fx_conv_new(const float *h, int headLen, int tailLen, double tailE, double rt, double rtHi, double sr) {
  fx_init(); FxConv *c = calloc(1, sizeof *c); if (!c) return NULL;
  int P = (headLen + FX_B - 1) / FX_B; if (P < 1) P = 1; c->P = P;
  c->Hr = calloc((size_t)P * FX_K, sizeof(float)); c->Hi = calloc((size_t)P * FX_K, sizeof(float)); c->Xr = calloc((size_t)P * FX_K, sizeof(float)); c->Xi = calloc((size_t)P * FX_K, sizeof(float));
  if (!c->Hr || !c->Hi || !c->Xr || !c->Xi) { fx_conv_free(c); return NULL; }
  for (int p = 0; p < P; p++) { float x[FX_N] = {0}; for (int k = 0; k < FX_B; k++) { int i = p * FX_B + k; x[k] = i < headLen ? h[i] : 0; } fx_rfft(x, c->Hr + p * FX_K, c->Hi + p * FX_K); }
  c->hotLen = P * FX_B + 2 * FX_B;
  if (tailLen > 0 && tailE > 1e-12) {
    rt = !(rt > .05) ? .05 : rt > 30 ? 30 : rt; rtHi = !(rtHi > .02) || rtHi > rt ? rt : rtHi;
    static const int base[FX_L] = {743, 877, 1013, 1129, 1259, 1381, 1499, 1621};   /* frames at 24 kHz, mutually prime, 31-68 ms */
    int minLen = 1 << 30;
    for (int i = 0; i < FX_L; i++) { int L = (int)(base[i] * sr / 24000.0) | 1; c->len[i] = L; if (L < minLen) minLen = L; c->line[i] = calloc((size_t)L, sizeof(float)); if (!c->line[i]) { fx_conv_free(c); return NULL; }
      double gdc = pow(10, -3.0 * L / (rt * sr)), ghf = pow(10, -3.0 * L / (rtHi * sr)), r = ghf / gdc; c->g[i] = (float)gdc;
      double a = (1 - r) / (1 + r); if (a < 0) a = 0; if (a > .85) a = .85; c->lp[i] = (float)a; }
    /* the network's first echo lands near the end of the exact head (the head's last partition is faded out by the caller) */
    c->preLen = headLen - minLen - FX_B / 2; if (c->preLen < 0) c->preLen = 0;
    if (c->preLen > 0 && !(c->pre = calloc((size_t)c->preLen, sizeof(float)))) { fx_conv_free(c); return NULL; }
    c->tail = 1; c->tailGain = 1;
    /* level: run the network on an impulse over the same span as the measured tail and match its energy */
    int span = tailLen, maxSpan = (int)(4 * sr); if (span > maxSpan) span = maxSpan; double e = 0;
    for (int n = 0; n < headLen + span; n++) { float y = fx_tail_step(c, n == 0 ? 1.0f : 0.0f); if (n >= headLen) e += (double)y * y; }
    double want = tailE; if (tailLen > span) want *= (1 - pow(10, -6.0 * span / sr / rt)) / (1 - pow(10, -6.0 * tailLen / sr / rt) + 1e-12);
    c->tailGain = e > 1e-20 ? (float)sqrt(want / e) : 0;
    if (c->pre) memset(c->pre, 0, sizeof(float) * c->preLen);
    c->prePos = 0;
    for (int i = 0; i < FX_L; i++) { memset(c->line[i], 0, sizeof(float) * c->len[i]); c->pos[i] = 0; c->z[i] = 0; }
    c->hotLen += (int)(rt * sr * 1.2) + headLen; }
  return c; }
/* one FX_B-frame step: c->ib in, c->ob out */
static void fx_conv_step(FxConv *c) { float x[FX_N]; memcpy(x, c->prev, sizeof c->prev); memcpy(x + FX_B, c->ib, sizeof c->ib); memcpy(c->prev, c->ib, sizeof c->ib);
  c->xp = (c->xp + 1) % c->P; float *xr = c->Xr + c->xp * FX_K, *xi = c->Xi + c->xp * FX_K; fx_rfft(x, xr, xi);
  float yr[FX_K] = {0}, yi[FX_K] = {0};
  for (int p = 0; p < c->P; p++) { int s = c->xp - p; if (s < 0) s += c->P; const float *ar = c->Xr + s * FX_K, *ai = c->Xi + s * FX_K, *hr = c->Hr + p * FX_K, *hi = c->Hi + p * FX_K;
    for (int k = 0; k < FX_K; k++) { yr[k] += ar[k] * hr[k] - ai[k] * hi[k]; yi[k] += ar[k] * hi[k] + ai[k] * hr[k]; } }
  fx_irfft(yr, yi, x); memcpy(c->ob, x + FX_B, sizeof c->ob);
  if (c->tail) for (int k = 0; k < FX_B; k++) c->ob[k] += fx_tail_step(c, c->ib[k]); }
/* the mixer's block (any n up to FX_B): c->in to c->out, FX_B frames late */
static void fx_conv_run(FxConv *c, int n) { int any = 0; for (int k = 0; k < n; k++) if (c->in[k] > 1e-9f || c->in[k] < -1e-9f) { any = 1; break; }
  if (any) c->hot = c->hotLen; else if (c->hot <= 0) { memset(c->out, 0, sizeof(float) * n); return; } else c->hot -= n;
  for (int k = 0; k < n; k++) { c->out[k] = c->ob[c->fill]; c->ib[c->fill] = c->in[k]; if (++c->fill == FX_B) { fx_conv_step(c); c->fill = 0; } }
  memset(c->in, 0, sizeof c->in); }
#endif
