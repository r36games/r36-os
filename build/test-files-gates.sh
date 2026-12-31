#!/bin/bash
# Checked-against: runtime-top.py, needs-gate.py, secret-gate.py, check-programs.py, services-check.sh and their lists. 29 Dec 2026.
# THE GATES FOR MISSING FILES, FOR MISSING PROGRAMS AND FOR KEYS go red for each thing they are there for, and are green without it.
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
# ---- every program that is called is on that device's card (29 Dec 2026: the Raspberry Pi's public card had no zstd, and tar --zstd starts it)
Q=$T/progs; mkdir -p $Q/build/r36s-image $Q/devices/one $Q/devices/two $Q/tree/etc/r36 $Q/tree/etc/systemd/system $Q/tree/etc/udev/rules.d $Q/tree/opt/r36 $Q/tree/usr/local/lib/r36; cp $H/check-programs.py $Q/build/; echo '{"id": "one"}' > $Q/tree/etc/r36/device.json
printf 'P=%s\nP=$P,%s\n' "$(seq -s, -f 'base%g' 40)" last > $Q/build/r36s-image/mkcard.sh; printf 'usr/bin/%s\n' tar nice cat sh gzip > $Q/devices/one/programs.txt; printf 'usr/bin/%s\n' tar cat zstd ffmpeg onlytwo > $Q/devices/two/programs.txt
prog() { "$PY" -I $Q/build/check-programs.py "$@" > $T/out 2>&1; echo $?; }; misses() { grep -cF "): $1 " $T/out; }
says() { mkdir -p "$(dirname "$Q/tree/$2")"; printf '%b' "$3" > "$Q/tree/$2"; ok "$(prog $Q/tree)$(misses "$4")" "$1" "programs: $5"; rm "$Q/tree/$2"; }   # (what is asked: exit code, then whether it names the program)
says 00 usr/local/lib/r36/a.sh '#!/bin/bash\ncat x | tar -xf - # zstd is only in this remark\n' zstd "only what the card has, a remark does not count: green"
says 11 opt/r36/u.mjs "function still(cmd, args) { return spawn(nix ? 'nice' : cmd, args); }\nconst tar = args => still('tar', args, 600e3);\nawait tar(['--zstd', '-xf', f]);\n" zstd "tar --zstd without zstd, through two functions of ours: red, by its name"
says 11 usr/local/lib/r36/a.sh '#!/bin/bash\nresizepart /dev/x 3 100\n' resizepart "a program no device has, in a script: red"
says 11 etc/systemd/system/a.service "[Service]\nExecStart=/bin/sh -c 'cat y; exec resizepart 3'\n" resizepart "in a service's sh -c: red"
says 11 etc/udev/rules.d/1.rules 'KERNEL=="x", RUN+="/usr/sbin/resizepart 3"\n' resizepart "in a udev rule: red"
says 11 opt/r36/g.mjs "const GRAB = ['ffmpeg', '-loglevel', 'error'];\nexport const go = (cmd = GRAB) => spawn(cmd[0], cmd.slice(1));\n" ffmpeg "the first word of a kept command: red"
says 11 usr/local/lib/r36/a.sh '#!/bin/bash\nX="onlytwo -f"; $X rules\n' onlytwo "a word that is a program of another device's card, however it is called: red"
says 00 usr/local/lib/r36/a.sh '#!/bin/bash\ncommand -v resizepart && resizepart 3\n' resizepart "one that is looked for first: green, and named"; echo usr/bin/zstd >> $Q/devices/one/programs.txt
says 00 opt/r36/u.mjs "execFileSync('tar', ['--zstd', '-xf', f]);\n" zstd "tar --zstd on a card that has zstd: green"
C=$T/disk; mkdir -p $C/usr/bin $C/etc/r36 $C/var/lib/dpkg $C/opt/r36 $C/usr/local; cp $Q/tree/etc/r36/device.json $C/etc/r36/; echo "execFileSync('tar', ['--zstd', '-xf', f]);" > $C/opt/r36/u.mjs; for x in tar nice cat sh gzip zstd; do echo x > $C/usr/bin/$x; chmod 755 $C/usr/bin/$x; done
packs() { for x in "$@"; do printf 'Package: %s\nStatus: install ok installed\nVersion: 1\n\n' $x; done > $C/var/lib/dpkg/status; }; ALL="$(seq -s' ' -f 'base%g' 40) last"
cards() { packs $ALL; ok "$(prog $1 $2)" 0 "programs, $3: all there: green"; mv $C/usr/bin/zstd $T/away; remake; ok "$(prog $1 $2)$(misses zstd)$(grep -c 'NOT ON THIS CARD.*usr/bin/zstd' $T/out)" 111 "programs, $3 without zstd: red, by the call and by the device's list"; mv $T/away $C/usr/bin/zstd
  packs ${ALL% last}; remake; ok "$(prog $1 $2)$(misses 'last, a package every card has')" 11 "programs, $3 an upgrade threw a package out of: red"; packs $ALL; remake; }
if [ "$(uname -o 2>/dev/null)" = Msys ]; then echo "(no x bit here: a made card was not tried)"; else remake() { :; }; cards --card $C "a card as a folder"
  if command -v mke2fs debugfs > /dev/null 2>&1; then ln -s /etc/alternatives/nice $C/usr/bin/nicer; mkdir -p $C/etc/alternatives; ln -s /usr/bin/nice $C/etc/alternatives/nice; remake() { rm -f $T/p2; mke2fs -q -t ext4 -d $C $T/p2 8M > /dev/null; }; packs $ALL; remake; cards --image $T/p2 "a made drive"
    ok "$("$PY" -I $Q/build/check-programs.py --image $T/p2 --list | grep -c nicer)" 1 "programs: a link counts by what it leads to"; else echo "(no mke2fs or debugfs here: a made card's drive was not tried)"; fi; fi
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
