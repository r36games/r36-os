/* Checked-against: SDL 2.32.4 src/audio/alsa/SDL_alsa_audio.c and SDL_audio.c (the console's own version, read 24 Dec 2026), alsa-lib 1.2.14's PCM interface documentation (Linux 6.12.79 sound/soc: codecs/rk817_codec.c, codecs/simple-amplifier.c, rockchip/rockchip_i2s.c, soc-dapm.c, soc-pcm.c; pcm.h, "PCM Interface", "PCM (digital audio)
 * plugins": dmix), clock_nanosleep(2), overlay/etc/asound.conf (r36mix: 48 kHz, 4096 frames), dev/sound-queue/breaks.py on the second Ultra's logs. 24 Dec 2026.
 * THE SOUND QUEUE'S OWN WRITER, one thread that wakes by the CLOCK and tops the queue up 512 frames (11 ms) at a time.
 * What SDL's way does on our mixer (alsa-lib's dmix, 4096 frames in two periods of 2048), read from both sources and heard from outside with dev/sound-queue/ear.c:
 *   dmix never fills its ring past "the start of the chip's current period + 4096", and moves what is over into the ring only at the program's next write. SDL writes only when the chip's tick wakes it. When a write comes just
 *   before SDL is ready for the next, the next is accepted early, most of it stays outside the ring, and SDL sleeps two ticks: the ring runs dry for the few ms it takes to wake. That is a click, and NO break is printed.
 *   dmix also starts a program at its next whole period, so a printed "underrun" may be a restart that nobody hears. The printed line is no measure of what is heard.
 * Topping up by the clock, in step with the chip (in_step), leaves nothing outside the ring for long. How late a wake-up may be is then the queue less one period of the mixer, less up to 2 ms: 62 ms with periods of 1024, 40 with
 * 2048. SDL's way hangs on the luck of each start: 43 to 64 ms with 1024, and with 2048 nothing that can be counted on.
 *   sound comes no later: a piece is mixed when there is room for it and never held back (SDL mixes half a queue ahead and holds it until there is room).
 *   start, and start again after a break: only when the whole queue is filled, so a break does not run into the next one; the sound then comes up from silence over 5 ms.
 *   breaks and near misses are counted here, each with its cause, measured in the very round it happened in.
 * REST (24 Dec 2026, a tested R36S: a light crackle in a silent menu). A program that is silent, or paused, still feeds the card zeros, so the codec and the speaker's amplifier stay on for as long as it sits there. After 3 s of true
 *   silence (1 s when paused) the card is let go. Linux switches the amplifier off first and the codec after it, 5 s later (soc-dapm.c dapm_down_seq, simple-amplifier.c, pmdown_time); the headphones switch is not touched. The game's
 *   clock goes on, and the first piece that is not silence opens the card again and is played after WAKE.
 * WAKE (28 Dec 2026, a tested R36S: the sound cut, was rough for a moment and then came good). Opening the card switches the chip's clock loop, the codec and the speaker's amplifier on within a few ms, and Linux's drivers wait for none of them;
 *   Rockchip's own driver waits before the amplifier (spk-mute-delay-ms, 50 in the board files of this kind). So every opening begins with 64 ms of true silence. It is part of the queue of 85 ms, so the first sound comes no later than
 *   any sound in a running queue. Not after a break: nothing was switched off then. ULTRA_SOUND_WAKE=0 turns it off, another number is the seconds. A game whose sound never stops is never touched. ULTRA_SOUND_REST=0 turns it off, another number is the seconds.
 * alsa-lib is opened at run time, as SDL does. When anything here cannot be had, aOpen goes SDL's way as before; ULTRA_SOUND=sdl asks for that. */
#include <dlfcn.h>
#include <errno.h>
#include <stdatomic.h>
#include <sys/resource.h>

