#!/bin/bash
# Checked-against: overlay firstboot.sh, home.sh, menu-mend.sh, slot.sh (run to the byte, on a real loop disk with the card's four partitions, beside the real udev of the machine), r36-home.service (started again for ever),
# build/grow-vm (the same drive in the whole system, in the emulator: hours, the build computer). 28 Dec 2026.
# TWO FAULTS OF ONE NIGHT ON A REAL ULTRA: (A) the games drive was moved, the kernel did not take the new table, and the console went on with the old drive; (B) a menu file read wrong into memory, and a menu that died for ever.
#   sudo bash test-one-drive.sh OVERLAY [CASE...]      OVERLAY: a folder with usr/local/lib/r36 (this repo's overlay, or an older one: it must fail there). FROM=<older overlay> for "road". Needs root, util-linux, node, 700 MB of /dev/shm
# Everything is made in a folder of its own under /dev/shm and in a view of the drives of its own (unshare); nothing of the machine is mounted over or written
set -u; OV=$(readlink -f "${1:?the overlay}"); shift; FROM=${FROM:+$(readlink -f "$FROM")}
if [ -z "${T1D_IN:-}" ]; then T1D_IN=1 FROM=$FROM exec unshare -m --propagation private bash "$(readlink -f "$0")" "$OV" "$@"; fi
W=$(mktemp -d /dev/shm/one-drive.XXXXXX); I=$W/card.img; M=$W/m; D=; H=; bad=0; mkdir $M $W/ov $W/up; mount -t tmpfs tmpfs $W/ov; mkdir -p $W/ov/u/local/bin $W/ov/u/bin $W/ov/u/sbin $W/ov/w
# ONLY THE PROGRAMS THE DEVICES HAVE, every one of them (devices/<device>/programs.txt). 28 Dec 2026: the first 0.3.15.1 called resizepart, this test passed because its server has it, and no console does. Whatever is not on the list is gone in there (a
# program behind a listed name, as mawk behind awk, stays, and node, which a console keeps in /opt/r36). ALLPROGRAMS=1: as it was
LISTED=$W/names; python3 -I "$(dirname "$(readlink -f "$0")")/../check-programs.py" --names r36s r36-ultra rpi4 > $LISTED && [ -s $LISTED ] || { echo "no lists of the devices' programs (devices/<device>/programs.txt)"; exit 2; }
if [ -z "${ALLPROGRAMS:-}" ]; then { cat $LISTED; echo node; for x in $(cat $LISTED); do for d in bin sbin; do [ ! -L /usr/$d/$x ] || basename "$(readlink -f /usr/$d/$x)"; done; done; } | sort -u > $W/listed
  n=0; for d in bin sbin; do for x in /usr/$d/*; do [ ! -L /usr/$d ] || continue; y=${x##*/}; grep -qxF -- "$y" $W/listed || { mknod "$W/ov/u/$d/$y" c 0 0 && n=$((n + 1)); }; done; done; echo "$n programs of this machine that no console has are out of sight"; fi
