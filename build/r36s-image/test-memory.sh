#!/bin/bash
# Checked-against: overlay/usr/local/lib/r36/setup.sh (the MEMORY block), Linux 6.12 Documentation/admin-guide/sysctl/vm.rst
# (min_free_kbytes, watermark_boost_factor, swappiness, page-cluster) and block/queue-sysfs (read_ahead_kb). 18 Dec 2026.
# THE MEMORY TEST (max-out pass): the start-up script is run for real against a fake /sys and /proc with sysctl, modprobe, mkswap
# and swapon replaced by recorders, and what it wrote is read back: swap in RAM at half the RAM on lz4, swappiness 100,
# page-cluster 0, 16 MB kept free, no watermark boost, 512 KB read-ahead on every card, and never a CPU or GPU clock above the
# device's ceiling. No console needed.   bash test-memory.sh      exit 1 on any failure
set -u; D=$(cd "$(dirname "$0")" && pwd); S=$D/overlay/usr/local/lib/r36/setup.sh; T=$(mktemp -d); bad=0
ok() { if eval "$2"; then echo "ok   $1"; else echo "FAIL $1"; bad=1; fi; }
mkdir -p $T/bin $T/sys/block/zram0 $T/sys/block/mmcblk0/queue $T/sys/block/mmcblk1/queue $T/proc
echo 128 > $T/sys/block/mmcblk0/queue/read_ahead_kb; echo 128 > $T/sys/block/mmcblk1/queue/read_ahead_kb
: > $T/sys/block/zram0/comp_algorithm; : > $T/sys/block/zram0/disksize; printf 'MemTotal:         948000 kB\n' > $T/proc/meminfo; : > $T/proc/swaps
for c in sysctl modprobe mkswap swapon; do printf '#!/bin/sh\necho "%s $*" >> %s/calls\n' $c $T > $T/bin/$c; chmod +x $T/bin/$c; done
# the MEMORY block alone (from its heading to the clocks heading), with /sys and /proc pointed at the fake tree
awk '/^# MEMORY/{on=1} /^# clocks and heat points/{on=0} on' "$S" | sed -e "s#/sys/#$T/sys/#g" -e "s#/proc/#$T/proc/#g" > $T/mem.sh
ok "the MEMORY block was found in setup.sh" '[ -s $T/mem.sh ] && grep -q zram $T/mem.sh'
PATH=$T/bin:$PATH bash $T/mem.sh; C=$(cat $T/calls 2>/dev/null)
ok "swap in RAM: lz4, half the RAM (474000K), made and turned on first in line" '[ "$(cat $T/sys/block/zram0/comp_algorithm)" = lz4 ] && [ "$(cat $T/sys/block/zram0/disksize)" = 474000K ] && echo "$C" | grep -q "^swapon -p 100 /dev/zram0"'
ok "swappiness 100 and one page at a time" 'echo "$C" | grep -q "vm.swappiness=100" && echo "$C" | grep -q "vm.page-cluster=0"'
ok "16 MB kept free" 'echo "$C" | grep -q "vm.min_free_kbytes=16384"'
ok "no watermark boost" 'echo "$C" | grep -q "vm.watermark_boost_factor=0"'
ok "512 KB read-ahead on every card" '[ "$(cat $T/sys/block/mmcblk0/queue/read_ahead_kb)" = 512 ] && [ "$(cat $T/sys/block/mmcblk1/queue/read_ahead_kb)" = 512 ]'
ok "the block never writes a clock" '! grep -qE "scaling_(max|min)_freq|max_freq|min_freq|governor" $T/mem.sh'
mv "$T" "$T.done" 2>/dev/null; exit $bad
