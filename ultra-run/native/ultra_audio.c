/* Checked-against: the browsers' Web Audio engines (WPE's runs through GStreamer on the console), which BLACKLINE's
 * a game's own audio file drives today; nothing on the console mixes the game's recordings without a browser.
 * The part of Web Audio BLACKLINE uses, mixed here on the sound thread: looped and one-shot recordings with a pitch
 * that can glide, gain stages with booked ramps, and the safety limiter before the output. audio.mjs is the JS face. */
#ifndef _GNU_SOURCE
#define _GNU_SOURCE   /* (RUSAGE_THREAD, in ultra_sound.h) */
#endif
#define NAPI_VERSION 8
#include <node_api.h>
#include <SDL2/SDL.h>
#include <math.h>
#include <stdlib.h>
#include <string.h>
#include <stdio.h>
#include <time.h>
#include <stdatomic.h>
#include <unistd.h>
#include <sys/resource.h>
#include <sys/syscall.h>
#define MINIMP3_FLOAT_OUTPUT
#define MINIMP3_IMPLEMENTATION
#include "minimp3_ex.h"
#ifndef M_PI
#define M_PI 3.14159265358979323846
#endif
#include "ultra_fx.h"

#define MAXN 2048
#define MAXB 2048   /* places for recordings; the low bits of a recording's number, the turn of its place above them */
#define BUFBITS 11
#define MAXC 8      /* channels kept of one recording (two are heard) */
#define WIN 1024
#define MAXE 96
#define BLK 64      /* = FX_B */
#define MAXO 8      /* ways out of one node */
#define MAXR 16     /* ways from one sound to the output and echoes */
#define MAXFX 64    /* delay and convolver nodes */
enum { N_FREE, N_GAIN, N_SRC, N_COMP, N_DEST, N_FILT, N_DELAY, N_CONV, N_PAN };   /* N_PAN: left and right, its param is where (-1 left, 0 middle, 1 right) */   /* N_DELAY: its param is the delay time (s); N_CONV: a convolver (reverb) */   /* N_FILT: a low-pass or high-pass filter (its param is the frequency; `loop` holds 0 low-pass, 1 high-pass) */
enum { E_SET = 1, E_LIN, E_EXP, E_TARGET };
typedef struct { int type; double time, v, tc; } Ev;
typedef struct { double cur, baseV, baseT, target, tStart, vStart, tc; int mode /* 0 hold, 1 target */; Ev ev[MAXE]; int n; double v0, v1; uint64_t stamp; } Param;
typedef struct { int type, outs[MAXO], nout; void *fx; Param p; int buf, loop, state /* 0 idle, 1 booked, 2 playing, 3 done */; double pos, startAt, stopAt, endPos; int reported; double z1, z2 /* of an N_PAN: where it was at the end of the last block, and: it has been somewhere */; } Node;
/* A RECORDING (24 Dec 2026). It is kept as it came: whole numbers of 16 bits where every sample is one, else floats, at its own rate.
 * What the card's rate asks for on top (`lev` doublings, `frames` and `sr` are after them) is worked out while it plays, for the few
 * samples a block needs. Until then a song was doubled and copied three times in one go on the game's thread (a large game, stops of a
 * second) and took eight bytes a sample for good. A long one filled by the game is played out of the game's own arrays at once
 * (`ref` keeps them), while a helper thread packs it (job 1 being packed, 2 packed: the game's thread then changes over, under the lock).
 * `turn` goes up each time a place is used again, so an old number never finds a new recording. */
typedef struct { int used, turn, ch, n, lev, frames, real /* floats, not 16 bits */, stride, nref, keep, gone; double sr; const void *c[MAXC]; void *own, *made; int madeReal; atomic_int job; napi_ref ref[MAXC]; int64_t bytes; } Buf;

static Node *nodes; static int top = 1;   /* the first place no node has: a new node takes the lowest free one, so there is nothing past it to look at (24 Dec 2026: all 2,048 were looked at for every 64 samples) */
static Buf bufs[MAXB]; static int places = MAXB, held, goneN, jobs; static int64_t heldBytes; static float half[8];
static Buf *bufOf(int id) { Buf *b; return id < 0 || !(b = &bufs[id & (MAXB - 1)])->used || b->turn != id >> BUFBITS ? NULL : b; }
/* The same eight numbers as whole ones, for 16-bit recordings: the four large with halfA bits behind the point, the four small with halfB.
 * A sum of whole numbers has nothing to round, and the sum in doubles has not either (at most 52 bits are asked of its 53), so both give
 * the same sample to the last bit; but the chip adds up four of these at a time where it does two doubles, after turning each into one.
 * halfB 0: the numbers do not fit, all goes by doubles. (24 Dec 2026: stretching was a third of the sound thread's work, dev/sound-queue/cost.mjs) */
static int32_t halfI[8]; static int halfA, halfB;
static int wholeBits(const float *h, int n) { for (int s = 0; s < 60; s++) { int ok = 1; for (int i = 0; i < n; i++) { double v = ldexp(h[i], s); if (v != floor(v)) ok = 0; if (fabs(v) >= 2147483648.0) return 0; } if (ok) return s; } return 0; }
static void halfWhole(void) { halfA = wholeBits(half, 4); halfB = wholeBits(half + 4, 4); if (!halfA || !halfB || halfB < halfA || halfB + 15 > 52) { halfB = 0; return; } for (int i = 0; i < 8; i++) halfI[i] = (int32_t)ldexp(half[i], i < 4 ? halfA : halfB); }
/* The new samples in between, m of them. d: the old samples from the first one's left neighbour on, with seven before and eight after */
#if defined(__ARM_NEON) && defined(__aarch64__) && !defined(ULTRA_PLAIN_C)   /* (ULTRA_PLAIN_C: to test the other way on the same machine) */
#include <arm_neon.h>
/* (fp-contract=off: else the compiler joins a product and its sum into one step that rounds once, and the last bit differs) */
static void between16(const int16_t *d, int m, float *out) { const int32x4_t ha = vld1q_s32(halfI), hb = vld1q_s32(halfI + 4); const int64x2_t up = vdupq_n_s64(halfB - halfA); const float64x2_t one = vdupq_n_f64(ldexp(1, -(halfB + 15)));
  for (int i = 0; i < m; i += 4, d += 4) { int32x4_t t; int64x2_t a, b, a2, b2;
#define S(j) t = vaddl_s16(vld1_s16(d - (j)), vld1_s16(d + 1 + (j)))
    S(0); a = vmull_laneq_s32(vget_low_s32(t), ha, 0); a2 = vmull_high_laneq_s32(t, ha, 0);
#define A(j) S(j); a = vmlal_laneq_s32(a, vget_low_s32(t), ha, j); a2 = vmlal_high_laneq_s32(a2, t, ha, j)
    A(1); A(2); A(3); S(4); b = vmull_laneq_s32(vget_low_s32(t), hb, 0); b2 = vmull_high_laneq_s32(t, hb, 0);
#define B(j) S(4 + j); b = vmlal_laneq_s32(b, vget_low_s32(t), hb, j); b2 = vmlal_high_laneq_s32(b2, t, hb, j)
    B(1); B(2); B(3);
#undef S
#undef A
#undef B
    b = vaddq_s64(b, vshlq_s64(a, up)); b2 = vaddq_s64(b2, vshlq_s64(a2, up));
    vst1q_f32(out + i, vcvt_high_f32_f64(vcvt_f32_f64(vmulq_f64(vcvtq_f64_s64(b), one)), vmulq_f64(vcvtq_f64_s64(b2), one))); } }
__attribute__((noinline, optimize("O3", "fp-contract=off"))) static void between(const float *d, int m, float *out) { for (int i = 0; i < m; i += 4, d += 4) { float64x2_t a = vdupq_n_f64(0), a2 = a;
    for (int j = 0; j < 8; j++) { const float32x4_t x = vld1q_f32(d - j), y = vld1q_f32(d + 1 + j); const float64x2_t h = vdupq_n_f64(half[j]);
      a = vaddq_f64(a, vmulq_f64(h, vaddq_f64(vcvt_f64_f32(vget_low_f32(x)), vcvt_f64_f32(vget_low_f32(y))))); a2 = vaddq_f64(a2, vmulq_f64(h, vaddq_f64(vcvt_high_f64_f32(x), vcvt_high_f64_f32(y)))); }
    vst1q_f32(out + i, vcvt_high_f32_f64(vcvt_f32_f64(a), a2)); } }
