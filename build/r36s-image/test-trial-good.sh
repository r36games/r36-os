#!/bin/bash
# Checked-against: overlay trial-good.sh, slot.sh status/good/guard (their words). 25 Dec 2026.   bash build/r36s-image/test-trial-good.sh FOLDER   (FOLDER: a new one)
# A system on trial is kept only when it can play: right at once, right at the third try, never, a test that hangs, one that says nothing; and nothing is asked of a system that is not on trial
set -u; H=$(cd "$(dirname "$0")" && pwd); W=${1:?FOLDER}; mkdir -p "$W" || exit 2; n=0; bad=0
printf '#!/bin/bash\ncase $1 in status) printf "{\\"slots\\":2,\\"slot\\":\\"b\\",\\"good\\":\\"a\\",\\"try\\":\\"%%s\\",\\"wentBack\\":null}\\n" "$TRY";; *) echo "$1" >> %s/said;; esac\n' "$W" > "$W/slot.sh"; mkdir -p "$W/etc"; echo 'R36 Games OS for r36-ultra 9.9.9' > "$W/etc/version"
t() { local want=$1 what=$2; n=$((n + 1)); : > "$W/said"; : > "$W/runs"; rm -f "$W/r36-check.txt"; R36_SLOT_SH=$W/slot.sh R36_CHECK_RUN="bash $W/play.sh" R36_BOOT=$W R36_RUN=$W R36_ETC=$W/etc R36_CHECK_NAP=0 R36_CHECK_WAIT=6 bash "$H/overlay/usr/local/lib/r36/trial-good.sh" > "$W/out" 2>&1
  if [ "$(cat "$W/said" | tr '\n' ' ')" = "$want " ] && { [ -z "${3:-}" ] || grep -q "$3" "$W/r36-check.txt"; } && { [ "$want" != good ] || [ ! -e "$W/r36-check.txt" ]; } && [ "$(wc -l < "$W/runs")" = "${4:-1}" ]; then echo "ok   $what"; else bad=$((bad + 1)); echo "FAIL $what: $(tr '\n' ' ' < "$W/said") | $(tr '\n' ' ' < "$W/out")"; fi; }
R="echo x >> $W/runs"; echo "$R; echo '[playcheck] ok: 30 pictures, 2 sounds'; sleep 9" > "$W/play.sh"; export TRY=b; t good 'it can play: kept at once'
echo "$R; [ \$(wc -l < $W/runs) = 3 ] && echo '[playcheck] ok: 30' || exit 1" > "$W/play.sh"; t good 'the third try counts too' '' 3
echo "$R; echo '[playcheck] NO: native.aStore16 is not a function'; sleep 9" > "$W/play.sh"; t guard 'it cannot: the console starts the side before, and says why' '^9.9.9 .*aStore16' 3
echo "$R; exit 1" > "$W/play.sh"; t guard 'it says nothing and ends, and how it ended is kept' '^try 3: no word from it (ended by itself with 1 ' 3; grep -q '^at 20.* kB of memory left$' "$W/r36-check.txt" || { bad=$((bad + 1)); echo 'FAIL when, and how much memory was left'; }
echo "$R; echo one; echo 'Error: kmsdrm not available'; echo '    at the add-on'; exit 1" > "$W/play.sh"; t guard 'the last lines of the program are kept on the card' '^    at the add-on$' 3; head -1 "$W/r36-check.txt" | grep -qx '9.9.9 Error: kmsdrm not available' || { bad=$((bad + 1)); echo "FAIL the first line is the version and the reason: $(head -1 "$W/r36-check.txt")"; }
 echo "$R; sleep 60" > "$W/play.sh"; t guard 'it hangs' 'no word from it' 3
echo "$R; echo '[ultra-run] done {\"faults\":1,\"x\":\"TypeError\"}'; echo '[ultra-run] FAULT TypeError: no such file'; exit 1" > "$W/play.sh"; t guard 'of all it said, the fault itself is the reason' '^9.9.9 \[ultra-run\] FAULT TypeError: no such file$' 3
echo "$R; echo '[playcheck] ok'" > "$W/play.sh"; export TRY=; t good 'not on trial: nothing is asked' '' 0 2>/dev/null
echo "$((n - bad)) of $n"; exit $((bad > 0))
