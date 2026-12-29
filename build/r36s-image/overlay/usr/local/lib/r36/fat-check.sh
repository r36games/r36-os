#!/bin/bash
# Checked-against: assemble.sh (fstab: -01 /boot/firmware, -03 /games, both vfat, pass 0), slot.sh (GUARD=180: no menu by then and the console goes back; EXT, good.conf and ST on BOOT say which side starts), usb-drive.sh back(), dosfstools 4.2, an R36S on 0.3.11. 25 Dec 2026.
# A FAT DRIVE THAT WAS NOT CLOSED IS CHECKED BEFORE IT IS USED. A console switched off by its switch leaves both drives open. Nothing looked at them at the next start: the kernel said "Please run fsck", met the
# broken chain about 20 s later ("deleting FAT entry beyond EOF") and locked the drive, so no game could save until somebody mended the card on a computer, at every start again.
#   fat-check.sh start           BOOT, then the games drive, before either is mounted (r36-fat-check.service). A drive that was closed costs one read of a few bytes
#   fat-check.sh games DEVICE    the games drive alone (nothing calls it yet: usb-drive.sh back() runs the checker itself)
# BOOT: only what cannot touch a file is mended (the mark, the free count, lost clusters). Damage in a file there stays, and is said: extlinux.conf, good.conf and r36slot.txt decide which side starts.
#   (26 Dec) But a file nobody starts from and nobody misses is cut where it breaks, when it is the only damage there is: the start reports (devreport.py writes them at every start) and the .new a switch of sides had not finished. Left as it
#   was, one report cut by the power switch made BOOT read only at every start: no update could be taken, and a trial could not get its second start.
# GAMES: mended whole. A file whose chain is broken is cut where it breaks, as every checker does; before that Saves is copied to /var/lib/r36/saves-before-check (one copy, the last one).
# TIME: LIMIT seconds for both together. Nothing is written until the look is over, and mending starts only with three times the look's own time left. Out of time: mounted as it is, and said. What it did: /run/r36-fat-check.txt and the kernel's log.
#   Tests: R36_FC_BOOTP and R36_FC_GAMESP (files or devices), R36_FC_LIMIT, R36_FC_SAY, R36_FC_KEEP, R36_FC_FSCK, R36_FC_LOOK
set -u; export PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C; LIMIT=${R36_FC_LIMIT:-60}; SAYF=${R36_FC_SAY:-/run/r36-fat-check.txt}; KEEP=${R36_FC_KEEP:-/var/lib/r36/saves-before-check}; FSCK=${R36_FC_FSCK:-fsck.vfat}; LOOK=${R36_FC_LOOK:-/run/r36-fat-look}; T0=$SECONDS
say() { echo "$*" >> "$SAYF"; { echo "r36 fat-check: $*" > /dev/kmsg; } 2>/dev/null; echo "$*"; }
left() { echo $((LIMIT - SECONDS + T0)); }
byte() { od -An -tu1 -j "$2" -N 1 "$1" 2>/dev/null | tr -d ' \n'; }
# open: the kernel's mark (bit 0 of the state byte: at 65 on FAT32, at 37 on FAT16), or Windows' own in the second entry of the table. FAT32 has no table size in its old place (22, 23)
unclosed() { local a b r; a=$(byte "$1" 22); b=$(byte "$1" 23); if [ "${a:-0}${b:-0}" = 00 ]; then r=$(($(byte "$1" 14) + 256 * $(byte "$1" 15))); [ $(($(byte "$1" 65) & 1)) = 1 ] || [ $(($(byte "$1" $((r * 512 + 7))) & 8)) = 0 ]; else [ $(($(byte "$1" 37) & 1)) = 1 ]; fi; }
# everything the checker said that is not harmless: a line that names a file or a chain
harm() { grep -vE '^(fsck\.fat .*|There are differences between boot sector and its backup\.|This is mostly harmless\. .*|  [0-9]+:[0-9a-f]{2}/[0-9a-f]{2}(, .*)?|  Not automatically fixing this\.|Dirty bit is set\. .*| ?Automatically removing dirty bit\.|Reclaimed [0-9]+ unused clusters? .*|Free cluster summary (wrong|uninitialized) .*|  Auto-(correct|sett)ing\.|Leaving filesystem unchanged\.|.*: [0-9]+ files, [0-9]+/[0-9]+ clusters|)$'; }
# is all of it in files that may go? Every named file has to be one of those, and every other line one of the three about a file that is too short; two files that share a piece, a broken folder or any other word: no
ours() { ! grep -qvE '^(/(r36-reports/[^/]+|R36-REPORT\.txt(\.tmp)?|r36-report\.json(\.tmp)?|extlinux/[^/]+\.new|(config|tryboot|r36slot)\.txt\.new)|  (Contains a free cluster \([0-9]+\)\. Assuming EOF\.|File size is [0-9]+ bytes, cluster chain length is [> ]*[0-9]+ bytes\.|Truncating file to [0-9]+ bytes\.)) *$'; }
kept() { mkdir -p "$LOOK" "$KEEP" 2>/dev/null || return 1; local r=1; mount -t vfat -o ro,iocharset=utf8 "$1" "$LOOK" 2>/dev/null || return 1
  if [ ! -d "$LOOK/Saves" ]; then r=0; elif [ "$(timeout 10 du -sm --exclude=.compile-cache "$LOOK/Saves" 2>/dev/null | cut -f1)" -le 60 ] 2>/dev/null; then timeout $(($(left) / 3 + 1)) tar -C "$LOOK" --exclude=.compile-cache -cf "$KEEP/saves.new" Saves 2>/dev/null; [ $? -le 1 ] && mv -f "$KEEP/saves.new" "$KEEP/saves.tar" && r=0; fi; umount "$LOOK"; return $r; }
