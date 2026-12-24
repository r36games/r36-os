#!/bin/bash
# Checked-against: r36-home.service, r36-report-final.service, power-dark.py, launcher.mjs (it ends at once when told, the game behind it saves), the first R36 Ultra's log of 24 Dec 2026 (games drive gone, then "ENOENT" for the save). 24 Dec 2026
# SWITCHING OFF: the game saves while its drive is there. Our own unit files under a real systemd (Debian trixie's, as on the console) in a container, with a stand-in menu, game and report.
#   bash test-switch-off.sh     needs docker. SYSD = a folder with trixie's /usr, /etc and /var with systemd in it (made when it is not there)
set -u; H=$(cd "$(dirname "$0")" && pwd); O=$H/overlay; S=${SYSD:-$HOME/r36os-build/sysd}; W=$(mktemp -d); bad=0; ok() { if eval "$1"; then echo "ok   $2"; else echo "FAIL $2"; bad=1; fi; }
[ -e $S/usr/lib/systemd/system/multi-user.target ] || { mkdir -p $S; docker run --rm -v $S:/o debian:trixie sh -c "cp -a /usr /etc /var /o/"; docker run --rm -v $S/usr:/usr -v $S/etc:/etc -v $S/var:/var debian:trixie sh -c "apt-get -qq update && apt-get -qq install -y --no-install-recommends systemd systemd-sysv dbus python3" > $W/apt.txt 2>&1; }
[ -x $S/usr/bin/python3 ] && [ -x $S/usr/bin/systemctl ] || { echo "FAIL no systemd to test with"; exit 1; }
cat > $W/home.sh <<'X'
echo "start" >> /out/ev; . /run/t.env; python3 /t/game.py & exec python3 -c 'import signal,sys,time,os
signal.signal(signal.SIGTERM, lambda *a: sys.exit(0))
while not os.path.exists("/run/menu-ended"): time.sleep(.05)'
X
cat > $W/game.py <<'X'
import os, signal, subprocess, sys, time
save, mode = float(os.environ['SAVE']), os.environ['MODE']; told = [0]
def say(s): open('/out/ev', 'a').write('%s %.2f\n' % (s, time.time()))
def end(*a):
    if told[0]: return
    told[0] = 1; say('told')
    if mode == 'hang':
        while True: time.sleep(1)
    t = time.monotonic()
    while time.monotonic() - t < save: time.sleep(.05)
    try: f = open('/games/Saves/s', 'w'); f.write('kept'); f.flush(); os.fsync(f.fileno()); f.close(); say('saved')
    except OSError as e: say('LOST-%s' % type(e).__name__)
    os._exit(0)
signal.signal(signal.SIGTERM, end); time.sleep(2.5); say('asked')
if mode == 'menu': subprocess.run(['systemctl', '--no-block', 'poweroff']); told[0] = 1; open('/run/menu-ended', 'w'); os._exit(0)   # (the menu's own switch-off: it asks, and ends by itself)
if mode == 'again':
    if not os.path.exists('/run/once'): open('/run/once', 'w'); subprocess.run(['systemctl', '--no-block', 'restart', 'r36-home.service'])
    else: subprocess.run(['systemctl', '--no-block', 'poweroff'])
