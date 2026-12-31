#!/bin/bash
# Checked-against: patch-image.sh and image-gate.sh (their own lines are cut out and run here), test-unused-clean.sh (a small drive as a file), mkimg.py. 27 Dec 2026. As a plain user; about 700 MB of work in TMPDIR for a few seconds
# COPIES WITH HOLES GIVE THE SAME CARD, BYTE FOR BYTE. A small sample image (BOOT, system, games drive, with random bytes and with zeros in places a real one has them) goes through patch-image's own lines twice: as they were (every zero written) and as they are.
# Then the fault this must never become: holes in a copy INTO the image, where old bytes lie underneath. The test has to see it
set -euo pipefail; export PATH=$PATH:/usr/sbin:/sbin; R=$(cd "$(dirname "$0")/.." && pwd); T0=$(mktemp -d); f=0; ok() { if eval "$2"; then echo "ok   $1"; else echo "FAIL $1"; f=1; fi; }; P=$R/build/patch-image.sh
part() { awk -v a="$1" -v b="$2" 'index($0,a)==1{on=1} on{print} on&&index($0,b){exit}' $P; }
{ part 'read S1 N1' 'dd if="$OUT" of=$T/p2'; part 'SYS_MB=${SYS_MB' 'echo "SYSTEM DRIVE: $SYS_MB MB'; echo 'debugfs -w -f $S/change $T/p2 > /dev/null 2>&1; e2fsck -fy -E discard $T/p2 > /dev/null 2>&1 || true'; part 'dd if=$T/p2 of="$OUT"' 'status=none'; part 'dd if="$OUT" of=$T/p1' 'status=none'
  echo 'dd if=$S/key of=$T/p1 bs=1M seek=20 conv=notrunc status=none'; part 'dd if=$T/p1 of="$OUT"' 'status=none'; echo 'cp $T/p2 $S/p2.$W'; n=$(grep -n 'of=$T/ub ' $P | cut -d: -f1); sed -n "$((n-2)),$((n+2))p" $P; } > $T0/now.sh
