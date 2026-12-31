// Checked-against: overlay/usr/local/bin/ultra-lights (the one owner of every light: it starts this and ends it), Linux 6.12 drivers/leds/led-class.c (a write of 0 or 1 has switched the pin when it returns),
// kernel/sched/syscalls.c (the deadline kind of turn wants every core allowed) and cpufreq_schedutil.c (a FIFO turn asks for the full clock, a deadline turn only for its own share), the RK3326's rests (one of 0.9 ms
// or more becomes a sleep that takes up to 0.4 ms to wake from). 29 Dec 2026, the owner on the light of 0.3.17: "a very slight flicker as it goes up and down", "ever so slightly as it starts to dim", "and twice as it
// rises just after full dim".
//
// THE SMALL BLUE LIGHT'S BREATH while an R36 Ultra sleeps, and nothing else. The lamp is one pin, on or off, so its brightness is the share of the time it is on: HZ times a second it is on for that share, in the middle
// of its period. ONE RULE serves the whole breath, from the dimmest to full on, so there is no joint in it. The light that is asked for is a smooth function of the time and is added up; what was really given is read from
// the clock at every switch and added up beside it; and every switch comes at the moment when the two sums are equal again. So a switch that came late (another program, a clock that was just turned down, a deep rest of the
// core) is made good at the next one, thousandths of a second later, and never seen. At the top the dark gap shrinks until it is too short to make: then it is saved up and made now and then, so the lamp goes to steady
// without a step.
// ITS TURN is the kernel's deadline kind: before every ordinary program, never more than a tenth of what one core can do, whatever happens, and without asking for the full clock. A FIFO turn does ask for it: with one the clock
// jumped 400 times a second and stood at the top half of the time (read on an Ultra asleep, 29 Dec 2026), and asleep it is turned down to save the battery. Refused, it switches the lamp off and ends with 3, and the service shows a steady lamp.
// It goes off and ends at once when it is told to (TERM, INT, HUP) and when the program that started it is gone.
//   ultra-lamp FILE BREATH_SECONDS LOW HZ STARTED_BY        FILE: the lamp's brightness file; LOW: how bright it looks at its dimmest, of 1; STARTED_BY: the number of the program that started it
#ifndef _GNU_SOURCE
#define _GNU_SOURCE
#endif
#include <errno.h>
#include <fcntl.h>
#include <math.h>
#include <sched.h>
#include <signal.h>
#include <stdint.h>
#include <stdlib.h>
#include <sys/mman.h>
#include <sys/prctl.h>
#include <sys/syscall.h>
#include <time.h>
#include <unistd.h>
#ifndef BUILT_FROM
#define BUILT_FROM "not said"
#endif
const char built_from[] __attribute__((used)) = "ultra-lamp built from " BUILT_FROM;
typedef int64_t ns;
static int lamp = -1;
// (three places a test build may fill in with -D or -include: what is written down at a switch, what is done at the end, and the turn itself)
#ifndef NOTE
#define NOTE(t, v)
#endif
#ifndef DONE
#define DONE()
#endif
#ifndef TURN
#define TURN() deadline_turn()
#endif
static void put(char c) { while (pwrite(lamp, &c, 1, 0) < 0 && errno == EINTR) {} }
static void out(int why) { (void)why; if (lamp >= 0) put('0'); DONE(); _exit(0); }
static ns now(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec * 1000000000LL + t.tv_nsec; }

// ---- the turn: 0.4 ms in every 4, for the whole of this program's life
static int deadline_turn(void)
{
	struct { uint32_t size, policy; uint64_t flags; int32_t nice; uint32_t priority; uint64_t runtime, deadline, period; } a = {sizeof a, 6 /* SCHED_DEADLINE */, 1 /* RESET_ON_FORK */, 0, 0, 400000, 4000000, 4000000};
	cpu_set_t all; CPU_ZERO(&all); for (int c = 0; c < CPU_SETSIZE; c++) CPU_SET(c, &all);
	cpu_set_t others = all; CPU_CLR(sched_getcpu(), &others); sched_setaffinity(0, sizeof others, &others);   // (off the service's own core: a change of the stick lights holds that one for 33 ms)
	sched_setaffinity(0, sizeof all, &all);                                                                   // (the kernel gives this turn only to a program that may use every core)
	return syscall(SYS_sched_setattr, 0, &a, 0);
}

