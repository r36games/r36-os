#!/bin/bash
# Checked-against: build/sign-update.sh (calls this on the finished tree, before the bundle is packed), build/private-scan.sh (image-gate.sh's words and rules), build/private-titles.txt, build/make-rto.sh PUBLIC=1. 25 Dec 2026.
# WHAT MAY NEVER BE IN A SYSTEM UPDATE, looked for in the very files that are about to be packed. A bundle with either is not made.
#   bash build/update-gate.sh TREE [LABEL]      exit 1 on any hit. Names a file and a line, never the text itself
# 1. A private title: its folder, and its pictures in the menu; and the folder of the example game (demo). The list is private-titles.txt: your own titles that are not out yet, one a line
# 2. A private word: the ones private-scan.sh looks for, PRIVATE_EXTRA included
# 3. Anything of a test card (25 Dec 2026): its settings file, our test key, the test cable, a hardware trial. image-gate.sh looks on a card's image; nothing looked on the update road. Only a version that ends
#    in -TEST may carry them (build/test-files.py), and sign-update.sh never signs such a bundle with the real key
# 4. And what has to be there (25 Dec 2026): the console's own graphics and sound part, built for its processor. The runtime's source does not hold it, so nothing missed it: the last build of 0.3.13 had none. A console coming from 0.3.12 keeps the right one;
#    one coming straight from an older system would have run the new runtime on its old part
set -uo pipefail; H=$(cd "$(dirname "$0")" && pwd); T=${1:?TREE}; L=${2:-update}; bad=0; [ -d "$T/opt/r36" ] || { echo "update gate: no update in $T"; exit 1; }; [ -e "$H/private-titles.txt" ] || { echo 'update gate: no list of private titles'; exit 1; }
n=0; while read -r t; do case "$t" in ''|'#'*) continue;; esac; n=$((n + 1)); hits=$(cd "$T" && find opt -regextype posix-extended \( -path "*/games/$t" -o -path "*/games/_home/*/$t-*" -o -path "*/games/_home/*/$t.*" -o -path "*/games/_home/*/$t@*" \) | head -5)
  [ $t != demo ] || hits=$(grep "/games/demo$" <<< "$hits")   # (its two menu pictures are ours and public, and have always been there)
  [ -z "$hits" ] || { echo "$L: a private title or the example game is in it: $(tr '\n' ' ' <<< "$hits")(make the runtime folder with PUBLIC=1)"; bad=1; }; done < <(cat "$H/private-titles.txt"; echo; echo demo)
[ $n -ge 1 ] || { echo 'update gate: the list of private titles was not read'; exit 1; }
# (a TEST version's own settings file names the test Store on our own network: that one file, for that one kind of version. test-files.py below keeps both from users)
D=$(mktemp -d); PS=$(TMPDIR=$D bash "$H/private-scan.sh" "$T" "$L"); pr=$?; rmdir "$D" 2>/dev/null
if [ $pr != 0 ] && grep -qE -- '-TEST[0-9]*$' "$T/etc/r36/version" && [ -z "$(grep -E '^.* /[^ ]+:[0-9]+$' <<< "$PS" | grep -vE ' /etc/r36/test\.env:[0-9]+$')" ] && grep -qE ' /etc/r36/test\.env:[0-9]+$' <<< "$PS"; then echo "$L: the only private words are in the test card's settings file"
else printf '%s\n' "$PS"; [ $pr = 0 ] || bad=1; fi
python3 -I "$H/test-files.py" "$T" --test-ok || bad=1
A=$T/opt/r36/out/a64/ultra_native.node; if [ -f "$T/opt/r36/ultra-run.mjs" ]; then if [ ! -s "$A" ]; then echo "$L: the console's own graphics and sound part is not in it (/opt/r36/out/a64/ultra_native.node)"; bad=1
  elif [ "$(od -An -tx1 -j 18 -N 2 "$A" | tr -d ' ')" != b700 ]; then echo "$L: its graphics and sound part is not for the console's processor"; bad=1; else python3 -I "$H/arrow-gate.py" "$A" || bad=1; fi; fi
# 5. Every file of your last update is in this one, or stands in taken-out.txt with the reason (25 Dec 2026): LAST_FILES=<folder> has both, one list of files for each console (r36s.txt, one path a line). Built files count like any other. No list, as with a first update: nothing to compare with
if [ -f "$T/opt/r36/ultra-run.mjs" ]; then DEV=$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["id"])' "$T/etc/r36/device.json" 2>/dev/null); LAST=${LAST_FILES:+$LAST_FILES/$DEV.txt}; OUTP=${LAST_FILES:-}/taken-out.txt
  if [ -z "$DEV" ]; then echo "$L: it does not say for which console it is (/etc/r36/device.json)"; bad=1
  elif [ -z "$LAST" ]; then echo "$L: no LAST_FILES, so it is not compared with an update before it"
  elif [ ! -s "$LAST" ]; then echo "$L: no list of your last update's files for this console ($LAST)"; bad=1
  else gone=0; while IFS= read -r f; do case "$f" in ''|'#'*) continue;; esac; [ -e "$T/$f" ] || [ -L "$T/$f" ] || grep -qF -- "$f  " "$OUTP" 2>/dev/null || { gone=$((gone + 1)); [ $gone -gt 20 ] || echo "$L: the last released update has it and this one does not: /$f"; }; done < "$LAST"
    [ $gone = 0 ] || { echo "$L: $gone files are missing. One left out on purpose goes into $OUTP: its path, two spaces, the reason"; bad=1; }; fi; fi
# 6. Nothing a program left behind while it ran (29 Dec 2026: a test run in the source folder had left usr/local/lib/r36/__pycache__/panel_match.cpython-312.pyc there, and both consoles' packs carried it. No line here named it; only the
#    count of files was one more, and the comparison with the last release showed it). Tests run in a copy of the source, or after the packs
left=$(cd "$T" && find . \( -name __pycache__ -o -name '*.pyc' -o -name '*.pyo' \) | sed 's#^\./#/#' | head -5); [ -z "$left" ] || { echo "$L: left behind by a program while it ran, not a file of ours: $(tr '\n' ' ' <<< "$left")(take it out of the source folder)"; bad=1; }
[ $bad = 0 ] && echo "$L: $n private titles and every private word looked for, none in it"; exit $bad
