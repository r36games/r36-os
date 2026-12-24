#!/bin/bash
# Checked-against: bench/r36-kernel.sh (the same one-start way, for the measuring kernel; the two never touch each other's label), slot.sh and assemble.sh's boot.scr (DEFAULT, labels a and b, r36slot.txt: r36try and
# r36tries; our bootloader runs boot.scr first: bootcmd "bootmeth order script"), trial-dtb.sh. 23 Dec 2026.
# THE FAST SETTINGS, on a test card only. Two ways to start lie on BOOT. The PLAIN one (/Image, /dtb: graphics 480, memory 666) is the only one ever named as the usual start. The BEST one (trial-best: graphics
# 600 MHz, memory 786 MHz, the graphics' voltage by chip grade and the kernel that picks it) is asked for again at the end of every start that ended in order, each time for ONE start. So a best start that hangs,
# restarts by itself or is cut off is followed by a plain start with nobody doing anything: the bootloader counts the one try itself, even when the kernel never came up. Heat limits, battery care and the
# power off are as in every start.
#   r36-trial status             what runs now, what starts next, and what the best settings are set to
#   r36-trial best               the best settings, from the next start on (also after they were stopped)
#   r36-trial mem|gpu            the next start, and only that one: best without the faster memory | best without the faster graphics
#   r36-trial normal             the next start, and only that one: plain
#   r36-trial plain              plain from the next start on, until "best"
#   r36-trial back               (r36-trial-back.service, early in every start) the plain start is the next one again. Then: a file r36-trial.txt on BOOT with one of the five words asks for the next start, once
#                                (it becomes r36-trial-used.txt), for a console with no computer beside it
#   r36-trial end                (r36-trial-end.service, when a start ends in order) the best settings are asked for again. Not when the menu never came up, not after "plain", not after two bad ends in a row
# ONE CONSOLE (24 Dec 2026): what a console has shown about these settings says nothing about another one. BOOT/r36fast.txt holds a check number of the chip's own number, mixed with a word made up here: too short
# to get the number back from, and neither is ever logged or shown. The bootloader compares it before a fast start, and "back" at every start. Another console: plain, and the record begins again.
# If nothing starts at all: copy extlinux/good.conf over extlinux/extlinux.conf on BOOT, on any computer.
set -u; X=${R36_ROOT:-}; B=$X/boot/firmware; E=$B/extlinux/extlinux.conf; S=$B/r36slot.txt; V=$X/var/lib/r36; R=$X/run; MAXBAD=2
grep -qE -- '-TEST[0-9]*$' $X/etc/r36/version 2>/dev/null || { echo "not a test card"; exit 1; }
def() { sed -n 's/^DEFAULT \([a-z]*\).*/\1/p' "$E" | head -1; }
strip() { awk '/^LABEL /{skip=($2=="trial")} !skip' "$E"; }
put() { { echo "DEFAULT $1"; cat; } > "$E.new" && grep -q "^LABEL $1\$" "$E.new" && [ "$(grep -c '^LABEL ' "$E.new")" -ge 2 ] && sync "$E.new" && mv -f "$E.new" "$E" && sync "$B" || { rm -f "$E.new"; echo "BOOT was not changed"; exit 1; }; }
get() { sed -n "s/^$1=//p" "$S" 2>/dev/null | tr -d '\r' | tail -1; }
good() { local g; g=$(get r36good); [[ "$g" =~ ^[ab]$ ]] && echo "$g" || echo a; }
# the bootloader's own count of one try. "t" is ours: slot.sh's own tries are a and b, and are never touched here
tries() { printf 'r36good=%s\nr36try=%s\nr36tries=%s\n' "$(good)" "$1" "$2" > "$S.new" && sync "$S.new" && mv -f "$S.new" "$S" && sync "$B"; }
now() { sed -n 's/.*r36trial=\([a-z]*\).*/\1/p' $X/proc/cmdline; }
next() { [ "$(def)" = trial ] && sed -n 's/.*r36trial=\([a-z]*\).*/\1/p' "$E" | head -1 || echo normal; }
bad() { local n; n=$({ tr -cd 0-9 < "$V/best-bad"; } 2>/dev/null | head -c 3); echo "${n:-0}"; }
# read from the console itself, not from what was asked for: now/ceiling in MHz, and the shared supply's voltage
mhz() { local n; n=$(cat "$1" 2>/dev/null); echo $(( ${n:-0} / 1000000 )); }
speeds() { local g=$X/sys/class/devfreq/ff400000.gpu m=$X/sys/class/devfreq/dmc v=; for v in $X/sys/class/regulator/*/name; do [ "$(cat $v 2>/dev/null)" = vdd_logic ] && { v=$(cat ${v%name}microvolts 2>/dev/null); break; }; v=; done
  echo "graphics $(mhz $g/cur_freq)/$(mhz $g/max_freq) MHz memory $(mhz $m/cur_freq)/$(mhz $m/max_freq) MHz supply $(( ${v:-0} / 1000 )) mV"; }
# the same sum as boot.scr's: "r36salt=<word>\nserial#=<number>\n" and one zero byte, crc32, four bytes in hex without leading zeros
# (gzip ends with that crc32, low byte first: no python here, this runs early in every start)
chip() { local n; [ -r "$X/proc/device-tree/serial-number" ] || return 1; n=$(tr -d '\0\n ' < "$X/proc/device-tree/serial-number") 2>/dev/null && [ -n "$n" ] && [ -n "$1" ] && printf 'r36salt=%s\nserial#=%s\n\0' "$1" "$n" | gzip -c | tail -c 8 | head -c 4 | od -An -tx1 | awk '{for (i = 4; i; i--) { sub(/^0/, "", $i); printf("%s%s", $i, (i > 1 ? "-" : "\n")) }}'; }
F=$B/r36fast.txt; kept() { sed -n "s/^$1=//p" "$F" 2>/dev/null | tr -cd '0-9a-f-' | head -c 40; }
mine() { local s; s=$(kept r36salt); [ -n "$s" ] && [ -n "$(kept r36id)" ] && [ "$(chip "$s")" = "$(kept r36id)" ]; }
own() { local s i; s=$(od -An -N8 -tx1 /dev/urandom | tr -d ' \n'); i=$(chip "$s"); [ -n "$i" ] || { rm -f "$F"; return 1; }; printf 'r36salt=%s\nr36id=%s\n' "$s" "$i" > "$F.new" && sync "$F.new" && mv -f "$F.new" "$F" && sync "$B"; }
note() { logger -t r36-trial "$*" 2>/dev/null; true; }
arm() { local t=$1 s f k; mine || { echo "this console gives no number of its own, so the fast settings cannot be tied to it: plain"; return 1; }; s=$(sed -n 's/.*r36slot=\([ab]\).*/\1/p' $X/proc/cmdline); s=${s:-$(good)}
  { [ "$(def)" = "$s" ] || [ "$(def)" = trial ]; } && [[ "$(get r36try)" =~ ^t?$ ]] || { echo "an update or a measuring kernel is waiting for its start: start the console once first"; return 1; }
  f=$(strip | awk -v s="$s" '/^LABEL /{on=($2==s)} on' | sed -n 's#^ *FDT /dtb/##p' | head -1); [ -n "$f" ] && [ -s "$B/trial-$t/$f" ] && [ -s "$B/trial-best/Image" ] || { echo "no $t settings for this console's screen (${f:-none}) on this card"; return 1; }
  { strip | grep -v '^DEFAULT '; strip | awk -v s="$s" '/^LABEL /{on=($2==s); if (on) print "LABEL trial"; next} on' | sed -E "s#^( *LINUX) /Image *\$#\1 /trial-best/Image#; s#^( *FDT) /dtb/#\1 /trial-$t/#; s#^( *APPEND .*)#\1 r36trial=$t#"; } > "$E.t"
  grep -q "FDT /trial-$t/" "$E.t" && grep -q "LINUX /trial-best/Image" "$E.t" && grep -q "r36trial=$t" "$E.t" || { rm -f "$E.t"; echo "BOOT was not changed"; return 1; }
  tries t 1 || { rm -f "$E.t"; echo "BOOT was not changed"; return 1; }   # (first the count, then the name: a cut between the two leaves the plain start named)
  put trial < "$E.t"; rm -f "$E.t"; echo "the next start, and only that one, is: $t"; note "the next start is: $t"; }
