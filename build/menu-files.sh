#!/bin/bash
# Checked-against: sign-update.sh (the update's tree), patch-image.sh (overlay, device overlay, runtime, in that order), overlay menu-mend.sh (reads the list on the console). 28 Dec 2026.
# THE LIST OF THE MENU'S OWN FILES, with their sums: every script of the runtime and of the system's folder. It travels inside the signed update and on every card, so a console whose menu cannot start can tell a file that is
# wrong on the card from one that was only read wrong into memory. A later folder wins over an earlier one; games that are not the system's own are the player's and are not in it.
#   menu-files.sh OUT DIR...        each DIR holds opt/r36 or usr/local/lib/r36
set -euo pipefail; OUT=$1; shift; H=$(cd "$(dirname "$0")" && pwd); SF=$H/r36s-image/overlay/usr/local/lib/r36/system-folders; NAME=./usr/local/lib/r36/menu-files.txt
for d in "$@"; do ( cd "$d" && for p in opt/r36 usr/local/lib/r36; do [ ! -d "$p" ] || find "./$p" -type f \( -name '*.mjs' -o -name '*.cjs' -o -name '*.js' -o -name '*.json' -o -name '*.sh' -o -name '*.py' \) ! -path '*/__pycache__/*' ! -path './opt/r36/state/*' ! -path "$NAME" -print0; done | sort -z | xargs -0 -r sha256sum -- ); done |
  awk -v sf="$SF" 'BEGIN{while ((getline l < sf) > 0) if (l != "") own[l] = 1} { h = substr($0, 1, 64); f = substr($0, 67); if (f ~ /^\.\/opt\/r36\/games\//) { split(f, q, "/"); if (!(q[5] in own)) next } at[f] = h } END { for (f in at) print at[f] "  " f }' | LC_ALL=C sort -k2 > "$OUT"
[ "$(wc -l < "$OUT")" -gt 0 ] || { echo "menu-files: nothing found"; exit 1; }
