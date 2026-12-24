/* Checked-against: pack/launcher.mjs (/run/r36-game while a game is open; SIGTERM lets a game save), ultra-run.mjs (oom_score_adj 800 for a game), Documentation/accounting/psi.rst, the R36 Ultra's record of 20 Dec 2026 05:53
 * (730 MB free at the start, under 80 from second 50, the console stuck for minutes, no out-of-memory line: the kernel always freed a little by squeezing memory into zram and back). 20 Dec 2026.
 * A GAME THAT EATS THE MEMORY IS ENDED BEFORE IT TAKES THE CONSOLE WITH IT. Two rules, each an average, so one bad moment ends nothing:
 *   1. over HOLD ms the kernel says that for STALL % of the time NOTHING could go on for want of memory (/proc/pressure/memory, full), with free memory under NEAR MB. This is the rule: a good game may run with little free,
 *      and a bad one is known by the waiting, not by the number. BLACKLINE 1.8.21 driven for three minutes on the Ultra at 25 to 29 a second (20 Dec 06:05, our notes): at most
 *      10.2 % over 10 s (18.2 % over 5 s, 35 % over 2 s: a short look would have ended it), 39 to 116 MB free. A game that eats memory, in the emulator: 30 to 70 %
 *   2. the last resort: free memory under FLOOR MB on average over FHOLD ms (that good run: never under 43 over 5 s)
 * The game is asked to close (it saves), and GRACE ms later it is ended for certain. Only ever a game, found by its own program and never by a file that somebody else keeps: never the menu, nor the background's own runs.
 * Locked in memory and ahead of every other program, so it still runs when nothing else does. It reads two small kernel files twice a second.
 *   r36-memguard        settings from the environment (tests): MG_FLOOR MG_FHOLD_MS MG_HOLD_MS MG_STALL MG_NEAR MG_GRACE_MS MG_RUN MG_MATCH MG_DRY */
#define _GNU_SOURCE
#include <dirent.h>
#include <fcntl.h>
#include <sched.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <time.h>
#include <unistd.h>
static char buf[8192], run_[200] = "/run"; static const char *match = "ultra-run.mjs"; static int kmsg = -1;
static long num(const char *n, long d) { const char *v = getenv(n); return v && *v ? atol(v) : d; }
static long ms(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec * 1000L + t.tv_nsec / 1000000; }
static int rd(int fd, char *b, int n) { int k = pread(fd, b, n - 1, 0); if (k < 0) k = 0; b[k] = 0; return k; }
static void say(const char *s) { dprintf(1, "%s\n", s); if (kmsg >= 0) dprintf(kmsg, "<4>r36-memguard: %s\n", s); }
static long avail(int fd) { rd(fd, buf, 1024); char *p = strstr(buf, "MemAvailable:"); return p ? atol(p + 13) / 1024 : -1; }
/* microseconds so far in which nobody could go on for want of memory */
static long long stalled(int fd) { if (fd < 0) return 0; rd(fd, buf, 512); char *p = strstr(buf, "full"); p = p ? strstr(p, "total=") : NULL; return p ? atoll(p + 6) : 0; }
/* the open game's program: ultra-run.mjs with a game's id (the menu starts with _; the background's own runs say --warmshaders or --offscreen) */
static int isgame(int pid, char *id, int n) { char p[64]; snprintf(p, sizeof p, "/proc/%d/cmdline", pid); int f = open(p, O_RDONLY | O_CLOEXEC); if (f < 0) return 0; int k = read(f, buf, sizeof buf - 1); close(f); if (k <= 0) return 0; buf[k] = 0;
  int hit = 0; char *a = NULL; for (char *q = buf; q < buf + k; q += strlen(q) + 1) { if (!strncmp(q, "--warmshaders", 13) || !strcmp(q, "--offscreen")) return 0; if (hit && !a) a = q; size_t l = strlen(q), m = strlen(match); if (l >= m && !strcmp(q + l - m, match)) hit = 1; }
  if (!hit || !a || *a == '_' || *a == '-' || !strcmp(a, "check")) return 0; snprintf(id, n, "%s", a); return 1; }