disarm() { if [ "$(def)" = trial ]; then strip | grep -v '^DEFAULT ' > "$E.t"; put "$(good)" < "$E.t"; rm -f "$E.t"; fi; [ "$(get r36try)" != t ] || tries "" 0; }
choose() { mkdir -p $R $V; echo "$1" > $R/r36-trial-next; }   # (asked for in this start: its end leaves it as it is)
word() { case $1 in mem|gpu) choose $1; arm $1;; best) rm -f $V/best-off $V/best-bad; choose best; arm best;; normal) disarm; choose normal; echo "the next start is the plain one";;
    plain) mkdir -p $V; touch $V/best-off; disarm; choose normal; echo "plain from the next start on";; esac; }
case "${1:-status}" in
  status) T=$(now); echo "running ${T:-normal} next $(next) best $([ -e $V/best-off ] && echo off || { [ "$(bad)" -ge $MAXBAD ] && echo stopped || echo on; }) bad-ends $(bad) $(speeds)";;
  mem|gpu|best|normal|plain) word "$1" || exit 1;;
  back) mkdir -p $R $V
    # once in a start (/run is empty at every power on). The system may ask for this service again while it comes up: on 24 Dec it ran three times in two seconds, each later run took this start's own
    # best-open for a bad end of the one before, and would have undone what a word on BOOT had asked for
    [ ! -e $R/r36-trial-back ] || exit 0; T=$(now); W=$(get r36try)
    # a console this card has not met: nothing the other one did is counted, for or against. (Its own first start is plain: the bootloader saw it too)
    if ! mine; then disarm; W=; rm -f $V/best-open $V/best-bad $V/best-off; if own; then note "a console this card has not met: the record of the fast settings begins again"; else note "this console gives no number: the plain start only"; fi; fi
    # a fast start is open from here until it ends in order. One that was still open, or that the bootloader tried and that never got this far, ended badly
    if [ ! -e $R/r36-trial-judged ] && { [ -e $V/best-open ] || { [ "$W" = t ] && [ -z "$T" ] && [ "$(get r36tries)" = 0 ]; }; }; then echo $(( $(bad) + 1 )) > $V/best-bad; rm -f $V/best-open; note "a start with the fast settings did not end in order ($(bad) in a row)"; fi; touch $R/r36-trial-judged   # (the start before is judged once, even if this run is cut off here and the service runs again)
    disarm; [ -z "$T" ] || { echo "$T" > $V/best-open; note "this start is: $T; the next is the plain one unless this one ends in order"; }; sync -f $V 2>/dev/null
    # the graphics ceiling is device.json's (480): a start with the 600 MHz step reads a copy that says 600 (setup.sh, home.sh)
    case $T in best|mem) sed -E 's/("gpu_max_mhz": *)[0-9]+/\1600/' $X/etc/r36/device.json > $R/r36-trial-device.json;; *) rm -f $R/r36-trial-device.json;; esac
    if [ -f $B/r36-trial.txt ]; then W=$(tr -cd 'a-z' < $B/r36-trial.txt | head -c 8); mv -f $B/r36-trial.txt $B/r36-trial-used.txt && sync "$B" || exit 1; case $W in mem|gpu|best|normal|plain) word "$W";; *) note "r36-trial.txt says none of the five words";; esac; fi; touch $R/r36-trial-back; true;;
  end) rm -f $V/best-open; [ -e $R/r36-slot-good ] || { note "the menu never came up: the next start is the plain one"; exit 0; }
    [ "$(now)" != best ] || rm -f $V/best-bad
    [ ! -e $R/r36-trial-next ] || exit 0; [ ! -e $V/best-off ] || exit 0; [ "$(bad)" -lt $MAXBAD ] || { note "two bad ends in a row: plain until asked for"; exit 0; }
    arm best; sync -f $V 2>/dev/null; true;;
  *) echo "status | best | mem | gpu | normal | plain"; exit 2;;
esac
