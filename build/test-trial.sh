#!/bin/bash
# Checked-against: test-bench-kernel.sh (the same proof for the measuring kernel), r36-trial.sh, trial-dtb.sh, assemble.sh's boot.scr (played here by "power": the one try is counted before the kernel starts). 23 Dec 2026
# The fast settings come back after every start that ends in order, and a start that hangs, dies before the system is up, or is cut off is followed by the plain one with nobody doing anything.
#   bash build/test-trial.sh [a real R36 Ultra board file]
set -u; H=$(cd "$(dirname "$0")" && pwd); K=$H/trial/r36-trial.sh; T=$(mktemp -d); bad=0; export R36_ROOT=$T
ok() { if eval "$1"; then echo "ok   $2"; else echo "FAIL $2"; bad=1; fi; }
B=$T/boot/firmware; E=$B/extlinux/extlinux.conf; S=$B/r36slot.txt; V=$T/var/lib/r36; R=$T/run; mkdir -p $B/extlinux $T/etc/r36 $T/proc $R $V
conf() { printf 'DEFAULT %s\n' $1; for l in a:02 b:04; do printf 'LABEL %s\n  LINUX /Image\n  FDT /dtb/x.dtb\n  APPEND root=PARTUUID=52365301-%s rw panic=10 r36slot=%s quiet\n' ${l%:*} ${l#*:} ${l%:*}; done; }
part() { awk -v l="$1" '/^LABEL /{f=($2==l); next} f' $2; }
slot() { printf 'r36good=%s\nr36try=%s\nr36tries=%s\n' "$1" "$2" "$3"; }
# what the bootloader does at the power button: the count first, then the file; leaves the chosen start's kernel line in proc/cmdline and its kernel in $LINUX
# (boot.scr's look at the console: the same sum, worked out here in python so that r36-trial's own is checked by another hand. test-boot-script.sh runs the real words in a real U-Boot)
SN=$T/proc/device-tree/serial-number; mkdir -p ${SN%/*}; console() { printf '%s\0' "$1" > $SN; }
same() { python3 - $SN $B/r36fast.txt <<'Y'
import sys, zlib
try: f = dict(l.strip().split('=') for l in open(sys.argv[2])); n = open(sys.argv[1], 'rb').read().strip(b'\0')
except OSError: sys.exit(1)
sys.exit(not n or '-'.join('%x' % b for b in zlib.crc32(b'r36salt=' + f['r36salt'].encode() + b'\nserial#=' + n + b'\n\0').to_bytes(4, 'big')) != f['r36id'])
Y
}
power() { local c=$E t n l; t=$(sed -n 's/^r36try=//p' $S); if [ "$t" = t ] && ! same; then c=$B/extlinux/good.conf; t=; fi; n=$(sed -n 's/^r36tries=//p' $S); if [ -n "$t" ]; then if [ "$n" = 0 ]; then c=$B/extlinux/good.conf; else slot "$(sed -n 's/^r36good=//p' $S)" "$t" 0 > $S; fi; fi
  l=$(sed -n 's/^DEFAULT //p' $c); part $l $c | sed -n 's/^ *APPEND //p' > $T/proc/cmdline; LINUX=$(part $l $c | sed -n 's/^ *LINUX //p'); FDT=$(part $l $c | sed -n 's/^ *FDT //p'); rm -f $R/*; }
up() { bash $K back; [ "${1:-}" = nomenu ] || touch $R/r36-slot-good; }   # the start reaches the system, and its menu
off() { bash $K end; }                                                   # it ends in order (without it: a hang, a cut)
runs() { sed -n 's/.*r36trial=\([a-z]*\).*/\1/p' $T/proc/cmdline | grep . || echo plain; }
fresh() { conf a > $E; cp $E $B/extlinux/good.conf; cp $E $T/first; slot a "" 0 > $S; rm -f $R/* $V/* $B/r36fast.txt; console 0a1b2c3d4e5f6071; }
fresh; bash $K back > /dev/null 2>&1; echo 'x r36slot=a quiet' > $T/proc/cmdline; printf '{\n  "gpu_max_mhz": 480,\n  "thermal_c": [90, 95]\n}\n' > $T/etc/r36/device.json
echo 'R36 Games OS for r36-ultra 0.3.11' > $T/etc/r36/version; touch $R/r36-slot-good; ok '! bash $K best > /dev/null && ! bash $K back > /dev/null && ! bash $K end > /dev/null && cmp -s $E $T/first' "not a test version: refused, nothing changed"
echo 'R36 Games OS for r36-ultra 0.3.10-TEST4' > $T/etc/r36/version; ok '! bash $K best > /dev/null && cmp -s $E $T/first && [ "$(cat $S)" = "$(slot a "" 0)" ]' "no fast board file for this screen: refused, nothing changed"
for t in best mem gpu; do mkdir -p $B/trial-$t; echo d > $B/trial-$t/x.dtb; done; ok '! bash $K best > /dev/null && cmp -s $E $T/first' "no fast kernel: refused, nothing changed"; echo k > $B/trial-best/Image
# the first start of a new card, and the ones after it
fresh; power; ok '[ "$(runs) $LINUX $FDT" = "plain /Image /dtb/x.dtb" ]' "a new card: the first start is the plain one"; up; off; power; ok '[ "$(runs) $LINUX $FDT" = "best /trial-best/Image /trial-best/x.dtb" ]' "the second is the best, with its own kernel and board file"
ok '[ "$(sed "1d; /^LABEL trial/,\$d" $E)" = "$(sed 1d $T/first)" ] && cmp -s $B/extlinux/good.conf $T/first' "the plain labels are as they were"
up; ok 'cmp -s $E $T/first && [ "$(cat $S)" = "$(slot a "" 0)" ]' "as soon as it is up, the plain start is the one named next"
ok 'grep -q "\"gpu_max_mhz\": 600" $R/r36-trial-device.json && [ "$(diff $T/etc/r36/device.json $R/r36-trial-device.json | grep -c "^>")" = 1 ]' "this start's own copy says 600, nothing else (the heat limits) differs"
off; for i in 1 2 3; do power; ok '[ $(runs) = best ]' "start after start in order: best again ($i)"; up; off; done; ok '[ ! -e $V/best-open ] && [ ! -e $V/best-bad ]' "and nothing is counted against it"
# what the coordinator asked: a frozen console
power; up; power; ok '[ "$(runs) $LINUX $FDT" = "plain /Image /dtb/x.dtb" ]' "a best start that hangs in play, power button: plain, with the earlier kernel"; up; ok '[ "$(cat $V/best-bad)" = 1 ] && [ ! -e $R/r36-trial-device.json ]' "it is counted, and the ceiling is 480 again"
off; power; ok '[ $(runs) = best ]' "after a plain start that ended in order: best is tried again"; power; ok '[ "$(runs) $LINUX" = "plain /Image" ]' "a best start whose kernel never came up (nothing of ours ran): plain"; up; ok '[ "$(cat $V/best-bad)" = 2 ] && cmp -s $E $T/first' "counted too, and nothing of it is left on BOOT"
off; power; ok '[ $(runs) = plain ]' "two bad ends in a row: it stays plain"; up; off; power; ok '[ $(runs) = plain ]' "and stays so"; up; bash $K best > /dev/null; ok 'bash $K status | grep -q "next best best on bad-ends 0"' "asked for again: from the next start on"; off; power; up; off; power; ok '[ $(runs) = best ]' "and it holds"
up nomenu; off; power; ok '[ $(runs) = plain ]' "a best start whose menu never came up, switched off in order: plain"
# the service asked for again and again while the console comes up (24 Dec 2026, the second Ultra: three runs in one start, "stopped, bad-ends 2", and both ends had been clean)
fresh; power; up; off; for n in 1 2 3; do power; up; up; up; ok '[ $(runs) = best ] && [ ! -e $V/best-bad ] && [ -e $V/best-open ]' "three runs in one start, an end in order: none counted ($n)"; off; done
power; up; up; up; power; up; up; up; ok '[ $(runs) = plain ] && [ "$(cat $V/best-bad)" = 1 ]' "a real cut, with three runs in each start: one counted, not three"; off; power; ok '[ $(runs) = best ]' "and the best is tried again"; power; up; up; up; ok '[ "$(cat $V/best-bad)" = 2 ]' "a kernel that never came up: one more"; off; power; ok '[ $(runs) = plain ]' "two real ones in a row still stop it"
fresh; power; printf 'mem' > $B/r36-trial.txt; up; up; up; off; power; ok '[ $(runs) = mem ]' "a word on BOOT is still asked for after the later runs"
fresh; power; up; off; power; up; rm -f $R/r36-trial-back; up; ok '[ ! -e $V/best-bad ] && [ -e $V/best-open ]' "a run cut off half way and begun again: this start is not taken for the one before"
ok 'grep -q "^RemainAfterExit=yes" $H/trial/r36-trial-back.service' "and the service stays active after its one run"
# ONE CONSOLE: the card is moved to another one
fresh; power; up; off; power; up; off; ok '[ "$(sed -n 1p $E)" = "DEFAULT trial" ]' "the card leaves the first console with a fast start asked for"; cp $B/r36fast.txt $T/one
console ffeeddccbbaa9988; power; ok '[ "$(runs) $LINUX $FDT" = "plain /Image /dtb/x.dtb" ]' "in another console: its first start is the plain one"; up; ok '[ ! -e $V/best-bad ] && [ ! -e $V/best-open ] && cmp -s $E $T/first && [ "$(cat $S)" = "$(slot a "" 0)" ]' "nothing is counted against it"
ok '! cmp -s $B/r36fast.txt $T/one && same' "the card belongs to the new console now"; off; power; ok '[ $(runs) = best ]' "and its second start is the best"; power; up; ok '[ "$(cat $V/best-bad)" = 1 ]' "a hang there is counted there"; off
console 0a1b2c3d4e5f6071; power; ok '[ $(runs) = plain ]' "back in the first one: plain again"; up; ok '[ ! -e $V/best-bad ]' "and without the other one's bad end"
bash $K plain > /dev/null; off; console 1111222233334444; power; up; off; power; ok '[ $(runs) = best ]' "plain, asked for on one console, is not kept for another"
power; up; power; up; console 0a1b2c3d4e5f6071; power; up; off; power; ok '[ $(runs) = best ]' "nor are two bad ends"
fresh; power; up; off; power; console 5555666677778888; power; ok '[ $(runs) = plain ]' "a fast start that hung, then the card moved: plain"; up; ok '[ ! -e $V/best-bad ]' "and not counted against the new console"
fresh; rm -f $SN; power; up; off; power; ok '[ $(runs) = plain ] && [ ! -e $B/r36fast.txt ]' "a console that gives no number: always plain"; ok '! bash $K best > $T/say && grep -q "no number of its own" $T/say && cmp -s $E $T/first' "and asked for by hand: refused, nothing changed"
fresh; power; up; off; echo 'r36id=1-2-3-4' > $B/r36fast.txt; power; ok '[ $(runs) = plain ]' "a damaged r36fast.txt: plain"; up; off; power; ok '[ $(runs) = best ]' "and it is made again"
for i in $(seq 40); do console $(printf '%016x' $((i * 7919 * 104729))); rm -f $R/*; bash $K back; same || { ok false "the sum in number $i is not the bootloader's"; break; }; done; [ $i = 40 ] && ok 'same' "forty consoles: r36-trial and the other hand get the same sum"
console 0a1b2c3d4e5f6071; mkdir -p $T/bin; printf '#!/bin/bash\necho "$*" >> %s/logged\n' $T > $T/bin/logger; chmod +x $T/bin/logger; rm -f $B/r36fast.txt $R/*; PATH=$T/bin:$PATH bash $K back > $T/out 2>&1; PATH=$T/bin:$PATH bash $K status >> $T/out; ok '[ -s $T/logged ] && ! grep -qiE "0a1b2c3d4e5f6071|$(sed -n s/^r36id=//p $B/r36fast.txt)|$(sed -n s/^r36salt=//p $B/r36fast.txt)" $T/logged $T/out && ! grep -qi 0a1b2c3d4e5f6071 $B/r36fast.txt' "the number, the word and the sum are never logged or shown, and the number is not on the card"
# one start without one of the two, and plain
for t in mem gpu; do fresh; power; up; off; power; up; bash $K $t > /dev/null; off; power; ok '[ "$(runs) $LINUX $FDT" = "$t /trial-best/Image /trial-$t/x.dtb" ]' "$t: the next start is without it"; up; [ $t = mem ] && ok 'grep -q "\"gpu_max_mhz\": 600" $R/r36-trial-device.json' "mem: the graphics keep 600" || ok '[ ! -e $R/r36-trial-device.json ]' "gpu: the ceiling is 480"
  off; power; ok '[ $(runs) = best ]' "$t: and only that one"; done
up; bash $K normal > /dev/null; off; power; ok '[ $(runs) = plain ]' "normal: the next start is plain"; up; off; power; ok '[ $(runs) = best ]' "normal: and only that one"
up; bash $K plain > /dev/null; off; power; up; off; power; ok '[ $(runs) = plain ] && bash $K status | grep -q "best off"' "plain: it holds until best is asked for"
# with no computer beside it
fresh; power; printf 'MEM is not one\r\n' > $B/r36-trial.txt; up; ok 'cmp -s $E $T/first && [ ! -e $B/r36-trial.txt ]' "a file on BOOT with other words: nothing, and it is used up"
printf 'plain\r\n' > $B/r36-trial.txt; power; up; off; power; ok '[ $(runs) = plain ] && [ ! -e $B/r36-trial.txt ]' "a file on BOOT that says plain: plain, and it holds"; printf 'best' > $B/r36-trial.txt; up; off; power; ok '[ $(runs) = best ]' "a file that says best: best"
# the speeds in the answer are the console's own
mkdir -p $T/sys/class/devfreq/ff400000.gpu $T/sys/class/devfreq/dmc $T/sys/class/regulator/regulator.4 $T/sys/class/regulator/regulator.5; sp() { echo $1 > $T/sys/class/devfreq/ff400000.gpu/cur_freq; echo $2 > $T/sys/class/devfreq/ff400000.gpu/max_freq; echo $3 > $T/sys/class/devfreq/dmc/cur_freq; echo $3 > $T/sys/class/devfreq/dmc/max_freq; }
echo vdd_arm > $T/sys/class/regulator/regulator.4/name; echo 1 > $T/sys/class/regulator/regulator.4/microvolts; echo vdd_logic > $T/sys/class/regulator/regulator.5/name; echo 1175000 > $T/sys/class/regulator/regulator.5/microvolts
sp 600000000 600000000 786000000; ok 'bash $K status | grep -q "graphics 600/600 MHz memory 786/786 MHz supply 1175 mV"' "status: the speeds and the supply are read back from the console"; sp 480000000 480000000 666000000; ok 'bash $K status | grep -q "graphics 480/480 MHz memory 666/666 MHz"' "and say so when a fast start is not fast"
# beside an update
fresh; conf b > $E; conf b > $B/extlinux/good.conf; slot b "" 0 > $S; power; up; off; power; ok 'grep -q "52365301-04.*r36slot=b.*r36trial=best" $T/proc/cmdline' "on the other system drive: that one"; up; ok '[ "$(head -1 $E)" = "DEFAULT b" ]' "and back to it"
fresh; echo 'r36slot=a' > $T/proc/cmdline; touch $R/r36-slot-good; conf b > $E; cp $E $T/b; slot a b 1 > $S; bash $K end > /dev/null; ok '! bash $K best > /dev/null; cmp -s $E $T/b && [ "$(cat $S)" = "$(slot a b 1)" ]' "an update is waiting for its try: refused, the update and its count are not touched"
if [ -n "${1:-}" ]; then cp "$1" $T/u.dtb; SH=$(sha256sum < $T/u.dtb); bash $H/trial/trial-dtb.sh $T/u.dtb $T/o; ok '[ "$(sha256sum < $T/u.dtb)" = "$SH" ]' "the plain board file is not touched"
  v() { dtc -q -I dtb -O dts -s "$1" 2>/dev/null; }; v $T/u.dtb > $T/u.dts; for t in best mem gpu; do v $T/o/trial-$t/u.dtb > $T/$t.dts; diff $T/u.dts $T/$t.dts > $T/$t.diff; done
  ok '[ "$(grep -c "^<" $T/best.diff)" = 1 ] && grep -q "^<.*ddr_timing = <" $T/best.diff && ! grep -q "^<" $T/mem.diff && [ "$(grep -c "^<" $T/gpu.diff)" = 1 ]' "only the name of the memory's timing table is taken away, and only where the memory runs at 786"
  has() { fdtget -t u $T/o/trial-$1/u.dtb $2 opp-hz > /dev/null 2>&1; }; g6=/opp-table-1/opp-600000000 m7=/dmc_opp_table/opp-786000000
  ok 'has best $g6 && has best $m7 && has mem $g6 && ! has mem $m7 && ! has gpu $g6 && has gpu $m7' "each file has the steps its name says"
  ok 'diff <(sed -n "/thermal-zones {/,/^\t};/p" $T/u.dts) <(sed -n "/thermal-zones {/,/^\t};/p" $T/best.dts) > /dev/null && grep -q "thermal-zones {" $T/best.dts' "the heat steps and stops in the board file are the same"; sed -n 's/^> */     /p' $T/best.diff
  ok '! bash $H/trial/trial-dtb.sh $T/o/trial-best/u.dtb $T/o2 > /dev/null' "a board file that has it already: stops"; else echo "note no board file given: trial-dtb.sh was not run"; fi
[ $bad = 0 ] && echo "hardware trials: passed" || echo "hardware trials: FAILED"; exit $bad
