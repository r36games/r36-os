#!/bin/bash
# THE ASSET GATE (17 Dec 2026: the 0.3.4 public runtime shipped DUSTLINE without its assets/ folder; three.js drew its ground black).
#   bash build/asset-gate.sh GAMES_DIR          a tree laid out as /opt/r36/games (e.g. an overlay's opt/r36/games)
#   bash build/asset-gate.sh --ext2 FS [ROOT]    read in place out of an ext file system with debugfs (no copy), ROOT /opt/r36/games
# For every game folder: every whole asset path written as one plain string literal ('...', "..." or `...` with no ${} in it) in the
# game's own .html/.mjs/.js files (its vendor/, kit/, engine/, node_modules/ and full-line // /* * comment lines passed over) and ending
# in a picture, model, sound, font or film extension must be a file on the card: next to the file that names it, or from the game's
# folder (the page's base, where a loader's relative URL lands), or the tail of a file in that game (a base folder joined at run
# time). A path starting / is counted, not looked up.
# One MISSING line per path; exit 1 if any.
set -uo pipefail
EXT='webp|png|jpe?g|gif|svg|glb|gltf|bin|ktx2|basis|ogg|opus|wav|mp3|m4a|mp4|webm|woff2?|ttf|otf'
SRC='\.(html|mjs|js)$'; SKIP='^[^/]+/(vendor|kit|engine|node_modules)/'
L=$(mktemp "${GATE_TMP:-${TMPDIR:-/tmp}}/assetgate.XXXXXX"); trap 'rm -f "$L" "$L.lv" "$L.cat"' EXIT
if [ "${1:-}" = --ext2 ]; then FS=${2:?FS}; RT=${3:-/opt/r36/games}
  # walk one level a debugfs run (ls -p: /inode/mode/uid/gid/name/size/); list every file, then one run cats every source file
  printf 'ls -p %s\n' "$RT" > "$L.lv"; : > "$L.cat"
  while [ -s "$L.lv" ]; do debugfs -f "$L.lv" "$FS" 2>/dev/null < /dev/null | awk -F/ -v rt="$RT/" -v list="$L" -v cat="$L.cat" -v src="$SRC" -v skip="$SKIP" '
      /^debugfs: ls -p /{d=substr($0,16); next}
      NF>=7 && $6!="." && $6!=".." { p=d "/" $6; r=substr(p, length(rt)+1)
        if ($3 ~ /^0?40/) print "ls -p " p; else { print r >> list; if (r ~ "/" && r ~ src && r !~ skip) print "cat " p >> cat } }' > "$L.lv.n"; mv "$L.lv.n" "$L.lv"; done
  stream() { debugfs -f "$L.cat" "$FS" 2>/dev/null < /dev/null | sed "s#^debugfs: cat $RT/#@@FILE @@#"; }
else R=${1:?GAMES_DIR}; [ -d "$R" ] || { echo "asset gate: no folder $R"; exit 1; }
  (cd "$R" && find . -mindepth 2 \( -type f -o -type l \) | sed 's#^\./##') > "$L"
  stream() { grep -E "$SRC" "$L" | grep -vE "$SKIP" | while IFS= read -r f; do echo "@@FILE @@$f"; cat "$R/$f"; echo; done; }; fi
judge() { stream | LC_ALL=C awk -v list="$L" -v ext="$EXT" '
  function norm(p,   a, n, i, o, k) { n=split(p, a, "/"); k=0
    for (i=1; i<=n; i++) { if (a[i]=="" || a[i]==".") continue; if (a[i]=="..") { if (k>0) k--; continue } o[++k]=a[i] }
    p=""; for (i=1; i<=k; i++) p=p (i>1?"/":"") o[i]; return p }
  # (18 Dec, 0.3.7) a game that joins a base folder to its literal at run time ("assets/" + "zone/city.jpg") is whole when a file in
  # that game ends with the path: sfx holds every tail of every file, per game. A missing assets/ folder still fails (no file ends so).
  BEGIN { while ((getline x < list) > 0) { have[x]=1; if (index(x, "/")) { m=split(x, sp, "/"); games[sp[1]]=1; t=sp[m]; sfx[sp[1] SUBSEP t]=1
        for (i=m-1; i>=2; i--) { t=sp[i] "/" t; sfx[sp[1] SUBSEP t]=1 } } }
    re="[\"\x27`](\\./|\\.\\./|/)?[A-Za-z0-9_][A-Za-z0-9_./-]*\\.(" ext ")[\"\x27`]" }
  /^@@FILE @@/ { f=substr($0,10); g=f; sub(/\/.*/, "", g); d=f; sub(/\/[^\/]*$/, "", d); next }
  f=="" || /^[ \t]*(\/\/|\/\*|\*)/ { next }
  { s=$0; while (match(s, re)) { p=substr(s, RSTART+1, RLENGTH-2); s=substr(s, RSTART+RLENGTH); k=g SUBSEP p; if (k in seen) continue; seen[k]=1; n++
      if (p ~ /^\//) { abs++; continue }   # (a path from the site root: not looked up, counted as not checked)
      ok=(norm(d "/" p) in have) || (norm(g "/" p) in have) || ((g SUBSEP norm(p)) in sfx)
      if (!ok) { print "MISSING: game " g ": " f " names " p ", not on the card"; miss[g]=1 } } }
  END { for (x in games) if (x in miss) bad=bad " " x; else good=good " " x
    print "assets: " n+0 " named paths read (" abs+0 " from the site root, not looked up); whole:" good (bad != "" ? "; MISSING ASSETS:" bad : ""); exit (bad != "") }'; }
# (24 Dec 2026) known absences, asset-absent.txt beside this file (or ABSENT=): SHA256 FILE PATH. A line counts only while FILE on the
# card is byte for byte the file somebody looked at; a changed file, another path or another game is MISSING as before.
ABSENT=${ABSENT:-$(cd "$(dirname "$0")" && pwd)/asset-absent.txt}
one() { if [ -n "${FS:-}" ]; then debugfs -R "cat $RT/$1" "$FS" 2>/dev/null < /dev/null; else cat "$R/$1"; fi; }
O=$(judge) && { printf '%s\n' "$O"; exit 0; }
left=0; while IFS= read -r l; do case "$l" in
  "MISSING: game "*) t=${l#MISSING: game *: }; f=${t%% names *}; p=${t#* names }; p=${p%, not on the card}
    if [ -s "$ABSENT" ] && grep -qxF "$(one "$f" | sha256sum | cut -d' ' -f1) $f $p" "$ABSENT"; then echo "known absent: $f names $p (asset-absent.txt)"; else echo "$l"; left=1; fi;;
  *) [ $left = 1 ] && echo "$l" || echo "${l/; MISSING ASSETS:/; whole but for known absences:}";; esac; done <<< "$O"
grep -q '^MISSING: ' <<< "$O" || { printf '%s\n' "$O"; exit 1; }
exit $left
