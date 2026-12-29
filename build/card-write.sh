#!/bin/bash
# Checked-against: an earlier card writer of ours (written, then every byte read back), build/card-copy-first.sh (COPY/SUMS), the TEST4 card's parts. 25 Dec 2026. On the card-writing computer
# ONE PACKED IMAGE ONTO THE CARD IN THE READER, read back whole. It writes over a used card only when a whole copy of that very card is there.
#   card-write.sh DEVICE IMAGE.img.zst SUM_OF_THE_ZST SUM_OF_THE_IMAGE COPY_FOLDER [again]     again: the second writing, the card holds what was written the first time and was started since
set -uo pipefail; export PATH=/usr/sbin:/usr/bin:/sbin:/bin; D=${1:?card}; Z=${2:?image}; ZS=${3:?sum}; RS=${4:?sum}; C=${5:?copy}; A=${6:-}; S="sudo -n"; stop() { echo "$(date +%T) STOP: $*"; exit 1; }; P=$D; [[ $D == *[0-9] ]] && P=${D}p
[ -b "$D" ] && s=$($S blockdev --getsize64 "$D") && [ "$s" -gt 8875147264 ] || stop "no card in $D, or too small"; [ "$(lsblk -dno PKNAME "$(findmnt -no SOURCE /)")" != "$(basename "$D")" ] || stop "$D is this computer's own drive"
for n in 1 2 3 4; do [ -b "$P$n" ] || stop "part $n is not there"; ! findmnt -n "$P$n" > /dev/null || stop "$P$n is in use here"; done
(cd "$C" && sha256sum -c --quiet SUMS) || stop "the copy in $C is not whole"
if [ "$A" = again ]; then [ "$(cat "$C/written" 2>/dev/null)" = "$RS $s" ] || stop 'this image was not written on a card of this size before'
else [ "$($S sha256sum "${P}2" | cut -c1-64)" = "$(zstd -dcq "$C/part2.zst" | sha256sum | cut -c1-64)" ] && [ "$($S sha256sum "${P}4" | cut -c1-64)" = "$(zstd -dcq "$C/part4.zst" | sha256sum | cut -c1-64)" ] || stop 'the copy is not of this card'; fi
[ "$(sha256sum < "$Z" | cut -c1-64)" = "$ZS" ] || stop 'the image did not arrive whole'; [ "$(zstd -dcq --long=31 "$Z" | sha256sum | cut -c1-64)" = "$RS" ] || stop 'the image is not the one that was tried'
# (the image is 9 GB and the card is larger: what lay behind it, saves and pictures of whoever had the card, would stay readable to anybody with the right program. So the whole card is let go first)
$S blkdiscard -f "$D" 2>/dev/null && echo "$(date +%T) the whole card is let go" || echo "$(date +%T) NOT let go: this reader or card cannot, what lay behind the image is still there"
echo "$(date +%T) writing"; zstd -dcq --long=31 "$Z" | $S dd of="$D" bs=4M iflag=fullblock oflag=direct conv=fsync status=none; r=("${PIPESTATUS[@]}"); [ "${r[*]}" = "0 0" ] || stop "the writing broke off (${r[*]}): the card holds nothing usable now"
n=$(zstd -dcq --long=31 "$Z" | wc -c); sync; $S blockdev --flushbufs "$D"; echo "$(date +%T) reading back $n bytes"; [ "$($S dd if="$D" bs=4M iflag=direct,count_bytes count="$n" status=none | sha256sum | cut -c1-64)" = "$RS" ] || stop 'the card reads back different'
e=$(for i in 1 2 3 4 5 6 7 8; do $S dd if="$D" bs=1M iflag=direct skip=$((n / 1048576 + 1 + (s - n) / 1048576 * i / 9)) count=8 status=none | tr -d '\0\377' | wc -c; done | paste -sd+ | bc); echo "behind the image, looked at in 8 places: $e bytes left of before"
$S blockdev --rereadpt "$D" 2>/dev/null; echo "$RS $s" > "$C/written"; echo "$(date +%T) WRITTEN, every byte the same"