else: subprocess.run(['systemctl', '--no-block', 'poweroff'])
while True: time.sleep(.05)
X
printf 'import time\nopen("/out/ev","a").write("report %%.2f\\n" %% time.time()); time.sleep(6)\n' > $W/devreport.py
printf '#!/bin/sh\necho "dark $(date +%%s.%%N | cut -c1-13)" >> /out/ev; sleep 0.7\n' > $W/ultra-splash; chmod +x $W/ultra-splash
printf '[Mount]\nWhat=/drive\nWhere=/games\nType=none\nOptions=bind\n' > $W/games.mount
printf '[Unit]\nWants=games.mount r36-home.service r36-report-final.service\n' > $W/console.target
sed '/^Conflicts=/d; /^Before=/d' $O/etc/systemd/system/r36-home.service > $W/without.service; cp $O/etc/systemd/system/r36-home.service $W/with.service
go() { local n=$1 u=$2; D=$W/$n; mkdir -p $D/out $D/drive/Saves; : > $D/out/ev; chmod 666 $D/out/ev; chmod 777 $D/drive/Saves; U=/etc/systemd/system; L=/usr/local/lib/r36
  timeout 90 docker run --rm --cgroupns=private --cap-add SYS_ADMIN --cap-add SYS_BOOT --security-opt seccomp=unconfined --security-opt apparmor=unconfined --tmpfs /run --tmpfs /tmp --tmpfs $L --tmpfs /boot/firmware -e SAVE=$3 -e MODE=$4 -e container=docker \
    -v $S/usr:/usr -v $S/etc:/etc -v $S/var:/var -v $D/out:/out -v $D/drive:/drive -v $W:/t:ro -v $O:/ov:ro debian:trixie sh -c "mount -o remount,rw /sys/fs/cgroup; mkdir -p /games /run/systemd/system; cp /t/$u.service /run/systemd/system/r36-home.service
      cp /ov$U/r36-report-final.service /t/games.mount /t/console.target /run/systemd/system/; cp /t/home.sh /t/devreport.py /ov$L/power-dark.py $L/; mkdir -p /run/bin; cp /t/ultra-splash /usr/local/bin/ultra-splash; echo 'export SAVE=$3 MODE=$4' > /run/t.env
      [ $n != verify ] || { systemd-analyze verify /run/systemd/system/r36-home.service /run/systemd/system/r36-report-final.service > /out/verify 2>&1; echo exit \$? >> /out/verify; exit; }; exec /usr/lib/systemd/systemd --unit=console.target" > $D/log 2>&1; echo "off $(date +%s.%N | cut -c1-13)" >> $D/out/ev; }
at() { awk -v k="$1" '$1==k{print $2; exit}' $D/out/ev; }; took() { awk -v a="$(at $1)" -v b="$(at $2)" 'BEGIN{if (a == "" || b == "") print 999; else printf "%.1f", b - a}'; }; under() { awk -v a="$1" -v b="$2" 'BEGIN{exit !(a >= -0.2 && a < b)}'; }; starts() { grep -c '^start' $D/out/ev; }; kept() { [ "$(cat $D/drive/Saves/s 2>/dev/null)" = kept ]; }
go verify with 0 play; cat $D/out/verify; ok '! grep -vE "^exit 0|Transaction|not found|No such file|r36-setup" $D/out/verify | grep -q .' "systemd finds nothing wrong with the two unit files"
go before without .5 play; ok '! kept && [ -n "$(at asked)" ]' "WITHOUT the two lines: the drive goes first and the save is lost, as on the Ultra ($(tr '\n' ' ' < $D/out/ev))"
go short with .5 play; ok 'kept && [ $(starts) = 1 ]' "with them: a game that takes 0.5 s has its save on the drive, and nothing starts again ($(tr '\n' ' ' < $D/out/ev))"
ok 'under $(took asked told) 1.5' "the game is told at once ($(took asked told) s), not after the report's 6 s"; ok 'under $(took told dark) 3' "the off picture is shown once the menu has let go"
go long with 5.8 play; ok 'kept' "the longest save seen on a console, 5.8 s: on the drive"; go longer with 10 play; ok 'kept' "one of 10 s too"
go hang with 0 hang; ok 'under $(took asked off) 25 && [ $(starts) = 1 ]' "a game that hangs: the console is off after $(took asked off) s"
go menu-before without 0 menu; A=$(took asked off); go menu with 0 menu; B=$(took asked off); ok 'under $B $(awk -v a=$A "BEGIN{print a + 2}") && [ $(starts) = 1 ]' "from the menu: off after $B s, $A s without the lines; the menu does not start again"
go again with .5 again; ok '[ $(starts) = 2 ] && kept && [ $(grep -c ^dark $D/out/ev) = 1 ]' "the menu's own restart still starts it again, and shows no off picture"
[ $bad = 0 ] && echo "switching off: passed" || { echo "switching off: FAILED (kept in $W)"; exit 1; }
