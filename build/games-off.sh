#!/bin/bash
# Checked-against: the four copies of one awk line this replaces (make-rto.sh, patch-image.sh, lock-check.sh, image-gate.sh), devices/preload-off.txt, devices/r36-ultra/games.txt. 23 Dec 2026
# games-off.sh DEVICES_FOLDER DEVICE     the games left off this console's card, one a line: devices/preload-off.txt, and every game its games.txt says is waiting for a check. DEVICE "all": only what is left off every console
awk -v d="$2" '!/^ *#/ && NF && (NF==1 || $2==d) {print $1}' "$1/preload-off.txt" 2>/dev/null
[ -f "$1/$2/games.txt" ] && awk '!/^ *#/ && $2=="waiting" {print $1}' "$1/$2/games.txt"; exit 0
