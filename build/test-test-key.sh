#!/bin/bash
# Checked-against: build/image-gate.sh (its test key block, taken out of the file and run as it stands), build/patch-image.sh (its key lines, the same way), overlay test-door.mjs testKey and post(). 23 Dec 2026
# THE KEY ON THE CARD. patch-image's own lines write it onto a small system drive, the gate's own block looks at it, and the console's own door, on the files read back out of that drive, is
# given the start of a test runtime that was really signed on the build machine (build/trial/signed). No private key is needed or read here. It leaves its small folder in TMPDIR (the preflight packs that away).
#   bash build/test-test-key.sh
set -u; H=$(cd "$(dirname "$0")" && pwd); export PATH=$PATH:/usr/sbin:/sbin; W=$(mktemp -d); bad=0; i=0; N=${NODE:-node}; OURS=$H/test-ed25519.pub; tr '0-9a-f' '1-9a-f0' < $OURS > $W/other.pub
ok() { echo "ok   $*"; }; fail() { echo "FAIL $*"; bad=1; }
# (the gate's block finds the key file beside itself, so it is run from here)
{ echo 'no() { echo "NO: $*"; }'; awk '/^if \[ -f \$W\/p2 \]; then TK=/{on=1} /^rm -f \$W\/p1/{on=0} on' $H/image-gate.sh; } > $H/key-block.tmp; [ "$(wc -l < $H/key-block.tmp)" -ge 5 ] || fail "the gate's key block was not found"
{ echo 'T=$W V=$1 TEST_KEY=$2'; awk '/^if \[ -n "\$\{TEST_KEY:-\}" \]; then \[\[/{on=1} on; on && /fi$/{exit}' $H/patch-image.sh; } > $W/ask.sh; grep -E '^ *echo "rm /etc/r36/test-key.pub"' $H/patch-image.sh > $W/put.sh
grep -q 'THIS IS A TEST CARD' $W/ask.sh && [ "$(wc -l < $W/put.sh)" = 1 ] || fail "patch-image's key lines were not found"
# card VERSION KEYFILE: a system drive that had some other key on it before, through patch-image's lines
card() { i=$((i + 1)); C=$W/$i; mkdir -p $C/f/etc/r36; echo "R36 Games OS for r36-ultra $1" > $C/f/etc/r36/version; echo '{"id":"r36-ultra"}' > $C/f/etc/r36/device.json; echo old > $C/f/etc/r36/test-key.pub
  truncate -s 8M $C/p2; mke2fs -q -F -t ext4 -d $C/f $C/p2; W=$C bash $W/ask.sh "$1" "$2" > $C/said 2>&1 || return 1; T=$C TEST_KEY=$2 bash $W/put.sh > $C/cmds; debugfs -w -f $C/cmds $C/p2 > /dev/null 2>&1; }
look() { local o; o=$(W=$C bash $H/key-block.tmp 2>&1); [ "$(wc -l <<< "$o")" = 1 ] && grep -qF -- "$1" <<< "$o" && ok "$2: $o" || fail "$2: $o"; }
cat > $W/door.mjs <<'J'
import fs from 'node:fs'; const [,, etc, dir, run] = process.argv; let out; process.env.R36_TEST_RT_DIR = run + '/rt'; fs.mkdirSync(run, {recursive: true}); const {makeTestDoor} = await import('./test-door.mjs');
const d = makeTestDoor({E: process.env, RUN: run, ETC: etc, log: () => {}, check: () => null, send: (r, c) => { out = c; }});
if (!d.on()) console.log('404 shut'); else { d.post({manifest: fs.readFileSync(dir + '/manifest.json', 'utf8'), sig: fs.readFileSync(dir + '/manifest.sig', 'utf8').trim()}, {}); console.log(String(out)); }
J
cp $H/r36s-image/overlay/usr/local/lib/r36/test-door.mjs $W/
door() { [ "$1" = '404 shut' ] || [ -d $H/trial/signed ] || { echo "skip $2 (it needs something signed with your own test key in build/trial/signed)"; return 0; }; local o f e; i=$((i + 1)); e=$W/e$i; mkdir $e; for f in version test-key.pub; do debugfs -R "dump /etc/r36/$f $e/$f" $C/p2 > /dev/null 2>&1; done; [ -s $e/test-key.pub ] || rm -f $e/test-key.pub
  o=$($N $W/door.mjs $e $H/trial/signed $W/run$i 2>&1); [ "$o" = "$1" ] && ok "$2 ($o)" || fail "$2: $o"; }
slip() { debugfs -w -R "rm /etc/r36/test-key.pub" $1 > /dev/null 2>&1; debugfs -w -R "write $OURS /etc/r36/test-key.pub" $1 > /dev/null 2>&1; }
card 0.3.10-TEST4 $OURS || fail "a test card with our key was refused: $(cat $C/said)"; look "test key: on this test card" "a test card"
debugfs -R "stat /etc/r36/test-key.pub" $C/p2 2>/dev/null | grep -q 'Mode: *0644' && ok "nobody but the system can change the key" || fail "the key's rights"
door 200 "a test runtime signed on the build machine gets past the test card's door"
card 0.3.10-TEST4 $W/other.pub; look "NO: a test card with a key that is not our test key" "a test card with another key"; door 403 "with another key on the card, what we signed is refused"
card 0.3.10-TEST4 "" && fail "a test card without the key was built" || ok "a test card without the key is not built: $(cut -c1-70 $C/said)"
debugfs -w -R "rm /etc/r36/test-key.pub" $C/p2 > /dev/null 2>&1; look "NO: a test card without the test key" "a test card without the key"; door "404 shut" "and its door is shut, as on TEST3"
card 0.3.11 ""; look "test key: not on this card" "a card for sale"; door "404 shut" "a card for sale: the door is not there"
slip $C/p2; look "NO: the card carries the test key and is not a test card" "a card for sale that got the key some other way"; door "404 shut" "even then its door is shut"
card 0.3.11 $OURS && fail "a card for sale was built with the key" || ok "a card for sale with the key is not built: $(cut -c1-70 $C/said)"
card 0.3.11 ""; cp $C/p2 $C/p4; slip $C/p4; look "NO: the card carries the test key and is not a test card" "the key on a card for sale's spare system"
rm -f $H/key-block.tmp; [ $bad = 0 ] && echo "test key on a card: passed" || echo "test key on a card: FAILED"; exit $bad