enum { WHY_NONE, WHY_CORE, WHY_LOCK, WHY_MIX, WHY_DEVICE, WHY_MEMORY };
#define PIECE 512
typedef struct { long (*avail)(void *); long (*writei)(void *, const void *, unsigned long); int (*recover)(void *, int, int); int (*open)(void **, const char *, int, int); int (*close)(void *);
  int (*hw_malloc)(void **); void (*hw_free)(void *); int (*hw_any)(void *, void *); int (*hw_access)(void *, void *, int); int (*hw_format)(void *, void *, int); int (*hw_channels)(void *, void *, unsigned);
  int (*hw_rate)(void *, void *, unsigned *, int *); int (*hw_buffer)(void *, void *, unsigned long *); int (*hw_period)(void *, void *, unsigned long *, int *); int (*hw)(void *, void *);
  int (*sw_malloc)(void **); void (*sw_free)(void *); int (*sw_current)(void *, void *); int (*sw_start)(void *, void *, unsigned long); int (*sw)(void *, void *); } Alsa;
static Alsa al; static void *alLib;
static struct { void *pcm; SDL_Thread *thread; SDL_mutex *lock; SDL_cond *wake; atomic_int quit, paused; int on, piece; unsigned long queue, period; double rate;
  /* read and cleared by aStats, under the lock */
  int breaks, quiet, near, why, rests; double low /* the least that was left in the queue, s; -1 none seen */, lateMost, whyMost, opening /* the longest opening of the card after a rest, s */; } snd;

static int sound_lib(void) { if (alLib) return 1; const char *f = getenv("ULTRA_SOUND_LIB");   /* (a stand-in for the tests: native/sound-queue.test.mjs) */
  void *l = dlopen(f && f[0] ? f : "libasound.so.2", RTLD_NOW | RTLD_LOCAL); if (!l) return 0;
  const struct { void **to; const char *name; } F[] = { {(void **)&al.avail, "snd_pcm_avail"}, {(void **)&al.writei, "snd_pcm_writei"}, {(void **)&al.recover, "snd_pcm_recover"}, {(void **)&al.open, "snd_pcm_open"}, {(void **)&al.close, "snd_pcm_close"},
    {(void **)&al.hw_malloc, "snd_pcm_hw_params_malloc"}, {(void **)&al.hw_free, "snd_pcm_hw_params_free"}, {(void **)&al.hw_any, "snd_pcm_hw_params_any"}, {(void **)&al.hw_access, "snd_pcm_hw_params_set_access"},
    {(void **)&al.hw_format, "snd_pcm_hw_params_set_format"}, {(void **)&al.hw_channels, "snd_pcm_hw_params_set_channels"}, {(void **)&al.hw_rate, "snd_pcm_hw_params_set_rate_near"}, {(void **)&al.hw_buffer, "snd_pcm_hw_params_set_buffer_size_near"},
    {(void **)&al.hw_period, "snd_pcm_hw_params_set_period_size_near"}, {(void **)&al.hw, "snd_pcm_hw_params"}, {(void **)&al.sw_malloc, "snd_pcm_sw_params_malloc"}, {(void **)&al.sw_free, "snd_pcm_sw_params_free"},
    {(void **)&al.sw_current, "snd_pcm_sw_params_current"}, {(void **)&al.sw_start, "snd_pcm_sw_params_set_start_threshold"}, {(void **)&al.sw, "snd_pcm_sw_params"} };
  for (size_t i = 0; i < sizeof F / sizeof F[0]; i++) if (!(*F[i].to = dlsym(l, F[i].name))) { dlclose(l); return 0; }
  alLib = l; return 1; }

