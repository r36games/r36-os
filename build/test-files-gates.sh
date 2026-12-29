#!/bin/bash
# Checked-against: runtime-top.py, needs-gate.py, secret-gate.py, services-check.sh and their lists. 29 Dec 2026.
# THE GATES FOR MISSING FILES AND FOR KEYS go red for each thing they are there for, and are green without it.
#   bash build/test-files-gates.sh [RUNTIME_REPO COMMIT]     with them: the real runtime's top is in the two lists too. The key and the tokens here are made up, letter by letter, by this test
set -u; H=$(cd "$(dirname "$0")" && pwd); T=$(mktemp -d); command -v cygpath > /dev/null && { H=$(cygpath -m "$H"); T=$(cygpath -m "$T"); }; bad=0; PY=$(command -v python3 || command -v python)
ok() { if [ "$1" = "$2" ]; then echo "ok   $3"; else echo "FAIL $3 (got $1, not $2)"; bad=1; fi; }
# ---- the two lists
if [ -n "${1:-}" ]; then "$PY" -I $H/runtime-top.py "$1" "$2" > $T/top; ok $? 0 "the runtime at $2: everything at its top is in one of the two lists"; grep -E '^RUNTIME TOP' $T/top; fi
G=$T/repo; mkdir -p $G/ultra-run/net $G/ultra-run/secretplans; echo 1 > $G/ultra-run/a.mjs; echo 1 > $G/ultra-run/a.test.mjs; echo 1 > $G/ultra-run/net/x.sh; echo 1 > $G/ultra-run/secretplans/p
git -C $G init -q; git -C $G add .; git -C $G -c user.name=t -c user.email=t@t commit -qm t
top() { printf '%s\n' "$@" > $T/list; "$PY" -I $H/runtime-top.py $G HEAD $T/list > $T/out; }
top 'in a.mjs' 'in net/x.sh' 'out net ours' 'out secretplans ours'; ok "$?$(tr -d '\r' < $T/out | tr '\n' ' ')" '0ultra-run/a.mjs ultra-run/net/x.sh ' "both lists full: only what is under in goes in"
top 'in a.mjs' 'in net/x.sh' 'out net ours'; ok "$?$(grep -c 'secretplans stands in neither' $T/out)" 11 "a new folder nobody decided about stops the build, and is not packed by itself"
top 'in a.mjs' 'in net/x.sh' 'out net ours' 'out secretplans'; ok $? 1 "one that stays out without a reason stops it"; top 'in a.mjs' 'in net/y.sh' 'out net ours' 'out secretplans ours'; ok $? 1 "a line for a file that is gone stops it"
# ---- every file that is named is there
R=$T/card; mkdir -p $R/opt/r36/net $R/usr/local/lib/r36 $R/etc/systemd/system; cp $H/needs-gate.py $H/secret-gate.py $T/; echo 'made /opt/r36/state/ the setup' > $T/needs-known.txt; echo '# none' > $T/secret-known.txt
printf "import './b.mjs';\nconst A = path.join(HERE, 'device-art'), N = new URL('./net/nearby.sh', import.meta.url), S = '/opt/r36/state/x.json';\n// import './only-a-remark.mjs'\n" > $R/opt/r36/a.mjs; echo 1 > $R/opt/r36/b.mjs; echo 1 > $R/opt/r36/net/nearby.sh; mkdir $R/opt/r36/device-art; echo '{}' > $R/opt/r36/device-art/a.json
printf '[Service]\nExecStart=/bin/bash /usr/local/lib/r36/home.sh\n' > $R/etc/systemd/system/h.service; echo 1 > $R/usr/local/lib/r36/home.sh
needs() { "$PY" -I $T/needs-gate.py $R > $T/out; echo "$?$(grep -c "^NEEDS GATE: $1:" $T/out)"; }; away() { mv "$R$1" $T/away; ok "$(needs "$1")" 11 "$2"; mv $T/away "$R$1"; }
ok "$(needs x)" 00 "all there: green"; away /opt/r36/net/nearby.sh "without net/nearby.sh: red"; away /opt/r36/device-art "without device-art: red"; away /opt/r36/b.mjs "without an imported file: red"; away /usr/local/lib/r36/home.sh "without the script a service starts: red"
mkdir -p $R/opt/r36/state; echo '{}' > $R/opt/r36/state/x.json; ok "$(needs x)" 00 "a file that is made on the console and is in this pack too (an update's empty logs): green"; rm $R/opt/r36/state/x.json; rmdir $R/opt/r36/state
echo 'made /opt/r36/old.json nobody' >> $T/needs-known.txt; ok "$(needs x)" 10 "a line nobody needs any more: red"
# ---- keys and tokens, by name only
a40=$(printf 'aB3dE5gH7jK9mN1pQ2rS4tU6vW8xY0zA2cD4eF6gH8'); sec() { "$PY" -I $T/secret-gate.py "$@" > $T/out 2>&1; echo "$?$(grep -c '^SECRET: ' $T/out)$(grep -cF "${a40:0:12}" $T/out)"; }
put() { printf '%b' "$2" > $R/opt/r36/t.json; ok "$(sec $R)" 110 "$1: red, and not a letter of it is printed"; rm $R/opt/r36/t.json; }
ok "$(sec $R)" 000 "no key and no token: green"; D=-----; put "a made-up GitHub token" "{\"x\": \"ghp_${a40:0:36}\"}"; put "a made-up private key" "${D}BEGIN PRIVATE KEY$D\\n$a40\\n${D}END PRIVATE KEY$D\\n"; put "the same inside a line of JSON" "{\"k\": \"${D}BEGIN OPENSSH PRIVATE KEY$D\\\\\\\\n$a40\"}"
put "a private half, by its field's name" "{\"public\": \"$a40\", \"private\": \"$a40\"}"; put "a sign-in token" "eyJ$a40.eyJ$a40.$a40"; put "a password in an address" "postgres://me:$a40@db.example.com/x"; put "a token given to a name" "const API_TOKEN = '$a40';"
printf '{"alg":"ed25519","public":"%s","sha256":"%s"}' $a40 $a40 > $R/opt/r36/t.json; ok "$(sec $R)" 000 "the public half and a sum: green"; rm $R/opt/r36/t.json
printf '// Measured on my-build-computer\n' > $R/opt/r36/t.mjs; ok "$(sec $R)" 110 "the name of a machine of ours in a program: red"; printf '// Measured on the build box\n' > $R/opt/r36/t.mjs; ok "$(sec $R)" 000 "without the name: green"; rm $R/opt/r36/t.mjs
printf 'network={\n ssid="Home"\n psk="%s"\n}\n' $a40 > $R/etc/wpa.conf; ok "$(sec $R)" 110 "somebody's saved Wi-Fi: red"; rm $R/etc/wpa.conf
if command -v mke2fs debugfs mformat > /dev/null 2>&1 && [ "$(command -v mke2fs debugfs mformat | wc -l)" = 3 ]; then e4() { rm -f $T/p2; mke2fs -q -t ext4 -d $R $T/p2 8M; sec --ext4 $T/p2; }
  ok "$(e4)" 000 "a made card's system drive without one: green"; printf '{"x": "ghp_%s"}' ${a40:0:36} > "$R/opt/r36/a name.json"; ok "$(e4)$(grep -c 'a name.json: a token' $T/out)" 1101 "with a made-up token in it: red, by the file's name"; rm "$R/opt/r36/a name.json"
  truncate -s 4M $T/p1; mformat -i $T/p1 ::; printf '{"x": "ghp_%s"}' ${a40:0:36} | mcopy -i $T/p1 - ::/setup.json; ok "$(sec --fat $T/p1)" 110 "and on its start drive: red"
else echo "(no mke2fs, debugfs or mformat here: a made card's drive was not tried)"; fi
[ $bad = 0 ] && echo "files gates: passed" || { echo "files gates: FAILED (kept in $T)"; exit 1; }
