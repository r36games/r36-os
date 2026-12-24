#!/bin/bash
# Checked-against: build/sign-update.sh (calls this on the finished tree, before the bundle is packed), build/private-scan.sh (image-gate.sh's words and rules), build/private-titles.txt, build/make-rto.sh PUBLIC=1. 25 Dec 2026.
# WHAT MAY NEVER BE IN A SYSTEM UPDATE, looked for in the very files that are about to be packed. A bundle with either is not made.
#   bash build/update-gate.sh TREE [LABEL]      exit 1 on any hit. Names a file and a line, never the text itself
# 1. A private title: its folder, and its pictures in the menu; and the folder of the example game (demo). The list is private-titles.txt: your own titles that are not out yet, one a line
# 2. A private word: the ones private-scan.sh looks for, PRIVATE_EXTRA included
set -uo pipefail; H=$(cd "$(dirname "$0")" && pwd); T=${1:?TREE}; L=${2:-update}; bad=0; [ -d "$T/opt/r36" ] || { echo "update gate: no update in $T"; exit 1; }; [ -e "$H/private-titles.txt" ] || { echo 'update gate: no list of private titles'; exit 1; }
n=0; while read -r t; do case "$t" in ''|'#'*) continue;; esac; n=$((n + 1)); hits=$(cd "$T" && find opt -regextype posix-extended \( -path "*/games/$t" -o -path "*/games/_home/*/$t-*" -o -path "*/games/_home/*/$t.*" -o -path "*/games/_home/*/$t@*" \) | head -5)
  [ $t != demo ] || hits=$(grep "/games/demo$" <<< "$hits")   # (its two menu pictures are ours and public, and have always been there)
  [ -z "$hits" ] || { echo "$L: a private title or the example game is in it: $(tr '\n' ' ' <<< "$hits")(make the runtime folder with PUBLIC=1)"; bad=1; }; done < <(cat "$H/private-titles.txt"; echo; echo demo)
[ $n -ge 1 ] || { echo 'update gate: the list of private titles was not read'; exit 1; }
D=$(mktemp -d); TMPDIR=$D bash "$H/private-scan.sh" "$T" "$L" || bad=1; rmdir "$D" 2>/dev/null
[ $bad = 0 ] && echo "$L: $n private titles and every private word looked for, none in it"; exit $bad