/* the card, asked for the queue we want: NULL when it cannot be had. rate goes in as the one wanted and comes out as the one given */
static void *sound_card(double *rate, unsigned long *queue, unsigned long *period) { void *pcm = NULL, *hw = NULL, *sw = NULL; const char *name = getenv("AUDIODEV"), *q = getenv("ULTRA_SOUND_QUEUE"); unsigned r = (unsigned)(*rate + .5); int want48 = q && atoi(q) >= 1024 ? atoi(q) : 4096, ok = 0;
  if (al.open(&pcm, name && name[0] ? name : "default", 0 /* playback */, 1 /* never blocks */) < 0) return NULL;
  if (al.hw_malloc(&hw) >= 0 && al.hw_any(pcm, hw) >= 0 && al.hw_access(pcm, hw, 3 /* interleaved, written */) >= 0 && al.hw_format(pcm, hw, 14 /* 32-bit float, little endian */) >= 0 && al.hw_channels(pcm, hw, 2) >= 0 && al.hw_rate(pcm, hw, &r, NULL) >= 0) {
    unsigned long b = (unsigned long)((double)want48 * r / 48000 + .5), p; if (al.hw_buffer(pcm, hw, &b) >= 0) { p = 1024;
      if (al.hw_period(pcm, hw, &p, NULL) >= 0 && al.hw(pcm, hw) >= 0 && b >= r / 24 && b >= 4 * PIECE / 2 && p < b && al.sw_malloc(&sw) >= 0 && al.sw_current(pcm, sw) >= 0) {   /* (under 42 ms is worse than SDL's way) */
        unsigned long piece = b / 8 < PIECE ? b / 8 : PIECE;
        if (al.sw_start(pcm, sw, b / piece * piece) >= 0 && al.sw(pcm, sw) >= 0) { *rate = r; *queue = b; *period = p; ok = 1; } } } }
  if (hw) al.hw_free(hw);
  if (sw) al.sw_free(sw);
  if (!ok) { al.close(pcm); return NULL; }
  return pcm; }

/* how long this machine has slept since it started: a break across a sleep is no fault */
static double asleep_s(void) { struct timespec a, b; clock_gettime(CLOCK_BOOTTIME, &a); clock_gettime(CLOCK_MONOTONIC, &b); return (a.tv_sec - b.tv_sec) + (a.tv_nsec - b.tv_nsec) * 1e-9; }
static long faults_n(void) { struct rusage u; return getrusage(RUSAGE_THREAD, &u) ? 0 : u.ru_majflt; }
static void wait_until(double t) { struct timespec ts; ts.tv_sec = (time_t)t; ts.tv_nsec = (long)((t - (double)ts.tv_sec) * 1e9); while (clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME, &ts, NULL) == EINTR) {} }

/* the chip's own place in frames, read fresh from it; -1 when it cannot be had */
static long chip_place(void) { char f[64], l[128]; const char *c = getenv("ULTRA_SOUND_CARD"); snprintf(f, sizeof f, "/proc/asound/card%d/pcm0p/sub0/status", c ? atoi(c) : 0); FILE *h = fopen(f, "r"); if (!h) return -1; long hw = -1; while (fgets(l, sizeof l, h)) if (sscanf(l, " hw_ptr : %ld", &hw) == 1) break; fclose(h); return hw; }

/* WAS THE RING DRY? Only asked when a wake-up came so late that it may have been. dmix fills to "the start of the chip's period + its ring", so what was in the ring at our last write hangs on where in its period the chip was then:
 * its place now (hw_ptr, /proc/asound, read fresh from the chip) less the time gone by. The seconds that were left when we came back, under 0 when it ran dry; 9 when the place cannot be read. */
static double ring_left(double wrote, double full /* what we had given it then, s */, double zero /* when it played our first frame, 0 not known */, long ahead /* its place less ours, in frames; -1 not known */) {
  double per = snd.period, then, t; if (zero && ahead >= 0) { t = now_s(); then = fmod((wrote - zero) * snd.rate + ahead, per); }   /* (in step: from our own clock. A place read now may be some ms old, and just after a roll-over that reads as a whole period gone) */
  else { long hw = chip_place(); t = now_s(); if (hw < 0) return 9; then = fmod(hw - (t - wrote) * snd.rate, per); }
  if (then < 0) then += per;
  double held = (snd.queue - then) / snd.rate; if (full < held) held = full; return held - (t - wrote); }

/* IN STEP WITH THE CHIP. dmix takes a program's start wherever the chip is in its period, and what we give before the period rolls over stays outside the ring until our next write: up to 11 ms of the queue, by luck of the start.
 * So one short piece follows a start, and every write from then on falls just after a roll-over (0.5 to 1.8 ms). Its length in frames, whole blocks of the mixer; the ordinary piece when we are in step or the place cannot be read. */