#else
static void between16(const int16_t *d, int m, float *out) { const double one = ldexp(1, -(halfB + 15)); for (int i = 0; i < m; i++) { int64_t a = 0, b = 0; for (int j = 0; j < 4; j++) a += (int64_t)halfI[j] * (d[i - j] + d[i + 1 + j]); for (int j = 4; j < 8; j++) b += (int64_t)halfI[j] * (d[i - j] + d[i + 1 + j]); out[i] = (float)((double)(a * ((int64_t)1 << (halfB - halfA)) + b) * one); } }
__attribute__((noinline, optimize("O3", "fp-contract=off"))) static void between(const float *d, int m, float *out) { for (int i = 0; i < m; i++) { double a = 0; for (int j = 0; j < 8; j++) a += half[j] * ((double)d[i - j] + (double)d[i + 1 + j]); out[i] = (float)a; } }
#endif
/* samples [from, from + count) of one channel after `lev` doublings. Past its ends a recording is silent; a loop goes round. The doubling
 * is a half-band filter (its eight numbers come from ultra_audio.mjs, where the why is written) and is added up exactly as it was there. */
__attribute__((noinline, optimize("O3", "fp-contract=off"))) static void expand(const Buf *b, int c, int lev, int64_t from, int count, int loop, float *out) {
  const int64_t len = (int64_t)b->n << lev;
  if (!lev) { const int st = b->stride; for (int k = 0; k < count;) { int64_t at = from + k; if (loop) { at %= len; if (at < 0) at += len; } else if (at < 0) { out[k++] = 0; continue; } else if (at >= len) { while (k < count) out[k++] = 0; return; }
      int m = count - k; if (m > len - at) m = (int)(len - at);
      if (b->real) { const float *d = (const float *)b->c[c] + at * st; for (int i = 0; i < m; i++) out[k + i] = d[(size_t)i * st]; }
      else { const int16_t *d = (const int16_t *)b->c[c] + at * st; for (int i = 0; i < m; i++) out[k + i] = d[(size_t)i * st] * (1.0f / 32768); }
      k += m; } return; }
  const int64_t lo = (from >> 1) - 7, hi = ((from + count - 1) >> 1) + 8;
  if (lev == 1 && !b->real && halfB) { const int st = b->stride, odd = from & 1 ? 0 : 1, m = (count - odd + 1) / 2; int16_t t[WIN / 2 + 28]; const int16_t *all = b->c[c], *d;
    if (st == 1 && lo >= 0 && hi + 3 < b->n) d = all + lo; else { for (int64_t i = lo; i <= hi; i++) { int64_t at = i; if (loop) { at %= b->n; if (at < 0) at += b->n; } t[i - lo] = at >= 0 && at < b->n ? all[at * st] : 0; } d = t; }
    float mid[WIN / 2 + 5]; between16(d + (((from + odd) >> 1) - lo), m, mid); for (int i = 0; i < m; i++) out[odd + 2 * i] = mid[i];
    d += ((from + 1) >> 1) - lo; for (int k = 1 - odd, i = 0; k < count; k += 2, i++) out[k] = d[i] * (1.0f / 32768);
    if (!loop) { for (int64_t k = 0; k < count && from + k < 0; k++) out[k] = 0; for (int64_t k = len - from > 0 ? len - from : 0; k < count; k++) out[k] = 0; } return; }
  float t[WIN / 2 + 28], mid[WIN / 2 + 5]; expand(b, c, lev - 1, lo, (int)(hi - lo) + 1, loop, t);   /* (between() works on four at a time and may look at three more: what lies there does not count) */
  const int odd = from & 1 ? 0 : 1, m = (count - odd + 1) / 2; const float *d = t + ((from + odd) >> 1) - lo; between(d, m, mid); for (int i = 0; i < m; i++) out[odd + 2 * i] = mid[i];
  d = t + ((from + 1) >> 1) - lo; for (int k = 1 - odd, i = 0; k < count; k += 2, i++) out[k] = d[i];
  if (!loop) { for (int64_t k = 0; k < count && from + k < 0; k++) out[k] = 0; for (int64_t k = len - from > 0 ? len - from : 0; k < count; k++) out[k] = 0; } }
static SDL_AudioDeviceID dev; static int offline; static double SR = 24000; static uint64_t frames, blockNo; static int outCh = 2;
static FILE *dump;   /* ULTRA_AUDIO_DUMP=file: the mixed sound is also written there (32-bit float, as played), to check it without ears */
static double worstGap, worstMix, worstLock, lastMix; static int lateMix;   /* (23 Dec) why sound breaks up: the longest wait between two calls for sound, the longest mix, the longest hold of the lock by the game, and how many calls came later than the queue can well bear. aStats reads and clears them */
static double mixSec, fxSec;   /* (0.3.7) time spent in the sound thread, all of it and the echoes' share: aStats */
static float env = 0; static int hasComp; static float thr = 0.794f, ratio = 20, makeup = 1.14f;

static double evalAt(Param *p, double t) {
  while (p->n) { Ev *e = &p->ev[0];
    if (e->time > t) break;
    if (e->type == E_TARGET) { p->mode = 1; p->target = e->v; p->tc = e->tc > 1e-5 ? e->tc : 1e-5; p->tStart = e->time; p->vStart = p->cur; }
    else { p->mode = 0; p->cur = e->v; }
    p->baseV = p->cur; p->baseT = e->time; memmove(p->ev, p->ev + 1, sizeof(Ev) * --p->n); }
  if (p->n && (p->ev[0].type == E_LIN || p->ev[0].type == E_EXP)) { Ev *e = &p->ev[0];
    if (p->mode == 1) { p->mode = 0; p->baseV = p->cur; p->baseT = t; }
    double span = e->time - p->baseT, k = span > 0 ? (t - p->baseT) / span : 1; if (k < 0) k = 0; if (k > 1) k = 1;
    p->cur = e->type == E_EXP && p->baseV > 0 && e->v > 0 ? p->baseV * pow(e->v / p->baseV, k) : p->baseV + (e->v - p->baseV) * k; }
  else if (p->mode == 1) p->cur = p->target + (p->vStart - p->target) * exp(-(t - p->tStart) / p->tc);
  return p->cur; }
/* a control's value at the start and end of this block (worked out once a block) */
static void block(Param *p, double t0, double t1) { if (p->stamp == blockNo) return; p->stamp = blockNo; p->v0 = evalAt(p, t0); p->v1 = evalAt(p, t1); }

/* ---- (0.3.7) ways out: a node may send to up to MAXO others (Web Audio fan-out: a dry and a wet send). ---- */
typedef struct Filt Filt;
typedef struct { double g0, g1; Filt *f; float *to; double p0, p1; int pan; } Route;   /* f: it goes into this filter, else to `to` */
/* A FILTER TAKES IN EVERYTHING THAT IS SENT TO IT, THEN RUNS ONCE A BLOCK over the sum, and what comes out goes on along its ways (27 Dec 2026). It has one memory. Until then each sound was put through it by itself, one after the other, with
 * that one memory: the second began every block with what the first had left, a jump at each block's edge, 375 a second, a crackle in every game that joined two sounds in one filter or sent one filter's sound to two places (measured on plain
 * sines: 1,180 times the ordinary step at the edge). A browser does it as here, so it was only heard on the console.
 * l, r: what the left and the right have more or less than the one channel, with headphones in. Of two filters in a row only the first is worked out, as before. */
struct Filt { float in[BLK], l[BLK], r[BLK]; double z[6]; uint64_t seen; Route rt[MAXR]; int nr, got, two, wet /* it still rings */, late /* a convolver sends to it */; };
static float bus[BLK], tmp[BLK];
/* ---- LEFT AND RIGHT (24 Dec 2026). The mix stays what it always was, one channel (bus), and the console's one speaker plays that, sample for sample as before: its amplifier is fed by the left side alone (rk817_codec.c: "the speaker
 * output and L headphone pin are internally the same"), so left and right must never be sent there. With headphones in (aWide 1) what each side has MORE OR LESS than that one channel is added up beside it (exL, exR: only for sounds that
 * went through a panner and recordings with two channels) and put on top. `wide` glides 0 to 1 in 30 ms, so plugging in and out has no step, and a sound in the middle is the same on both and as loud as before.
 * A sound at one side is sqrt(2) there and nothing on the other: as loud as in the middle (Web Audio's equal power, which is 3 dB lower throughout). An echo's own sound stays in the middle unless its way out has a panner. */
