#!/bin/bash
# Checked-against: card-copy-first.sh (what the copy holds), card-hand-on.py. 25 Dec 2026. On the card-writing computer: A CARD PUT BACK AS IT WAS COPIED, if card-hand-on.py stops half way
#   card-put-back.sh DEVICE COPY_FOLDER       BOOT and both sides to the byte, the games drive made new and every file put back; all of it read again
set -uo pipefail; export PATH=/usr/sbin:/usr/bin:/sbin:/bin; D=${1:?card}; C=$(readlink -f "${2:?copy}"); S="sudo -n"; P=$D; [[ $D == *[0-9] ]] && P=${D}p; stop() { echo "$(date +%T) STOP: $*"; exit 1; }
(cd "$C" && sha256sum -c --quiet SUMS) || stop "the copy in $C is not whole"; [ "$(lsblk -dno PKNAME "$(findmnt -no SOURCE /)")" != "$(basename "$D")" ] || stop "$D is this computer's own drive"
for n in 1 2 3 4; do [ -b "$P$n" ] || stop "part $n is not there"; for i in 1 2 3; do findmnt -n "$P$n" > /dev/null && $S umount "$P$n"; done; ! findmnt -n "$P$n" > /dev/null || stop "$P$n is in use here"; done
for n in 1 2 4; do [ "$(zstd -dcq "$C/part$n.zst" | wc -c)" = "$($S blockdev --getsize64 "$P$n")" ] || stop "part $n has another size than in the copy"; done
for n in 1 2 4; do zstd -dcq "$C/part$n.zst" | $S dd of="$P$n" bs=4M iflag=fullblock conv=fsync status=none; r=("${PIPESTATUS[@]}"); [ "${r[*]}" = "0 0" ] || stop "part $n: ${r[*]}"; $S blockdev --flushbufs "$P$n"
  [ "$($S sha256sum "$P$n" | cut -c1-64)" = "$(zstd -dcq "$C/part$n.zst" | sha256sum | cut -c1-64)" ] || stop "part $n reads back different"; echo "$(date +%T) part $n: as it was"; done
M=$(mktemp -d); $S mkfs.vfat -F 32 -n R36GAMES "$P"3 > /dev/null && $S mount -o uid=$(id -u),umask=077 "$P"3 "$M" || stop "the games drive could not be made"
zstd -dcq "$C/drive.tar.zst" | tar -C "$M" --no-same-owner --no-same-permissions -xf - || stop "the games drive could not be filled"; sync; $S umount "$M"; $S mount -o ro,uid=$(id -u),umask=077 "$P"3 "$M" || stop "the games drive does not open"
(cd "$M" && find . -type f -print0 | sort -z | xargs -0 -r sha256sum) | cmp -s - "$C/drive.sums"; r=$?; for i in $(seq 15); do $S umount "$M" && break; sleep 1; done; rmdir "$M"; [ $r = 0 ] || stop "the games drive reads back different"
echo "$(date +%T) THE CARD IS AS IT WAS COPIED"
