#!/bin/bash
# At every start, before the menu: THE GAMES DRIVE REACHES THE END OF THE CARD. On the first start also the media folders and the language chosen in the app.
# (26 Dec 2026, seen on a real card: this was tried once, was put off by the folder Windows makes on every drive it sees, and wrote "done" all the same: 1 GB for good on a 32 GB card.) "Done" is now what
# the card says: the partition and the file system on it are looked at at each start, three numbers of the kernel and four bytes of the drive.
# NOTHING OF A PERSON'S IS EVER AT RISK. Only our own things on the drive (own): it is made new in its place, our films wait on the system drive meanwhile. Anything else on it: a second drive is made in the
# free part behind it, everything is copied there and compared, and one write of the card's first sector makes that the games drive. Before that write the old drive is whole, after it the new one is. That way
# the old drive's own room (1 GB on our cards) stays unused. Whatever fails, the drive is left as it is and the next start tries again.
# (28 Dec 2026, a real Ultra) ONE GAMES DRIVE, IN THE KERNEL AND ON THE CARD, AT EVERY MOMENT. The card's table was written first and the kernel told after; the kernel said no, because udev looks at a drive the moment a
# table is written, and the console went on with the old drive while the card named the new one: what was saved until the next start would have been out of sight. table() asks the kernel first, with the card locked
# against udev, and writes the card only when the kernel has taken it. If it does not, nothing has changed: the old drive goes on, and the next start copies again, with what was saved since.
set -u
V=/var/lib/r36; DONE=$V/resized; K=$V/media-keep; T=/run/r36-grow
say() { echo "r36 games drive: $*"; }
# the card the system runs from, and its third partition: from the kernel, never by a number or a name that a second card of ours has too. A system in the built-in storage has no such partition: nothing is done
P=; while read -r _ _ mm _ mp _; do [ "$mp" != / ] || P=$(readlink -f "/sys/dev/block/$mm"); done < /proc/self/mountinfo
S=; [ -n "$P" ] && [ -e "$P/partition" ] && [ -e "${P%[0-9]}3/partition" ] && S=${P%[0-9]}3; P3=/dev/${S##*/}; DISK=${S%/*}; DISK=/dev/${DISK##*/}
# (the start table names the games drive by its number, which a second card of ours has too: from here it is always the one beside the running system)
onto() { mount -t vfat -o "$(findmnt -sno OPTIONS /games)" "$P3" /games; }
here() { mountpoint -q /games && [ "$(findmnt -fno SOURCE /games)" = "$P3" ]; }
sizes() { END=$(<"${S%/*}/size"); START=$(<"$S/start"); SIZE=$(<"$S/size"); FS=$(od -An -tu4 -j32 -N4 "$P3" 2>/dev/null | tr -d ' '); [ -n "$FS" ] && [ "$FS" -gt 0 ] && [ "$FS" -le "$SIZE" ] || FS=$SIZE; ROOM=$((END - START - FS)); }
# (20 Dec 2026: about 45 s with nothing said. The loading screen puts the words up while this note is here, ultra-splash.c)
note() { grep -qs '"language": *"es' /boot/firmware/r36-settings.json /boot/firmware/r36-setup.json && echo es > /run/r36-first-note || echo en > /run/r36-first-note; }
# what is on it, without what computers leave on any drive they see: that is never a reason, and never copied
names() { ls -A /games 2>/dev/null | grep -vxE 'System Volume Information|\$RECYCLE\.BIN|\.Trash-[0-9]+|\.Trashes|\.fseventsd|\.Spotlight-V100|\.DS_Store|\._.*'; }
films() { (cd "$1" && find Movies Music -type f ! -name CREDITS.txt ! -name .credits.json 2>/dev/null | sort); }
# nothing but our note, our mark, and exactly the films and music .r36media lists (patch-image.sh MEDIA=). Empty folders do not count
own() { local n; while IFS= read -r n; do case $n in 'PUT YOUR GAMES HERE.txt'|.r36games|.r36media|Movies|Music) ;; *) [ -d "/games/$n" ] && [ -z "$(find "/games/$n" ! -type d 2>/dev/null | head -1)" ] || return 1;; esac; done < <(names)
  [ "$(films /games)" = "$(sort /games/.r36media 2>/dev/null)" ]; }