ok "patch-image's own lines were found (6 copies out of the image, without the film's; 3 into it, and one line of this test)" '[ $(grep -o "conv=sparse" $T0/now.sh | wc -l) = 6 ] && [ $(grep -o "conv=notrunc status" $T0/now.sh | wc -l) = 4 ]'
grep -F 'of="$OUT"' $P | sed 's/#.*//' > $T0/into.txt; ok 'no copy into the image keeps holes, in the whole script' '[ $(wc -l < $T0/into.txt) = 4 ] && ! grep -q sparse $T0/into.txt'
sed 's/ conv=sparse status=none/ status=none/g' $T0/now.sh > $T0/old.sh; sed 's/conv=notrunc status/conv=notrunc,sparse status/' $T0/now.sh > $T0/bad.sh; ok 'the old way has none' '! grep -q "conv=sparse" $T0/old.sh'
# the sample: 40 MB BOOT, 120 MB system with files, a deleted one and zeros inside a file, 30 MB games drive; random bytes in the space before the first partition as well (the starter lies there)
S=$T0/s; mkdir $S; head -c 300000 /dev/urandom > $S/key; { head -c 9000000 /dev/urandom; head -c 20000000 /dev/zero; head -c 5000001 /dev/urandom; } > $S/big; head -c 30000000 /dev/urandom > $S/gone; I=$S/in.img; mb() { echo $(( $1 * 2048 )); }
truncate -s $(( 16 + 40 + 120 + 30 ))M $I
printf 'label: dos\nlabel-id: 0x52365301\nstart=%s,size=%s,type=c,bootable\nstart=%s,size=%s,type=83\nstart=%s,size=%s,type=c\n' $(mb 16) $(mb 40) $(mb 56) $(mb 120) $(mb 176) $(mb 30) | sfdisk -q $I
mke2fs -q -F -t ext4 $S/sys 120M > /dev/null; printf 'write %s /big\nwrite %s /gone\n' $S/big $S/gone > $S/first; debugfs -w -f $S/first $S/sys > /dev/null 2>&1; truncate -s 40M $S/boot; mkfs.vfat $S/boot > /dev/null; dd if=$S/key of=$S/boot bs=1M seek=5 conv=notrunc status=none; truncate -s 30M $S/games; mkfs.vfat $S/games > /dev/null; dd if=$S/key of=$S/games bs=1M seek=7 conv=notrunc status=none
dd if=$S/key of=$I bs=512 seek=64 conv=notrunc status=none; dd if=$S/boot of=$I bs=1M seek=16 conv=notrunc status=none; dd if=$S/sys of=$I bs=1M seek=56 conv=notrunc status=none; dd if=$S/games of=$I bs=1M seek=176 conv=notrunc status=none; printf 'rm /gone\nwrite %s /new\n' $S/key > $S/change
# e2fsck, resize2fs and debugfs write the time of day into a drive. Asked again with the very same drive they give the very same answer here; with a drive that differs by one byte they run for themselves, and the images differ
mkdir $S/bin $S/kept; for c in e2fsck resize2fs debugfs; do real=$(command -v $c); cat > $S/bin/$c <<X
#!/bin/bash
d=; for a in "\$@"; do case "\$a" in */p1|*/p2) d=\$a;; esac; done; [ -n "\$d" ] || exec $real "\$@"; k=$S/kept/$c-\$(sha256sum < "\$d" | cut -c1-40)-\$(printf %s "\$*" | sed 's#[^ ]*/p\([12]\)#p\1#' | sha256sum | cut -c1-12)
if [ -f \$k ]; then cp --sparse=always \$k "\$d"; exit \$(cat \$k.code); fi; $real "\$@"; c=\$?; cp --sparse=always "\$d" \$k; echo \$c > \$k.code; exit \$c
X
chmod +x $S/bin/$c; done
go() { local W=$1 T=$T0/$1 OUT=$T0/$1/out.img AB=1 HAS4=0 SYS_MB=160; mkdir $T; cp --sparse=always $I $OUT; ( set +e; export PATH=$S/bin:$PATH; . $T0/$1.sh ) > $T0/$1.txt 2>&1 || { tail -5 $T0/$1.txt; return 1; }; }
room() { du -cB1 $T0/$1/p1 $T0/$1/p2 $T0/$1/p3 $T0/$1/ub | tail -1 | cut -f1; }
go old; go now; a=$(sha256sum < $T0/old/out.img | cut -c1-64); b=$(sha256sum < $T0/now/out.img | cut -c1-64); ok "the finished image is the same, byte for byte ($(stat -c %s $T0/now/out.img) bytes, ${b:0:16})" '[ "$a" = "$b" ] && cmp $T0/old/out.img $T0/now/out.img'
ok 'and so is every copy it was made from' 'for x in p1 p2 p3 p4 ub; do cmp $T0/old/$x $T0/now/$x || exit 1; done'; ok 'and it is a whole card: two system drives, clean' '[ $(sfdisk -d $T0/now/out.img | grep -c start=) = 4 ] && e2fsck -fn $T0/now/p2 > /dev/null 2>&1 && debugfs -R "dump /big $T0/back" $T0/now/p2 2> /dev/null && cmp $S/big $T0/back'
o=$(room old) n=$(room now); ok "the copies take $((n / 1048576)) MB of room, not $((o / 1048576))" '[ $n -lt $((o * 6 / 10)) ]'
go bad || true; ok 'holes in a copy INTO the image would leave old bytes there: this test sees it' '! cmp -s $T0/old/out.img $T0/bad/out.img'
# the gate's copy: its own line, the same bytes
W=$T0/w I=$T0/now/out.img; mkdir $W; awk '/^part\(\)/||/^fs\(\)/' $R/build/image-gate.sh > $T0/fs.sh; [ $(wc -l < $T0/fs.sh) = 2 ] && . $T0/fs.sh
ok "image-gate's copies of the drives are the drives" 'for n in 1 2 3 4; do fs $n > /dev/null; cmp $W/p$n $T0/now/p$n || exit 1; done'
for x in old now bad w s/kept s/bin s; do for y in $T0/$x/*; do [ ! -f "$y" ] || rm -- "$y"; done; rmdir $T0/$x; done; for y in $T0/*; do [ ! -f "$y" ] || rm -- "$y"; done; rmdir $T0; [ $f = 0 ] && echo 'copies with holes: passed' || echo 'copies with holes: FAILED'; exit $f
