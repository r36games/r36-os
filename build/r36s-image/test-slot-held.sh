#!/bin/bash
# Checked-against: overlay slot.sh write (own, free_, open_), apart.sh (the view of the drives a game gets that the console makes ready), usb-drive.sh give() (the games drive for a computer), test-slot-same.sh (the same small card in a file). 29 Dec 2026.
# NO OTHER PROGRAM KEEPS THE NEW SIDE OPEN. On an R36 Ultra a write ended with "already mounted or mount point busy": a game being made ready had begun while the new side was open and had taken a copy of it along. As root in a throwaway container with loop devices:
#   docker run --rm --privileged -v <this folder>:/s:ro -v <an empty folder>:/w debian:trixie bash /s/test-slot-held.sh /w          (R36_LIB=<folder>: another version's slot.sh and apart.sh, to see it fail)
# 1. a game being made ready (the console's own apart.sh) begins at each step of a write, by both roads, and lives on: the write ends well, that game never had the new side in sight, and nothing is left open
# 2. somebody has that drive open all the same: it is waited for, and named; in vain, the last word says what was refused, why and by whom, nothing is on trial, and the next write goes through
# 3. the games drive goes to a computer in the middle of a write: it is really closed        4. killed in the middle, all of it or only its main program: nothing stays behind for good        5. a system that cannot give a view: as before
set -u; H=$(cd "$(dirname "$0")" && pwd); LIB=${R36_LIB:-$H/overlay/usr/local/lib/r36}; W=${1:?an empty work folder}; bad=0; ok() { echo "ok   $*"; }; no() { echo "FAIL $*"; bad=1; }
for x in python3 mkfs.vfat e2fsck tune2fs sfdisk losetup findmnt ip pgrep; do command -v $x > /dev/null || { apt-get -qq update > /dev/null 2>&1; apt-get -qq install -y --no-install-recommends python3 dosfstools e2fsprogs fdisk util-linux mount procps iproute2 > /dev/null 2>&1; break; }; done
mount --make-rshared /   # (as systemd has it on a console: what is taken off there goes away in the views of others too. A container begins with a private one)
for i in $(seq 0 63); do [ -b /dev/loop$i ] || mknod /dev/loop$i b 7 $i; done   # (a container has only those that were there when it began)
# the card: BOOT, side a (only its place: this container's own / is the running system), side b, the games drive
C=$W/card.img; truncate -s 0 $C; truncate -s 3300M $C; printf 'label: dos\nlabel-id: 0x52365301\n2048,32M,c,*\n67584,1500M,83\n6211584,30M,83\n3139584,1500M,83\n' | sfdisk -q $C; L=$(losetup -Pf --show $C) || { echo 'NOT RUN: no loop device'; exit 2; }
for n in 1 2 3 4; do for i in 1 2 3 4 5 6 7 8 9; do [ -e /sys/class/block/$(basename $L)p$n ] && break; sleep .2; done; [ -b ${L}p$n ] || mknod ${L}p$n b $(tr : ' ' < /sys/class/block/$(basename $L)p$n/dev); mkdir -p /dev/disk/by-partuuid; ln -sf ${L}p$n /dev/disk/by-partuuid/52365301-0$n; done
mkfs.vfat ${L}p1 > /dev/null; mkfs.ext4 -q -F ${L}p3; mkdir -p /boot/firmware /games /opt/r36/{games/{_home,agame},pack,state} /opt/r36-update/{stage,link} /var/lib/r36 /etc/r36 /usr/local/lib/r36; mount ${L}p1 /boot/firmware; mount ${L}p3 /games; mkdir -p /boot/firmware/extlinux
{ echo 'DEFAULT a'; for l in a:02 b:04; do printf 'LABEL %s\n  LINUX /Image\n  APPEND root=PARTUUID=52365301-%s rw r36slot=%s\n' ${l%:*} ${l#*:} ${l%:*}; done; } > /boot/firmware/extlinux/extlinux.conf
for f in slot.sh slot-same.py try-init.sh system-folders saves-join.sh apart.sh; do [ ! -e $LIB/$f ] || cp $LIB/$f /usr/local/lib/r36/; done; echo 'r36slot=a r36guard=180' > $W/cmdline; echo 'R36 Games OS for r36s 0.3.17' > /etc/r36/version; echo menu1 > /opt/r36/games/_home/index.html; printf 'PARTUUID=52365301-02 / ext4 defaults 0 0\n' > /etc/fstab; [ -e /sbin/init ] || ln -s /bin/true /sbin/init
sed -i "s#/proc/cmdline#$W/cmdline#" /usr/local/lib/r36/slot.sh; SH=/usr/local/lib/r36/slot.sh; U=/opt/r36-update/stage/0.3.18; mkdir -p $U/{etc/r36,opt/r36/games/_home,usr/local/lib/r36}; echo 'R36 Games OS for r36s 0.3.18' > $U/etc/r36/version; echo menu2 > $U/opt/r36/games/_home/index.html; for f in slot.sh slot-same.py try-init.sh system-folders; do [ ! -e $LIB/$f ] || cp $LIB/$f $U/usr/local/lib/r36/; done
B4=${L}p4; DEV=$(printf ' %d:%d ' $((0x$(stat -c %t $B4))) $((0x$(stat -c %T $B4)))); LOG=/var/lib/r36/slot-log.txt; NOTE=/var/lib/r36/slot-writing-b
isopen() { local k; for k in 1 2 3 4 5 6 7 8 9 10; do [ -e /proc/fs/ext4/$(basename ${1:-$B4}) ] || return 1; sleep .2; done; }   # (the kernel's own list, whoever has it open)
trial() { sed -n 's/^r36try=//p' /boot/firmware/r36slot.txt; }; fresh() { printf 'r36good=a\nr36try=\nr36tries=0\n' > /boot/firmware/r36slot.txt; sed -i 's/^DEFAULT .*/DEFAULT a/' /boot/firmware/extlinux/extlinux.conf; : > $LOG; rm -f $W/at $W/now $W/begun $W/laid; }
# A MOMENT OF THE WRITE: a stand-in for one of its programs, first in its PATH, says that the moment has come and waits until the console, in its own view and not in the writer's, has done what the test wants then
mkdir -p /shim; for p in cp tar sync python3 e2fsck; do cat > /shim/$p <<X
#!/bin/bash
s=; case "$p \$*" in "cp "*-ax*) s=copy;; "python3 "*" fill "*) s=copy;; "tar "*-xpf*) s=files; : > $W/laid;; "sync ") [ ! -e $W/laid ] || s=close;; "e2fsck "*-fn*) s=check;; "python3 "*" laid "*) s=last;; esac
if [ -n "\$s" ] && [ "\$(cat $W/at 2>/dev/null)" = "\$s" ]; then rm -f $W/at; : > $W/now; for i in \$(seq 1 200); do [ -e $W/begun ] && break; sleep .1; done; fi
exec $(command -v $p) "\$@"
X
chmod +x /shim/$p; done
at() { echo $1 > $W/at; shift; ( for i in $(seq 1 1500); do [ -e $W/now ] && break; sleep .1; done; [ ! -e $W/now ] || "$@"; : > $W/begun ) & HELP=$!; }
w() { local t=$SECONDS; setsid env PATH=/shim:$PATH "$@" bash $SH write $U > $W/w 2>&1 & WR=$!; wait $WR 2> /dev/null; R=$?; [ -z "${HELP:-}" ] || { : > $W/now; wait $HELP; HELP=; }; SAID=$(grep -v '^pct ' $W/w | tail -1 | cut -c1-330); }
# THE GAME, begun the way the console begins it, with a stand-in for its program. gone: it has ended, and with it its view
printf '#!/bin/bash\ncase "$*" in *--input-type*) exit 0;; esac; exec -a a-game-being-made-ready sleep 900\n' > /opt/r36/a-node; chmod +x /opt/r36/a-node; : > /opt/r36/ultra-run.mjs
game() { ( setsid bash /usr/local/lib/r36/apart.sh /opt/r36 /opt/r36/games agame -- /opt/r36/a-node ultra-run.mjs agame > $W/apart.txt 2>&1 & ); local i; for i in $(seq 1 150); do pgrep -f '^a-game-being' > $W/game && return; sleep .1; done; echo "no game: $(tail -1 $W/apart.txt)" > $W/game; }
gone() { local i; pkill -KILL -f '^a-game-being'; for i in 1 2 3 4 5 6 7 8 9 10; do pgrep -f '^a-game-being' > /dev/null || break; sleep .1; done; }
sees() { grep -qsF "$DEV" /proc/$(cat $W/game)/mountinfo; }
echo '== 1. a game being made ready begins in the middle'
for r in whole same; do for s in copy files close last; do fresh; X=x=1; [ $r = same ] || X=R36_WHOLE=1; at $s game; w $X; t="$r, at \"$s\""
  G=$(cat $W/game 2>/dev/null); [ -n "$G" ] && [ -z "${G//[0-9]/}" ] && [ "$(readlink /proc/$G/ns/mnt)" != "$(readlink /proc/$$/ns/mnt)" ] || { no "$t: the test's own game did not begin: $G"; continue; }
  { [ $R = 0 ] && [ "$(trial)" = b ]; } && ok "$t: written, on trial" || no "$t: code $R, trial '$(trial)': $SAID"; sees && no "$t: the game has the new side in its sight" || ok "$t: the game never saw the new side"
  isopen && no "$t: the new side is still open" || ok "$t: the new side is closed"; [ ! -e $NOTE ] || [ $R != 0 ] || no "$t: the note that it is being written is still there"; gone; done; done