# (a machine whose kernel has no utf8 table for FAT drives: the names here are plain, so the option is left out for our own mounts)
modprobe nls_utf8 2>/dev/null || { printf '#!/bin/bash\na=(); for x in "$@"; do a+=("${x/,iocharset=utf8/}"); done; exec /usr/bin/mount "${a[@]}"\n' > $W/ov/u/local/bin/mount; chmod 755 $W/ov/u/local/bin/mount; }
MB=2048; P1=8192; P2=$((P1 + 16 * MB)); P4=$((P2 + 160 * MB)); P3=$((P4 + 160 * MB)); N3=$((128 * MB)); ALL=$((P3 + N3 + 700 * MB))
say() { echo "$*"; }; ok() { if [ "$1" = 0 ]; then say "ok    $2"; else say "FAIL  $2"; bad=$((bad + 1)); [ ! -s $M/boot/firmware/r36-menu.txt ] || sed 's/^/        /' $M/boot/firmware/r36-menu.txt; fi; }
off() { local k; [ -z "$H" ] || { kill $H 2>/dev/null; wait $H 2>/dev/null; H=; }; for k in 1 2 3 4 5 6; do awk -v m="$M" 'index($5, m) == 1 {print $5}' /proc/self/mountinfo | sort -r | while read -r x; do umount "$x" 2>/dev/null; done; mountpoint -q $M || break; sleep .3; done; [ -z "$D" ] || { losetup -d $D; D=; sleep .3; }; }
trap 'off; umount $W/ov 2>/dev/null; rm -f $W/* 2>/dev/null; rmdir $W/m $W/ov $W/up $W 2>/dev/null' EXIT
# one start: the card goes in anew (what the kernel knew of it is gone), the system on side $1 is the root, the machine's own programs beside our folder
on() { local s=${1:-b} c="r36slot=${1:-b} ${2:-}" n; D=$(losetup --show -fP $I); udevadm settle -t 10; [ $s = a ] && n=2 || n=4; mount ${D}p$n $M || exit 1; for d in usr boot/firmware games run dev proc sys tmp; do mkdir -p $M/$d; done
  mount -t overlay overlay -o lowerdir=/usr,upperdir=$W/ov/u,workdir=$W/ov/w $M/usr; mkdir -p $M/usr/local/lib/r36 $M/etc/alternatives; mount --bind /etc/alternatives $M/etc/alternatives; mount --bind ${SYS:-$OV}/usr/local/lib/r36 $M/usr/local/lib/r36
  mount -t tmpfs tmpfs $M/run; mkdir -p $M/run/udev; mount --bind /run/udev $M/run/udev; mount --rbind /dev $M/dev; mount -t proc proc $M/proc; mount -t sysfs sysfs $M/sys; echo "$c" > $M/run/cmdline; mount --bind $M/run/cmdline $M/proc/cmdline
  mount ${D}p1 $M/boot/firmware; mount -t vfat -o noatime,umask=0022 ${D}p3 $M/games 2>/dev/null; true; }
