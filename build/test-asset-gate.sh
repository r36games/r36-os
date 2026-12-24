#!/bin/bash
# asset-gate.sh on a scratch games folder (18 Dec 2026): a literal joined to a base folder at run time ("assets/" + "zone/city.jpg")
# is whole when the file is in the game; a game whose assets/ folder is missing (DUSTLINE, 0.3.4) still fails.
set -u; H=$(cd "$(dirname "$0")" && pwd); T=$(mktemp -d "${TMPDIR:-/tmp}/agtest.XXXXXX"); fail=0
mkdir -p $T/g/base/assets/zone $T/g/gone $T/g/near/img
echo "const B = \"assets/\"; load(B + \"zone/city.jpg\");" > $T/g/base/main.mjs; : > $T/g/base/assets/zone/city.jpg
echo "load(\"assets/ground.png\");" > $T/g/gone/main.mjs
echo "load(\"img/a.png\");" > $T/g/near/main.mjs; : > $T/g/near/img/a.png
o=$(GATE_TMP=$T bash $H/asset-gate.sh $T/g 2>&1); r=$?
[ $r = 1 ] || { echo "FAIL: exit $r, want 1 (gone is missing its assets)"; fail=1; }
grep -q "MISSING: game gone: gone/main.mjs names assets/ground.png" <<< "$o" || { echo "FAIL: the missing assets folder was not named"; fail=1; }
grep -q "MISSING: game base" <<< "$o" && { echo "FAIL: a base-joined path counted as missing"; fail=1; }
grep -q "MISSING: game near" <<< "$o" && { echo "FAIL: a path next to its file counted as missing"; fail=1; }
# (24 Dec) known absences: right file and path passes; a changed file, another path, an empty list do not
mkdir -p $T/k/old; echo 'logo("art/logo.png");' > $T/k/old/main.mjs; h=$(sha256sum < $T/k/old/main.mjs | cut -d' ' -f1)
echo "$h old/main.mjs art/logo.png" > $T/abs; ABSENT=$T/abs GATE_TMP=$T bash $H/asset-gate.sh $T/k > /dev/null 2>&1 || { echo "FAIL: a known absence was refused"; fail=1; }
echo "$h old/main.mjs art/other.png" > $T/abs; ABSENT=$T/abs GATE_TMP=$T bash $H/asset-gate.sh $T/k > /dev/null 2>&1 && { echo "FAIL: another path passed"; fail=1; }
echo "$h old/main.mjs art/logo.png" > $T/abs; echo 'logo("art/logo.png"); ' > $T/k/old/main.mjs; ABSENT=$T/abs GATE_TMP=$T bash $H/asset-gate.sh $T/k > /dev/null 2>&1 && { echo "FAIL: a changed file passed"; fail=1; }
echo 'logo("art/logo.png");load("art/two.png");' > $T/k/old/main.mjs; echo "$(sha256sum < $T/k/old/main.mjs | cut -d' ' -f1) old/main.mjs art/logo.png" > $T/abs; ABSENT=$T/abs GATE_TMP=$T bash $H/asset-gate.sh $T/k > /dev/null 2>&1 && { echo "FAIL: a second missing picture passed"; fail=1; }
rm -f $T/k/old/main.mjs $T/abs; rmdir $T/k/old $T/k
for f in $T/g/base/assets/zone/city.jpg $T/g/base/main.mjs $T/g/gone/main.mjs $T/g/near/main.mjs $T/g/near/img/a.png; do rm -f $f; done
rmdir $T/g/base/assets/zone $T/g/base/assets $T/g/base $T/g/gone $T/g/near/img $T/g/near $T/g $T 2>/dev/null
[ $fail = 0 ] && echo "asset gate: all passed"; exit $fail