static int in_step(int piece, long long fed, long *ahead) { if (snd.rate != 48000 || piece % BLK) return piece;
  for (int i = 0; i < 4; i++) { long a = chip_place(), av = al.avail(snd.pcm), b = chip_place(); if (a < 0 || av < 0) return piece; if (b - a > 48) continue;   /* (the chip moved on between the two: asked again) */
    long roll = (long)((av + (long)snd.period - a % (long)snd.period) % piece) /* what is free beyond whole pieces when it rolls over */, n = (roll + 24 + BLK - 1) / BLK * BLK % piece; *ahead = (long)(((a - (fed - (long long)snd.queue + av)) % (long)snd.period + (long)snd.period) % (long)snd.period); return n ? (int)n : piece; }
  return piece; }

static void sound_mix(float *out, int piece, double *tLock, double *tMix) { double a = now_s(); SDL_LockMutex(snd.lock); double b = now_s(); mix(NULL, (Uint8 *)out, piece * 2 * (int)sizeof(float)); SDL_UnlockMutex(snd.lock); *tLock += b - a; *tMix += now_s() - b; }
static int silent(const float *out, int piece) { for (int i = 0; i < 2 * piece; i++) if (fabsf(out[i]) > 1.5e-5f) return 0; return 1; }   /* (half the least step of the 16 bits the card is given) */