# our films on the system drive, one flat folder each: half a copy (part) or a whole one (ok). They go from there only when they are on the games drive
gone() { local d f; for d in $K/part $K/ok; do [ -d $d ] || continue; for f in $d/Movies/* $d/Movies/.credits.json $d/Music/* $d/Music/.credits.json $d/.r36media; do [ ! -f "$f" ] || rm -f "$f"; done; rmdir $d/Movies $d/Music $d 2>/dev/null; done; rmdir $K 2>/dev/null; [ ! -e $K ]; }
back() { [ ! -d $K/ok ] || { cp -r --preserve=timestamps $K/ok/. /games/ && sync -f /games; } || return 1; gone || :; }

# the kernel's own list of drives, one entry at a time (BLKPG in linux/blkpg.h): kpart add|del|resize START SIZE, in sectors. The programs that do this (addpart, delpart, resizepart) are NOT in our system: the first 0.3.15.1
# asked for them, and a new card kept its 1 GB (28 Dec 2026, the emulator). python3 is there. Taking off waits up to 15 s: somebody may have the drive open for a moment. The bytes: what linux/blkpg.h names, 152 and 24 long
kpart() { python3 -I -c '
import array, fcntl, os, struct, sys, time
op, start, size = {"add": 1, "del": 2, "resize": 3}[sys.argv[2]], int(sys.argv[3]) * 512, int(sys.argv[4]) * 512
p = array.array("B", struct.pack("@qqi64s64s4x", start, size, 3, b"", b"")); a = struct.pack("@iii4xQ", op, 0, len(p), p.buffer_info()[0])
fd = os.open(sys.argv[1], os.O_RDONLY | os.O_CLOEXEC); end = time.monotonic() + (15 if op == 2 else 0)
while True:
  try: fcntl.ioctl(fd, 0x1269, a); break
  except OSError as e:
    if time.monotonic() >= end: sys.exit("r36 games drive: the kernel: " + sys.argv[2] + ": " + str(e.strerror))
  time.sleep(0.25)' "$DISK" "$@"; }
# asked before a single file is copied: the size it has already, once more. A console whose kernel cannot be asked is left as it is, and never copies its drive again at every start for nothing
can() { [ -e "$S" ] && kpart resize "$START" "$SIZE"; }
# the table: the third partition at $1, $2 sectors long. kern: the kernel's; oncard: what the card's first sector says, read past the memory
oncard() { dd if="$DISK" bs=4096 count=1 iflag=direct status=none 2>/dev/null | od -An -tu4 -j486 -N8 | awk '{print $1, $2}'; }
kern() { [ "$(cat "$S/start" "$S/size" 2>/dev/null | paste -sd' ')" != "$1 $2" ] || return 0
  if [ "$(cat "$S/start" 2>/dev/null)" = "$1" ]; then kpart resize "$1" "$2"
  else [ ! -e "$S" ] || kpart del 0 0 || return 1; kpart add "$1" "$2"; fi
  [ "$(cat "$S/start" "$S/size" 2>/dev/null | paste -sd' ')" = "$1 $2" ]; }
table() { local was="$START $SIZE" now="$1 $2" ok=1
  [ "$(oncard)" = "$was" ] || { say "the card's table is not the one in use"; return 1; }
  udevadm settle -t 15; exec 8< "$DISK"; flock -w 30 8 || { exec 8<&-; return 1; }   # (udev leaves a disk alone while somebody holds its lock: systemd.io/BLOCK_DEVICE_LOCKING)
  dd if="$DISK" of=/run/r36-table bs=512 count=1 status=none
  if kern $now; then echo "$1,$2" | sfdisk -q --no-reread --no-tell-kernel -N 3 "$DISK"; blockdev --flushbufs "$DISK"
    if [ "$(oncard)" != "$now" ]; then ok=0; [ "$(oncard)" = "$was" ] || dd if=/run/r36-table of="$DISK" bs=512 count=1 conv=notrunc,fsync status=none; kern $was; fi
  else ok=0; kern $was; fi
  exec 8<&-; [ $ok = 1 ]; }

# A partition that begins somewhere else goes and comes back as a new one, and systemd then takes off whatever is on /games, also what was put there a moment ago: so it is let come to rest first, and looked at once more (seen in the emulator)
on_again() { local k; udevadm settle -t 15; for k in 1 2 3; do here || onto; sleep 1; here && return 0; done; return 1; }
make_new() { mkfs.vfat -F 32 -n R36GAMES -i 52365303 "$P3" > /dev/null && blockdev --flushbufs "$P3" && on_again || return 1
  : > /games/.r36games; printf 'Put your own games here.\r\nEach game is a folder with an index.html, or a .zip of one.\r\n' > "/games/PUT YOUR GAMES HERE.txt"; back && sync -f /games && rm -f $V/games-new && sync -f $V; }
new_in_place() { local n
  gone; if [ -e /games/.r36media ]; then n=$(du -sm /games/Movies /games/Music 2>/dev/null | awk '{t+=$1}END{print t+0}'); [ $(($(df -Pm $V | awk 'NR==2{print $4}') - n)) -gt 300 ] || { say "no room for our films meanwhile"; return 1; }
    mkdir -p $K/part; for n in Movies Music .r36media; do [ ! -e /games/$n ] || cp -r --preserve=timestamps /games/$n $K/part/ || return 1; done; sync -f $K; mv $K/part $K/ok; sync -f $K; fi
  umount /games || return 1; echo 1 > $V/games-new; sync -f $V
  [ $((END - START - SIZE)) -le 0 ] || table $START $((END - START)) || say "the table was not changed"
  make_new; }

new_behind() { local at n used e l= ok=0 fp
  at=$(((START + FS + 8191) / 8192 * 8192)); n=$((END - at)); used=$(df -Pk /games | awk 'NR==2{print $3 * 2}')
  [ $n -gt $((FS + 131072)) ] && [ $n -gt $((used + used / 8 + 131072)) ] || { say "not enough room behind it"; return 1; }
  mount -o remount,ro /games || { say "in use"; return 1; }
  far $used & fp=$!
  mkdir -p $T; l=$(losetup --show -f -o $((at * 512)) --sizelimit $((n * 512)) "$DISK") && mkfs.vfat -F 32 -n R36GAMES -i 52365303 -h $at "$l" > /dev/null && mount -t vfat -o noatime,umask=0022,iocharset=utf8 "$l" $T && {
    ok=1; while IFS= read -r e; do cp -r --preserve=timestamps "/games/$e" $T/ || { ok=0; break; }; done < <(names); sync -f $T; umount $T || ok=0; blockdev --flushbufs "$l"; }
  # read back from the card and compared, every file
  [ $ok = 0 ] || { ok=0; mount -t vfat -o ro,iocharset=utf8 "$l" $T && { [ "$(ls -A $T | sort)" = "$(names | sort)" ] && ok=1; while IFS= read -r e; do diff -rq "/games/$e" "$T/$e" || { ok=0; break; }; done < <(names); umount $T; }; }
  [ -z "$l" ] || losetup -d "$l"; sync; blockdev --flushbufs "$DISK"
  kill $fp 2>/dev/null; echo 99 > /run/r36-grow.pct
  [ $ok = 1 ] && umount /games || { say "left as it is"; mount -o remount,rw /games; return 1; }
  table $at $n || say "the table was not changed: the old drive goes on, tried again at the next start"
  on_again || say "seen at the next start"; }
# how far it is, for the loading screen (ultra-splash.c): the sectors written to the new drive, then the ones read back from it
far() { local d r w p; while sleep 1; do d=$(losetup -nO NAME -j "$DISK" 2>/dev/null | tail -1); read -r _ _ r _ _ _ w _ 2>/dev/null < "/sys/block/${d##*/}/stat" || continue; p=$((w * 65 / ($1 + 1))); r=$((r * 35 / ($1 + 1))); echo $(((p > 65 ? 65 : p) + (r > 33 ? 33 : r))) > /run/r36-grow.pct; done; }

