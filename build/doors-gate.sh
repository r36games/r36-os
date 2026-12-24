#!/bin/bash
# Checked-against: build/kid-gate.sh (reads the image the same way, starts nothing on it), the runtime's settings_on_top, kid_every_door and home_who_changes tests (R36_OLD: another copy of the runtime),
# build/r36s-image/test-back-in.mjs (the card's setup file). 20 Dec 2026.
# THE CHILD LOCKS AND THE KEYBOARD, PROVEN ON A FINISHED CARD IMAGE: the runtime and the setup program are read out of the image and run off screen here. The image is only read.
#   NODE=<node 22> R36_RT=<ultra-run of the same commit, with out/x64 and node_modules> bash build/doors-gate.sh IMAGE
# 1. Settings: the keyboard (Wi-Fi password, PIN, new profile) and the messages can be SEEN, at both sizes. 2. The Store service: each of its 12 doors refuses a child, however the child came to be playing.
# 3. The menu: nothing of a grown-up's in any picture once a child is chosen. 4. A card setup with a 4 to 8 digit PIN sets that PIN; one that cannot be used turns nothing on.
set -euo pipefail; I=$1; H=$(cd "$(dirname "$0")" && pwd); N=${NODE:-node}; RT=${R36_RT:?the runtime with its PC build}; W=$(mktemp -d "${TMPDIR:-/tmp}/doors-gate.XXXXXX"); P=$(command -v sfdisk || echo /usr/sbin/sfdisk); D=$(command -v debugfs || echo /usr/sbin/debugfs)
read -r S C < <("$P" -d "$I" | awk -F'[=,]' '/2 :/{gsub(/ /,"");print $2, $4}'); X="$I?offset=$((S*512))"; [ "$C" -gt 1000000 ]
mkdir -p $W/rt/games $W/rt/out $W/t/overlay/usr/local/lib/r36; for d in settings kit lang vendor fonts; do "$D" -R "rdump /opt/r36/$d $W/rt" "$X" 2>/dev/null || true; done; "$D" -R "rdump /opt/r36/games/_home $W/rt/games" "$X" 2>/dev/null
for f in $("$D" -R "ls -p /opt/r36" "$X" 2>/dev/null | awk -F/ '$6 ~ /\.(mjs|json)$/ {print $6}'); do "$D" -R "dump /opt/r36/$f $W/rt/$f" "$X" 2>/dev/null; done
for f in $("$D" -R "ls -p /usr/local/lib/r36" "$X" 2>/dev/null | awk -F/ '$6 ~ /\.py$/ {print $6}'); do "$D" -R "dump /usr/local/lib/r36/$f $W/t/overlay/usr/local/lib/r36/$f" "$X" 2>/dev/null; done
[ -s $W/rt/ultra-run.mjs ] && [ -s $W/rt/settings/profiles.mjs ] && [ -s $W/rt/games/_home/home.mjs ] && [ -s $W/t/overlay/usr/local/lib/r36/setup-import.py ] || { echo "doors-gate: the runtime or the setup program could not be read out of $I"; exit 1; }
echo "read out of the card: $(find $W/rt -type f | wc -l) runtime files, version $("$D" -R "cat /etc/r36/version" "$X" 2>/dev/null)"
ln -s "$(readlink -f $RT/out/x64)" $W/rt/out/x64; ln -s "$(readlink -f $RT/node_modules)" $W/rt/node_modules; cp $H/r36s-image/test-back-in.mjs $W/t/
export NODE_OPTIONS="--import=file://$RT/test_net_guard.mjs"; bad=0   # (nothing here leaves this computer)
one() { local n=$1 want=$2; shift 2; "$@" > $W/$n.txt 2>&1 || true; local p f; p=$(sed -n 's/^# pass //p' $W/$n.txt); f=$(sed -n 's/^# fail //p' $W/$n.txt)
  if [ "${f:-1}" = 0 ] && [ "${p:-0}" -ge $want ]; then echo "DOORS PASS $n ($p)"; else echo "DOORS FAIL $n (pass ${p:-none}, fail ${f:-none}, wanted $want)"; grep -E "not ok|error:" $W/$n.txt | head -8 | cut -c1-220; bad=1; fi; }
cd $RT; one keyboard-seen 11 env R36_OLD=$W/rt "$N" --test settings_on_top.test.mjs; one store-doors 4 env R36_OLD=$W/rt "$N" --test kid_every_door.test.mjs; one child-menu 9 env R36_OLD=$W/rt "$N" --test home_who_changes.test.mjs; one pin-setup 6 env R36_RT=$W/rt "$N" --test $W/t/test-back-in.mjs
grep -q "ok .*a PIN of 4 to 8 digits works" $W/pin-setup.txt || { echo "DOORS FAIL the longer PIN was not tried"; bad=1; }
[ $bad = 0 ] && echo "DOORS GATE PASSED $(basename "$I")" || echo "DOORS GATE FAILED $(basename "$I"): $W"; exit $bad
