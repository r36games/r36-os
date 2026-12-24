#!/bin/bash
# Checked-against: unused-clean.sh, patch-image.sh (debugfs rm). 25 Dec 2026. A small ext4 drive as a file: a key goes on and is taken off the way the card builder does it. Needs e2fsprogs only
set -u; export PATH=$PATH:/usr/sbin:/sbin; H=$(cd "$(dirname "$0")" && pwd); T=$(mktemp -d); f=0; ok() { if eval "$2"; then echo "ok   $1"; else echo "FAIL $1"; f=1; fi; }
W=$(sed -n "s/^OURS='\([^|]*\)|.*/\1/p" $H/image-gate.sh); [ -n "$W" ] || { echo "FAIL no word to look for"; exit 1; }; echo "a made-up key $W" > $T/key; head -c 700000 /dev/urandom > $T/game; I=$T/d.img; mke2fs -q -F -t ext4 $I 40M; printf 'mkdir /etc\nwrite %s /etc/key\nwrite %s /game\n' $T/key $T/game | debugfs -w $I > /dev/null 2>&1
ok "a word in a file of the card is found" '! bash $H/unused-clean.sh look $I > $T/o && grep -q "OUR WORDS" $T/o'; ok "and the text is not printed" '! grep -q "$W" $T/o'
ok "emptying the unused space does not hide a file that is still there" '! bash $H/unused-clean.sh clear $I > /dev/null'
debugfs -w -R 'rm /etc/key' $I > /dev/null 2>&1; ok "the file is taken off, its bytes are still there (the fault itself)" 'grep -qa "$W" $I && ! bash $H/unused-clean.sh look $I > /dev/null'
ok "cleared: nothing left" 'bash $H/unused-clean.sh clear $I > $T/o && ! grep -qa "$W" $I'; ok "the files that stay are whole" 'debugfs -R "dump /game $T/back" $I 2> /dev/null; cmp $T/game $T/back'; ok "same size, a clean drive" '[ $(stat -c %s $I) = 41943040 ] && e2fsck -fn $I > /dev/null 2>&1'
ok "no image: a no" '! bash $H/unused-clean.sh look $T/none > /dev/null'
[ $f = 0 ] && echo "unused space: passed" || echo "unused space: FAILED"; exit $f
