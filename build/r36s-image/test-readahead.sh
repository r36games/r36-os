#!/bin/bash
# Checked-against: overlay usr/local/lib/r36/readahead.py (learn) and readahead.sh (play). 18 Dec 2026, boot speed.
# THE READ-AHEAD LIST, no console: a folder stands for /; a file of the runtime that was read is listed with the pages read, one that
# was not read is not; readahead.sh reads the list and skips a file that has gone; an empty or missing list does nothing.
set -u; D=$(cd "$(dirname "$0")" && pwd); L=$D/overlay/usr/local/lib/r36; T=$(mktemp -d); bad=0
ok() { if eval "$2"; then echo "ok   $1"; else echo "FAIL $1"; bad=1; fi; }
mkdir -p $T/opt/r36/vendor; head -c 300000 /dev/urandom > $T/opt/r36/vendor/read.bin; head -c 300000 /dev/urandom > $T/opt/r36/vendor/unread.bin
sync -f $T/opt/r36/vendor/unread.bin 2>/dev/null || sync
python3 -c "import os,sys; fd=os.open(sys.argv[1],os.O_RDONLY); os.posix_fadvise(fd,0,0,os.POSIX_FADV_DONTNEED); os.close(fd)" $T/opt/r36/vendor/unread.bin
cat $T/opt/r36/vendor/read.bin > /dev/null
python3 -B $L/readahead.py learn $T/list $T 1 > $T/out.txt; ok "learn writes the list ($(cat $T/out.txt))" '[ -s $T/list ]'
ok "the file that was read is listed from page 0, as a path under / (/opt/r36/vendor/read.bin 0 N)" 'grep -qE "^/opt/r36/vendor/read.bin 0 [0-9]+$" $T/list'
ok "the file that was not read is not listed" '! grep -q unread.bin $T/list'
sed "s#^/#$T/#" $T/list > $T/play; echo "$T/gone.bin 0 4" >> $T/play
sh $L/readahead.sh $T/play; r=$?; ok "readahead.sh reads the list, skips a file that has gone, exit 0" '[ $r = 0 ]'
sh $L/readahead.sh $T/none; r=$?; ok "no list: nothing, exit 0" '[ $r = 0 ]'
rm -f $T/opt/r36/vendor/*.bin $T/list $T/play $T/out.txt; rmdir $T/opt/r36/vendor $T/opt/r36 $T/opt $T
[ $bad = 0 ] && echo "readahead: all passed" || { echo "readahead: FAILED"; exit 1; }
