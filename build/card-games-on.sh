#!/bin/bash
# Checked-against: build/r36s-image/overlay/usr/local/lib/r36/firstboot.sh (how the first start lets the games drive grow: the same commands, the same order, the same note on it). 25 Dec 2026
# GAMES ONTO A CARD JUST WRITTEN, IN A COMPUTER'S READER, before its first start. The first start lets the games drive grow only while nothing but our own films and music is on it, so games put on before would keep
# it small for good. Here it grows first, then the games go on, and the console finds it done. Nothing else of the card is touched: no Wi-Fi, no pairing, no player.
#   card-games-on.sh DEVICE GAMES_FOLDER      as root. GAMES_FOLDER: <game>.zip, each goes on as it is and is read back. A card that was started before is refused
set -euo pipefail; export PATH=/usr/sbin:/usr/bin:/sbin:/bin; D=${1:?card}; Z=${2:?folder with games}; stop() { echo "STOP: $*"; exit 1; }; off() { for i in $(seq 15); do umount "$M" 2>/dev/null && return; sleep 1; done; stop "$M would not close"; }; P=$D; [[ $D == *[0-9] ]] && P=${D}p; P3=${P}3; P2=${P}2
[ -b "$D" ] && [ -b "$P3" ] && [ -b "${P}4" ] || stop "$D is not our kind of card"; for n in 1 2 3 4; do ! findmnt -n "$P$n" > /dev/null || stop "$P$n is in use here"; done; [ -n "$(ls "$Z"/*.zip 2>/dev/null)" ] || stop "no games in $Z"
M=$(mktemp -d); K=$(mktemp -d); trap 'umount "$M" 2>/dev/null || true; rmdir "$M" 2>/dev/null || true' EXIT
mount -o ro "$P2" "$M"; [ ! -e "$M/var/lib/r36/resized" ] || stop 'this card was started before'; v=$(cat "$M/etc/r36/version"); off; [ "$(blkid -s LABEL -o value "$P3")" = R36GAMES ] || stop 'no games drive on it'
mount "$P3" "$M"; [ -z "$(ls -A "$M" | grep -vxE 'PUT YOUR GAMES HERE\.txt|Movies|Music|\.r36games|\.r36media')" ] || stop 'something is on the games drive already'; for f in Movies Music .r36media; do [ ! -e "$M/$f" ] || cp -r "$M/$f" "$K/"; done; sync; off
echo ",+" | sfdisk -q --no-reread -N 3 "$D"; partx -u "$D"; sleep 1; mkfs.vfat -F 32 -n R36GAMES "$P3" > /dev/null; mount "$P3" "$M"; : > "$M/.r36games"; printf 'Put your own games here.\r\nEach game is a folder with an index.html, or a .zip of one.\r\n' > "$M/PUT YOUR GAMES HERE.txt"
for f in Movies Music .r36media; do [ ! -e "$K/$f" ] || cp -r "$K/$f" "$M/"; done; cp "$Z"/*.zip "$M/"; sync; off; echo 3 > /proc/sys/vm/drop_caches; mount -o ro "$P3" "$M"
(cd "$K" && find . -type f -print0 | xargs -0 -r sha256sum) | (cd "$M" && sha256sum -c --quiet -) || stop 'our films and music read back different'; (cd "$Z" && sha256sum -- *.zip) | (cd "$M" && sha256sum -c --quiet -) || stop 'a game reads back different'
echo "ok: $v, games drive $(df -m --output=size "$M" | tail -1 | tr -d ' ') MB, $(ls "$M"/*.zip | wc -l) games on it, all read back the same; the work folder $K stays"; off
