#!/bin/bash
# Checked-against: update-vm-runs.sh (how a card is started here, and the test's own unit handed in from outside), firstboot.sh. 26 Dec 2026. In grow-vm.sh's container.
# A card of 31,914,983,424 bytes (a real 32 GB one) with our image on it, and on its games drive:
# fresh     our note, mark, films and music only                       windows  the same after a Windows computer saw it          game   a game folder, a save, a hidden .r36 file and Windows' folder
# film      one film of a person's beside ours                          used     a card in use: "done" is written, saves and games are there, 1 GB (what is out there today)
# trial     the first start of a new system: nothing then, all at the start after it      two  a second card of ours in the console, untouched       full  nothing to do: how long it takes
# inuse      the layout and the kinds of files of a real card in use whose drive is full size: nothing may happen      inusesmall  the same had it stayed at 1 GB      cj-made cj-copy cj-compare cj-compared cj-table   the power goes at each step of moving that
# cut-size cut-back  in the drive that holds nothing of a person's: when the table has changed, and when the new drive is on and the films are not back yet
# cut-films cut-new cut-copy cut-table   the power goes while the films wait, while the drive is made new, while everything is copied behind it, right after the table is written; then a start
set -u; W=/w; B=/b/card.img; WHO=$1; shift; fail=0; ok() { echo "ok   $*"; }; no() { echo "FAIL $*"; fail=1; }; BIG=31914983424; INUSE=62599987200
UNIT=$(printf '[Unit]\nDefaultDependencies=no\nAfter=systemd-udevd.service\n[Service]\nType=exec\nExecStart=/bin/bash -c "mkdir -p /run/t;until mount -o ro /dev/disk/by-label/growtest /run/t;do sleep .1;done;exec bash /run/t/grow-step.sh"\n' | base64 -w0)
vm() { timeout 400 qemu-system-aarch64 -M virt -cpu cortex-a53 -smp 2 -m 1024 -kernel /p/Image -append "root=/dev/vda ro rootfstype=ext4 init=/bin/bash console=ttyAMA0 loglevel=3 panic=0 STEP=$1 KIND=$2 WHO=$WHO -- -c \"mount -t proc p /proc; mount -t tmpfs m /mnt; mkdir /mnt/t; mount -o ro /dev/vdc /mnt/t; exec bash /mnt/t/grow-in.sh\"" \
  -drive file=/p/p2,format=raw,if=none,id=o,readonly=on -device virtio-blk-pci,drive=o -drive file=$Q,format=qcow2,if=none,id=c,discard=unmap,detect-zeroes=unmap -device virtio-blk-pci,drive=c -drive file=$W/tools.ext4,format=raw,if=none,id=t,readonly=on -device virtio-blk-pci,drive=t -display none -serial file:$W/in.serial -monitor none -nic none
  tr -d '\r' < $W/in.serial | grep -a '^R36 ' | sed 's/^/     /' | cut -c1-240; }
word() { tr -d '\r' < $W/$1.serial | sed -n "s/^.*R36 $2: *//p" | tail -1 | sed 's/ *$//'; }
# start STEP [more words for the kernel]: one start of the card to its report, or to the cut
start() { local q t=0 a how=ended; a=$(word in append); : > $W/run.serial; qemu-system-aarch64 -M virt -cpu cortex-a53 -smp 2 -m 1024 -kernel /p/Image -append "$a ${2:-} console=ttyAMA0 loglevel=4 r36step=$1 systemd.set_credential_binary=systemd.extra-unit.r36-step.service:$UNIT systemd.wants=r36-step.service" \
    -drive file=$Q,format=qcow2,if=none,id=c,discard=unmap,detect-zeroes=unmap -device virtio-blk-pci,drive=c,bootindex=1 -drive file=$W/tools.ext4,format=raw,if=none,id=t,readonly=on -device virtio-blk-pci,drive=t ${TWO:+-drive file=$W/two.qcow2,format=qcow2,if=none,id=z -device virtio-blk-pci,drive=z} -display none -serial file:$W/run.serial -monitor none -nic none & q=$!
  while kill -0 $q 2>/dev/null; do sleep .1; t=$((t+1)); grep -aq R36CUT $W/run.serial && { kill -9 $q; how='THE POWER WAS CUT'; break; }; [ $t -lt 5000 ] || { kill -9 $q; no "never ended: $(tail -c 300 $W/run.serial)"; break; }; done; wait $q 2>/dev/null; echo "     start $1: $((t/10)) s, $how"; tr -d '\r' < $W/run.serial | grep -aoE 'R36 (said|took|drive|kept|fsck|at|table|own)[ :].*' | cut -c1-240 | sed 's/^/     /'; }