if [ -n "$S" ]; then
  if mountpoint -q /games && ! here; then say "$(findmnt -fno SOURCE /games) is another card's"; umount /games; fi
  mountpoint -q /games || onto 2>/dev/null
  # the power went while the drive was made new: it held nothing of anybody's then, and is made again unless somebody has put something on it since
  if [ -e $V/games-new ]; then note; if here && ! own; then rm -f $V/games-new; elif ! mountpoint -q /games || { here && umount /games; }; then make_new; fi; fi
  if here; then
    [ ! -d $K ] || back; sizes
    # (a new system's first start on trial has 180 s to its menu, slot.sh: the drive waits for the start after it)
    if [ $ROOM -le 131072 ]; then say "$((FS / 2048)) MB, up to the end of the card: nothing to do"
    elif ! grep -q try-init.sh /proc/cmdline && { can || { say "$((FS / 2048)) MB: the kernel cannot be asked, left as it is"; false; }; }; then
      say "$((FS / 2048)) MB, and the card has room for $(((END - START) / 2048)) MB"
      if own; then note; new_in_place; else echo 0 > /run/r36-grow.pct; note; new_behind; fi
      mountpoint -q /games || onto; sizes; here && say "now $((FS / 2048)) MB"
    fi
  fi
fi
rm -f /run/r36-first-note /run/r36-grow.pct
[ ! -e $DONE ] || { echo 2 > /run/r36-stage; exit 0; }
# ---- the first start only ----
# the Media folders on the games drive (the library service indexes these and the same folders on External storage)
# (the drive is FAT: names are not case-sensitive, so a card made with the older lower-case folders keeps them)
mountpoint -q /games && mkdir -p /games/Movies /games/Music /games/Photos /games/Screenshots /games/Saves 2>/dev/null
# the language the R36 desktop app chose before the card went in (BOOT/r36-settings.json {"language": "es-419"}, docs/language.md):
# put into settings.json now, so the very first screen is in that language. ultra-run reads the same file at every start (lang/index.mjs
# fromCard) and takes it again only when the file is newer than access.langBoot, so a choice made later in Settings stays.
python3 - /boot/firmware/r36-settings.json "${R36_OS_ROOT:-}/opt/r36/state/settings.json" <<'LANG' || true
import json, os, sys
src, dst = sys.argv[1], sys.argv[2]
try: lang = str(json.load(open(src)).get('language', '')).strip().replace('_', '-').lower(); at = int(os.stat(src).st_mtime * 1000)
except Exception: sys.exit(0)
lang = {'en': 'en', 'es': 'es-419'}.get(lang[:2])
if not lang: sys.exit(0)
try: s = json.load(open(dst))
except Exception: s = {}
a = s.setdefault('access', {})
if at > int(a.get('langBoot') or 0):
  a['lang'], a['langBoot'] = lang, at
  os.makedirs(os.path.dirname(dst), exist_ok=True); open(dst + '.new', 'w').write(json.dumps(s, indent=1)); os.replace(dst + '.new', dst)
LANG
mkdir -p $V; mountpoint -q /games && touch $DONE; sync   # (the drive was not there: looked at again at the next start)
echo 2 > /run/r36-stage   # (loader: the card is ready)