static int sound_writer(void *ud) { (void)ud; SDL_SetThreadPriority(SDL_THREAD_PRIORITY_TIME_CRITICAL);
  static float out[PIECE * 2]; const char *rs = getenv("ULTRA_SOUND_REST"), *ws = getenv("ULTRA_SOUND_WAKE"); static const float nothing[PIECE * 2]; const int piece = snd.piece, up = (int)(snd.rate * .005), full = (int)(snd.queue / piece) * piece; const double rate = snd.rate, restAfter = rs && rs[0] ? atof(rs) : 3, wakeFor = ws && ws[0] ? atof(ws) : .064;
  int wake = (int)ceil(wakeFor * rate / piece - 1e-6) * piece; if (wake > full - piece) wake = full - piece; if (wake < 0) wake = 0; int lead = wake; /* frames of silence still to come before the first sound of this opening */
  int fade = 0, still = 1, running = 0, written = 0, have = 0 /* out holds a piece not yet given to the card */, resting = 0, step = 0 /* in step with the chip */, n = piece /* frames in out */; float last[2] = {0, 0} /* each side's last value */; double given = 0, due = 0, wrote = 0, hush = 0 /* s of silence so far */, slept = asleep_s(), retry = 0, zero = 0 /* when the chip played the first frame we gave it, by our clock */; long long fed = 0 /* frames given since the start */; long ahead = -1; long faults = faults_n();
  while (!atomic_load(&snd.quit)) {
    /* resting and paused: nothing to do until the pause ends */
    if (resting && atomic_load(&snd.paused)) { SDL_LockMutex(snd.lock); while (atomic_load(&snd.paused) && !atomic_load(&snd.quit)) SDL_CondWaitTimeout(snd.wake, snd.lock, 1000); SDL_UnlockMutex(snd.lock); have = 0; due = 0; slept = asleep_s(); continue; }
    /* one round: woken, fill the queue up, work out when the next piece is free */
    double woke = now_s(), over = due > 0 && woke > due ? woke - due : 0, tLock = 0, tMix = 0, tCard = 0, left = -1, before = wrote, room = 0, at = woke; int broke = 0, looked = 0;
    while (!atomic_load(&snd.quit)) {
      if (!snd.pcm) {   /* resting, or the card is gone: the game's clock and its sounds go on by our own */
        at = now_s(); int wanted = !resting; if (resting && atomic_load(&snd.paused)) break;
        if (resting) { sound_mix(out, piece, &tLock, &tMix); wanted = have = !silent(out, piece); if (!have) break; }
        if (wanted && at >= retry) { double r = rate; unsigned long q = 0, per = 0; void *p = sound_card(&r, &q, &per); if (p && (r != rate || q != snd.queue)) { al.close(p); p = NULL; }
          double took = now_s() - at; if (p) { snd.pcm = p; snd.period = per; if (resting) { SDL_LockMutex(snd.lock); if (took > snd.opening) snd.opening = took; SDL_UnlockMutex(snd.lock); } resting = running = written = 0; wrote = hush = zero = 0; fed = 0; step = 0; ahead = -1; n = piece; lead = wake; continue; }
          resting = 0; retry = at + 1; have = 0; break; }
        if (!resting && !atomic_load(&snd.paused)) sound_mix(out, piece, &tLock, &tMix);
        have = 0; break; }
      double t = now_s(); long av = al.avail(snd.pcm); at = now_s(); tCard += at - t; int bad = av < 0 ? (int)av : 0;
      if (!bad && running) { double z = at - (double)(fed - (long long)snd.queue + av) / rate; if (!zero || z < zero) zero = z; }   /* (a card may tell its place late, never early: the earliest is the true one) */
      if (!bad && av < piece) { room = av; break; }
      if (!bad && running && !looked) { looked = 1; left = ((double)snd.queue - av) / rate;   /* what was left to play when we came back. dmix may have nothing left while its program still counts some, and says nothing: it is then a break like any other */
        if (before > 0 && at - before > (snd.queue - snd.period) / rate) { double ring = ring_left(before, given, zero, ahead); if (ring < left) left = ring; if (ring < -.001 /* its place is known to about a millisecond */) bad = -EPIPE; } }
      if (!bad && lead > 0) { long w = al.writei(snd.pcm, nothing, piece); if (w == -EAGAIN) { room = piece; break; }   /* (a first piece already mixed waits in out) */
        if (w >= 0) { lead -= (int)w; fed += w; written += (int)w; wrote = now_s(); continue; }
        bad = (int)w; }
      if (!bad) { if (!have) { n = piece; if (running && !step) { n = in_step(piece, fed, &ahead); step = 1; } }
        if (atomic_load(&snd.paused)) { memset(out, 0, sizeof out); for (int i = 0; i < n && fabsf(last[0]) + fabsf(last[1]) > 1e-5f; i++) for (int c = 0; c < 2; c++) out[2 * i + c] = last[c] *= .98f; last[0] = last[1] = 0; still = 1; }   /* (down to silence from where it was, not cut off) */
        else { if (!have) sound_mix(out, n, &tLock, &tMix);
          if (still) { still = 0; fade = up; }
          if (fade == up && fabsf(out[0]) + fabsf(out[1]) < .004f) fade = 0;   /* (a sound that begins by itself keeps its start) */
          for (int i = 0; i < n && fade > 0; i++, fade--) { float g = 1 - (float)fade / up; out[2 * i] *= g; out[2 * i + 1] *= g; }
          last[0] = out[2 * n - 2]; last[1] = out[2 * n - 1]; }
        have = 1; int hushed = silent(out, n); double t2 = now_s(); if (looked == 1) { looked = 2; left -= t2 - at; }   /* (less the time this first piece took to mix) */
        long w = al.writei(snd.pcm, out, n); tCard += now_s() - t2;
        if (w == -EAGAIN) { room = piece; break; }   /* (not now: asked again in a millisecond) */
        if (w >= 0) { have = 0; fed += w; wrote = now_s(); if (!running && (written += (int)w) >= full) running = 1; hush = hushed ? hush + n / rate : 0;
          if (restAfter > 0 && running && hush > (atomic_load(&snd.paused) && restAfter > 1 ? 1 : restAfter)) { al.close(snd.pcm); snd.pcm = NULL; resting = 1; running = written = 0; wrote = zero = 0; fed = 0; step = 0; ahead = -1; retry = 0; SDL_LockMutex(snd.lock); snd.rests++; SDL_UnlockMutex(snd.lock); break; }
          continue; }
        bad = (int)w; }
      /* the queue ran dry, the machine slept, or the card is gone */
      { double s = asleep_s(); int woken = bad == -ESTRPIPE || s - slept > .02; slept = s; if (woken) over = 0; else if (bad == -EPIPE && running) broke = 1; }
      if (bad == -ENODEV || al.recover(snd.pcm, bad, 0) < 0) { al.close(snd.pcm); snd.pcm = NULL; }   /* (recover says "underrun occurred" in the log: the factory's hour test counts that line) */
      running = written = 0; wrote = zero = 0; fed = 0; step = 0; ahead = -1; fade = up; }
    if (over > 0 || looked || broke) { long f = faults_n(); int near = broke || (looked && left < 1024 / 48000.), why = WHY_CORE; double most = over;   /* near: less than 1024 frames were left, 21 ms */
      if (tLock > most) { most = tLock; why = WHY_LOCK; }
      if (tMix > most) { most = tMix; why = WHY_MIX; }
      if (tCard > most) { most = tCard; why = WHY_DEVICE; }
      if (why == WHY_CORE && f > faults) why = WHY_MEMORY;
      faults = f; SDL_LockMutex(snd.lock); if (over > snd.lateMost) snd.lateMost = over;
      if (looked && (snd.low < 0 || left < snd.low)) snd.low = left > 0 ? left : 0;
      if (broke) snd.low = 0;
      if (near && atomic_load(&snd.paused)) snd.quiet += broke; else if (near) { if (broke) snd.breaks++; else snd.near++; if (most > snd.whyMost) { snd.whyMost = most; snd.why = why; } }
      SDL_UnlockMutex(snd.lock); }
    given = (snd.queue - room) / rate; double now = now_s(); due = at + (piece - room) / rate + .0003;
    if (zero && snd.pcm && running) { double d = zero + (double)(fed - (long long)snd.queue + piece) / rate + .0003; if (d < due) due = d; zero += 2e-6; }   /* (the two clocks may drift apart by 0.02 %) */
    if (due < now + .001) due = now + .001; wait_until(due); }
  /* the last of it down to silence, and silence fed behind it until it has been heard: the mixer moves what is over into its ring only at the next write, and starts up to one of its periods late (SDL's own note: snd_pcm_drop can hang) */
  if (snd.pcm && running) { double end = now_s() + (snd.queue + snd.period) / rate; memset(out, 0, sizeof out); if (!still) for (int i = 0; i < piece; i++) for (int c = 0; c < 2; c++) out[2 * i + c] = last[c] *= .98f;
    while (hush < (snd.queue + snd.period) / rate && now_s() < end) { long av = al.avail(snd.pcm); if (av < 0) break; if (av >= piece) { if (al.writei(snd.pcm, out, piece) < 0) break; memset(out, 0, sizeof out); } else wait_until(now_s() + (piece - av) / rate + .0003); } }
  if (snd.pcm) { al.close(snd.pcm); snd.pcm = NULL; }
  return 0; }

