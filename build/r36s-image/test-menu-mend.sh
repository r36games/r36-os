#!/bin/bash
# Checked-against: overlay menu-mend.sh, memory-look.py, home.sh (the snapshot's own sum) and pack/launcher.mjs (asks for the help), all run to the byte; test-early-start.mjs (the launcher's half alone, without root), test-one-drive.sh (menu-mend.sh for a script
# read wrong, and the other system side). 29 Dec 2026.
# A PROGRAM THAT FALLS BECAUSE MEMORY HOLDS A FILE WRONG. R36 Ultra, 29 Dec 2026, 22:01: a page, the menu and the menu again ended with SIGSEGV, nine times in 75 s; the card was right. Here: a real file system on a loop device, the real home.sh started again for
# ever as systemd does it, the real launcher, a small menu that draws with skia. As root in a throwaway container (it lets the whole machine's memory of files go a few times):
#   docker run --rm --privileged --network none -v <this repository>:/s:ro -v <node_modules>:/m:ro -v <folder of node>:/n:ro -v <an empty folder>:/w IMAGE bash /s/build/r36s-image/test-menu-mend.sh [CASE...]
#   IMAGE needs python3, debugfs, mkfs.ext4, losetup, dmesg. OV=<an older overlay>: it must fail there
# memory     one page of skia is nothing but zeros in memory and right on the card: the menu is up in the SAME start, the file has its name in BOOT/r36-menu.txt        kernel     with the menu's flag the kernel names the file where a program fell
# snapshot   the startup snapshot: used when it is right; one page wrong in memory, or on the card: left out, the menu is up at once, and a new one is made              compiled   node's compiled pieces, every one damaged: the menu is up at once
# order      skia is wrong ON THE CARD: each start gets the next help, nothing is thrown away, and the words are on the screen at the fourth                              again      no fall: 3 quick ends first, as before
ulimit -c 0; set -u; H=$(cd "$(dirname "$0")" && pwd); OV=${OV:-$H/overlay}; W=${W:-/w}; bad=0; [ "$(id -u)" = 0 ] && [ -w /proc/sys/vm/drop_caches ] && [ -f /.dockerenv ] || { echo "NOT RUN: as root in a throwaway container only"; exit 2; }
ok() { if [ "$1" = 0 ]; then echo "ok   $2"; else echo "FAIL $2"; bad=$((bad + 1)); fi; }
for i in $(seq 0 63); do [ -b /dev/loop$i ] || mknod /dev/loop$i b 7 $i; done
C=/card; I=$W/card.img; A=/opt/r36; S=node_modules/@napi-rs/canvas-linux-x64-gnu/skia.linux-x64-gnu.node; T=/boot/firmware/r36-menu.txt
mkdir -p $C $A /var/cache /var/tmp /etc/r36 /games /boot/firmware /usr/local/lib/r36; cp -a "$OV/usr/local/lib/r36/." /usr/local/lib/r36/; echo 'R36 Games OS for r36-ultra 0.0.1' > /etc/r36/version
rm -f $I; truncate -s 420M $I; mkfs.ext4 -q -F $I; L=$(losetup -f --show $I) || { echo 'NOT RUN: no loop device'; exit 2; }; mount $L $C; trap 'stop; umount $A /var/cache /var/tmp $C 2>/dev/null; losetup -d $L; rm -f $I $W/was $W/said $W/pages' EXIT
mkdir -p $C/{opt/r36/{node/bin,pack,state,vendor,games/_home,node_modules/@napi-rs},var/cache/r36,var/tmp}; cp -L /n/bin/node $C/opt/r36/node/bin/node; cp -a /m/@napi-rs/canvas /m/@napi-rs/canvas-linux-x64-gnu $C/opt/r36/node_modules/@napi-rs/
cp $OV/opt/r36/pack/*.mjs $C/opt/r36/pack/; echo '{}' > $C/opt/r36/games/_home/ultra-game.json; echo 'globalThis.__r36linkedom = 1;' > $C/opt/r36/vendor/snapshot-entry.cjs; date > $C/opt/r36/state/.saves-moved
cat > $C/opt/r36/ultra-run.mjs <<'J'
import {appendFileSync} from 'node:fs'; import {createRequire} from 'node:module'; const say = m => appendFileSync('/opt/r36/log.txt', m + '\n'); say('[test] snapshot ' + !!globalThis.__r36linkedom + ' ' + process.pid);
const {createCanvas} = createRequire(import.meta.url)('@napi-rs/canvas'), c = createCanvas(64, 48), x = c.getContext('2d'); x.fillStyle = '#123'; x.fillRect(0, 0, 64, 48); if (c.toBuffer('image/png').length < 60) process.exit(4);
say('[home] ready'); process.on('SIGTERM', () => process.exit(0)); setInterval(() => {}, 1000);
J
mount --bind $C/opt/r36 $A; mount --bind $C/var/cache /var/cache; mount --bind $C/var/tmp /var/tmp; printf '%s\n' "$A/node/bin/node 0-9" "$A/$S 0-9" "$A/pack/launcher.mjs 0-1" > /var/cache/r36/readahead.list; sync
# where the page of skia is that runs first (napi_register_module_v1), in bytes from the file's begin
PAGE=$(python3 -I - $A/$S <<'P'
import struct,sys
b=open(sys.argv[1],'rb').read(); so=struct.unpack_from('<Q',b,40)[0]; S=[struct.unpack_from('<IIQQQQIIQQ',b,so+i*64) for i in range(struct.unpack_from('<H',b,60)[0])]; d=[s for s in S if s[1]==11][0]; st=S[d[6]][4]
for o in range(d[4],d[4]+d[5],24):
    n,_,_,_,v,_=struct.unpack_from('<IBBHQQ',b,o)
    if b[st+n:b.index(b'\0',st+n)]==b'napi_register_module_v1': s=[x for x in S if x[3]<=v<x[3]+x[5]][0]; print((v-s[3]+s[4])&~4095); break
P
)
# FILE BYTE [stay]: that page is nothing but zeros in memory, and right on the card (stay: wrong there too)
forget() { dd if="$1" iflag=nocache count=0 status=none; }
wrong() { local b; sync; b=$(debugfs -R "bmap ${1/#$A//opt/r36} $(($2 / 4096))" $L 2>/dev/null | tr -d ' \n'); [ -n "${1##/var/*}" ] || b=$(debugfs -R "bmap $1 $(($2 / 4096))" $L 2>/dev/null | tr -d ' \n')
  dd if=$I of=$W/was bs=4096 skip=$b count=1 status=none; cmp -s $W/was <(dd if=$1 bs=4096 skip=$(($2 / 4096)) count=1 status=none) || { ok 1 "the page of $1 was not found on the card"; return 1; }; AT=$b
  dd if=/dev/zero of=$I bs=4096 seek=$b count=1 conv=notrunc status=none; forget $1; cat $1 > /dev/null; [ -n "${3:-}" ] || right; [ "$(dd if=$1 bs=4096 skip=$(($2 / 4096)) count=1 status=none | tr -d '\0' | wc -c)" = 0 ] || { ok 1 "memory did not take the wrong page of $1"; return 1; }; }
right() { dd if=$W/was of=$I bs=4096 seek=$AT count=1 conv=notrunc status=none; }
# the menu, started again for ever as systemd does it, until it is up (or the words are on the screen): how many starts that took is in N, how long in SEC
P=; stop() { [ -z "$P" ] || { kill -- -$P 2>/dev/null; wait $P 2>/dev/null; P=; }; }
menu() { local i t0=$(date +%s%N); : > $W/said; for N in $(seq ${1:-9}); do rm -f $A/log.txt; R36_MM_FB=/dev/null R36_MM_SPLASH='echo screen' R36_MM_WAIT=true setsid bash /usr/local/lib/r36/home.sh >> $W/said 2>&1 & P=$!
    for i in $(seq 400); do grep -qs '^\[home\] ready' $A/log.txt && { SEC=$((($(date +%s%N) - t0) / 1000000)); return 0; }; kill -0 $P 2>/dev/null || break; sleep .1; done; stop; grep -q '^screen say stuck' $W/said && return 1; done; return 1; }
new() { stop; rm -f /run/r36-menu-* $T; for x in $(ls /var/tmp/r36-aside 2>/dev/null); do mv /var/tmp/r36-aside/$x $C/old-$RANDOM$RANDOM; done; }
has() { grep -q -- "$1" $T 2>/dev/null; }; stays() { local i; for i in $(seq 45); do [ -e /run/r36-menu-ends ] || return 0; sleep 1; done; return 1; }

memory() { new; menu 1; ok $? "memory: the small menu draws (${SEC} ms)"; new; wrong $A/$S $PAGE || return; menu; r=$?; ok $r "memory: with one page of skia wrong in memory the menu comes up (start $N, $SEC ms)"; [ $r = 0 ] && [ $N = 1 ]; ok $? "memory: in the same start of the console's service, not at the fourth"
  has "WRONG IN MEMORY, right on the card: $A/$S from byte $PAGE (.* memory has nothing but zeros"; ok $? "memory: BOOT/r36-menu.txt names the file and the place"; has '_home fell: SIG'; ok $? "memory: and says how the menu fell: $(grep -m1 -o '_home fell: .*' $T 2>/dev/null | cut -c1-120)"
  [ "$(grep -c 'start _home' $A/log.txt)" = 2 ]; ok $? "memory: one fall, then it is there"; stays; ok $? "memory: it stays, and the count begins again"; [ ! -e /var/tmp/r36-aside ]; ok $? "memory: nothing had to be set aside"; cut -c1-300 $T | sed 's/^/        /'; new; }
kernel() { new; local a; wrong $A/$S $PAGE || return; for f in --disable-wasm-trap-handler ''; do a=mark$RANDOM$RANDOM; echo "r36 test $a" > /dev/kmsg; (cd $A && $A/node/bin/node $f -e "require('@napi-rs/canvas')" > /dev/null 2>&1); sleep .3; dmesg | sed "1,/r36 test $a/d" | grep -E 'node\[[0-9]+\].*(segfault|trap|invalid opcode).* in skia\.linux-x64-gnu\.node' > $W/pages; r=$?
    if [ -n "$f" ]; then ok $r "kernel: with the menu's flag it names the file: $(tail -1 $W/pages | sed 's/^\[[^]]*\] //' | cut -c1-150)"; else [ $r != 0 ]; ok $? "kernel: without it node catches the signal itself, and the kernel says nothing"; fi; done; forget $A/$S; echo 3 > /proc/sys/vm/drop_caches
  printf '#!/bin/sh\necho "[ 1.0] node[77]: unhandled exception: DABT, in skia.node[7f+1]"; echo "[ 2.0] node[78]: other"\n' > /usr/local/sbin/dmesg; chmod 755 /usr/local/sbin/dmesg; hash -r; bash /usr/local/lib/r36/menu-mend.sh fell _home SIGSEGV 77 > /dev/null; rm -f /usr/local/sbin/dmesg; hash -r; has 'fell: SIGSEGV. The kernel: .*in skia.node'; ok $? "kernel: its line is in BOOT/r36-menu.txt"; new; }
B=/var/cache/r36/ultra-run.blob; key() { stat -c %Y.%s $A/node/bin/node $A/vendor/snapshot-entry.cjs | tr '\n' ' '; }
snapshot() { new; (cd $A && node/bin/node --snapshot-blob $B --build-snapshot vendor/snapshot-entry.cjs > /dev/null 2>&1); cp $B $W/pages; printf '%s\n%s\n' "$(key)" "$(sha256sum < $B | cut -c1-64)" > $B.ok; menu 1; grep -q 'snapshot true' $A/log.txt; ok $? "snapshot: a right one is used ($SEC ms)"
  local n=$(stat -c %s $B) k; k=$((n / 8192 * 4096)); new; wrong $B $k || return; menu; r=$?; [ $r = 0 ] && [ $N = 1 ] && grep -q 'snapshot false' $A/log.txt; ok $? "snapshot: one page wrong in memory: left out, and the menu is up at once ($SEC ms)"; [ "$(grep -c 'start _home' $A/log.txt)" = 1 ]; ok $? "snapshot: without a fall"
  forget $B; new; wrong $B $k stay || return; menu; r=$?; [ $r = 0 ] && [ $N = 1 ] && grep -q 'snapshot false' $A/log.txt; ok $? "snapshot: wrong on the card: the same"; for i in $(seq 90); do [ "$(sed -n 2p $B.ok)" != "$(sha256sum < $W/pages | cut -c1-64)" ] && break; sleep 1; done
  [ "$(cat $B.ok)" = "$(key)"$'\n'"$(sha256sum < $B | cut -c1-64)" ] && [ "$(cd $A && NODE_OPTIONS=--snapshot-blob=$B node/bin/node -p '!!globalThis.__r36linkedom')" = true ]; ok $? "snapshot: a new one is made, with its sum"
  new; printf '%s\n' "$(key)" > $B.ok; menu 1; grep -q 'snapshot false' $A/log.txt; ok $? "snapshot: one without a sum, as until 0.3.17, is not used"; new; rm -f $B $B.ok; }
compiled() { new; menu 1; sleep 1; stop; local D=/var/cache/r36/node-compile n=0 f s; (cd $A && NODE_COMPILE_CACHE=$D node/bin/node -e "require('@napi-rs/canvas')"); for f in $(find $D -type f); do s=$(stat -c %s $f); [ $s -gt 200 ] || continue; head -c 64 /dev/zero | tr '\0' '\377' | dd of=$f bs=1 seek=$((s / 2)) conv=notrunc status=none; n=$((n + 1)); done
  menu; r=$?; [ $r = 0 ] && [ $N = 1 ] && [ $n -gt 0 ] && [ "$(grep -c 'start _home' $A/log.txt)" = 1 ]; ok $? "compiled: all $n compiled pieces damaged: the menu is up at once, without a fall ($SEC ms)"; new; }
order() { new; mkdir -p /var/cache/r36-mesa /var/cache/r36/node-compile; echo keep > /var/cache/r36-mesa/one; echo keep > /var/cache/r36/node-compile/one; echo keep > $B; wrong $A/$S $PAGE stay || return; menu 12; [ $? = 1 ] && [ $N = 4 ] && grep -q '^screen say stuck' $W/said; ok $? "order: a file wrong on the card: the words are on the screen at start $N"
  has 'memory is as the card has it'; ok $? "order: memory is as the card has it, says the look"; for x in ultra-run.blob node-compile r36-mesa; do [ -e /var/tmp/r36-aside/$x ]; ok $? "order: $x is set aside, not thrown away"; done; [ "$(cat /var/tmp/r36-aside/r36-mesa/one)$(cat /var/tmp/r36-aside/node-compile/one)" = keepkeep ]; ok $? "order: with all that was in them"
  cut -c1-200 $T | sed 's/^/        /'; right; echo 3 > /proc/sys/vm/drop_caches; stop; rm -f /run/r36-menu-stuck /run/r36-menu-fell; menu 2; ok $? "order: the card is right again: the menu is up"; stays; [ ! -e /run/r36-menu-plain ]; ok $? "order: and everything begins again"; new; }
again() { new; mv $A/ultra-run.mjs $A/was.mjs; echo 'process.exit(0);' > $A/ultra-run.mjs; for k in 1 2 3; do menu 1; done; [ ! -e /run/r36-menu-plain ]; ok $? "again: a menu that only ends quickly: three tries without help"; menu 1; [ -e /run/r36-menu-plain ]; ok $? "again: the fourth start gets it"; mv $A/was.mjs $A/ultra-run.mjs; menu 2; ok $? "again: up"; new; }
[ $# -gt 0 ] || set -- memory kernel snapshot compiled order again
for c in "$@"; do echo "---- $c"; $c; done; [ $bad = 0 ] && echo "MENU MEND: all passed" || echo "MENU MEND: $bad FAILED"; exit $((bad > 0))
