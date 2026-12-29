#!/bin/bash
# Checked-against: overlay/usr/local/lib/r36/timeset.py and setup-import.py (0.3.7: "timezone" and "utc_time" from BOOT/r36-setup.json).
# THE TIME TEST, no real clock touched: a fake root with zoneinfo, stand-in date and hwclock that write what they were asked.
#   bash test-timeset.sh      exit 1 on any failure
set -u; D=$(cd "$(dirname "$0")" && pwd); L=$D/overlay/usr/local/lib/r36; T=$(mktemp -d); bad=0
ok() { if eval "$2"; then echo "ok   $1"; else echo "FAIL $1"; bad=1; fi; }
mkdir -p $T/root/usr/share/zoneinfo/Australia $T/root/usr/share/zoneinfo/Etc $T/root/etc $T/root/dev $T/bin
echo tz > $T/root/usr/share/zoneinfo/Australia/Sydney; echo tz > $T/root/usr/share/zoneinfo/Etc/UTC; ln -s /usr/share/zoneinfo/Etc/UTC $T/root/etc/localtime
printf '#!/bin/bash\necho "$*" >> %s/date.txt\n' $T > $T/bin/date; chmod +x $T/bin/*
E="R36_ROOT=$T/root R36_DATE=$T/bin/date R36_NOW=1797400000"
run() { env $E python3 -B $L/timeset.py "$@"; }
o=$(run --timezone Australia/Sydney); ok "time zone set: $o" '[ "$(readlink $T/root/etc/localtime)" = /usr/share/zoneinfo/Australia/Sydney ] && [ "$(cat $T/root/etc/timezone)" = Australia/Sydney ]'
o=$(run --timezone Mars/Olympus); r=$?; ok "an unknown zone is kept out (exit 2): $o" '[ $r = 2 ] && [ "$(readlink $T/root/etc/localtime)" = /usr/share/zoneinfo/Australia/Sydney ]'
o=$(run --utc_time 2026-12-17T09:30:00Z); ok "the clock goes forward from ISO 8601: $o" 'grep -qx -- "-u -s @1797499800" $T/date.txt'
o=$(run --rtc_write); ok "no RTC on the board: not written ($o)" 'grep -q "not written" <<< "$o"'
: > $T/date.txt
o=$(env R36_RTC_OUT=$T/rtc.txt $E python3 -B $L/timeset.py --utc_time 1797499900000); ok "epoch milliseconds, and the RTC written after: $o" 'grep -qx -- "-u -s @1797499900" $T/date.txt && [ "$(cat $T/rtc.txt)" = 1797499900 ]'
: > $T/date.txt; o=$(run --utc_time 1797300000); ok "never backwards (the time is behind now): $o" '[ ! -s $T/date.txt ] && grep -q kept <<< "$o"'
o=$(run --utc_time 12); r=$?; ok "nonsense is refused (exit 2): $o" '[ $r = 2 ] && [ ! -s $T/date.txt ]'
# setup-import.py with the desktop app fields
mkdir -p $T/boot $T/state $T/run $T/etcr; rm -f $T/root/etc/timezone; ln -sfn /usr/share/zoneinfo/Etc/UTC $T/root/etc/localtime; : > $T/date.txt
echo '{"version": 1, "name": "Test Ultra", "timezone": "Australia/Sydney", "utc_time": "2026-12-17T10:00:00Z"}' > $T/boot/r36-setup.json
o=$(env $E R36_BOOT=$T/boot R36_STATE=$T/state R36_RUN=$T/run R36_ETC=$T/etcr R36_SETUP_MARK=$T/state/mark.json python3 -B $L/setup-import.py)
ok "setup-import applies the time from the card: $(echo "$o" | tr '\n' ' ')" '[ "$(readlink $T/root/etc/localtime)" = /usr/share/zoneinfo/Australia/Sydney ] && grep -qx -- "-u -s @1797501600" $T/date.txt && grep -q "\"time\"" $T/boot/r36-setup.done'
# (28 Dec 2026) the zone that got lost: the start's own lines (setup.sh) take the last chosen one back; a console that has one and no copy keeps a copy; somebody who chose UTC stays on it
ok "a copy is kept with the console's own notes" '[ "$(cat $T/root/var/lib/r36/zone)" = Australia/Sydney ]'
sed -n '/^# THE TIME ZONE/,/^elif/p' $L/setup.sh > $T/zone.sh; start() { R36_ROOT=$T/root bash $T/zone.sh; }; at() { readlink $T/root/etc/localtime; }
ok "the lines are found" '[ "$(wc -l < $T/zone.sh)" -ge 4 ]'
ln -sfn /usr/share/zoneinfo/Etc/UTC $T/root/etc/localtime; start; ok "lost, on UTC: back" '[ "$(at)" = /usr/share/zoneinfo/Australia/Sydney ] && [ "$(cat $T/root/etc/timezone)" = Australia/Sydney ]'
rm -f $T/root/etc/localtime; start; ok "lost, no file at all: back" '[ "$(at)" = /usr/share/zoneinfo/Australia/Sydney ]'
rm -f $T/root/var/lib/r36/zone; start; ok "a zone and no copy yet: kept" '[ "$(cat $T/root/var/lib/r36/zone)" = Australia/Sydney ]'
run --timezone Etc/UTC > /dev/null; start; ok "UTC chosen by a person stays" '[ "$(at)" = /usr/share/zoneinfo/Etc/UTC ]'
rm -f $T/root/var/lib/r36/zone; start; ok "never chosen: stays, for the first start to ask" '[ "$(at)" = /usr/share/zoneinfo/Etc/UTC ] && [ ! -e $T/root/var/lib/r36/zone ]'
[ $bad = 0 ] && echo "timeset: all passed" || { echo "timeset: FAILED"; exit 1; }