/* the rate given, or 0: then SDL's way */
static double sound_open(double rate) { const char *way = getenv("ULTRA_SOUND"); if ((way && !strcmp(way, "sdl")) || !sound_lib()) return 0;
  if ((!snd.lock && !(snd.lock = SDL_CreateMutex())) || (!snd.wake && !(snd.wake = SDL_CreateCond()))) return 0;
  unsigned long q = 0, per = 0; void *pcm = sound_card(&rate, &q, &per); if (!pcm) return 0;
  snd.pcm = pcm; snd.queue = q; snd.period = per; snd.rate = rate; snd.piece = (int)(q / 8 < PIECE ? q / 8 : PIECE); snd.breaks = snd.quiet = snd.near = snd.why = snd.rests = 0; snd.lateMost = snd.whyMost = snd.opening = 0; snd.low = -1; atomic_store(&snd.quit, 0); atomic_store(&snd.paused, 0);
  SR = rate; outCh = 2; snd.on = 1; snd.thread = SDL_CreateThread(sound_writer, "UltraSound", NULL);
  if (!snd.thread) { al.close(pcm); snd.pcm = NULL; snd.on = 0; return 0; }
  return rate; }
static void sound_close(void) { atomic_store(&snd.quit, 1); SDL_LockMutex(snd.lock); SDL_CondSignal(snd.wake); SDL_UnlockMutex(snd.lock); SDL_WaitThread(snd.thread, NULL); snd.thread = NULL; snd.on = 0; }