static int find(char *id, int n) { DIR *d = opendir("/proc"); struct dirent *e; int got = 0; if (!d) return 0; while (!got && (e = readdir(d))) { int p = atoi(e->d_name); if (p > 1 && p != getpid() && isgame(p, id, n)) got = p; } closedir(d); return got; }
static int alive(int pid) { char p[64], b[256]; snprintf(p, sizeof p, "/proc/%d/stat", pid); int f = open(p, O_RDONLY | O_CLOEXEC); if (f < 0) return 0; int k = read(f, b, sizeof b - 1); close(f); if (k <= 0) return 0; b[k] = 0; char *q = strrchr(b, ')'); return q && q[1] && q[2] != 'Z' && q[2] != 'X'; }
int main(void) {
  long floor_ = num("MG_FLOOR", 30), fhold = num("MG_FHOLD_MS", 5000), hold = num("MG_HOLD_MS", 10000), stall = num("MG_STALL", 30), near_ = num("MG_NEAR", 160), grace = num("MG_GRACE_MS", 2000); if (getenv("MG_RUN")) snprintf(run_, sizeof run_, "%s", getenv("MG_RUN")); if (getenv("MG_MATCH")) match = getenv("MG_MATCH");
  kmsg = open("/dev/kmsg", O_WRONLY | O_CLOEXEC); int mi = open("/proc/meminfo", O_RDONLY | O_CLOEXEC), ps = open("/proc/pressure/memory", O_RDONLY | O_CLOEXEC); if (mi < 0) { say("no /proc/meminfo"); return 1; }
  if (mlockall(MCL_CURRENT | MCL_FUTURE)) say("could not stay in memory"); struct sched_param sp = {.sched_priority = 20}; if (sched_setscheduler(0, SCHED_FIFO, &sp)) say("could not go ahead of the others");
  { char s[200]; snprintf(s, sizeof s, "watching: a game ends when everything waits for memory %ld %% of %ld ms with under %ld MB free, or under %ld MB over %ld ms", stall, hold, near_, floor_, fhold); say(s); }
  enum { MAXN = 64 }; int n = hold / 500; if (n < 2) n = 2; if (n > MAXN) n = MAXN; int fn = fhold / 500; if (fn < 1) fn = 1; if (fn > n) fn = n; long fr[MAXN]; long long at[MAXN]; long tm[MAXN]; int k = 0, have = 0, pid = 0; long scan = 0; char id[96] = "", s[260], f[260];
  for (;;) { struct timespec w = {0, 500000000}; nanosleep(&w, NULL); long t = ms(), a = avail(mi); if (a < 0) continue;
    if (a >= near_) { have = k = 0; continue; }   /* (plenty: begin again) */
    long long st = stalled(ps); int at0 = k % n; long part = 0, mean = a; if (have == n && t > tm[at0]) part = (long)((st - at[at0]) / 10 / (t - tm[at0]));   /* (the oldest look kept is one whole HOLD ago) */
    fr[at0] = a; at[at0] = st; tm[at0] = t; k++; int hadn = have; if (have < n) have++; int low = have >= fn; if (low) { long sum = 0; for (int i = 1; i <= fn; i++) sum += fr[(k - i) % n]; mean = sum / fn; }
    if (hadn < n && !low) continue;
    if ((!pid || !alive(pid)) && t >= scan) { scan = t + 1000; pid = find(id, sizeof id); }
    int why = hadn == n && part >= stall ? 2 : low && mean < floor_ ? 1 : 0; if (!why || !pid || !isgame(pid, id, sizeof id)) continue; a = mean;
    snprintf(s, sizeof s, "%s: %ld MB free, %ld %% of the time waiting for memory (%s): ending the game", id, a, part, why == 1 ? "under the floor" : "everything waits"); say(s); if (getenv("MG_DRY")) { have = k = 0; continue; }
    snprintf(f, sizeof f, "%s/r36-memory-ended", run_); { int o = open(f, O_WRONLY | O_CREAT | O_TRUNC | O_CLOEXEC, 0644); if (o >= 0) { dprintf(o, "{\"game\":\"%s\",\"free\":%ld,\"why\":\"%s\"}\n", id, a, why == 1 ? "floor" : "stall"); close(o); } }   /* (the launcher tells the menu) */
    kill(pid, SIGTERM); long end = ms() + grace; while (alive(pid) && ms() < end) { struct timespec q = {0, 50000000}; nanosleep(&q, NULL); }
    if (alive(pid)) { kill(pid, SIGKILL); say("it did not close in time: ended"); } else say("it closed by itself when asked"); have = k = 0; pid = 0; } }