static float exL[BLK], exR[BLK], tmpS[BLK]; static int wideWant, wideOn /* this block is worked out for two sides */; static double wide;
static int fxs[MAXFX], nfx;   /* the delay and convolver nodes, in the order they were made */
static int visits;            /* nodes looked at by one walk (at most 256: a graph that loops without a delay cannot hang the sound thread) */
static int fls[MAXN], nfl, graphNew;   /* the filters of this block; the ways were changed since the last one */
static int waysOf(Node *g, double t0, double t1);
static int walk(int from, Route *rt, int nr, double g0, double g1, int flt /* through a filter already */, int depth, double t0, double t1, double pan, double pan1, int panned) {
  const Node *f = &nodes[from];
  for (int j = 0; j < f->nout; j++) { int at = f->outs[j]; if (at < 0 || at >= MAXN) continue; Node *g = &nodes[at];
    if (at == 0) { if (nr < MAXR) rt[nr++] = (Route){g0, g1, NULL, bus, pan < -1 ? -1 : pan > 1 ? 1 : pan, pan1 < -1 ? -1 : pan1 > 1 ? 1 : pan1, panned}; continue; }   /* (node 0 is the output) */
    if ((g->type == N_DELAY || g->type == N_CONV) && g->fx) { if (nr < MAXR) rt[nr++] = (Route){g0, g1, NULL, g->type == N_DELAY ? ((FxDelay *)g->fx)->in : ((FxConv *)g->fx)->in, 0, 0, 0}; continue; }
    if (depth >= 32 || nr >= MAXR || ++visits > 256) continue;
    if (g->type == N_FILT && g->fx && !flt) { if (waysOf(g, t0, t1) && nr < MAXR) rt[nr++] = (Route){g0, g1, g->fx, ((Filt *)g->fx)->in, pan < -1 ? -1 : pan > 1 ? 1 : pan, pan1 < -1 ? -1 : pan1 > 1 ? 1 : pan1, panned}; continue; }
    double a0 = g0, a1 = g1, q0 = pan, q1 = pan1;
    if (g->type == N_GAIN) { block(&g->p, t0, t1); a0 *= g->p.v0; a1 *= g->p.v1; } else if (g->type == N_PAN) { if (g->p.stamp != blockNo) { block(&g->p, t0, t1); if (g->z2) g->p.v0 = g->z1; g->z1 = g->p.v1; g->z2 = 1; } q0 += g->p.v0; q1 += g->p.v1; }   /* (it glides from where it was, however it was moved) */
    else if (g->type != N_COMP && g->type != N_FILT) continue;
    nr = walk(at, rt, nr, a0, a1, flt, depth + 1, t0, t1, q0, q1, panned || g->type == N_PAN); }
  return nr; }
static int routes(const Node *s, Route *rt, double t0, double t1) { visits = 0; return walk((int)(s - nodes), rt, 0, 1, 1, 0, 0, t0, t1, 0, 0, 0); }
static int loud(Route *rt, int nr) { int k = 0; for (int r = 0; r < nr; r++) if (!(fabs(rt[r].g0) < 1e-5 && fabs(rt[r].g1) < 1e-5)) rt[k++] = rt[r]; return k; }
/* a filter's ways on, looked up once a block. None that is heard: nothing is mixed for it either */
static int waysOf(Node *g, double t0, double t1) { Filt *f = g->fx; if (f->seen == blockNo) return f->nr; f->seen = blockNo; const int was = visits; visits = 0; f->nr = loud(f->rt, walk((int)(g - nodes), f->rt, 0, 1, 1, 1, 0, t0, t1, 0, 0, 0)); visits = was; block(&g->p, t0, t1);
  if (!f->nr) { memset(f->z, 0, sizeof f->z); f->wet = 0; } return f->nr; }
/* a sound's two channels to the two sides at a place (Web Audio's rules for one and for two channels, one channel at our loudness): m[0] left to left, [1] right to left, [2] left to right, [3] right to right */
static void sides(double p, int two, double *m) { if (!two) { m[0] = M_SQRT2 * cos((p + 1) * M_PI / 4); m[2] = M_SQRT2 * sin((p + 1) * M_PI / 4); m[1] = m[3] = 0; }
  else if (p <= 0) { m[0] = 1; m[1] = cos((p + 1) * M_PI / 2); m[2] = 0; m[3] = sin((p + 1) * M_PI / 2); } else { m[0] = cos(p * M_PI / 2); m[1] = 0; m[2] = sin(p * M_PI / 2); m[3] = 1; } }
/* x[first..upto) at the way's gain gliding over the block, added to where it goes. side: half of left less right of a recording with two channels (x is half their sum), or NULL. xl, xr: what a filter's left and right have more than x, or NULL */
static void send(const Route *r, const float *x, const float *side, const float *xl, const float *xr, int first, int upto, int n) { Filt *const f = r->f; const double g0 = r->g0, g1 = r->g1; float *to = r->to, *eL = f ? f->l : exL, *eR = f ? f->r : exR; if (f) f->got = 1;
  if (wideOn && (f || to == bus) && (side || xl || r->pan)) { double a[4], b[4]; sides(r->p0, side || xl, a); sides(r->p1, side || xl, b); if (f) f->two = 1;
    for (int k = first; k < upto; k++) { double at = (double)k / n; float v = x[k];
      float g = (float)(g0 + (g1 - g0) * at), l = side ? v + side[k] : xl ? v + xl[k] : v, q = side ? v - side[k] : xl ? v + xr[k] : 0;
      to[k] += v * g; eL[k] += g * ((float)(a[0] + (b[0] - a[0]) * at) * l + (float)(a[1] + (b[1] - a[1]) * at) * q - v); eR[k] += g * ((float)(a[2] + (b[2] - a[2]) * at) * l + (float)(a[3] + (b[3] - a[3]) * at) * q - v); }
    return; }
  const double per = n == BLK ? 1.0 / BLK : 0;   /* (a block of 64: k / 64 is k times 1/64 to the last bit, without a division a sample) */
  if (per) { for (int k = first; k < upto; k++) to[k] += x[k] * (float)(g0 + (g1 - g0) * (k * per)); return; }
  for (int k = first; k < upto; k++) to[k] += x[k] * (float)(g0 + (g1 - g0) * ((double)k / n)); }
static void fxsend(const Node *e, const float *x, int n, double t0, double t1) { Route rt[MAXR]; const int nr = loud(rt, routes(e, rt, t0, t1)); for (int r = 0; r < nr; r++) send(&rt[r], x, NULL, NULL, NULL, 0, n, n); }
/* the standard two-pole filter, Q .707, over one channel; it says whether anything is left in it */
static int pole(float *x, double *z, int n, const double *c) { double z1 = z[0], z2 = z[1]; const double b0 = c[0], b1 = c[1], b2 = c[2], a1 = c[3], a2 = c[4];
  for (int k = 0; k < n; k++) { const double v = x[k], y = b0 * v + z1; z1 = b1 * v - a1 * y + z2; z2 = b2 * v - a2 * y; x[k] = (float)y; }
  const int left = fabs(z1) + fabs(z2) > 1e-7; z[0] = left ? z1 : 0; z[1] = left ? z2 : 0; return left; }
static void filter(Node *g, int n, double t0, double t1) { Filt *f = g->fx; if (!f || (!f->got && !f->wet)) return; if (!waysOf(g, t0, t1)) { if (f->got) { memset(f->in, 0, sizeof f->in); memset(f->l, 0, sizeof f->l); memset(f->r, 0, sizeof f->r); f->got = f->two = 0; } return; }
  double fc = g->p.v1; if (fc < 10) fc = 10; if (fc > SR * .45) fc = SR * .45; const double w = 2 * M_PI * fc / SR, cs = cos(w), al = sin(w) / (2 * .7071), a0 = 1 + al, b0 = (g->loop == 1 ? 1 + cs : 1 - cs) / 2 / a0, c[5] = {b0, g->loop == 1 ? -2 * b0 : 2 * b0, b0, -2 * cs / a0, (1 - al) / a0};
  const int two = wideOn && (f->two || f->z[2] || f->z[3] || f->z[4] || f->z[5]); f->wet = pole(f->in, f->z, n, c); if (two) { f->wet |= pole(f->l, f->z + 2, n, c); f->wet |= pole(f->r, f->z + 4, n, c); } else memset(f->z + 2, 0, 4 * sizeof(double));
  for (int r = 0; r < f->nr; r++) send(&f->rt[r], f->in, NULL, two ? f->l : NULL, f->r, 0, n, n);
  memset(f->in, 0, sizeof f->in); if (two) { memset(f->l, 0, sizeof f->l); memset(f->r, 0, sizeof f->r); } f->got = f->two = 0; }
/* the filters a convolver sends to run after it, all others before, so that no sound waits a block */
static void behind(int from, int depth) { const Node *f = &nodes[from]; for (int j = 0; j < f->nout; j++) { const int at = f->outs[j]; if (at <= 0 || at >= MAXN || depth >= 32 || ++visits > 256) continue; Node *g = &nodes[at]; if (g->type == N_FILT && g->fx) ((Filt *)g->fx)->late = 1; else if (g->type == N_GAIN || g->type == N_PAN || g->type == N_COMP) behind(at, depth + 1); } }