grep -q 'made the same' $LOG || [ ! -e $LIB/slot-same.py ] || no 'the second road was not taken'
echo '== 2. somebody has it open all the same'
# (in a view of its own, as a program of the console would: it opens the drive by itself, for so many seconds)
holds() { ( setsid unshare -m bash -c "mkdir -p /mnt/x; mount $B4 /mnt/x && exec -a somebody-else sleep $1" & ); local i; for i in $(seq 1 50); do pgrep -f '^somebody-else' > /dev/null && return; sleep .1; done; }; off() { pkill -KILL -f '^somebody-else'; sleep .5; }
fresh; holds 9; w x=1; [ $R = 0 ] && [ "$(trial)" = b ] && grep -q 'still open, waiting.*somebody-else' $LOG && ok 'from before the write, for 9 s: waited for, named in the log, then written' || no "waiting at the beginning: code $R: $SAID"; off
fresh; holds 900; w R36_OPEN_TRIES=2; [ $R = 1 ] && [ -z "$(trial)" ] && grep -q 'still open \[open in.*somebody-else' <<< "$SAID" && ok "for good: $SAID" || no "for good: code $R, trial '$(trial)': $SAID"; off
fresh; at check holds 9; w x=1; [ $R = 0 ] && [ "$(trial)" = b ] && grep -q 'does not open, waiting: mount: .*somebody-else' $LOG && ok 'at the last look, for 9 s: waited for, then written' || no "waiting at the last look: code $R: $SAID"; off
fresh; at check holds 900; w R36_OPEN_TRIES=2; [ $R = 1 ] && [ -z "$(trial)" ] && grep -q '^DEFAULT a' /boot/firmware/extlinux/extlinux.conf && grep -q "mount: /run/r36-slot-b: .*busy.*somebody-else" <<< "$SAID" && ok "at the last look, for good: $SAID" || no "at the last look, for good: code $R, trial '$(trial)': $SAID"
[ -e $NOTE ] && ok 'the note that this side is half written stays: nobody looks for saves on it' || no 'the note that this side is half written is gone'; off; fresh; w x=1; [ $R = 0 ] && [ "$(trial)" = b ] && ok 'and the next write goes through' || no "the write after it: code $R: $SAID"
echo '== 3. the games drive goes to a computer meanwhile'
fresh; give() { umount /games && ! isopen ${L}p3 && echo closed > $W/given || echo "still open" > $W/given; mount ${L}p3 /games; free > $W/lock; }; free() { flock -n /run/r36-other-side.lock true && echo free || echo held; }; rm -f $W/given $W/lock; at copy give; w x=1; [ "$(cat $W/given 2>/dev/null)" = closed ] && [ $R = 0 ] && ok 'taken off by the console, it is closed for the writer too' || no "the games drive: $(cat $W/given 2>/dev/null), code $R: $SAID"
# (shader-warm.sh stands back while that lock is held: it goes into the writer's own view with it, and is gone with the writer)
[ "$(cat $W/lock 2>/dev/null) $(free)" = 'held free' ] && ok 'the lock that says a write is on is held in the middle of it, and free afterwards' || no "the lock: $(cat $W/lock 2>/dev/null), afterwards $(free)"
echo '== 4. killed in the middle'
fresh; hit() { kill -KILL -- -$(pgrep -o -f "slot.sh write"); }; at files hit; w x=1; sleep 1; [ $R != 0 ] && [ -z "$(trial)" ] && ! findmnt -rno TARGET -S $B4 > /dev/null && ! isopen && [ -z "$(findmnt -rno TARGET | grep r36-slot)" ] && ok 'nothing of it is mounted or open any more, nothing is on trial' || no "killed: code $R, trial '$(trial)', $(findmnt -rno TARGET | grep r36-slot | tr '\n' ' ')$(isopen && echo open)"
fresh; w x=1; [ $R = 0 ] && [ "$(trial)" = b ] && ok 'and the next write goes through' || no "the write after a kill: code $R: $SAID"
# (only its main program: what link.mjs does to a write from a computer that takes longer than half an hour. What it had begun ends by itself, unseen in its view, and must keep neither the side nor the lock for good: with the writers up to 0.3.17 every later update was refused until the next restart)
fresh; hit1() { kill -KILL $(pgrep -o -f "slot.sh write"); }; at copy hit1; w R36_WHOLE=1; K=$R; sleep 1; fresh; w R36_OPEN_TRIES=20; [ $K != 0 ] && [ $R = 0 ] && [ "$(trial)" = b ] && ok 'only its main program killed: the next write waits for the rest of it to end, then goes through' || no "only its main program killed (code $K), the write after it: code $R: $SAID"
echo '== 5. no view of its own to be had'
printf '#!/bin/bash\nexit 1\n' > /shim/unshare; chmod +x /shim/unshare; fresh; w x=1; rm -f /shim/unshare; [ $R = 0 ] && [ "$(trial)" = b ] && ! isopen && ok 'written as before' || no "without a view: code $R: $SAID"
umount /games /boot/firmware; losetup -d $L; [ $bad = 0 ] && echo 'SLOT HELD TEST PASSED' || echo 'SLOT HELD TEST FAILED'; exit $bad
