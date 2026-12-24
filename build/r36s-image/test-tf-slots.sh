#!/bin/bash
# Checked-against: overlay/usr/local/lib/r36/external.sh (the second TF slot as External storage), overlay/etc/udev/rules.d/
# 60-r36-external.rules, overlay/usr/local/lib/r36/hardware.py (ULTRA tf_slots 1, R36S tf_slots 2) and devices/test-hardware.py. 18 Dec 2026.
# THE TF SLOT TEST (17 Dec 20:34: the R36S has 2 TF slots, the Ultra 1). No real disk: a fake /sys/block per case and stand-in
# lsblk, findmnt, blkid, mountpoint, mount, fsck and df that answer for the case and write what they were asked.
#   bash test-tf-slots.sh      exit 1 on any failure
set -u; D=$(cd "$(dirname "$0")" && pwd); L=$D/overlay/usr/local/lib/r36; T=$(mktemp -d); bad=0; SYS=
ok() { if eval "$2"; then echo "ok   $1"; else echo "FAIL $1"; bad=1; fi; }
mkdir -p $T/bin $T/media
stub() { printf '#!/bin/bash\n%s\n' "$2" > $T/bin/$1; chmod +x $T/bin/$1; }
stub lsblk 'case "$*" in *PKNAME*/dev/mmcblk0p*) echo mmcblk0;; *PKNAME*/dev/mmcblk1p*) echo mmcblk1;; esac'
stub findmnt 'case "$*" in *" /") cat '$T'/rootdev;; *) cat '$T'/mounted 2>/dev/null;; esac'
stub blkid 'case "$*" in *TYPE*) cat '$T'/fstype;; *LABEL*) echo GAMES2;; esac'
stub mountpoint '[ -s '$T'/mounted ]'
stub mount 'echo "$*" >> '$T'/mount.txt; echo "${@: -2:1}" > '$T'/mounted'
stub umount 'echo "umount $*" >> '$T'/mount.txt; : > '$T'/mounted'
stub fsck 'exit 0'; stub df 'echo Avail; echo 1000'
blk() { mkdir -p $SYS/$1/device; echo $2 > $SYS/$1/device/type; }
reset() { SYS=$(mktemp -d -p $T sys.XXXX); : > $T/mount.txt; : > $T/mounted; echo vfat > $T/fstype; }
X() { env PATH=$T/bin:$PATH R36_SYSBLOCK=$SYS R36_EXTERNAL=$T/media/external R36_EXTERNAL_STATE=$T/state bash $L/external.sh "$@"; }
# the R36S: started from the card in slot 1 (mmcblk0), a second card in slot 2 (mmcblk1)
reset; blk mmcblk0 SD; blk mmcblk1 SD; echo /dev/mmcblk0p2 > $T/rootdev
o=$(X mount mmcblk1p1); ok "R36S: the card in the second slot is External storage ($o)" 'grep -q "vfat -o noatime,umask=0022,iocharset=utf8,flush /dev/mmcblk1p1 $T/media/external" $T/mount.txt && grep -q "\"mounted\":true" $T/state'
o=$(X mount mmcblk1p1); ok "R36S: mounted once, a second add event changes nothing" '[ $(wc -l < $T/mount.txt) = 1 ]'
o=$(X umount mmcblk1p1); ok "R36S: the card pulled out is dropped at once" 'grep -q "umount -l" $T/mount.txt && grep -q "\"mounted\":false" $T/state'
reset; blk mmcblk0 SD; blk mmcblk1 SD; echo /dev/mmcblk0p2 > $T/rootdev; X mount mmcblk0p3 >/dev/null
ok "R36S: the card we started from (its R36GAMES drive) is never External" '[ ! -s $T/mount.txt ]'
reset; blk mmcblk0 SD; blk mmcblk1 SD; echo /dev/mmcblk1p2 > $T/rootdev; X mount mmcblk1p3 >/dev/null; X mount mmcblk0p1 >/dev/null
ok "R36S started from slot 2: that card stays the system, the one in slot 1 is External" 'grep -q "/dev/mmcblk0p1 " $T/mount.txt && ! grep -q mmcblk1 $T/mount.txt'
reset; blk mmcblk0 SD; blk mmcblk1 SD; echo /dev/mmcblk0p2 > $T/rootdev; echo ntfs > $T/fstype; X mount mmcblk1p1 >/dev/null
ok "a file system we do not mount (ntfs) is left alone" '[ ! -s $T/mount.txt ]'
# the R36 Ultra: one TF slot (the card we started from) and the built-in eMMC
reset; blk mmcblk0 MMC; blk mmcblk1 SD; echo /dev/mmcblk1p2 > $T/rootdev; X mount mmcblk0p1 >/dev/null; X mount mmcblk1p3 >/dev/null; o=$(X state)
ok "Ultra: the eMMC (type MMC) and the only TF card are never External storage ($o)" '[ ! -s $T/mount.txt ] && grep -q "\"mounted\":false" <<< "$o"'
# the udev rule asks only for SD-type mmc cards with a file system we mount
R=$(grep -v "^#" $D/overlay/etc/udev/rules.d/60-r36-external.rules)
ok "the udev rule: SD-type mmcblk only, vfat/exfat/ext4, starts r36-external@" 'grep -qF "ATTRS{type}==\"SD\"" <<< "$R" && grep -qF "KERNEL==\"mmcblk[0-9]*\"" <<< "$R" && grep -qF "vfat|exfat|ext4" <<< "$R" && grep -qF "r36-external@%k.service" <<< "$R"'
# the slot count each board is known by: hardware.py's own table, and its fake-tree test
ok "hardware.py: the R36 Ultra has 1 TF slot, the R36S 2" 'grep -qF "ULTRA = {'"'"'tf_slots'"'"': 1" $L/hardware.py && grep -qF "R36S = {'"'"'tf_slots'"'"': 2" $L/hardware.py'
o=$(python3 -B $D/../../devices/test-hardware.py 2>&1); r=$?; ok "devices/test-hardware.py (slot counts read from the device tree): $(grep -c "^PASS" <<< "$o") passed" '[ $r = 0 ]'
[ $bad = 0 ] && echo "tf slots: all passed" || { echo "tf slots: FAILED"; exit 1; }
