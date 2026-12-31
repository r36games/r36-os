#!/bin/bash
# Checked-against: usb-drive.sh (the whole loop is run, not parts of it), report.txt of 20 Dec 2026 (an R36S on Windows: a new connection every 2, 3 or 4 rounds of the loop), 949b2a5 (the same on 17 Dec). 20 Dec 2026
#   bash test-usb-windows.sh [another usb-drive.sh]      R36_ONLY=<case>: one case
# A COMPUTER THAT TOOK THE WINDOWS LINK IS LEFT IN PEACE. The real script runs against a pretend console: its paths point into a folder, ip, ping, umount and the rest are stand-ins that write down what they were asked, and sleep and ping move
# a pretend clock. Windows takes the first configuration (RNDIS): the other link (NCM, for a console or a Mac) has no computer behind it, so nothing may be sent or set on it, round after round. 949b2a5 looked at the script's words and passed
# when 0c701a5 brought the loop back; this looks at what it does.
set -u; H=$(cd "$(dirname "$0")" && pwd); S=${1:-$H/overlay/usr/local/lib/r36/usb-drive.sh}; bad=0
ok() { if [ "$2" "$3" "$4" ]; then echo "ok   $1 ($2)"; else echo "FAIL $1: $2, wanted $3 $4"; bad=1; fi; }
run() { # $1 case  $2 how the far end behaves over pretend time (a bash line that knows $t)  $3 seconds  $4 a mark the stand-ins look at
  T=$(mktemp -d); G=$T/sys/kernel/config/usb_gadget/r36
  mkdir -p $T/bin $T/run $T/etc/r36 $T/games $T/proc $T/addr $T/sys/class/udc/u $T/sys/class/usb_role/x-usb-role-switch $T/sys/class/net/usb0 $T/sys/class/net/usb1 $G/functions/mass_storage.games/lun.0 $G/functions/ncm.play $G/functions/rndis.link $G/configs/c.1 $G/configs/c.2
  echo device > $T/sys/class/usb_role/x-usb-role-switch/role; echo u > $G/UDC; echo usb0 > $G/functions/rndis.link/ifname; echo usb1 > $G/functions/ncm.play/ifname; : > $G/functions/mass_storage.games/lun.0/file
  # one configuration: only its own link is there
  case "${R36_LAY:-}" in rndis) unlink $G/functions/ncm.play/ifname; rmdir $G/functions/ncm.play $G/configs/c.2;; ncm) unlink $G/functions/rndis.link/ifname; rmdir $G/functions/rndis.link $G/configs/c.2;; esac; [ -z "${R36_LAY:-}" ] || echo $R36_LAY > $T/etc/r36/usb-layout
  echo 0 > $T/clock; : > $T/did; echo '{}' > $T/etc/r36/device.json; echo "$2" > $T/world; echo "${3:-120}" > $T/end
  cat > $T/bin/tick <<'X'
#!/bin/bash
# the pretend clock: $1 hundredths on, then the far end does what it does
T=$(dirname "$(dirname "$0")"); c=$(( $(cat $T/clock) + $1 )); echo $c > $T/clock; t=$((c / 100)); echo "$t.$((c % 100 / 10))0 0" > $T/proc/uptime
state() { echo $1 > $T/sys/class/udc/u/state; }; bus() { mkdir -p $T/sys/kernel/debug/usb/ff300000.usb; printf 'DCFG=0x08200050, DCTL=0x00000200, DSTS=0x%08x\nDIEPMSK=0x0\n' $1 > $T/sys/kernel/debug/usb/ff300000.usb/state; }; link() { echo $1 > $T/sys/class/net/usb0/carrier; echo $2 > $T/sys/class/net/usb1/carrier; }; . $T/world; [ $t -lt $(cat $T/end) ] || touch $T/over
X
  cat > $T/bin/ping <<'X'
#!/bin/bash
T=$(dirname "$(dirname "$0")"); echo "ping $*" >> $T/did; case "$*" in *10.77.0.1*) [ -e $T/console ] && exit 0;; esac; $T/bin/tick 100; exit 1
X
  cat > $T/bin/sleep <<'X'
#!/bin/bash
T=$(dirname "$(dirname "$0")"); $T/bin/tick $(awk "BEGIN{print int($1*100)}"); [ ! -e $T/over ] || kill -TERM $PPID
X
  cat > $T/bin/ip <<'X'
