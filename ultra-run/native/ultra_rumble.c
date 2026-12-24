/* ultra_rumble.c: the vibration motor, driven from a small thread of its own (23 Dec 2026).
 * Checked-against: ultra_rumble.mjs's python helper, which this replaces (same effect, same event, byte for byte: tools/rumble/first.mjs), and rumble.py serve (a motor on a plain pin).
 * The helper was started with fork() at the first rumble, in the middle of play: the picture stood still for 154 to 280 ms on the R36 Ultra. Here nothing the game calls ever waits:
 * the game leaves a wish (how long on, how long in all, until when) and goes on; opening the pad, the kernel calls and the 30 ms pulses are the thread's.
 *   rumbleOpen(kind, path, line, python, server) -> true: the thread is started (once; later calls answer the same). kind 0: a pad's /dev/input/eventN; kind 1: a pin (path is its chip)
 *   rumblePlay(on, total)  ms on of every 30, for total ms; on >= total: one effect. 0, 0: stop. The newest wish wins. False when there is nothing to drive.
 *   rumbleState() -> [0 none | 1 opening | 2 open | 3 failed, effects uploaded, plays, errno]
 * A wish made before the motor is ready is played only for what is left of it, never late.
 * A motor on a plain pin keeps rumble.py: the pin must go low if the game dies, and that process sees to it. It is started from here with posix_spawn, which copies no memory map. */
#define _GNU_SOURCE
#include <node_api.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <errno.h>
#include <pthread.h>
#include <signal.h>
#include <time.h>
#include <fcntl.h>
#include <unistd.h>
#include <spawn.h>
#include <sys/ioctl.h>
#include <linux/input.h>
#define PERIOD 30
extern char **environ;
static pthread_mutex_t mu = PTHREAD_MUTEX_INITIALIZER; static pthread_cond_t cv;
static int state, err, kind, line, fd = -1, wishOn, wishFull; static unsigned gen, uploads, plays; static double wishEnd;
static char path[128], python[128], server[256];
static double now(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec * 1e3 + t.tv_nsec / 1e6; }

/* the thread's own: mu is never held here */
static int openPad(void) { char p[160]; snprintf(p, sizeof p, "%s", path); fd = open(p, O_RDWR | O_NONBLOCK | O_CLOEXEC); return fd < 0 ? errno : 0; }
static int openPin(void) { int p[2]; char l[16]; if (pipe2(p, O_CLOEXEC)) return errno; snprintf(l, sizeof l, "%d", line); char *argv[] = {python, server, "serve", path, l, NULL}; pid_t pid;
  posix_spawn_file_actions_t f; posix_spawn_file_actions_init(&f); posix_spawn_file_actions_adddup2(&f, p[0], 0); posix_spawn_file_actions_addopen(&f, 1, "/dev/null", O_WRONLY, 0); posix_spawn_file_actions_addopen(&f, 2, "/dev/null", O_WRONLY, 0);
  posix_spawnattr_t a; posix_spawnattr_init(&a); sigset_t none, dfl; sigemptyset(&none); sigemptyset(&dfl); sigaddset(&dfl, SIGPIPE); posix_spawnattr_setsigmask(&a, &none); posix_spawnattr_setsigdefault(&a, &dfl); posix_spawnattr_setflags(&a, POSIX_SPAWN_SETSIGMASK | POSIX_SPAWN_SETSIGDEF);
  int e = posix_spawn(&pid, python, &f, &a, argv, environ); posix_spawn_file_actions_destroy(&f); posix_spawnattr_destroy(&a); close(p[0]); if (e) { close(p[1]); return e; }
  fd = p[1]; fcntl(fd, F_SETFL, O_NONBLOCK); return write(fd, "0\n", 2) == 2 ? 0 : errno; }
static int play(int ms, int *up) { static int eid = -1, last = -1; *up = 0;
  if (kind) { int waiting = 0; if (ms && !ioctl(fd, FIONREAD, &waiting) && waiting) return 0;   /* (the pin's process has not read the last line yet: still starting. Dropped, not queued) */
    char b[16]; int n = snprintf(b, sizeof b, "%d\n", ms); return write(fd, b, n) == n ? 0 : errno; }
  struct input_event ev; memset(&ev, 0, sizeof ev); ev.type = EV_FF;
  if (!ms) { if (eid < 0) return 0; ev.code = eid; return write(fd, &ev, sizeof ev) == sizeof ev ? 0 : errno; }
  if (ms != last) { struct ff_effect e; memset(&e, 0, sizeof e); e.type = FF_RUMBLE; e.id = eid; e.replay.length = ms; e.u.rumble.strong_magnitude = e.u.rumble.weak_magnitude = 65535; if (ioctl(fd, EVIOCSFF, &e) < 0) return errno; eid = e.id; last = ms; *up = 1; }
  ev.code = eid; ev.value = 1; return write(fd, &ev, sizeof ev) == sizeof ev ? 0 : errno; }