static double now_s(void) { struct timespec ts; clock_gettime(CLOCK_MONOTONIC, &ts); return ts.tv_sec + ts.tv_nsec * 1e-9; }
static void mix(void *ud, Uint8 *stream, int len) { (void)ud; double tm0 = now_s(); float *out = (float *)stream; int total = len / (int)(sizeof(float) * outCh); memset(stream, 0, len);
  if (lastMix > 0) { double gap = tm0 - lastMix; if (gap > worstGap) worstGap = gap; if (gap > .064) lateMix++; } lastMix = tm0;   /* (64 ms, three quarters of the queue. Until 24 Dec 2026 it was 32 ms, under the ordinary 43 of SDL's way, so every report read as late. Our own writer counts for itself: ultra_sound.h) */
  const double dcR = exp(-2 * M_PI * 10.0 / (SR > 0 ? SR : 24000)); const float rel = 1.0f - expf(-1.0f / (.07f * (SR > 0 ? SR : 24000)));   /* (worked out once a call, not once a sample) */
  for (int done = 0; done < total; done += BLK) { int n = total - done < BLK ? total - done : BLK; double t0 = frames / SR, t1 = (frames + n) / SR; blockNo++;
    memset(bus, 0, sizeof bus); wideOn = outCh == 2 && (wideWant || wide > 0); if (wideOn) { memset(exL, 0, sizeof exL); memset(exR, 0, sizeof exR); }
    if (graphNew) { graphNew = 0; for (int i = 1; i < top; i++) if (nodes[i].type == N_FILT && nodes[i].fx) ((Filt *)nodes[i].fx)->late = 0; for (int f = 0; f < nfx; f++) if (nodes[fxs[f]].type == N_CONV) { visits = 0; behind(fxs[f], 0); } } nfl = 0;
    for (int i = 1; i < top; i++) { Node *s = &nodes[i]; if (s->type == N_FILT) { fls[nfl++] = i; continue; } if (s->type != N_SRC || s->state == 0 || s->state == 3) continue;
      if (s->state == 1) { if (s->startAt >= t1) continue; s->state = 2; }
      Buf *b = bufOf(s->buf);
      if (!b || !b->n || b->frames < 2 || (s->stopAt >= 0 && s->stopAt <= t0)) { s->state = 3; continue; }
      block(&s->p, t0, t1);
      /* every way from this recording to the output or into an echo (0.3.7: a node may have several ways out), each with the gain
         of the stages along it. A single way works out exactly as the one-way mixer did before 0.3.7. */
      Route rt[MAXR]; const int heard = loud(rt, routes(s, rt, t0, t1));
      double step0 = s->p.v0 * b->sr / SR, step1 = s->p.v1 * b->sr / SR, pos = s->pos, end = s->endPos > 0 && s->endPos < b->frames ? s->endPos : b->frames;
      int silent = !heard, first = s->startAt > t0 ? (int)((s->startAt - t0) * SR) : 0, last = s->stopAt >= 0 && s->stopAt < t1 ? (int)((s->stopAt - t0) * SR) : n, upto = first;
      if (silent) { pos += (step0 + step1) * .5 * (last - first); if (s->loop) pos = fmod(pos, b->frames); else if (pos >= end) s->state = 3; }
      else { static float w[2][WIN]; int64_t w0 = 0; int wn = 0, two = b->ch > 1; const double far = step0 > step1 ? step0 : step1, per = n == BLK ? 1.0 / BLK : 0;   /* w: the samples from w0 on, as this block needs them */
        int from = first; const double span = far * (last - first);
        /* a block that comes near no end needs no looking for one at every sample; at its own speed and on a whole sample (every song) it is a copy */
        if (last > first && step0 >= 0 && step1 >= 0 && pos >= 0 && span + 4 < WIN && pos + span + 2 < end) { w0 = (int)pos; wn = (int)span + 3; for (int c = 0; c <= two; c++) expand(b, c, b->lev, w0, wn, s->loop, w[c]);
          const float *restrict d = w[0], *restrict e = w[1]; float *restrict o = tmp; const int base = (int)w0;
          if (step0 == 1 && step1 == 1 && pos == (double)w0) { if (two) { for (int k = first; k < last; k++) o[k] = (d[k - first] + e[k - first]) * .5f; if (wideOn) for (int k = first; k < last; k++) tmpS[k] = (d[k - first] - e[k - first]) * .5f; } else memcpy(o + first, d, (last - first) * sizeof(float)); pos += last - first; }
          else if (step0 == step1 && !two) for (int k = first; k < last; k++) { const int ip = (int)pos, i = ip - base; const float fr = (float)(pos - ip); o[k] = d[i] + (d[i + 1] - d[i]) * fr; pos += step0; }
          else for (int k = first; k < last; k++) { const double f = per ? k * per : (double)k / n; const int ip = (int)pos, i = ip - base; const float fr = (float)(pos - ip); float x = d[i] + (d[i + 1] - d[i]) * fr; if (two) { const float y = e[i] + (e[i + 1] - e[i]) * fr; if (wideOn) tmpS[k] = (x - y) * .5f; x = (x + y) * .5f; } o[k] = x; pos += step0 + (step1 - step0) * f; }
          from = upto = last; }
        for (int k = from; k < last; k++) { double f = per ? k * per : (double)k / n; int ip = (int)pos; if (s->loop) { if (pos >= end) { pos = fmod(pos, end); ip = (int)pos; } } else if (ip >= end - 1) { s->state = 3; break; }
          if (ip < w0 || ip + 1 >= w0 + wn) { double need = far * (last - k) + 3; w0 = ip; wn = need < WIN ? (int)need : WIN; for (int c = 0; c <= two; c++) expand(b, c, b->lev, w0, wn, s->loop, w[c]); }
          float fr = (float)(pos - ip); const float *d = w[0] + (ip - w0); float x = d[0] + (d[1] - d[0]) * fr;   /* (a loop runs from its last sample into its first) */
          if (two) { d = w[1] + (ip - w0); float y = d[0] + (d[1] - d[0]) * fr; if (wideOn) tmpS[k] = (x - y) * .5f; x = (x + y) * .5f; }
          tmp[k] = x; upto = k + 1; pos += step0 + (step1 - step0) * f; }
        for (int r = 0; r < heard; r++) send(&rt[r], tmp, wideOn && b->ch > 1 ? tmpS : NULL, NULL, NULL, first, upto, n); }
      s->pos = pos; if (last < n) s->state = 3; }
    /* (0.3.7) the echoes: delays give what was written before this block, convolvers what came into them; each passes its
       sound on along its own ways out, then the delays take in this block. All of it reaches the bus before the master guard. */
    double tf0 = nfx ? now_s() : 0; if (nfx) for (int f = 0; f < nfx; f++) { Node *e = &nodes[fxs[f]]; if (e->type != N_DELAY || !e->fx) continue; FxDelay *d = e->fx; block(&e->p, t0, t1);
        fx_delay_read(d, e->p.v0 * SR, e->p.v1 * SR, n); if (d->hot > 0) fxsend(e, d->out, n, t0, t1); }
    for (int i = 0; i < nfl; i++) if (nodes[fls[i]].fx && !((Filt *)nodes[fls[i]].fx)->late) filter(&nodes[fls[i]], n, t0, t1);
    if (nfx) { for (int f = 0; f < nfx; f++) { Node *e = &nodes[fxs[f]]; if (e->type != N_CONV || !e->fx) continue; FxConv *c = e->fx; fx_conv_run(c, n); if (c->hot > 0) fxsend(e, c->out, n, t0, t1); }
      for (int i = 0; i < nfl; i++) if (nodes[fls[i]].fx && ((Filt *)nodes[fls[i]].fx)->late) filter(&nodes[fls[i]], n, t0, t1);
      for (int f = 0; f < nfx; f++) { Node *e = &nodes[fxs[f]]; if (e->type == N_DELAY && e->fx) fx_delay_write(e->fx, n); } fxSec += now_s() - tf0; }
    /* gain stages with nothing playing still follow their bookings, so a later sound starts from the right level */
    static double dx[2], dy[2]; static float lg = 1;
    if (wideOn) { const float C = .891f; double w = wide, to = wideWant ? 1 : 0, step = 1 / (.03 * SR);   /* two sides: the same master, one gain for both (the louder one asks), so a bang on one side does not pull the middle over */
      for (int k = 0; k < n; k++) { if (w < to) { w += step; if (w > to) w = to; } else if (w > to) { w -= step; if (w < to) w = to; }
        float s[2] = {bus[k] + (float)w * exL[k], bus[k] + (float)w * exR[k]};
        if (hasComp) { float l = fabsf(s[0]), q = fabsf(s[1]), a = l > q ? l : q; env = a > env ? env + (a - env) * .9f : env + (a - env) * (float)(1.0 / (.05 * SR)); float gr = 1; if (env > thr) gr = thr * powf(env / thr, 1 / ratio) / env; s[0] *= gr * makeup; s[1] *= gr * makeup; }
        for (int c = 0; c < 2; c++) { double x = s[c], y = x - dx[c] + dcR * dy[c]; dx[c] = x; dy[c] = y; s[c] = (float)y; }
        float m = fabsf(s[0]) > fabsf(s[1]) ? fabsf(s[0]) : fabsf(s[1]), want = m * lg > C ? C / m : 1; if (want < lg) lg = want; else lg += (1 - lg) * rel;
        for (int c = 0; c < 2; c++) { float x = s[c] * lg; m = fabsf(x); if (m > .85f) { float y = .85f + .04f * tanhf((m - .85f) / .04f); x = x < 0 ? -y : y; } out[(size_t)(done + k) * outCh + c] = x; } }
      wide = w; }
    else { for (int k = 0; k < n; k++) { float x = bus[k];
      if (hasComp) { float a = fabsf(x); env = a > env ? env + (a - env) * .9f : env + (a - env) * (float)(1.0 / (.05 * SR)); float gr = 1; if (env > thr) gr = thr * powf(env / thr, 1 / ratio) / env; x *= gr * makeup; }
      /* (0.3.5, 16 Dec 2026) THE DC BLOCK: a one-pole 10 Hz high-pass on the master for every game, y = x - x1 + R*y1, R = exp(-2*pi*10/SR).
         Some engine recordings sit far off zero (BLACKLINE pop_5.wav: a 0.37 full-scale mean); that DC shifted the amp and made a USB
         ground buzz easier to hear. 10 Hz is below hearing, so the bangs keep their low end. */
      { double y = x - dx[0] + dcR * dy[0]; dx[0] = x; dy[0] = y; x = (float)y; }
      /* a soft knee over 0.9 that never reaches full scale: the limiter's first sample of a sudden bang got past it and was cut flat at 1.0
         (one clipped sample a drive, BLACKLINE 16 Dec 2026). Under 0.9 nothing changes. */
      /* (0.3.5, 16 Dec 2026) SPEAKER SAFETY: a peak limiter on the master, ceiling -1 dBFS (0.891), instant attack, 70 ms release, so a
         limiter bang never drives the small speakers into clipping; then the old soft knee, rescaled under the ceiling, as a last guard. */
      { const float C = .891f; float m = fabsf(x);
        float want = m * lg > C ? C / m : 1; if (want < lg) lg = want; else lg += (1 - lg) * rel; x *= lg;
        m = fabsf(x); if (m > .85f) { float y = .85f + .04f * tanhf((m - .85f) / .04f); x = x < 0 ? -y : y; } } for (int c = 0; c < outCh; c++) out[(size_t)(done + k) * outCh + c] = x; }
      dx[1] = dx[0]; dy[1] = dy[0]; }
    frames += n; }
  if (dump) fwrite(out, sizeof(float) * outCh, total, dump); { double took = now_s() - tm0; mixSec += took; if (took > worstMix) worstMix = took; } }

