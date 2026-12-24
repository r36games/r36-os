#!/bin/bash
# Checked-against: build/doors-gate.sh (reads the runtime out of the image the same way, starts nothing on it), the runtime's games/_home/home.mjs (wPages: language, who, Wi-Fi, where), ultra_zone.mjs and its test, setup-import.py and
# wifi-import.py (what a card made with the desktop app gets, and where it is kept). 23 Dec 2026.
# THE FIRST START OF A FINISHED CARD, as somebody who bought it sees it. The image is only read.
# 1. Nobody's things are on it: no network, no name, no account, no profile, no setup note, no machine id, the clock on UTC. 2. The card's own menu, with nothing saved and no network, asks the language, who plays, the Wi-Fi and where it
#    is; the place chosen is the one the system is set to, by the card's own timeset.py. 3. The next start asks nothing.
#   NODE=<node 22> R36_RT=<ultra-run of the same commit, with out/x64 and node_modules> bash build/first-start-gate.sh IMAGE [PICTURES_FOLDER]      exit 1 on any failure
set -uo pipefail; I=$1; PF=${2:-}; N=${NODE:-node}; RT=${R36_RT:?the runtime with its PC build}; W=$(mktemp -d "${TMPDIR:-/tmp}/first-start.XXXXXX"); D=$(command -v debugfs || echo /usr/sbin/debugfs); P=$(command -v sfdisk || echo /usr/sbin/sfdisk); bad=0
SD="$("$P" -d "$I" 2>/dev/null)"; read -r S1 < <(awk -F'[=,]' '/1 :/{gsub(/ /,"");print $2; exit}' <<< "$SD") || true; read -r S < <(awk -F'[=,]' '/2 :/{gsub(/ /,"");print $2; exit}' <<< "$SD") || true
if [ -n "${S:-}" ]; then X="$I?offset=$((S*512))"; else X=$I; fi   # (a system partition by itself can be looked at too: then the BOOT drive is not)
names() { "$D" -R "ls -p $1" "$X" 2>/dev/null | awk -F/ '$6!="" && $6!="." && $6!=".." {print $6}'; }; text() { "$D" -R "cat $1" "$X" 2>/dev/null | tr -d '\0'; }; no() { echo "FIRST START FAIL $*"; bad=1; }
[ -n "$(text /etc/r36/version)" ] || { echo "FIRST START FAIL the system could not be read out of $I"; exit 1; }
for d in /etc/NetworkManager/system-connections /var/lib/iwd /var/lib/r36 /opt/r36/state; do l=$(names $d | tr '\n' ' '); [ -z "$l" ] || no "something is saved on the card already: $d has $l"; done
[ -z "$(text /etc/r36/name)" ] || no "the console has a name already"; [ -z "$(text /etc/machine-id | grep -v uninitialized)" ] || no "every console from this card would have the same machine id"
[ "$(text /etc/hostname)" = r36games ] || no "the host name is $(text /etc/hostname), not r36games"; text /etc/wpa_supplicant/wpa_supplicant-r36.conf | grep -qE '^ *(network|ssid|psk) *[={]' && no "a Wi-Fi network is on the card"
z=$("$D" -R "stat /etc/localtime" "$X" 2>/dev/null | sed -n 's/^Fast link dest: "\(.*\)"/\1/p'); case "$z" in */Etc/UTC|*/UTC) ;; *) no "the clock is set for ${z:-nowhere that can be read}, not UTC: the first start would not ask";; esac
if [ -n "${S:-}" ]; then for f in r36-setup.json r36-setup.done r36-wifi.json; do MTOOLS_SKIP_CHECK=1 mdir -b -i "$I@@$((S1*512))" "::/$f" >/dev/null 2>&1 && no "BOOT carries $f"; done; fi
[ $bad = 0 ] && echo "nobody's things: no network, name, account, profile or machine id; the clock on UTC"
mkdir -p $W/rt/games $W/rt/out $W/root/etc $W/root/usr/share/zoneinfo $W/state $W/pics; for d in settings kit lang vendor fonts; do "$D" -R "rdump /opt/r36/$d $W/rt" "$X" >/dev/null 2>&1; done; "$D" -R "rdump /opt/r36/games/_home $W/rt/games" "$X" >/dev/null 2>&1
for f in $("$D" -R "ls -p /opt/r36" "$X" 2>/dev/null | awk -F/ '$6 ~ /\.(mjs|json)$/ {print $6}'); do "$D" -R "dump /opt/r36/$f $W/rt/$f" "$X" 2>/dev/null; done; "$D" -R "dump /usr/local/lib/r36/timeset.py $W/timeset.py" "$X" 2>/dev/null
[ -s $W/rt/ultra-run.mjs ] && [ -s $W/rt/games/_home/home.mjs ] && [ -s $W/timeset.py ] || { echo "FIRST START FAIL the menu could not be read out of $I"; exit 1; }
for f in zone.tab tzdata.zi; do "$D" -R "dump /usr/share/zoneinfo/$f $W/root/usr/share/zoneinfo/$f" "$X" 2>/dev/null; done; for r in Etc Australia; do "$D" -R "rdump /usr/share/zoneinfo/$r $W/root/usr/share/zoneinfo" "$X" >/dev/null 2>&1; done
ln -s /usr/share/zoneinfo/Etc/UTC $W/root/etc/localtime; echo Etc/UTC > $W/root/etc/timezone; echo '{}' > $W/state/settings.json; ln -s "$(readlink -f $RT/out/x64)" $W/rt/out/x64; ln -s "$(readlink -f $RT/node_modules)" $W/rt/node_modules
export NODE_OPTIONS="--import=file://$RT/test_net_guard.mjs"   # (nothing here leaves this computer)
start() { local n=$1; shift; (cd $W/rt && env -u TZ R36_ROOT=$W/root ULTRA_TIMESET=$W/timeset.py R36_DATE=true R36_RTC_OUT=$W/rtc R36_BG_RUN=$W ULTRA_STATE_ROOT=$W/state ULTRA_SETTINGS=$W/state/settings.json ULTRA_RUN_PORT=9 ULTRA_STORE_PORT=9 ULTRA_LINK_STATE=/nonexistent ULTRA_DEVICE_FILE=/nonexistent ULTRA_BOOT=/nonexistent \
  R36_SETUP_MARK=/nonexistent ULTRA_WIFI_FAKE=1 ULTRA_WIFI_FAKE_ON= timeout 90 "$N" ultra-run.mjs _home --site=$W/rt/games --state=$W/state/_home --offscreen --size=720x720 --nosound "$@" > $W/$n.log 2>&1); }