A_programs() { local x; card; on b; for x in addpart delpart resizepart; do inn sh -c "command -v $x" > /dev/null; [ $? != 0 ]; ok $? "programs: $x is not there, as on a console"; done; inn sh -c 'command -v sfdisk && command -v python3 && command -v flock' > /dev/null; ok $? "programs: what they do have is there"; off; }
# a kernel that cannot be asked: nothing is copied, the drive goes on, start after start
A_cannot() { card; on b; printf '#!/bin/sh\nexit 1\n' > $W/ov/u/local/bin/python3; chmod 755 $W/ov/u/local/bin/python3; first > $W/said 2>&1; rm -f $W/ov/u/local/bin/python3; grep -q 'cannot be asked' $W/said; ok $? "cannot: it says so"; one cannot; has a.json first "cannot: the console goes on with its games drive"; [ "$(kernel)" = "$P3 $N3" ]; ok $? "cannot: the drive is as it was"; off; }
# a drive that has the whole card already: not a byte of the card's table changes, and what is on it stays
A_full() { local was; card; on b; first > /dev/null; echo mine > $M/games/Saves/real.json; sync; off; was="$(head -c 512 $I | sha256sum) $(cardsays)"; for k in 1 2; do on b; first | grep -q 'nothing to do'; ok $? "full: start $k has nothing to do"; has real.json mine "full: the save after start $k"; off; done; [ "$was" = "$(head -c 512 $I | sha256sum) $(cardsays)" ]; ok $? "full: the card's table is the same to the byte"; }
inn() { chroot $M /usr/bin/env -i PATH=/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin HOME=/root "$@"; }
# the card: BOOT, side a, side b, the games drive (128 MB) and 700 MB of nothing behind it
card() { local s; rm -f $I; truncate -s $((ALL * 512)) $I; printf 'label: dos\nlabel-id: 0x52365301\n%s,%s,c\n%s,%s,83\n%s,%s,c\n%s,%s,83\n' $P1 $((16 * MB)) $P2 $((160 * MB)) $P3 $N3 $P4 $((160 * MB)) | sfdisk -q $I
  D=$(losetup --show -fP $I); udevadm settle -t 10; mkfs.vfat -n BOOT ${D}p1 > /dev/null; mkfs.vfat -F 32 -n R36GAMES -i 52365303 ${D}p3 > /dev/null; for s in 2 4; do mkfs.ext4 -q -F -O ^metadata_csum_seed ${D}p$s; mount ${D}p$s $M
    mkdir -p $M/{etc/r36,var/lib/r36,var/cache/r36,opt/r36/pack,opt/r36/state,opt/r36/node/bin,opt/r36/games/_home,root,boot/firmware,games}; for d in bin sbin lib lib64; do ln -s usr/$d $M/$d; done; echo "R36 Games OS for r36-ultra 0.3.$s" > $M/etc/r36/version; cp /etc/passwd /etc/group $M/etc/
    printf 'PARTUUID=52365301-03 /games vfat noatime,umask=0022,nofail 0 0\n' > $M/etc/fstab; ln -s /usr/bin/node $M/opt/r36/node/bin/node; date > $M/opt/r36/state/.saves-moved; printf 'exit 0\n' > $M/opt/r36/ultra-run.mjs
    cat > $M/opt/r36/pack/launcher.mjs <<'J'
import {appendFileSync, writeFileSync} from 'node:fs'; const L = '/opt/r36/log.txt'; writeFileSync(L, '[launcher] start _home\n');
try { await import('../games/_home/home.mjs'); appendFileSync(L, '[home] ready\n'); setTimeout(() => {}, 60000); } catch (e) { appendFileSync(L, '[ultra-run] FAULT ' + e.name + ': ' + e.message + '\n'); process.exit(0); }
J
    mkdir -p $M/usr/local/lib $M/usr/sbin; cp -a $OV/usr/local/lib/r36 $M/usr/local/lib/r36; ln -s /bin/true $M/usr/sbin/init   # (seen only by the other side's look at it)
    { for k in $(seq 400); do echo "export const a$k = 'the menu, line $k';"; done; } > $M/opt/r36/games/_home/home.mjs; umount $M; done
  mount ${D}p1 $M; mkdir $M/extlinux; printf 'DEFAULT b\nLABEL a\n  APPEND root=PARTUUID=52365301-02 r36slot=a\nLABEL b\n  APPEND root=PARTUUID=52365301-04 r36slot=b\n' > $M/extlinux/extlinux.conf; printf 'r36good=b\nr36try=\nr36tries=0\n' > $M/r36slot.txt; umount $M
  mount ${D}p3 $M; : > $M/.r36games; mkdir "$M/System Volume Information" $M/Saves $M/Games; echo x > "$M/System Volume Information/IndexerVolumeGuid"; head -c 30000000 /dev/urandom > $M/Games/one.zip; echo first > $M/Saves/a.json; umount $M; off; }
first() { inn timeout 170 bash /usr/local/lib/r36/firstboot.sh; }
kernel() { echo "$(cat /sys/class/block/${D##*/}p3/start) $(cat /sys/class/block/${D##*/}p3/size)"; }; cardsays() { dd if=$I bs=512 count=1 status=none | od -An -tu4 -j486 -N8 | awk '{print $1, $2}'; }
one() { [ "$(kernel)" = "$(cardsays)" ]; ok $? "$1: the kernel and the card name the same games drive ($(kernel) | $(cardsays))"; }
hold() { python3 -c 'import sys,time; f=open(sys.argv[1],"rb"); time.sleep(float(sys.argv[2]))' ${D}p3 $1 & H=$!; sleep .5; }
has() { [ "$(cat $M/games/Saves/$1 2>/dev/null)" = "$2" ]; ok $? "$3"; }