#include "ultra_sound.h"

#define FN(n) static napi_value n(napi_env env, napi_callback_info info)
#define ARGS(N) napi_value a[N]; size_t argc = N; napi_get_cb_info(env, info, &argc, a, NULL, NULL)
static double D(napi_env e, napi_value v) { double x = 0; napi_get_value_double(e, v, &x); return x; }
static int I(napi_env e, napi_value v) { int32_t x = 0; napi_get_value_int32(e, v, &x); return x; }
static napi_value num(napi_env env, double v) { napi_value r; napi_create_double(env, v, &r); return r; }
static double lockAt;
#define LOCK do { if (dev) { SDL_LockAudioDevice(dev); lockAt = now_s(); } else if (snd.on) { SDL_LockMutex(snd.lock); lockAt = now_s(); } } while (0)
#define UNLOCK do { if (dev || snd.on) { double held = now_s() - lockAt; if (held > worstLock) worstLock = held; if (dev) SDL_UnlockAudioDevice(dev); else SDL_UnlockMutex(snd.lock); } } while (0)

FN(aOpen) { ARGS(1); if (!nodes) { nodes = calloc(MAXN, sizeof(Node)); nodes[0].type = N_DEST; }
  if (dev || offline || snd.on) return num(env, SR);
  /* ULTRA_AUDIO_OFFLINE=1: no sound card; aRender(frames) mixes on the calling thread (native/audio-replay.mjs renders a recorded
     game's sound through two builds of this mixer, frame for frame, to prove a change leaves it byte for byte the same) */
  { const char *o = getenv("ULTRA_AUDIO_OFFLINE"); if (o && o[0] == '1') { offline = 1; SR = I(env, a[0]) > 0 ? I(env, a[0]) : 24000; outCh = 2; return num(env, SR); } }
  { const char *f = getenv("ULTRA_AUDIO_DUMP"); if (f && f[0] && !dump) dump = fopen(f, "wb"); }
  if (SDL_InitSubSystem(SDL_INIT_AUDIO) != 0) return num(env, 0);
  /* (24 Dec 2026) where SDL would play through ALSA, our own writer keeps the queue (ultra_sound.h); anywhere else, or when that cannot be had, SDL does */
  { const char *by = SDL_GetCurrentAudioDriver(), *lib = getenv("ULTRA_SOUND_LIB"); if ((by && !strcmp(by, "alsa")) || (lib && lib[0])) { lastMix = 0; double r = sound_open(I(env, a[0]) > 0 ? I(env, a[0]) : 24000); if (r > 0) return num(env, r); } }
  SDL_AudioSpec want, have; SDL_zero(want); want.freq = I(env, a[0]) > 0 ? I(env, a[0]) : 24000; want.format = AUDIO_F32SYS; want.channels = 2; want.samples = 1024; want.callback = mix;
  dev = SDL_OpenAudioDevice(NULL, 0, &want, &have, 0); if (!dev) return num(env, 0);
  SR = have.freq; outCh = have.channels; SDL_PauseAudioDevice(dev, 0); return num(env, SR); }
FN(aTime) { return num(env, frames / SR); }
FN(aPause) { ARGS(1); if (dev || snd.on) { LOCK; lastMix = 0; UNLOCK; if (dev) SDL_PauseAudioDevice(dev, I(env, a[0])); else { atomic_store(&snd.paused, I(env, a[0]) != 0); LOCK; SDL_CondSignal(snd.wake); UNLOCK; } } return NULL; }   /* (a pause is not a late call) */
/* ---- recordings: made, handed over, given back. All on the game's thread but pack(), which the helper thread runs too. ---- */
static SDL_mutex *jLock; static SDL_cond *jWake, *jDone; static int jq[MAXB], jHead, jTail; static atomic_int jQuit; static int packing;
static int newBuf(void) { for (int i = 0; i < places; i++) if (!bufs[i].used) { Buf *b = &bufs[i]; int turn = (b->turn + 1) & 0xFFFFF; memset(b, 0, sizeof *b); b->turn = turn; b->used = 1; b->stride = 1; held++; return i | turn << BUFBITS; } return -1; }
static void count(napi_env env, Buf *b, int64_t bytes) { int64_t x; heldBytes += bytes - b->bytes; if (env) napi_adjust_external_memory(env, bytes - b->bytes, &x); b->bytes = bytes; }   /* (so that V8 knows what its small objects hold on to) */
static void setRate(Buf *b, double sr, double out) { b->sr = sr; while (b->n && out > 0 && b->sr * 2 <= out * 1.05 && b->lev < 6) { b->sr *= 2; b->lev++; } b->frames = b->n << b->lev; }
/* the recording's own copy: 16 bits where that loses nothing */
static void pack(Buf *b) { const size_t n = b->n; int16_t *s = malloc(n * b->ch * 2 + 2); int ok = s != NULL;
  if (!b->real) { b->madeReal = 0; if (ok) for (int c = 0; c < b->ch; c++) { const int16_t *d = b->c[c]; int16_t *o = s + n * c; const size_t st = b->stride; for (size_t i = 0; i < n; i++) o[i] = d[i * st]; } b->made = s; return; }   /* (a WAV: whole numbers already) */
  for (int c = 0; ok && c < b->ch; c++) { const float *d = b->c[c]; int16_t *o = s + n * c; for (size_t i = 0; ok && i < n; i += 1024) { size_t m = n - i < 1024 ? n - i : 1024; int bad = 0;
      for (size_t k = i; k < i + m; k++) { float v = d[k] * 32768.0f; v = v >= -32768.0f && v <= 32767.0f ? v : 0.5f; int q = (int)v; bad |= (float)q != v; o[k] = (int16_t)q; } ok = !bad; } }
  if (ok) { b->made = s; b->madeReal = 0; return; }
  free(s); float *f = malloc(n * b->ch * 4 + 4); b->madeReal = 1; if (f) for (int c = 0; c < b->ch; c++) memcpy(f + n * c, b->c[c], n * 4); b->made = f; }
