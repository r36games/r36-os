#!/bin/bash
# Checked-against: patch-image.sh and image-gate.sh (their UPDATES lines, taken out of the files and run as they stand), card-from-source.sh, ../Makefile, README.md, ../docs/BUILD.md. 25 Dec 2026.
# AUTOMATIC UPDATES ON THE CARD. UPDATES=off builds a card with them off. Without the word they are on, even when the card it is made from had them off, and a card with them off that nobody asked for never leaves the build.
#   bash build/test-updates-off.sh
set -u; H=$(cd "$(dirname "$0")" && pwd); export PATH=$PATH:/usr/sbin:/sbin; W=$(mktemp -d); bad=0; i=0; unset UPDATES
ok() { echo "ok   $*"; }; fail() { echo "FAIL $*"; bad=1; }
{ echo 'T=$W'; grep -E '^case "\$\{UPDATES:-\}" in off\)' $H/patch-image.sh; } > $W/ask.sh; grep -E '^ *echo "rm /etc/r36/updates-off"' $H/patch-image.sh > $W/put.sh
{ echo 'no() { echo "NO: $*"; }'; awk '/^if \[ -f \$W\/p2 \]; then UO=0/{on=1} /^if \[ -f \$W\/p2 \]; then TK=/{on=0} on' $H/image-gate.sh; } > $W/gate.sh
[ "$(wc -l < $W/ask.sh)" = 2 ] && [ "$(wc -l < $W/put.sh)" = 1 ] && [ "$(wc -l < $W/gate.sh)" -ge 3 ] || fail "the UPDATES lines were not found"
# card WORD BEFORE: a system drive through patch-image's lines. BEFORE=off: the card it is made from had them off
card() { i=$((i + 1)); C=$W/$i; mkdir -p $C/f/etc/r36; echo "R36 Games OS for r36s 0.3.12" > $C/f/etc/r36/version; [ "$2" != off ] || echo off > $C/f/etc/r36/updates-off
  truncate -s 8M $C/p2; mke2fs -q -F -t ext4 -d $C/f $C/p2; W=$C UPDATES=$1 bash $W/ask.sh > $C/said 2>&1 || return 1; T=$C UPDATES=$1 bash $W/put.sh > $C/cmds; debugfs -w -f $C/cmds $C/p2 > /dev/null 2>&1; }
there() { debugfs -R "stat /etc/r36/updates-off" $C/p2 2>/dev/null | grep -q '^Inode'; }
gate() { local o; o=$(W=$C UPDATES=$1 bash $W/gate.sh 2>&1); [ "$o" = "$2" ] && ok "$3: $o" || fail "$3: $o"; }
card off '' || fail "UPDATES=off was refused"; there && ok "UPDATES=off: the card says so" || fail "UPDATES=off: the card does not say so"
debugfs -R "stat /etc/r36/updates-off" $C/p2 2>/dev/null | grep -q 'Mode: *0644' && ok "only the system can change it" || fail "its rights"
gate off "automatic updates: off, as asked" "the check of the finished card"; gate '' "NO: automatic updates are off on this card and nobody asked for that (UPDATES=off)" "off, and nobody asked"
card '' ''; there && fail "no word, and they are off" || ok "no word: they are on, as on our own cards"; gate '' "automatic updates: on" "the check of the finished card"; gate off "NO: UPDATES=off was asked for and the card does not say so" "asked for, and not there"
card '' off; there && fail "off was taken over from the card it is made from" || ok "made from a card with them off, no word: they are on"
card off off; there && ok "off, made from a card with them off" || fail "off, made from a card with them off"
card '' ''; cp $W/1/p2 $C/p4; gate '' "NO: automatic updates are off on this card and nobody asked for that (UPDATES=off)" "off on the second system only"
for w in on OFF no 0; do card $w '' && fail "UPDATES=$w was taken" || ok "UPDATES=$w: $(cat $C/said)"; done
# the one command: a wrong word stops before anything is built, the right one gets to the card maker
o=$(make -s -C "$H/.." image DEVICE=r36s UPDATES=no 2>&1) && fail "make image UPDATES=no went on" || { grep -q 'UPDATES is off or not there at all, not no' <<< "$o" && ok "make image UPDATES=no stops at once" || fail "make image UPDATES=no: $o"; }
mkdir $W/bin; printf '#!/bin/sh\necho "the word: ${UPDATES:-none}"\n' > $W/bin/bash; chmod +x $W/bin/bash
for w in off ''; do o=$(PATH=$W/bin:$PATH make -s -C "$H/.." image ${w:+UPDATES=$w} 2>&1); [ "$o" = "the word: ${w:-none}" ] && ok "make image ${w:+UPDATES=$w}: $o" || fail "make image: $o"; done
grep -q -- '-e UPDATES="${UPDATES:-}"' $H/card-from-source.sh && ok "card-from-source hands the word on" || fail "card-from-source does not hand the word on"
# the lines people copy have the word in them
for f in README.md docs/BUILD.md; do n=$(grep -cE '^make image ' "$H/../$f"); m=$(grep -E '^make image ' "$H/../$f" | grep -c 'UPDATES=off'); [ "$n" -ge 1 ] && [ "$n" = "$m" ] && ok "$f: every make image line people copy has UPDATES=off" || fail "$f: $m of $n make image lines have UPDATES=off"; done
[ $bad = 0 ] && echo "UPDATES OFF: PASS" || { echo "UPDATES OFF: FAIL"; exit 1; }
