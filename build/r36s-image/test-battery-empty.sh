#!/bin/bash
# Checked-against: kernel-patches/linux/0008 (its own rk817_bat_is_empty is compiled here as it stands, with a stand-in for the kernel around it), rk817_charger.c rk817_bat_calib_cap. 23 Dec 2026
# WHEN THE KERNEL BELIEVES A BATTERY IS EMPTY. One wrong reading never empties it and is always written down; a battery that really is empty is believed within seconds.   bash test-battery-empty.sh      (needs gcc)
set -euo pipefail; H=$(cd "$(dirname "$0")" && pwd); T=$(mktemp -d); P=$(ls $H/kernel-patches/linux/0008-*.patch)
tr -d '\r' < "$P" | sed -n 's/^+//p' | awk '/^#define LOW_READINGS/{on=1} on' | awk '{print} /^}/{exit}' > $T/f.c; grep -q 'rk817_bat_is_empty' $T/f.c || { echo "FAIL the function is not in $P"; exit 1; }
{ cat <<'C'
#include <stdio.h>
#include <stdbool.h>
static unsigned long jiffies; static int said, ignored; static char line[300];
#define msecs_to_jiffies(m) ((unsigned long)(m) * 3 / 10)
#define time_after_eq(a, b) ((long)((a) - (b)) >= 0)
struct rk817_charger { void *dev; int bat_voltage_min_design_uv, cur_avg_ua; bool plugged_in; unsigned int low_seen; unsigned long low_since; };
#define dev_info(d, ...) (said++, snprintf(line, sizeof line, __VA_ARGS__))
#define dev_warn(d, ...) (said++, snprintf(line, sizeof line, __VA_ARGS__))
#define dev_warn_ratelimited(d, ...) (ignored++, snprintf(line, sizeof line, __VA_ARGS__))
C
  cat $T/f.c; cat <<'C'
static int bad; static void ok(int c, const char *n) { printf("%s %s\n", c ? "ok  " : "FAIL", n); bad |= !c; }
static struct rk817_charger N(bool plug) { struct rk817_charger c = {0, 3000000, -640000, plug, 0, 0}; said = ignored = 0; return c; }
/* the monitor: the next look comes after 1 s while a low reading waits, else after 8 s */
static double empties(struct rk817_charger *c, int uv, int looks) { double t = 0; for (int i = 0; i < looks; i++) { if (rk817_bat_is_empty(c, uv, 1)) return t; double s = c->low_seen && c->low_seen < LOW_READINGS ? 1 : 8; t += s; jiffies += msecs_to_jiffies(s * 1000); } return -1; }
int main(void) { for (int w = 0; w < 2; w++) { jiffies = w ? (unsigned long)-600 : 5000; struct rk817_charger c = N(false); int hit = 0;
  for (int i = 0; i < 40; i++) { hit |= rk817_bat_is_empty(&c, i % 5 ? 3900000 : 2900000, 1); jiffies += msecs_to_jiffies(1000); } ok(!hit && said == 16, "one low reading in five, for 40 s: never empty, each one written down and each return");
  c = N(false); hit = 0; for (int i = 0; i < 20; i++) hit |= rk817_bat_is_empty(&c, 2900000, 1); ok(!hit, "twenty low readings in the same moment (a plug going in and out): not empty");
  c = N(false); double t = empties(&c, 2950000, 20); printf("     believed after %.0f s\n", t); ok(t >= 4 && t <= 5, "a battery that really is at 2.95 V: empty within 5 s"); ok(rk817_bat_is_empty(&c, 2950000, 1), "and it stays so"); ok(!rk817_bat_is_empty(&c, 3400000, 1) && !rk817_bat_is_empty(&c, 2900000, 1), "charged a little: from the start again");
  c = N(false); t = empties(&c, 0, 50); ok(t < 0 && ignored == 50 && !c.low_seen, "0 V while the console runs from the battery: not possible, never believed, written down");
  c = N(true); t = empties(&c, 2300000, 20); ok(t >= 4 && t <= 5, "2.3 V with a charger in (a flat battery): empty"); }
  return bad; }
C
} > $T/t.c; gcc -Wall -Wno-unused-value -o $T/t $T/t.c && $T/t && echo "empty battery: all passed" || { echo "empty battery: FAILED"; exit 1; }