static int helper(void *ud) { (void)ud; setpriority(PRIO_PROCESS, (id_t)syscall(SYS_gettid), 10);
  for (;;) { SDL_LockMutex(jLock); while (jHead == jTail && !atomic_load(&jQuit)) SDL_CondWait(jWake, jLock); if (atomic_load(&jQuit)) { SDL_CondBroadcast(jDone); SDL_UnlockMutex(jLock); return 0; } Buf *b = &bufs[jq[jHead]]; jHead = (jHead + 1) % MAXB; packing = 1; SDL_UnlockMutex(jLock);
    pack(b); SDL_LockMutex(jLock); packing = 0; atomic_store(&b->job, 2); SDL_CondBroadcast(jDone); SDL_UnlockMutex(jLock); } }
static void waitJob(Buf *b) { SDL_LockMutex(jLock); while (atomic_load(&b->job) == 1) SDL_CondWait(jDone, jLock); SDL_UnlockMutex(jLock); }
static void changeOver(napi_env env, Buf *b) { if (atomic_load(&b->job) != 2 && !b->made) return; if (atomic_load(&b->job) == 2) jobs--;
  if (b->made) { LOCK; b->real = b->madeReal; b->stride = 1; b->own = b->made; for (int c = 0; c < b->ch; c++) b->c[c] = (char *)b->own + (size_t)b->n * c * (b->real ? 4 : 2); UNLOCK; count(env, b, (int64_t)b->n * b->ch * (b->real ? 4 : 2)); b->made = NULL;
    for (int i = 0; i < b->nref; i++) napi_delete_reference(env, b->ref[i]); b->nref = 0; }   /* (no memory for a copy: it goes on out of the game's arrays) */
  atomic_store(&b->job, 0); }
static void letGo(napi_env env, Buf *b) { if (atomic_load(&b->job)) { waitJob(b); changeOver(env, b); } LOCK; b->used = 0; b->n = b->frames = 0; UNLOCK; if (b->gone) goneN--; held--; count(env, b, 0); free(b->own); b->own = NULL; for (int i = 0; i < b->nref; i++) napi_delete_reference(env, b->ref[i]); b->nref = 0; }
/* a recording still sounding keeps its place till it is done (looked at once a frame, in aEnded) */
static void sweep(napi_env env) { if (jobs) for (int i = 0; i < places && jobs; i++) if (bufs[i].used && atomic_load(&bufs[i].job) == 2) changeOver(env, &bufs[i]);
  if (!goneN) return; static unsigned char on[MAXB]; memset(on, 0, sizeof on); LOCK; if (nodes) for (int i = 1; i < top; i++) if (nodes[i].type == N_SRC && (nodes[i].state == 1 || nodes[i].state == 2) && bufOf(nodes[i].buf)) on[nodes[i].buf & (MAXB - 1)] = 1; UNLOCK;
  for (int i = 0; i < places && goneN; i++) if (bufs[i].used && bufs[i].gone && !on[i]) letGo(env, &bufs[i]); }
/* the script ends: its arrays go, and the sound thread may still be mixing out of them */
static void atEnd(void *ud) { (void)ud; if (jLock) { SDL_LockMutex(jLock); atomic_store(&jQuit, 1); jHead = jTail; SDL_CondSignal(jWake); while (packing) SDL_CondWait(jDone, jLock); SDL_UnlockMutex(jLock); } LOCK; for (int i = 0; i < MAXB; i++) bufs[i].used = 0; UNLOCK; }
static int toHelper(napi_env env, int i) { static int tried; if (!tried) { tried = 1; jLock = SDL_CreateMutex(); jWake = SDL_CreateCond(); jDone = SDL_CreateCond(); SDL_Thread *t = SDL_CreateThread(helper, "UltraPack", NULL); if (t) SDL_DetachThread(t); else jLock = NULL; }
  if (!jLock) return 0; jobs++; atomic_store(&bufs[i].job, 1); SDL_LockMutex(jLock); jq[jTail] = i; jTail = (jTail + 1) % MAXB; SDL_CondSignal(jWake); SDL_UnlockMutex(jLock); return 1; }
FN(aHalf) { ARGS(1); static int once; if (!once++) napi_add_env_cleanup_hook(env, atEnd, NULL); napi_typedarray_type t; size_t n; void *d; if (napi_get_typedarray_info(env, a[0], &t, &n, &d, NULL, NULL) == napi_ok && t == napi_float32_array && n == 8) { memcpy(half, d, sizeof half); halfWhole(); } { const char *p = getenv("ULTRA_SOUND_PLACES"); if (p && atoi(p) > 0 && atoi(p) < MAXB) places = atoi(p); } return NULL; }
/* aStore([one Float32Array a channel], frames, rate, the mixer's rate): its number, or -1 when every place is taken */
FN(aStore) { ARGS(4); uint32_t ch = 0; if (napi_get_array_length(env, a[0], &ch) != napi_ok || !ch) return num(env, -1); if (ch > MAXC) ch = MAXC; int id = newBuf(); if (id < 0) return num(env, -1); Buf *b = bufOf(id); int frames_ = I(env, a[1]); napi_value v[MAXC];
  for (uint32_t c = 0; c < ch; c++) { napi_typedarray_type t; size_t n = 0; void *d = NULL; if (napi_get_element(env, a[0], c, &v[c]) != napi_ok || napi_get_typedarray_info(env, v[c], &t, &n, &d, NULL, NULL) != napi_ok || t != napi_float32_array || (int64_t)n < frames_) frames_ = 0; b->c[c] = d; }
  b->ch = (int)ch; b->n = frames_ > 0 ? frames_ : 0; b->real = 1; setRate(b, D(env, a[2]), D(env, a[3])); if (!b->n) return num(env, id);
  int big = (int64_t)b->n * b->ch > 32768; if (big) { for (uint32_t c = 0; c < ch; c++) if (napi_create_reference(env, v[c], 1, &b->ref[b->nref]) == napi_ok) b->nref++; if (b->nref < b->ch) big = 0; }
  if (!big || !toHelper(env, id & (MAXB - 1))) { pack(b); if (!b->made) b->n = b->frames = 0; changeOver(env, b); } return num(env, id); }
/* aStore16(ArrayBuffer, byte offset, channels, frames, rate, the mixer's rate): 16-bit sound as it lies in a WAV file; a long one is played from there for the few ms till the helper has its copy (the game may give the file away) */
FN(aStore16) { ARGS(6); void *d; size_t len; if (napi_get_arraybuffer_info(env, a[0], &d, &len) != napi_ok) return num(env, -1); size_t at = (size_t)D(env, a[1]); int ch = I(env, a[2]), n = I(env, a[3]); if (ch < 1 || n < 0 || at + (size_t)n * ch * 2 > len) return num(env, -1);
  int id = newBuf(); if (id < 0) return num(env, -1); Buf *b = bufOf(id); b->stride = ch; b->ch = ch > MAXC ? MAXC : ch; b->n = n; for (int c = 0; c < b->ch; c++) b->c[c] = (char *)d + at + 2 * c;
  setRate(b, D(env, a[4]), D(env, a[5])); if (!n) return num(env, id); int big = !(at & 1) && (int64_t)n * b->ch > 32768; if (big && napi_create_reference(env, a[0], 1, &b->ref[0]) == napi_ok) b->nref = 1; else big = 0;
  if (at & 1) { int16_t *even = malloc((size_t)n * ch * 2); if (!even) { b->n = b->frames = 0; return num(env, id); } memcpy(even, (char *)d + at, (size_t)n * ch * 2); for (int c = 0; c < b->ch; c++) b->c[c] = even + c; pack(b); free(even); }
  else if (!big || !toHelper(env, id & (MAXB - 1))) pack(b); else return num(env, id);
  if (!b->made) b->n = b->frames = 0; changeOver(env, b); return num(env, id); }
/* aRead(id, channel, Float32Array): the recording as it came */
FN(aRead) { ARGS(3); Buf *b = bufOf(I(env, a[0])); int c = I(env, a[1]); napi_typedarray_type t; size_t n; void *d; if (!b || !b->n || c < 0 || c >= b->ch || napi_get_typedarray_info(env, a[2], &t, &n, &d, NULL, NULL) != napi_ok || t != napi_float32_array) return NULL;
  size_t m = n < (size_t)b->n ? n : (size_t)b->n; if (b->real) for (size_t i = 0; i < m; i++) ((float *)d)[i] = ((const float *)b->c[c])[i * b->stride]; else for (size_t i = 0; i < m; i++) ((float *)d)[i] = ((const int16_t *)b->c[c])[i * b->stride] * (1.0f / 32768); return NULL; }
