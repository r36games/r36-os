#!/bin/bash
# Checked-against: an earlier card reader of ours (a card read with nothing written), an earlier card writer of ours (the card in the card-writing computer's reader), the card's parts (1 BOOT, 2 and 4 the two system sides, 3 R36GAMES). 25 Dec 2026. On the card-writing computer.
# A USED CARD COPIED WHOLE BEFORE IT IS WRITTEN OVER. Nothing is written on it: both system sides and BOOT are read as they lie, the games drive is mounted read only, file by file.
#   card-copy-first.sh DEVICE OUT_FOLDER WHOSE [again]     WHOSE: a piece of the console's own name on the card (1a2b), so no other card is taken for it
# What comes out holds the Wi-Fi password and the players: only this account can read it. Nothing of it is ever shown here, only numbers.
set -uo pipefail; umask 077; D=${1:?card}; O=${2:?folder}; W=${3:?whose card}; P=$D; [[ $D == *[0-9] ]] && P=${D}p; stop() { echo "STOP: $*"; exit 1; }; S="sudo -n"
[ -b "$D" ] && [ "$($S blockdev --getsize64 $D 2>/dev/null || echo 0)" -gt 8000000000 ] || stop "no card in $D"; [ "$(findmnt -no SOURCE / | sed 's/p\?[0-9]*$//')" != "$D" ] || stop "$D is this computer's own drive"
[ ! -e "$O" ] || stop "$O is there already"; for n in 1 2 3 4; do [ -b $P$n ] || stop "part $n is not there: not our kind of card"; ! findmnt -n $P$n > /dev/null || stop "$P$n is in use here"; done
name=$(for n in 2 4; do $S debugfs -R 'cat /etc/hostname' $P$n 2>/dev/null; echo; $S debugfs -R 'cat /etc/r36/link.json' $P$n 2>/dev/null; echo; done); grep -qi -- "$W" <<< "$name" || stop "this is not the card of $W"
free=$(df -m --output=avail "$(dirname "$O")" | tail -1); [ "$free" -ge 4500 ] || stop "$free MB free here, 4500 wanted"
mkdir -p "$O"; cd "$O"; M=$(mktemp -d "$O/drive.XXXX"); echo "$(date +%T) reading, nothing is written on the card"
for n in 1 2 4; do $S dd if=$P$n bs=4M status=none | tee >(sha256sum | cut -c1-64 > part$n.read) | zstd -q -3 -T0 -o part$n.zst; r=("${PIPESTATUS[@]}"); [ "${r[*]}" = "0 0 0" ] || stop "part $n could not be read whole (${r[*]})"; sleep 1
  [ "$(zstd -dcq part$n.zst | sha256sum | cut -c1-64)" = "$(cat part$n.read)" ] || stop "the copy of part $n differs"; echo "part $n: the same, $(du -m part$n.zst | cut -f1) MB"; done
$S mount -o ro,noatime,uid=$(id -u),umask=077 $P"3" "$M" || stop "the games drive could not be opened"; (cd "$M" && find . -type f -print0 | sort -z | xargs -0 -r sha256sum) > drive.sums; tar -C "$M" -cf - . | zstd -q -3 -T0 -o drive.tar.zst; r=("${PIPESTATUS[@]}"); for i in $(seq 15); do $S umount "$M" && break; sleep 1; done; rmdir "$M" || stop "the games drive would not close"; [ "${r[*]}" = "0 0" ] || stop "the games drive could not be read whole"
python3 -I - drive.sums <(zstd -dcq drive.tar.zst) <<'P' || stop "the copy of the games drive differs"
import hashlib, sys, tarfile, collections
want = {}
for l in open(sys.argv[1], encoding='utf-8', errors='surrogateescape'):
    h, p = l.rstrip('\n').split('  ', 1); want[p] = h
bad = [p for p in want if p.startswith('\\')]; got = {}; size = collections.Counter(); num = collections.Counter()
for m in (t := tarfile.open(sys.argv[2], 'r|', encoding='utf-8', errors='surrogateescape')):
    if m.isfile():
        h = hashlib.sha256(); f = t.extractfile(m)
        while b := f.read(1 << 20): h.update(b)
        got[m.name] = h.hexdigest(); top = m.name.split('/')[1] if m.name.count('/') > 1 else '(loose files)'; size[top] += m.size; num[top] += 1
if bad or got != want: print(len(want), 'files on the card,', len(got), 'in the copy,', sum(got.get(p) != h for p, h in want.items()), 'differ'); sys.exit(1)
print(len(want), 'files, all the same'); [print('  %-28s %5d files %7.1f MB' % (k, num[k], size[k] / 1e6)) for k in sorted(num)]
P
rm -f part1.read part2.read part4.read; sha256sum part1.zst part2.zst part4.zst drive.tar.zst drive.sums > SUMS; ls -la | awk 'NR > 1 {print $1, $5, $9}'; echo "$(date +%T) COPIED AND COMPARED: $O"