# (23 Dec 2026, evening: B skips a question in the new menu, SPACE here; X was the old menu's)
start first --seconds=22 --keys='wait:6 ENTER:0.08 wait:2.5 ENTER:0.08 wait:3 SPACE:0.08 wait:2.5 ENTER:0.08 wait:2 ENTER:0.08 wait:3' --shot=$W/pics/1.png@5,$W/pics/2.png@7.5,$W/pics/3.png@10.5,$W/pics/4.png@13,$W/pics/5.png@15,$W/pics/6.png@20
grep -E "time zone|hints|\[home\] ready" $W/first.log | cut -c1-200; n=$(readlink $W/root/etc/localtime); case "$n" in /usr/share/zoneinfo/Australia/*) echo "the place chosen in the menu is the system's: ${n#/usr/share/zoneinfo/}";; *) no "choosing a place did not set the clock (it is ${n:-gone})";; esac
grep -qs '"ultra\.welcomed"' $W/state/_home/*.json || no "the first start did not finish"   # (the saved file itself: the engine's own cache beside it holds the menu's program, so the word was always found)
u=$(cd $W/pics && ls *.png 2>/dev/null | wc -l); q=$(cd $W/pics && sha256sum *.png 2>/dev/null | cut -c1-64 | sort -u | wc -l); [ "$u" = 6 ] && [ "$q" = 6 ] && echo "six different pictures: language, who plays, Wi-Fi, part of the world, city, the menu" || no "$u pictures, $q of them different: a question was not asked"
start second --seconds=9 --shot=$W/pics/7.png@7; grep -q "\[home\] ready" $W/second.log || no "the second start did not reach the menu"; grep -q "time zone" $W/second.log && no "the second start asks again"
[ -n "$PF" ] && mkdir -p "$PF" && cp $W/pics/*.png "$PF/"; [ $bad = 0 ] && echo "FIRST START GATE PASSED $(basename "$I")" || echo "FIRST START GATE FAILED $(basename "$I"): $W"; exit $bad