/* aDrop(id): the game has let go of it (or will write into it again). It goes now, or when the last sound out of it is over */
FN(aDrop) { ARGS(1); Buf *b = bufOf(I(env, a[0])); if (!b || b->gone) return NULL; if (atomic_load(&b->job)) { waitJob(b); changeOver(env, b); } b->gone = 1; goneN++; sweep(env); return NULL; }
FN(aHeld) { napi_value r; napi_create_array(env, &r); double v[4] = {held, (double)heldBytes, places, jobs}; for (uint32_t i = 0; i < 4; i++) napi_set_element(env, r, i, num(env, v[i])); return r; }
/* aBuffer(Float32Array, channels, rate): a recording ready made at the mixer's rate (the tools and the replay use it). It stays for good */
FN(aBuffer) { ARGS(3); napi_typedarray_type t; size_t n; void *d; if (napi_get_typedarray_info(env, a[0], &t, &n, &d, NULL, NULL) != napi_ok || t != napi_float32_array) return num(env, -1); int id = newBuf(); if (id < 0) return num(env, -1);
  Buf *b = bufOf(id); int ch = I(env, a[1]); if (ch < 1) ch = 1; b->own = malloc(n * 4 + 4); memcpy(b->own, d, n * 4); b->real = 1; b->stride = ch; b->ch = ch > MAXC ? MAXC : ch; b->n = (int)(n / ch); for (int c = 0; c < b->ch; c++) b->c[c] = (float *)b->own + c; setRate(b, D(env, a[2]), 0); count(env, b, (int64_t)n * 4); return num(env, id); }
FN(aNode) { ARGS(1); int id = -1; Filt *ff = I(env, a[0]) == N_FILT ? calloc(1, sizeof *ff) : NULL; LOCK; graphNew = 1; for (int i = 1; i < MAXN; i++) if (nodes[i].type == N_FREE) { id = i; if (i >= top) top = i + 1; break; }
  if (id > 0) { Node *n = &nodes[id]; memset(n, 0, sizeof *n); n->type = I(env, a[0]); n->buf = -1; n->stopAt = -1; n->p.cur = n->p.baseV = n->type == N_PAN ? 0 : 1; if (n->type == N_FILT) { n->fx = ff; ff = NULL; } if (n->type == N_COMP) hasComp = 1; if ((n->type == N_DELAY || n->type == N_CONV) && nfx < MAXFX) fxs[nfx++] = id; else if (n->type == N_DELAY || n->type == N_CONV) n->type = N_FREE, id = -1; } UNLOCK; free(ff); return num(env, id); }
FN(aFree) { ARGS(1); int id = I(env, a[0]); if (id > 0 && id < MAXN) { void *fx; int type; LOCK; graphNew = 1; type = nodes[id].type; fx = nodes[id].fx; nodes[id].fx = NULL; nodes[id].type = N_FREE; while (top > 1 && nodes[top - 1].type == N_FREE) top--; nodes[id].nout = 0;
    if (type == N_DELAY || type == N_CONV) { int k = 0; for (int f = 0; f < nfx; f++) if (fxs[f] != id) fxs[k++] = fxs[f]; nfx = k; } UNLOCK;
    if (type == N_DELAY) fx_delay_free(fx); else if (type == N_CONV) fx_conv_free(fx); else free(fx); } return NULL; }
/* aConnect(id, to): one more way out (0.3.7; before, a second connect replaced the first). aDisconnect(id[, to]): every way, or the one to `to` */
FN(aConnect) { ARGS(2); int id = I(env, a[0]), to = I(env, a[1]); if (id > 0 && id < MAXN && to >= 0 && to < MAXN && to != id) { LOCK; graphNew = 1; Node *n = &nodes[id]; int have = 0;
    for (int j = 0; j < n->nout; j++) if (n->outs[j] == to) have = 1;
    if (!have && n->nout < MAXO) n->outs[n->nout++] = to; UNLOCK; } return NULL; }
FN(aDisconnect) { ARGS(2); int id = I(env, a[0]), to = argc > 1 ? I(env, a[1]) : -1; if (id > 0 && id < MAXN) { LOCK; graphNew = 1; Node *n = &nodes[id];
    if (to < 0) n->nout = 0; else { int k = 0; for (int j = 0; j < n->nout; j++) if (n->outs[j] != to) n->outs[k++] = n->outs[j]; n->nout = k; } UNLOCK; } return NULL; }
/* aDelay(id, maxDelayTime s): the delay's ring (a delay node before this call passes nothing) */
FN(aDelay) { ARGS(2); int id = I(env, a[0]); if (id <= 0 || id >= MAXN) return NULL; FxDelay *d = fx_delay_new(D(env, a[1]), SR), *old = NULL;
  LOCK; if (nodes[id].type == N_DELAY) { old = nodes[id].fx; nodes[id].fx = d; d = NULL; } UNLOCK; fx_delay_free(old); fx_delay_free(d); return NULL; }
/* aConv(id, head Float32Array or null, [tailFrames, tailEnergy, rt60 s, rt60 top band s]): the convolver's response, ready made by
 * ultra_audio.mjs (mono, at the mixer rate, normalized as Web Audio does); null takes it away (the convolver is then silent) */
FN(aConv) { ARGS(3); int id = I(env, a[0]); if (id <= 0 || id >= MAXN) return NULL; FxConv *c = NULL, *old = NULL; napi_typedarray_type t; size_t n = 0; void *h = NULL;
  if (napi_get_typedarray_info(env, a[1], &t, &n, &h, NULL, NULL) == napi_ok && t == napi_float32_array && n > 0) {
    double q[4] = {0, 0, 0, 0}; for (uint32_t i = 0; i < 4; i++) { napi_value v; if (napi_get_element(env, a[2], i, &v) == napi_ok) q[i] = D(env, v); }
    c = fx_conv_new((const float *)h, (int)n, (int)q[0], q[1], q[2], q[3], SR); }
  LOCK; if (nodes[id].type == N_CONV) { old = nodes[id].fx; nodes[id].fx = c; c = NULL; } UNLOCK; fx_conv_free(old); fx_conv_free(c); return NULL; }
FN(aRender) { ARGS(1); int n = I(env, a[0]); napi_value r = NULL; napi_get_null(env, &r); if (!offline || n <= 0 || !nodes) return r; void *out; napi_value ab;
  if (napi_create_arraybuffer(env, (size_t)n * outCh * sizeof(float), &out, &ab) != napi_ok) return r; mix(NULL, out, n * outCh * (int)sizeof(float)); napi_create_typedarray(env, napi_float32_array, (size_t)n * outCh, ab, 0, &r); return r; }
/* aStats(): [seconds of sound mixed, seconds spent mixing, seconds of that in the echoes, mixer blocks, then since the last call: longest wait between calls, longest mix, longest hold of the lock, late calls,
 * then (24 Dec 2026) whether our own writer plays (1) or SDL (0), and for ours: breaks heard, breaks while paused, near misses, the cause of the worst (WHY_ in ultra_sound.h), the least left in the queue in s (-1 none seen), the latest wake-up in s, the queue in s, times the card was let go in silence, the longest opening after that in s, then recordings held and the bytes of the mixer's own copies, then how far left and right are apart (0 one channel, 1 two sides)] */
FN(aStats) { napi_value r; napi_create_array(env, &r); double v[21] = {frames / SR, mixSec, fxSec, (double)blockNo, worstGap, worstMix, worstLock, (double)lateMix}; worstGap = worstMix = worstLock = 0; lateMix = 0;
  if (snd.on) { SDL_LockMutex(snd.lock); v[7] = snd.breaks + snd.near; v[8] = 1; v[9] = snd.breaks; v[10] = snd.quiet; v[11] = snd.near; v[12] = snd.why; v[13] = snd.low; v[14] = snd.lateMost; v[15] = snd.queue / snd.rate; v[16] = snd.rests; v[17] = snd.opening;
    snd.breaks = snd.quiet = snd.near = snd.why = snd.rests = 0; snd.low = -1; snd.lateMost = snd.whyMost = snd.opening = 0; SDL_UnlockMutex(snd.lock); }
  v[18] = held; v[19] = heldBytes; v[20] = wide; for (uint32_t i = 0; i < 21; i++) napi_set_element(env, r, i, num(env, v[i])); return r; }