// ---- waiting: asleep until about the moment. How late a sleep ends is learned all the time, from every sleep (its middle and how much it varies), once for a short sleep and once for one so long that the core goes into
// its deep rest. What a switch is late is made good at the next one, so that will do for most of the breath; only where the light is faint a hundredth of a millisecond counts. So a short lit part is ended to the moment
// (exact): asleep until nearly every sleep would be over, then awake; and a very short one is waited out awake, so that nothing else can come onto the core and hold the lamp on
static const ns DEEP = 900000, AWAKE = 250000; static struct { ns mid, var; } late[2] = {{60000, 15000}, {180000, 60000}};
static void until(ns t, int exact)
{
	ns d = t - now(); int k = d >= DEEP; ns early = late[k].mid + (exact ? 2 * late[k].var : 0);
	if (d > early + 20000 && !(exact && d <= AWAKE)) {
		ns wake = t - early; struct timespec w = {wake / 1000000000LL, wake % 1000000000LL};
		while (clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME, &w, 0) == EINTR) {}
		ns off = now() - wake - late[k].mid; if (off < 1000000) { late[k].mid += off / 16; late[k].var += ((off < 0 ? -off : off) - late[k].var) / 16; }   // (one that was held up by something else teaches nothing)
		if (!exact) return;
	}
	while (now() < t) {}
}

// ---- the kernel's own tick, 300 a second at whole multiples of its length on this very clock, holds the core for a tenth of a millisecond or two. Over the end of a faint pulse it made that one two to four times as long:
// 268 of the 269 faint pulses that were too long in ten minutes on an Ultra had a tick in them, and as the pulses creep along the ticks by 0.1 us a second, it came and went by the minute. So such a pulse waits, still dark,
// until the tick is past
static const ns TICK = 3333333, HELD = 200000;
static void beside_the_tick(ns lit)
{
	ns t = now(), end = t + lit + 10000, tick = end / TICK * TICK;
	if (tick > t && end - tick < HELD) while (now() < tick + HELD - lit) {}
}

int main(int n, char **v)
{
	if (n < 6) return 2;
	const double breath = atof(v[2]) * 1e9, low = atof(v[3]); const ns period = 1e9 / atof(v[4]); const pid_t by = atoi(v[5]);
	if (!(breath > 1e8) || !(low >= 0.05 && low < 1) || period < 500000 || period > 20000000) return 2;
	if ((lamp = open(v[1], O_WRONLY | O_CLOEXEC)) < 0) return 2;
	struct sigaction s = {.sa_handler = out}; sigfillset(&s.sa_mask); sigaction(SIGTERM, &s, 0); sigaction(SIGINT, &s, 0); sigaction(SIGHUP, &s, 0);
	prctl(PR_SET_PDEATHSIG, SIGTERM); if (getppid() != by) out(0);
	prctl(PR_SET_TIMERSLACK, 1);
	mlockall(MCL_CURRENT | MCL_FUTURE | MCL_ONFAULT);                      // (what it has used stays in memory: a console short of room would else have to fetch it from the card between two pulses)
	if (TURN()) { put('0'); return 3; }

	const ns start = now(), least = 8000, forget = 4 * period;     // (LEAST: the shortest pulse or gap worth making. FORGET: held up for longer than this, nothing is made good and it goes on from now)
	double asked = 0; ns given = 0, grid = start; unsigned k = 0;
#define LIGHT(at) (period * pow(low + (1 - low) * (0.5 - 0.5 * cos(2 * M_PI * fmod(((at) - start + period / 2) / breath, 1))), 2.2))   /* the light of the period that begins AT, by the eye's law */
	double light = LIGHT(grid);
	for (;;) {
		// dark: the next pulse begins where it stands in its period, later or earlier by what was given too much or too little. A period whose light was given already is left out
		ns on = grid + (ns)((period - light) / 2 + (given - asked));
		if (on > grid + period - least) { asked += light; grid += period; light = LIGHT(grid); continue; }
		until(on, 0); if (light < period / 4) beside_the_tick(asked + light - given);
		put('1'); ns lit = now(); NOTE(lit, 1);
		// lit: until all is given that is asked for up to the end of this period. A gap that would be too short is not made: the light stays on into the next period, and what is too much is counted there
		for (;;) {
			ns off = lit + (ns)(asked + light) - given; double next = LIGHT(grid + period); asked += light; grid += period;
			ns again = grid + (ns)((period - next) / 2); light = next;
			if (again - off < least) continue;
			until(off, off - lit < period / 4);
			break;
		}
		put('0'); ns t = now(); NOTE(t, 0); given += t - lit;
		if (t - grid > forget || given - asked > forget || asked - given > forget) { grid = t; asked = given; light = LIGHT(grid); }
		if (!(++k & 255) && getppid() != by) out(0);
	}
}