check() { local n=$1 p=$2 out bad t c; [ -e "$p" ] || { say "$n: no drive"; return 0; }; grep -q "^$p " /proc/mounts && return 0; unclosed "$p" || return 0
  [ $(left) -ge 8 ] || { say "$n: not closed last time, no time left to look: used as it is"; return 0; }
  exec 7<"$p"; t=$SECONDS   # (held open, so that the second pass reads from memory what the first one read from the card)
  out=$(timeout -k 1 $(($(left) / 2)) $FSCK -n "$p" 2>&1); c=$?; [ $c -le 1 ] || { say "$n: not closed last time, the look did not end well ($c): used as it is"; exec 7<&-; return 0; }
  t=$((SECONDS - t)); bad=$(echo "$out" | harm)
  if [ -n "$bad" ]; then if [ "$n" = BOOT ]; then echo "$bad" | ours || { say "$n: damage in a file, left as it is: $(echo "$bad" | head -4 | tr '\n' ' ')"; exec 7<&-; return 0; }; else kept "$p" || say "$n: the saves could not be copied first"; fi; fi
  [ $(left) -gt $((3 * t + 3)) ] || { say "$n: not closed last time, no time left to mend: used as it is"; exec 7<&-; return 0; }
  out=$(timeout -k 2 $(($(left) - 1)) $FSCK -a "$p" 2>&1); c=$?; exec 7<&-
  if [ $c -le 1 ] && ! unclosed "$p"; then say "$n: not closed last time, mended in $((SECONDS - T0)) s$([ -n "$bad" ] && echo ": $(echo "$bad" | head -6 | tr '\n' ' ')")"; else say "$n: could not be mended ($c): used as it is"; fi; }
part() { local r; r=$(findmnt -no SOURCE / 2>/dev/null); case $r in *p[0-9]|/dev/vd[a-z][0-9]) echo "${r%[0-9]}$1";; esac; }   # (the card's parts, by the one the system runs from: udev's names are not there yet)
case ${1:-} in
  start) : > "$SAYF"; B=${R36_FC_BOOTP:-$(part 1)}; G=${R36_FC_GAMESP:-$(part 3)}; [ -n "$B" ] && check BOOT "$B"; [ -n "$G" ] && check GAMES "$G"; [ -s "$SAYF" ] || echo "both drives were closed" >> "$SAYF";;
  games) check GAMES "${2:?}";;
  *) echo "fat-check.sh start | games DEVICE"; exit 2;;
esac; exit 0