/* aWide(on): left and right for headphones (1), or the one channel the speaker needs (0, as it starts). Glides over in 30 ms, and starts there when nothing was mixed yet */
FN(aWide) { ARGS(1); LOCK; wideWant = I(env, a[0]) != 0; if (!frames) wide = wideWant; UNLOCK; return NULL; }
FN(aSrc) { ARGS(3); int id = I(env, a[0]); if (id > 0 && id < MAXN) { LOCK; nodes[id].buf = I(env, a[1]); nodes[id].loop = I(env, a[2]); UNLOCK; } return NULL; }
/* aStart(id, when, offset seconds, duration seconds or 0) */
FN(aStart) { ARGS(4); int id = I(env, a[0]); if (id <= 0 || id >= MAXN) return NULL; LOCK; Node *n = &nodes[id]; Buf *b = bufOf(n->buf);
  n->startAt = D(env, a[1]); n->pos = b ? D(env, a[2]) * b->sr : 0; double dur = D(env, a[3]); n->endPos = b && dur > 0 && !n->loop ? n->pos + dur * b->sr : 0; n->state = 1; UNLOCK; return NULL; }
FN(aStop) { ARGS(2); int id = I(env, a[0]); if (id > 0 && id < MAXN) { LOCK; nodes[id].stopAt = D(env, a[1]); if (nodes[id].state == 0) nodes[id].state = 3; UNLOCK; } return NULL; }
/* aParam(id, op, value, time, tc): op 0 set now, 1 set at, 2 linear ramp to, 3 exponential ramp to, 4 aim at (time constant), 5 cancel from time */
FN(aParam) { ARGS(5); int id = I(env, a[0]), op = I(env, a[1]); if (id <= 0 || id >= MAXN) return NULL; double v = D(env, a[2]), t = D(env, a[3]), tc = D(env, a[4]);
  LOCK; Param *p = &nodes[id].p;
  if (op == 0) { p->cur = p->baseV = v; p->baseT = frames / SR; p->mode = 0; }
  else if (op == 5) { int k = 0; for (int i = 0; i < p->n; i++) if (p->ev[i].time < t) p->ev[k++] = p->ev[i]; p->n = k; }
  else if (p->n < MAXE) { int i = p->n; while (i > 0 && p->ev[i - 1].time > t) { p->ev[i] = p->ev[i - 1]; i--; } p->ev[i].type = op == 1 ? E_SET : op == 2 ? E_LIN : op == 3 ? E_EXP : E_TARGET; p->ev[i].time = t; p->ev[i].v = v; p->ev[i].tc = tc; p->n++; }
  UNLOCK; return NULL; }
/* aEnded(): recordings that have finished since the last ask */
FN(aEnded) { sweep(env); napi_value r; napi_create_array(env, &r); uint32_t k = 0; if (!nodes) return r; LOCK; for (int i = 1; i < top; i++) if (nodes[i].type == N_SRC && nodes[i].state == 3 && !nodes[i].reported) { nodes[i].reported = 1; napi_set_element(env, r, k++, num(env, i)); } UNLOCK; return r; }
FN(aClose) { if (dev) { SDL_CloseAudioDevice(dev); dev = 0; lastMix = 0; } if (snd.on) { sound_close(); lastMix = 0; } offline = 0; return NULL; }
/* aMp3Go(bytes, the mixer's rate): the same off the game's thread: a promise of [channels, rate, frames, its number], or null where aMp3 gives null. -1 when every place is taken */
typedef struct { napi_async_work work; napi_deferred d; uint8_t *in; size_t n; int id; double out; mp3dec_file_info_t fi; } Mp3;
static void mp3Work(napi_env env, void *ud) { (void)env; Mp3 *m = ud; mp3dec_t dec; if (mp3dec_load_buf(&dec, m->in, m->n, &m->fi, NULL, NULL) != 0 || !m->fi.buffer || m->fi.samples == 0 || m->fi.channels < 1) { free(m->fi.buffer); m->fi.buffer = NULL; } }
static void mp3Done(napi_env env, napi_status st, void *ud) { Mp3 *m = ud; napi_handle_scope hs; napi_open_handle_scope(env, &hs); napi_value r; napi_get_null(env, &r); Buf *b = bufOf(m->id);
  if (st == napi_ok && m->fi.buffer && b) { b->own = m->fi.buffer; b->real = 1; b->ch = b->stride = m->fi.channels; b->n = (int)(m->fi.samples / m->fi.channels); for (int c = 0; c < b->ch; c++) b->c[c] = (float *)b->own + c; setRate(b, m->fi.hz, m->out); count(env, b, (int64_t)m->fi.samples * 4);
    napi_create_array(env, &r); napi_set_element(env, r, 0, num(env, b->ch)); napi_set_element(env, r, 1, num(env, m->fi.hz)); napi_set_element(env, r, 2, num(env, b->n)); napi_set_element(env, r, 3, num(env, m->id)); } else { free(m->fi.buffer); if (b) letGo(env, b); }
  napi_resolve_deferred(env, m->d, r); free(m->in); napi_delete_async_work(env, m->work); free(m); napi_close_handle_scope(env, hs); }
FN(aMp3Go) { ARGS(2); napi_typedarray_type t; size_t n; void *d; if (napi_get_typedarray_info(env, a[0], &t, &n, &d, NULL, NULL) != napi_ok || t != napi_uint8_array || !n) return num(env, -1); int id = newBuf(); if (id < 0) return num(env, -1);
  Mp3 *m = calloc(1, sizeof *m); napi_value p, name; m->in = malloc(n); memcpy(m->in, d, n); m->n = n;   /* (the packed bytes are few, and the game may give them away meanwhile) */
  m->id = id; m->out = D(env, a[1]); napi_create_promise(env, &m->d, &p); napi_create_string_utf8(env, "ultra-mp3", NAPI_AUTO_LENGTH, &name); napi_create_async_work(env, NULL, name, mp3Work, mp3Done, m, &m->work); napi_queue_async_work(env, m->work); return p; }
/* aMp3(bytes): an MP3 recording as [channels, rate, Float32Array of interleaved samples], or null. Decoded by minimp3
 * (lieff/minimp3, CC0 1.0, native/minimp3.h + minimp3_ex.h, licence in native/minimp3-LICENSE.txt), on the calling thread. */
FN(aMp3) { ARGS(1); napi_typedarray_type t; size_t n; void *d; napi_value r = NULL; napi_get_null(env, &r);
  if (napi_get_typedarray_info(env, a[0], &t, &n, &d, NULL, NULL) != napi_ok || t != napi_uint8_array || n == 0) return r;
  mp3dec_t dec; mp3dec_file_info_t fi; memset(&fi, 0, sizeof fi);
  if (mp3dec_load_buf(&dec, (const uint8_t *)d, n, &fi, NULL, NULL) != 0 || !fi.buffer || fi.samples == 0 || fi.channels < 1) { free(fi.buffer); return r; }
  napi_value ab, fa; void *out; if (napi_create_arraybuffer(env, fi.samples * sizeof(float), &out, &ab) != napi_ok) { free(fi.buffer); return r; }
  memcpy(out, fi.buffer, fi.samples * sizeof(float)); free(fi.buffer); napi_create_typedarray(env, napi_float32_array, fi.samples, ab, 0, &fa);
  napi_create_array(env, &r); napi_set_element(env, r, 0, num(env, fi.channels)); napi_set_element(env, r, 1, num(env, fi.hz)); napi_set_element(env, r, 2, fa); return r; }

napi_value ultra_audio_init(napi_env env, napi_value exports) {
  static const struct { const char *name; napi_callback fn; } F[] = { {"aOpen", aOpen}, {"aTime", aTime}, {"aPause", aPause}, {"aBuffer", aBuffer}, {"aHalf", aHalf}, {"aStore", aStore}, {"aStore16", aStore16}, {"aRead", aRead}, {"aDrop", aDrop}, {"aHeld", aHeld}, {"aMp3Go", aMp3Go}, {"aNode", aNode}, {"aFree", aFree}, {"aConnect", aConnect},
    {"aDisconnect", aDisconnect}, {"aSrc", aSrc}, {"aStart", aStart}, {"aStop", aStop}, {"aParam", aParam}, {"aEnded", aEnded}, {"aClose", aClose}, {"aMp3", aMp3}, {"aDelay", aDelay}, {"aConv", aConv}, {"aStats", aStats}, {"aWide", aWide}, {"aRender", aRender} };
  for (size_t i = 0; i < sizeof F / sizeof F[0]; i++) { napi_value f; napi_create_function(env, F[i].name, NAPI_AUTO_LENGTH, F[i].fn, NULL, &f); napi_set_named_property(env, exports, F[i].name, f); }
  return exports; }
