#!/bin/bash
# Checked-against: overlay usb-drive.sh (locked, aside, mend: taken out of the file as they stand), fat-check.sh games, saves-join.sh locked, ultra-run/settings/profiles.mjs. 25 Dec 2026. On Linux with sudo (an arm64 computer):  bash build/test-drive-locked.sh
# A REAL FAT DRIVE THE KERNEL ITSELF HAS LOCKED: a file's chain is broken in the table, the file is read, Linux makes the drive read-only. Then the keeper's own functions, with the drive at /games in a name space of this test alone
set -u; H=$(cd "$(dirname "$0")" && pwd); L=$H/r36s-image/overlay/usr/local/lib/r36; [ "${IN:-}" = 1 ] || exec sudo -n env IN=1 unshare -m --propagation private bash "$0" "$@"
T=$(mktemp -d /tmp/locked-XXXX); fail=0; ok() { if eval "$1"; then echo "ok   $2"; else echo "FAIL $2"; fail=1; fi; }
mkdir -p /games /usr/local/lib/r36 $T/run $T/keep; mount --bind "$L" /usr/local/lib/r36 || exit 2
new() { umount /games 2>/dev/null; [ -z "${P:-}" ] || losetup -d $P 2>/dev/null; truncate -s 0 $T/i; truncate -s 200M $T/i; mkfs.vfat -F 32 -n R36GAMES $T/i > /dev/null; P=$(losetup -f --show $T/i); m; mkdir -p /games/Saves/main/kite /games/Saves/main/dustline /games/Movies; echo '{"level":3}' > /games/Saves/main/kite/localStorage.json; echo '{"best":7}' > /games/Saves/main/dustline/localStorage.json
  head -c 9000000 /dev/urandom > /games/Movies/film.mp4; head -c 3000000 /dev/urandom > /games/Movies/whole.mp4; sync; W=$(sha256sum < /games/Movies/whole.mp4); umount /games; python3 -I - $T/i <<'P'
import struct, sys
f = open(sys.argv[1], 'r+b'); b = f.read(512); spc, res, nf, fs, root = b[13], struct.unpack('<H', b[14:16])[0], b[16], struct.unpack('<I', b[36:40])[0], struct.unpack('<I', b[44:48])[0]; data = (res + nf * fs) * 512
def fat(c): f.seek(res * 512 + c * 4); return struct.unpack('<I', f.read(4))[0] & 0xfffffff
def rd(c): f.seek(data + (c - 2) * spc * 512); return f.read(spc * 512)
def find(c, n):
    d = rd(c)
    for i in range(0, len(d), 32):
        e = d[i:i + 32]
        if e[11] != 15 and e[:8].rstrip() == n: return struct.unpack('<H', e[26:28])[0] | struct.unpack('<H', e[20:22])[0] << 16
c = find(find(root, b'MOVIES'), b'FILM')
for _ in range(40): c = fat(c)
for k in range(nf): f.seek((res + k * fs) * 512 + c * 4); f.write(struct.pack('<I', 0))   # (the chain breaks in the middle: the next cluster is a free one)
f.seek(65); f.write(b'\1'); f.close()
P
  m; cat /games/Movies/film.mp4 > /dev/null 2>&1; }
m() { command mount -t vfat -o noatime,umask=0022,iocharset=utf8,flush $P /games; }
mount() { if [ "$*" = /games ]; then m; else command mount "$@"; fi; }; umount() { command umount "$@"; }; systemctl() { echo "systemctl $*" >> $T/said; }; say() { echo "$*" >> $T/said; }; gamebusy() { [ -e $T/playing ]; }; timeout() { shift; "$@"; }
mounted() { grep -q ' /games ' /proc/mounts; }; export R36_SAVES_ASIDE=$T/saves-locked R36_RUN_DIR=$T/run R36_FC_SAY=$T/fat.txt R36_FC_KEEP=$T/keep R36_FC_LOOK=$T/look R36_SJ_KEEP=$T/joined R36_SJ_HAD=$T/had
eval "$(sed -n '/^ASIDE=/,/^  else say .games drive: in use/p' $L/usb-drive.sh)"; NOW=100
new; ok locked 'the kernel has locked it: read only'; ok '! touch /games/x 2>/dev/null' 'nothing can be written'
touch $T/playing; mend; ok locked 'a game is open: nothing is touched'; rm $T/playing
mend; ok '! locked && mounted' 'mended while the console runs, and on again'; ok 'touch /games/x && rm /games/x' 'it can be written'; ok '[ "$(sha256sum < /games/Movies/whole.mp4)" = "$W" ]' 'the other film is as it was'; ok 'grep -q level /games/Saves/main/kite/localStorage.json' 'the saves too'; ok '[ -s $T/keep/saves.tar ]' 'and they were copied before the mending'; ok '[ ! -e $T/run/r36-drive-locked ] && [ ! -e $T/saves-locked ]' 'nobody had to be told'
# it cannot be mended: the checker does nothing three times
LKN=0 LKT=0; new; export R36_FC_FSCK=/bin/true; for i in 1 2 3; do NOW=$((NOW + 61)); mend; cat /games/Movies/film.mp4 > /dev/null 2>&1; done; NOW=$((NOW + 61)); mend
ok '[ "$(cat $T/run/r36-drive-locked 2>/dev/null)" = $T/saves-locked ]' 'three tries: the menu has its note'; ok 'grep -q level $T/saves-locked/main/kite/localStorage.json' 'the saves are on the system drive'; ok 'grep -q "try-restart.*r36-home" $T/said' 'and the menu starts again to use them'; ok 'mounted' 'the drive can still be read'
n=$(grep -c mending $T/said); NOW=$((NOW + 600)); mend; ok "[ \$(grep -c mending $T/said) = $n ]" 'no fourth try'
sleep 1; echo '{"level":9}' > $T/saves-locked/main/kite/localStorage.json; unset R36_FC_FSCK; umount /games; bash $L/fat-check.sh games $P > /dev/null; m; bash $L/saves-join.sh locked > /dev/null
ok 'grep -q "level\":9" /games/Saves/main/kite/localStorage.json' 'the drive is well again: what was played meanwhile is on it'; ok 'grep -q best /games/Saves/main/dustline/localStorage.json' 'what was not played is as it was'; ok '[ ! -e $T/saves-locked ] && [ -n "$(ls $T/joined)" ]' 'and nothing is thrown away'
umount /games; losetup -d $P; [ $fail = 0 ] && echo PASSED || { echo FAILED; tail -20 $T/said; cat $T/fat.txt; }; exit $fail