A_plain() { card; on b; first; one plain; [ "$(kernel | cut -d' ' -f1)" != $P3 ]; ok $? "plain: the drive reaches the end of the card"; has a.json first "plain: the save is there"; cmp -s $M/games/Games/one.zip <(cat $M/games/Games/one.zip); echo later > $M/games/Saves/b.json; sync; off; on b; has b.json later "plain: a save made afterwards is there at the next start"; first | grep 'nothing to do' > /dev/null; ok $? "plain: the next start has nothing to do"; off; }
# the table is not taken: something keeps the old drive open all the time. A save is made in between
A_held() { card; on b; hold 170; first; one held; has a.json first "held: the console goes on with its games drive"; echo between > $M/games/Saves/b.json; sync; off; on b; has b.json between "held: THE SAVE MADE IN BETWEEN is there at the next start"; first; one "held, next start"; has b.json between "held: and still there when the drive has moved"; [ "$(kernel | cut -d' ' -f1)" != $P3 ]; ok $? "held: the next start did it"; off; }
A_short() { card; on b; ( sleep 1.5; exec python3 -c 'import sys,time
t=time.time()
while time.time()-t<14:
    try: f=open(sys.argv[1],"rb"); time.sleep(.4); f.close()
    except OSError: pass
    time.sleep(.1)' ${D}p3 ) & H=$!; first; one "opened now and then"; has a.json first "opened now and then: the save is there"; off; }
# the road of a console in somebody's hands: 0.3.13.1 (its own firstboot, twice), the update's first start, then three ordinary ones
A_road() { [ -n "$FROM" ] || { say "road: no FROM, left out"; return; }; card; SYS=$FROM; on b; first; first; echo mine > $M/games/Saves/real.json; sync; off; SYS=$OV; on b init=/usr/local/lib/r36/try-init.sh; first; one "road, the update's first start"; has real.json mine "road: the save after the update's first start"; echo two > $M/games/Saves/two.json; off
  for k in 1 2 3; do on b; first; one "road, restart $k"; has real.json mine "road: the save after restart $k"; has two.json two "road: the one made on the update's first start, after restart $k"; off; done; }
A_inplace() { card; on b; for f in $M/games/Games/one.zip $M/games/Saves/a.json; do rm -f $f; done; first; one inplace; [ "$(kernel)" = "$P3 $((ALL - P3))" ]; ok $? "inplace: a new card's drive grows where it is"; off; }

# the menu, started again for ever as systemd does it: at most $1 times, until it is up and has stayed. How many starts it took is in $W/starts
menu() { local p k; : > $W/said; for k in $(seq $1); do echo $k > $W/starts; ( exec setsid chroot $M /usr/bin/env -i PATH=/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin HOME=/root R36_MM_FB=/dev/null R36_MM_SPLASH='echo screen' R36_MM_WAIT=true timeout 60 bash /usr/local/lib/r36/home.sh ) >> $W/said 2>&1 & p=$!
    for i in $(seq 300); do kill -0 $p 2>/dev/null || break; grep -qs '^\[home\] ready' $M/opt/r36/log.txt && { sleep 23; break; }; sleep .1; done; grep -qs '^\[home\] ready' $M/opt/r36/log.txt && u=up || u=down; kill -- -$p 2>/dev/null; wait $p 2>/dev/null; [ $u = up ] && return 0; grep -q '^screen say stuck' $W/said && return 1; done; return 1; }
list() { ( cd $M && sha256sum ./opt/r36/games/_home/home.mjs ./opt/r36/pack/launcher.mjs ) > $W/list; mkdir -p $W/lib; cp -a $OV/usr/local/lib/r36/. $W/lib/; cp $W/list $W/lib/menu-files.txt; mount --bind $W/lib $M/usr/local/lib/r36; }
# byte 40 of the menu's file, in the card's image: a quote that is not one any more
where() { local b; b=$(debugfs -R "bmap /opt/r36/games/_home/home.mjs 0" ${D}p4 2>/dev/null | tr -d ' \n'); s=$(blockdev --getbsz ${D}p4); s=$(stat -f -c %S $M); at=$((P4 * 512 + b * s + 18)); }
put() { printf "$1" | dd of=$I bs=1 seek=$at conv=notrunc status=none; }
B_memory() { card; on b; list; where; [ "$(dd if=$I bs=1 skip=$at count=1 status=none)" = "'" ] || { ok 1 "memory: the byte was not found"; off; return; }; sync; put '#'; echo 3 > /proc/sys/vm/drop_caches; cat $M/opt/r36/games/_home/home.mjs > /dev/null; put "'"
  grep -q '#the menu' $M/opt/r36/games/_home/home.mjs; ok $? "memory: wrong in memory, right on the card"; menu 12; r=$?; ok $r "memory: the menu comes up by itself (start $(cat $W/starts))"; grep -q 'read wrong into memory, right on the card: ./opt/r36/games/_home/home.mjs' $M/boot/firmware/r36-menu.txt 2>/dev/null; ok $? "memory: BOOT/r36-menu.txt names the file"
  grep -qx 'r36try=' $M/boot/firmware/r36slot.txt; ok $? "memory: the sides are left alone"; [ ! -e $M/run/r36-menu-ends ]; ok $? "memory: the count begins again"; off; }
B_card() { card; on b; list; where; sync; put '#'; echo 3 > /proc/sys/vm/drop_caches; menu 12; [ $? = 1 ] && grep -q '^screen say stuck' $W/said; ok $? "card: the loop ends with words on the screen (start $(cat $W/starts))"; grep -q 'WRONG ON THE CARD: ./opt/r36/games/_home/home.mjs' $M/boot/firmware/r36-menu.txt 2>/dev/null; ok $? "card: BOOT/r36-menu.txt names the file"
  grep -qx 'r36try=a' $M/boot/firmware/r36slot.txt && grep -qx 'DEFAULT a' $M/boot/firmware/extlinux/extlinux.conf && grep -qx 'DEFAULT b' $M/boot/firmware/extlinux/good.conf; ok $? "card: the other side is what starts next, on trial"; off
  on a; list; menu 2; ok $? "card: the other side's menu is up"; inn bash /usr/local/lib/r36/slot.sh good > /dev/null; grep -qx 'r36good=a' $M/boot/firmware/r36slot.txt && grep -qx 'DEFAULT a' $M/boot/firmware/extlinux/extlinux.conf; ok $? "card: and it is kept"; off
  # the other side does not come up either: this side again, and it is not tried a second time
  on b; printf 'r36good=b\nr36try=\nr36tries=0\n' > $M/boot/firmware/r36slot.txt; list; menu 12; grep -qx 'r36try=' $M/boot/firmware/r36slot.txt && grep -q 'tried already' $M/boot/firmware/r36-menu.txt; ok $? "card: a side that was tried is not tried again"; grep -q '^screen say stuck' $W/said; ok $? "card: the words stay"; off; }
B_alone() { card; on b; list; where; sync; put '#'; echo 3 > /proc/sys/vm/drop_caches; dd if=/dev/zero of=${D}p2 bs=1M count=2 conv=notrunc status=none; menu 12; grep -q '^screen say stuck' $W/said; ok $? "alone: no other system: words on the screen"; grep -qx 'r36try=' $M/boot/firmware/r36slot.txt; ok $? "alone: the start file is left alone"; off; }
B_good() { card; on b; list; menu 3; ok $? "good: a sound menu is up at start $(cat $W/starts)"; [ ! -e $M/boot/firmware/r36-menu.txt ]; ok $? "good: nothing is said"; off; }
[ $# -gt 0 ] || set -- A_programs A_plain A_full A_cannot A_held A_short A_inplace A_road B_good B_memory B_card B_alone
for c in "$@"; do say "---- $c"; $c; done
[ $bad = 0 ] && say "one drive: all passed" || say "one drive: $bad FAILED"; exit $((bad > 0))