#!/bin/bash
T=$(dirname "$(dirname "$0")"); case "$*" in *"addr show "*) cat $T/addr/${@: -1} 2>/dev/null; exit 0;; *"route show"*) exit 0;; "addr add "*) echo "inet $3" >> $T/addr/$5;; "addr del "*) : > $T/addr/$5;; "addr flush dev "*) [ -s $T/addr/$4 ] || exit 0; : > $T/addr/$4;; "link set "*) exit 0;; esac; echo "ip $*" >> $T/did
X
  printf '#!/bin/bash\n[ -e %s/playing ]\n' $T > $T/bin/pgrep
  # the pretend drive is really there or not: /proc/mounts says so, mount and umount change it, and a mount can be made to fail (mountbad: how many times)
  echo "/dev/fake $T/games vfat rw 0 0" > $T/proc/mounts; echo ${R36_MOUNTBAD:-0} > $T/mountbad
  printf '#!/bin/bash\nT=%s; echo "umount $*" >> $T/did; [ ! -e $T/busy ] || exit 1; : > $T/proc/mounts\n' $T > $T/bin/umount
  printf '#!/bin/bash\nT=%s; echo "mount $* at $(cut -d. -f1 $T/proc/uptime)" >> $T/did; n=$(cat $T/mountbad); [ $n -le 0 ] || { echo $((n - 1)) > $T/mountbad; echo "mount: $T/games: cannot open" >&2; exit 32; }; [ -s $T/proc/mounts ] && exit 32; [ -z "$(cat $T/sys/kernel/config/usb_gadget/r36/functions/mass_storage.games/lun.0/file)" ] || { echo "the computer still has it" >&2; exit 32; }; echo "/dev/fake $T/games vfat rw 0 0" > $T/proc/mounts\n' $T > $T/bin/mount
  for c in fsck.vfat logger nft; do printf '#!/bin/bash\necho "%s $*" >> %s/did\n' $c $T > $T/bin/$c; done; printf '#!/bin/bash\necho /dev/fake\n' > $T/bin/findmnt; for c in mountpoint sync blkid python3; do printf '#!/bin/bash\nexit 0\n' > $T/bin/$c; done; chmod +x $T/bin/*
  # (the script itself, its paths moved into the folder and nothing else; a pretend drive counts as one)
  sed -E -e "s#/usr/bin/python3#python3#g" -e "s#/bin/bash /usr/local/lib/r36/usb-role.sh#true#g" -e "s#(^|[^A-Za-z0-9_\$}./])/(sys|run|etc|games|proc)([/ )\"';]|\$)#\1$T/\2\3#g" -e 's#\[ -b "\$P" \]#[ -n "$P" ]#' $S > $T/s.sh
  [ -z "${4:-}" ] || touch $T/$4; PATH=$T/bin:$PATH $T/bin/tick 0
  ( cd $T; export PATH=$T/bin:$PATH R36_SYS=$T/sys R36_RUN_DIR=$T/run R36_PGREP=$T/bin/pgrep R36_UMOUNT=$T/bin/umount R36_UPTIME=$T/proc/uptime; exec timeout 150 bash $T/s.sh ) > $T/out 2>&1; [ -e $T/over ] || { echo "FAIL $1: the pretend time did not run out: $(tail -2 $T/out)"; bad=1; }; }
n() { grep -cE "$1" $T/did; }
on() { [ -z "${R36_ONLY:-}" ] || [ "$R36_ONLY" = $1 ]; }
here() { [ -s $T/proc/mounts ] && [ ! -e $T/run/r36-usb-drive ] && echo 1 || echo 0; }
WIN='if [ $t -ge 3 ]; then state configured; link 1 0; else state "not attached"; link 0 0; fi'
# (29 Dec 2026) a computer that sees the drive in the layout every card has: a Mac or Linux, on the NCM link. What the drive does when it is given and comes back is asked with this one
MAC='if [ $t -ge 3 ]; then state configured; link 0 1; else state "not attached"; link 0 0; fi'
# (29 Dec 2026) an update waits while a computer holds the drive: it comes back only when that computer has left it alone for 40 s, and is not given again before the cable was out
io() { echo "mkdir -p \$T/sys/class/block/fake; echo \"1 0 $1 0 1 0 $2 0 0 0 0\" > \$T/sys/class/block/fake/stat"; }
if on asked; then run asked "$MAC; $(io 100 200); [ \$t -lt 20 ] || touch \$T/run/r36-usb-drive-asked" 160; ok "asked for, and the computer does nothing with it: it comes back" $(here) -eq 1; ok "and is not given again with the cable still in" $(n "^umount") -eq 1; ok "said so in the log" $(n "^logger.*an update waits") -eq 1; fi
if on askedbusy; then run askedbusy "$MAC; $(io 100 '$((t / 10))'); [ \$t -lt 20 ] || touch \$T/run/r36-usb-drive-asked" 160; ok "asked for while the computer writes: it stays with the computer" $(here) -eq 0; fi
if on askedthen; then run askedthen "$MAC; $(io '$((t < 80 ? t : 80))' 5); [ \$t -lt 20 ] || touch \$T/run/r36-usb-drive-asked" 160; ok "asked for while the computer reads: it comes back 40 s after the last of it" $(here) -eq 1; ok "and not before that" $(sed -n 's/^mount .* at \([0-9]*\)$/\1/p' $T/did | tail -1) -ge 119; fi
if on notasked; then run notasked "$MAC; $(io 100 200)" 160; ok "not asked for: it stays with the computer" $(here) -eq 0; fi
if on layout; then
  # Use the service's own selector, with the version and board names the updater installs.
  source <(sed -n '/^usb_layout() {$/,/^}$/p' "$S")
  cfg=$(mktemp -d) || exit 1
  check_layout() { usb_layout "$cfg"; ok "$1" "$LAY/$PID" = "$2"; }
  echo '{"id":"r36s"}' > "$cfg/device.json"
  echo 'R36 Games OS for r36s 0.3.10-TEST3' > "$cfg/version"
  check_layout 'TEST3 without a test key' two/0x0104
  echo mock > "$cfg/test-key.pub"
  check_layout 'R36S TEST3 offers Windows one configuration' rndis/0x0105
  touch "$cfg/sshd_test"
  check_layout 'dedicated debug link stays as it was' two/0x0104
  unlink "$cfg/sshd_test"
  echo '{"id":"r36-ultra"}' > "$cfg/device.json"
  check_layout 'a mismatched board stays on two' two/0x0104
  echo 'R36 Games OS for r36-ultra 0.3.10-TEST3' > "$cfg/version"
  check_layout 'Ultra TEST3 stays on two' two/0x0104
  echo '{"id":"r36s"}' > "$cfg/device.json"
  for v in 0.3.10 0.3.10-TEST2 0.3.10-TEST4 0.3.10-TEST30; do
    echo "R36 Games OS for r36s $v" > "$cfg/version"
    check_layout "R36S $v retains the previous default" two/0x0104
  done
  echo 'R36 Games OS for r36s 0.3.10-TEST3' > "$cfg/version"
  echo ncm > "$cfg/usb-layout"; check_layout 'explicit NCM wins' ncm/0x0106
  echo two > "$cfg/usb-layout"; check_layout 'explicit dual configuration wins' two/0x0104
  echo unknown > "$cfg/usb-layout"; check_layout 'invalid option falls back safely' two/0x0104
fi
if on free; then run free "$WIN" 120; ok "Windows, the menu: it cannot see the drive, so the drive stays here" $(n "^umount") -eq 0; ok "Windows, the menu: and the console has it" $(here) -eq 1; ok "Windows, the menu: nothing sent on the unused link" $(n "^ping.*usb1") -eq 0; ok "Windows, the menu: the computer keeps one address" $(n "addr (add|del|flush).*usb0") -eq 1; fi
if on late; then run late 'if [ $t -lt 3 ]; then state "not attached"; link 0 0; elif [ $t -lt 14 ]; then state configured; link 0 0; else state configured; link 1 0; fi' 120; ok "Windows, known only after the drive was given: it comes back" $(here) -eq 1; ok "and is given no second time" $(n "^umount") -eq 1; fi
if on game; then run game "$WIN" 120 playing; ok "Windows, a game is open: nothing sent on the unused link" $(n "^ping.*usb1") -eq 0; ok "Windows, a game is open: nothing set on it either" $(n "addr (add|del|flush).*usb1") -eq 0; ok "Windows, a game is open: the drive stays with the console" $(n "^umount") -eq 0; ok "Windows, a game is open: one address" $(n "addr (add|del|flush).*usb0") -eq 1; fi
if on busy; then run busy "$MAC" 120 busy; ok "the drive is busy: asked for now and then, not every round" $(n "^umount") -le 6; ok "the drive is busy: still offered later" $(n "^umount") -ge 2; fi
if on reset; then run reset 'if [ $t -lt 3 ] || { [ $t -ge 40 ] && [ $t -lt 42 ]; }; then state default; link 0 0; else state configured; link 1 0; fi' 120; ok "a bus reset of 2 s is not an unplug: the drive is not taken" $(n "^fsck") -eq 0; ok "a bus reset of 2 s: the address stays" $(n "addr (add|del|flush).*usb0") -eq 1; fi
if on resetgame; then run resetgame 'if [ $t -lt 3 ] || [ $((t % 7)) -lt 1 ]; then state default; link 0 0; else state configured; link 1 0; fi' 120 playing; ok "resets every 7 s while a game is open: the address still stays" $(n "addr (add|del|flush).*usb0") -eq 1; ok "and nothing is sent on the unused link" $(n "^ping.*usb1") -eq 0; fi
if on unplug; then run unplug 'if [ $t -lt 3 ] || { [ $t -ge 40 ] && [ $t -lt 60 ]; }; then state "not attached"; link 0 0; else state configured; link 0 1; fi' 120; ok "unplugged and plugged in again: the drive comes back once" $(n "^fsck") -eq 1; ok "and is offered again" $(n "^umount") -eq 2; fi
if on console; then run console 'if [ $t -ge 3 ]; then state configured; link 0 1; else state "not attached"; link 0 0; fi' 40 console; c=0; [ "$(cat $T/run/r36-cable 2>/dev/null)" = device ] && c=1; ok "another console at the far end (it takes the NCM link): found" $c -eq 1; ok "and the games drive stays here" $(n "^umount") -eq 0; fi
if on mac; then run mac 'if [ $t -ge 3 ]; then state configured; link 0 1; else state "not attached"; link 0 0; fi' 60; ok "a Mac or Linux (the NCM link, nobody at 10.77.0.1): the drive is given" $(n "^umount") -eq 1; ok "a Mac or Linux: its address" $(n "addr add .*10.55.0.2/30 dev usb1") -eq 1; fi
# THE DRIVE COMES BACK (20 Dec 2026, an R36S after a game: "Games drive missing")
if on eject; then
  R36_MOUNTBAD=3 run eject 'if [ $t -lt 3 ]; then state "not attached"; link 0 0; else state configured; link 0 1; [ $t -ne 30 ] || : > "$T/sys/kernel/config/usb_gadget/r36/functions/mass_storage.games/lun.0/file"; fi' 90
  ok "eject, cable still in: failed mounts are retried" $(here) -eq 1
  ok "eject: the drive is not given back to the computer" $(n "^umount") -eq 1
fi
if on mountfails; then R36_MOUNTBAD=3 run mountfails 'if [ $t -lt 3 ] || [ $t -ge 40 ]; then state "not attached"; link 0 0; else state configured; link 0 1; fi' 90; ok "the cable out and the first three mounts fail: the drive is back all the same" $(here) -eq 1; fi
# the cable pulled on a console whose port goes on saying "configured" (an R36S: its cable signal says nothing): only the bus is quiet
if on quiet; then run quiet 'if [ $t -lt 3 ]; then state "not attached"; link 0 0; bus 0; else state configured; link 0 1; [ $t -lt 40 ] && bus 0x1200 || bus 0x1201; fi' 120; ok "the cable out, the port still says configured: the drive comes back" $(here) -eq 1; ok "and is not offered to nobody" $(n "^umount") -eq 1; fi
if on quietshort; then run quietshort 'if [ $t -lt 3 ]; then state "not attached"; link 0 0; bus 0; else state configured; link 0 1; [ $((t % 20)) -lt 5 ] && bus 0x1201 || bus 0x1200; fi' 120; ok "a computer whose bus rests for a few seconds keeps the drive" $(n "^fsck") -eq 0; fi
if on quietback; then run quietback 'if [ $t -lt 3 ]; then state "not attached"; link 0 0; bus 0; else state configured; link 0 1; if [ $t -ge 40 ] && [ $t -lt 90 ]; then bus 0x1201; else bus 0x1200; fi; fi' 160; ok "the cable back in after 50 s: the drive is offered again" $(n "^umount") -eq 2; fi
if on gone; then run gone 'state "not attached"; link 0 0; [ $t -ne 20 ] || : > $T/proc/mounts' 60; ok "the drive went away by itself, no computer in sight: it is put back" $(here) -eq 1; fi
if on flap; then run flap 'if [ $((t % 9)) -lt 5 ]; then state configured; link 0 1; else state default; link 0 0; fi; [ $t -lt 300 ] || { state "not attached"; link 0 0; }' 330; ok "a link that comes and goes every 9 s for 5 minutes: the drive is hardly ever given away" $(n "^umount") -le 1; ok "and it is with the console at the end" $(here) -eq 1; fi
if on slowflap; then run slowflap 'if [ $((t % 30)) -lt 25 ]; then state configured; link 0 1; else state default; link 0 0; fi; [ $t -lt 600 ] || { state "not attached"; link 0 0; }' 630; ok "one that drops every 30 s for 10 minutes: given a few times at most, with longer and longer waits" $(n "^umount") -le 4; ok "and it is with the console at the end" $(here) -eq 1; fi
if on forever; then R36_MOUNTBAD=9999 run forever 'if [ $t -lt 3 ] || [ $t -ge 40 ]; then state "not attached"; link 0 0; else state configured; link 0 1; fi' 160; ok "a drive that cannot be mounted: tried again and again" $(n "^mount") -ge 8; ok "said so in the log" $(n "^logger.*games drive") -ge 1; ok "but not every time" $(n "^logger.*not back") -le 6; fi
# ONE CONFIGURATION, either kind: the same promises, on the one link there is
for LAY in rndis ncm; do I=usb0; L='link 1 0'; [ $LAY = ncm ] && { I=usb1; L='link 0 1'; }; export R36_LAY=$LAY; UP="state configured; $L; bus 0x1200"; NO='state "not attached"; link 0 0; bus 0'
  if on onegap-$LAY; then
    run onegap-$LAY "case \$t in 0|1|2|35|36) $NO;; 5[0-8]) state suspended; link 0 0; bus 0x1201;; *) $UP;; esac" 70
    ok "$LAY alone, reset and suspend: the app link stays" $(n "addr (del|flush).*$I") -eq 0
    ok "$LAY alone, reset and suspend: the computer keeps the drive" $(n "^fsck") -eq 0
    ok "$LAY alone, reset and suspend: one address" $(n "addr add 10.55.0.2/30 dev $I") -eq 1
  fi
  if on onereplug-$LAY; then
    run onereplug-$LAY "case \$t in 0|1|2|3[5-9]) $NO;; *) $UP;; esac" 48
    ok "$LAY alone, unplug and plug in again: the drive came back" $(n "^fsck") -eq 1
    ok "$LAY alone, plug in again: the app link is back before the 30 s check" $(n "addr add 10.55.0.2/30 dev $I") -eq 2
  fi
  if on one-$LAY; then run one-$LAY "if [ \$t -ge 3 ]; then $UP; else $NO; fi" 200; ok "$LAY alone, a computer: the drive is given once" $(n "^umount") -eq 1; ok "$LAY alone: and never taken back" $(n "^fsck") -eq 0; ok "$LAY alone: the app link's address, once" $(n "addr add 10.55.0.2/30 dev $I") -eq 1; ok "$LAY alone: no address is ever taken away or moved" $(n "addr (del|flush).*$I") -eq 0; fi
  if on onegame-$LAY; then run onegame-$LAY "if [ \$t -ge 3 ]; then $UP; else $NO; fi" 200 playing; ok "$LAY alone, a game is open: another console is looked for a few times, then the computer is left in peace" $(n "^ping.*$I") -le 6; ok "$LAY alone, a game is open: the drive stays here" $(here) -eq 1; fi
  if on oneconsole-$LAY; then run oneconsole-$LAY "if [ \$t -ge 3 ]; then $UP; else $NO; fi" 60 console; c=0; [ "$(cat $T/run/r36-cable 2>/dev/null)" = device ] && c=1; ok "$LAY alone, another console: found" $c -eq 1; ok "$LAY alone, another console: the play link's address" $(n "addr add 10.77.0.2/24 dev $I") -eq 1; ok "$LAY alone, another console: the drive stays here" $(n "^umount") -eq 0; fi
  if on onequiet-$LAY; then run onequiet-$LAY "if [ \$t -lt 3 ]; then $NO; else $UP; [ \$t -lt 60 ] || bus 0x1201; fi" 120; ok "$LAY alone, the cable out: the drive comes back" $(here) -eq 1; fi
  unset R36_LAY; done
[ $bad = 0 ] && echo "usb on Windows: all passed" || { echo "usb on Windows: FAILED"; exit 1; }
