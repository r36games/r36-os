# Checked-against: bg.sh, shader-warm.sh (both read this in), home.mjs (the first-run note), ultra-run.mjs sendKey (the last press). 20 Dec 2026
# WHEN BACKGROUND WORK HOLDS STILL (0.3.10). "Super slow" on a new card: the code cache, the startup picture and whole games run for their shaders all worked beside the first-run screens and the menu, for only a game counted as busy.
#   held     true while the first-run screens are up, or a button was pressed in the menu less than QUIET seconds ago
# A job that is running is PAUSED, not ended, so every quiet moment adds up and nothing begins again from its start (it is ended only for a game or for memory, as before).
# IT ALWAYS GETS DONE: for somebody who is never away for long, QUIET goes from 30 s to 10 s once work has been kept waiting for 10 minutes in all, and to 4 s after 30 minutes (HELDF counts it, across power-offs).
# Seconds since power-on, never the clock: the clock jumps when the Wi-Fi sets it. R36_BG_HOLD=0 switches all of it off.
HRUN=${R36_BG_RUN:-/run}; HELDF=${R36_BG_HELD:-/var/cache/r36/held-seconds}; HUP=${R36_BG_UPTIME:-/proc/uptime}; hold_n=0; hold_at=''
up_s() { local a; read -r a _ < "$HUP"; UP=${a%%.*}; }
held_total() { HT=0; [ -r "$HELDF" ] && read -r HT < "$HELDF"; case "$HT" in ''|*[!0-9]*) HT=0;; esac; }
held_total; hold_base=$HT
# AND WHILE THE CONSOLE IS HOT (24 Dec 2026: an Ultra stood at 71 to 73 C in its menu, on the charger, preparing games after an update): held above 60 C, with a charger in above 55 C, on again under 53 C (an Ultra on its charger idles at 51 to 52).
# The seconds kept waiting for heat do not count as somebody's presses.
HTEMP=${R36_BG_TEMP:-/sys/class/thermal/thermal_zone0/temp}; HPS=${R36_SW_PS:-/sys/class/power_supply}; hot_on=0
plugged() { local d t o; for d in "$HPS"/*; do t=''; o=0; [ -r "$d/type" ] && read -r t < "$d/type"; case "$t" in Mains|USB*) [ -r "$d/online" ] && read -r o < "$d/online"; [ "$o" = 1 ] && return 0;; esac; done; return 1; }
hot() { local t top; [ -r "$HTEMP" ] && read -r t < "$HTEMP"; case "${t:-}" in ''|*[!0-9]*) hot_on=0; return 1;; esac
  if [ $hot_on = 1 ]; then [ $t -lt $((${R36_BG_COOL:-53} * 1000)) ] && hot_on=0; elif [ $t -gt 55000 ]; then top=${R36_BG_HOT:-60}; plugged && top=${R36_BG_HOT_CHARGING:-55}; [ $t -gt $((top * 1000)) ] && hot_on=1; fi; [ $hot_on = 1 ]; }
held() { [ "${R36_BG_HOLD:-1}" = 0 ] && return 1; hot && { hold_at=''; return 0; }; local p q=30; up_s; [ -e "$HRUN/r36-first-run" ] && { hold_at=''; return 0; }
  [ -r "$HRUN/r36-last-press" ] && read -r p < "$HRUN/r36-last-press"; case "${p:-}" in ''|*[!0-9]*) hold_at=''; return 1;; esac
  HT=$((hold_base + hold_n)); [ $HT -ge 600 ] && q=10; [ $HT -ge 1800 ] && q=4
  if [ $((UP - p)) -lt "${R36_BG_QUIET:-$q}" ]; then [ -n "$hold_at" ] && hold_n=$((hold_n + UP - hold_at)); hold_at=$UP; [ $hold_n -ge 20 ] && { hold_base=$((hold_base + hold_n)); hold_n=0; echo $hold_base > "$HELDF" 2>/dev/null; }; return 0; fi
  hold_at=''; return 1; }