static void *run(void *x) { (void)x; int e = kind ? openPin() : openPad(); unsigned seen = 0; int on = 0, full = 0, active = 0; double end = 0, next = 0;
  pthread_mutex_lock(&mu); state = e ? 3 : 2; err = e; if (e) { pthread_mutex_unlock(&mu); return NULL; }
  for (;;) { while (gen == seen && !active) pthread_cond_wait(&cv, &mu);
    double t = now(); int ms;
    if (gen != seen) { seen = gen; on = wishOn; full = wishFull; end = wishEnd; next = t; active = on > 0; if (!active) { ms = 0; goto send; } }
    if (t >= end) { active = 0; continue; }
    if (t < next) { double w = next < end ? next : end; struct timespec ts = {(time_t)(w / 1e3), (long)((w - (double)(time_t)(w / 1e3) * 1e3) * 1e6)}; pthread_cond_timedwait(&cv, &mu, &ts); continue; }
    if (full) { ms = (int)(end - t + .5); if (ms < 1) ms = 1; active = 0; } else { ms = on; next += PERIOD; if (next < t) next = t + PERIOD; }
    send: { pthread_mutex_unlock(&mu); int up; e = play(ms, &up); pthread_mutex_lock(&mu); uploads += up; if (e && e != EAGAIN) { err = e; if (e == ENODEV || e == EPIPE || e == ENOSYS || e == EINVAL || e == ENOTTY) { state = 3; close(fd); fd = -1; pthread_mutex_unlock(&mu); return NULL; } } else if (ms && !e) plays++; } }
  return NULL; }

static int text(napi_env env, napi_value v, char *b, size_t n) { size_t l = 0; b[0] = 0; return napi_get_value_string_utf8(env, v, b, n, &l) == napi_ok && l && l < n - 1; }
static napi_value yes(napi_env env, int v) { napi_value r; napi_get_boolean(env, v != 0, &r); return r; }
static napi_value rOpen(napi_env env, napi_callback_info info) { napi_value a[5]; size_t n = 5; napi_get_cb_info(env, info, &n, a, NULL, NULL); pthread_mutex_lock(&mu); int s = state; pthread_mutex_unlock(&mu); if (s) return yes(env, s != 3);
  int32_t k = 0, l = 0; if (n < 2) return yes(env, 0); napi_get_value_int32(env, a[0], &k); if (!text(env, a[1], path, sizeof path)) return yes(env, 0); if (k && (n < 5 || napi_get_value_int32(env, a[2], &l) != napi_ok || !text(env, a[3], python, sizeof python) || !text(env, a[4], server, sizeof server))) return yes(env, 0);
  kind = k; line = l; pthread_condattr_t c; pthread_condattr_init(&c); pthread_condattr_setclock(&c, CLOCK_MONOTONIC); pthread_cond_init(&cv, &c); pthread_attr_t t; pthread_attr_init(&t); pthread_attr_setdetachstate(&t, PTHREAD_CREATE_DETACHED); pthread_attr_setstacksize(&t, 128 * 1024);
  sigset_t all, was; sigfillset(&all); pthread_sigmask(SIG_SETMASK, &all, &was); state = 1; pthread_t id; int e = pthread_create(&id, &t, run, NULL); if (e) { pthread_mutex_lock(&mu); state = 3; err = e; pthread_mutex_unlock(&mu); } pthread_sigmask(SIG_SETMASK, &was, NULL); return yes(env, !e); }
static napi_value rPlay(napi_env env, napi_callback_info info) { napi_value a[2]; size_t n = 2; napi_get_cb_info(env, info, &n, a, NULL, NULL); double on = 0, total = 0; if (n > 0) napi_get_value_double(env, a[0], &on); if (n > 1) napi_get_value_double(env, a[1], &total);
  if (!(on > 0) || !(total > 0)) on = total = 0; if (total > 32767) total = 32767; pthread_mutex_lock(&mu); int ok = state == 1 || state == 2; if (ok) { wishFull = on >= total; wishOn = on > 0 && on < 1 ? 1 : (int)(on + .5); wishEnd = now() + total; gen++; pthread_cond_signal(&cv); } pthread_mutex_unlock(&mu); return yes(env, ok); }
static napi_value rState(napi_env env, napi_callback_info info) { (void)info; pthread_mutex_lock(&mu); double v[4] = {state, uploads, plays, err}; pthread_mutex_unlock(&mu); napi_value r, x; napi_create_array_with_length(env, 4, &r); for (int i = 0; i < 4; i++) { napi_create_double(env, v[i], &x); napi_set_element(env, r, i, x); } return r; }
void ultra_rumble_init(napi_env env, napi_value exports) { napi_value f; static const struct { const char *n; napi_callback c; } F[] = {{"rumbleOpen", rOpen}, {"rumblePlay", rPlay}, {"rumbleState", rState}};
  for (int i = 0; i < 3; i++) { napi_create_function(env, F[i].n, NAPI_AUTO_LENGTH, F[i].c, NULL, &f); napi_set_named_property(env, exports, F[i].n, f); } }