whole() { local a b; a=$(word in kept); b=$(word run kept); [ -n "$a" ] && [ "$a" = "$b" ] && ok "$1: everything on the drive is as it was ($(echo $a | cut -d' ' -f1) files)" || no "$1: before $a, now $b"; }
big() { local m; m=$(word run drive); m=${m%% *}; [ "${m:-0}" -gt ${2:-21000} ] && ok "$1: the games drive has $m MB" || no "$1: the games drive has only ${m:-0} MB"; }
small() { local m; m=$(word run drive); m=${m%% *}; [ "${m:-0}" -lt 1100 ] && ok "$1: left alone, $m MB" || no "$1: it was changed: $m MB"; }
mine() { [ -n "$(word in own)" ] && [ "$(word in own)" = "$(word run own)" ] && ok "$1: Wi-Fi and players as they were" || no "$1: Wi-Fi or players changed"; }
# nothing at all: the card's table, the drive's size and every file the same, and the script says so
same() { local t; whole "$1"; mine "$1"; big "$1" 52000; t=$(word in table); [ -n "$t" ] && [ "${t%% *}" = "$(word run table)" ] && ok "$1: the card's table byte for byte (${t#* })" || no "$1: the table changed"; grep -aq 'games drive: 5[0-9]* MB, up to the end of the card: nothing to do' $W/run.serial && ok "$1: it says there is nothing to do" || no "$1: it does not say so"; }
for K in "$@"; do echo "== $WHO $K"; Q=$W/card.qcow2; rm -f $Q $W/two.qcow2 $W/tools.ext4; TWO=; case $K in *inuse*|cj-*) S=$INUSE;; *) S=$BIG;; esac; qemu-img create -q -f qcow2 -F raw -b $B $Q $S
  T=$W/t; mkdir -p $T; cp /s/grow-list.sh /s/grow-in.sh /s/grow-step.sh /o/usr/local/lib/r36/firstboot.sh /o/etc/systemd/system/r36-firstboot.service $T/; rm -f $W/tools.ext4; mke2fs -q -F -t ext4 -L growtest -d $T $W/tools.ext4 30M || exit 2
  vm prep $K; [ $K = two ] && { cp $Q $W/two.qcow2; TWO=1; }
  case $K in
  trial) start look init=/usr/local/lib/r36/try-init.sh; small 'first start of a new system'; start look; big 'the start after it'; whole trial;;
  inuse) start look; same inuse; start look; same 'inuse, the start after it';;
  cj-*) start $K; grep -aq R36CUT $W/run.serial || no "$K: the moment never came"; start look; big $K 48000; whole $K; mine $K; start look; big "$K, the start after it" 48000; whole "$K, the start after it";;
  inusesmall) start look; big $K 48000; whole $K; mine $K; start look; big "$K, the start after it" 48000; whole "$K, the start after it";;
  cut-*) start $K; grep -aq R36CUT $W/run.serial || no "$K: the moment never came"; start look; big $K; whole $K;;
  two) before=$(qemu-img convert -O raw $W/two.qcow2 /dev/stdout 2>/dev/null | head -c 9000000000 | sha256sum | cut -c1-16); start look; big two; whole two; after=$(qemu-img convert -O raw $W/two.qcow2 /dev/stdout 2>/dev/null | head -c 9000000000 | sha256sum | cut -c1-16); [ -n "$before" ] && [ "$before" = "$after" ] && ok "the second card is untouched" || no "the second card was written";;
  full) start look; big full; start look; big full; whole full; echo "     nothing to do took $(word run took)";;
  *) start look; big $K; whole $K; start look; big "$K, the start after it"; whole "$K, the start after it";; esac
  # (the power went with the drive open: its "in use" mark, and that alone, is still there; the console's own check at a start takes it off, this image is from before that)
  f=$(word run fsck); case $K in cut-*|cj-*) [[ $f = *"boot sector and its backup"*"65:01/00   Not automatically fixing"* ]] && f=clean;; esac; [ "$f" = clean ] && ok "$K: the drive checks clean" || no "$K: fsck: $(word run fsck)"; echo "     layer $(du -m $Q | cut -f1) MB"; done
[ $fail = 0 ] && echo "$WHO: ALL PASSED" || echo "$WHO: FAILED"; exit $fail
