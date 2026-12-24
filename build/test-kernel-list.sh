#!/bin/bash
# Checked-against: kernel-list.sh. 20 Dec 2026.   bash test-kernel-list.sh
D=$(cd "$(dirname "$0")" && pwd); T=$(mktemp -d); bad=0; ok() { if [ "$1" = "$2" ]; then echo "ok   $3"; else echo "FAIL $3 (exit $1)"; bad=1; fi; }; mkdir -p $T/k/linux $T/k/joypad; for n in 1 2 3; do echo "patch $n" > $T/k/linux/000$n-x.patch; done; L="bash $D/kernel-list.sh"
$L write $T/k $T/p >/dev/null; $L check $T/k $T/p >/dev/null; ok $? 0 "what the kernel was built with is what the source says"
echo "patch 4" > $T/k/linux/0004-new.patch; o=$($L check $T/k $T/p); ok $? 1 "a patch added to the source and not to the kernel stops it"; grep -q "0004-new" <<< "$o"; ok $? 0 "and it is named"
echo "linux/0004-new.patch waits for a console" > $T/k/HELD; $L check $T/k $T/p >/dev/null; ok $? 0 "held, with a reason: let through"; echo "linux/0004-new.patch" > $T/k/HELD; $L check $T/k $T/p >/dev/null; ok $? 1 "held with no reason: stopped"; : > $T/k/HELD; rm $T/k/linux/0004-new.patch
echo "changed" >> $T/k/linux/0002-x.patch; $L check $T/k $T/p >/dev/null; ok $? 1 "a patch changed after the kernel was built stops it"; echo "patch 2" > $T/k/linux/0002-x.patch; rm $T/k/linux/0003-x.patch; $L check $T/k $T/p >/dev/null; ok $? 1 "a patch in the kernel and gone from the source stops it"; $L check $T/k $T/none >/dev/null; ok $? 1 "a kernel that says nothing is not let through"
[ $bad = 0 ] && echo "kernel list: all passed" || { echo "kernel list: FAILED"; exit 1; }
