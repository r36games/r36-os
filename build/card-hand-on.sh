#!/bin/bash
# Checked-against: card-copy-first.sh, card-hand-on.py. 25 Dec 2026. On the card-writing computer, the card in its reader: copied whole, looked at, and with "go" made ready for somebody else. Under 15 minutes in all
#   card-hand-on.sh DEVICE WHOSE [go]
set -euo pipefail; umask 077; H=$(cd "$(dirname "$0")" && pwd); D=${1:?card}; W=${2:?whose card}; O=$HOME/ultra-$W-before-1225; [ -s "$O/SUMS" ] || bash "$H/card-copy-first.sh" "$D" "$O" "$W"
sudo -n python3 -I "$H/card-hand-on.py" "$D" "$O" look | tee "$O/look.txt"; [ "${3:-}" = go ] || exit 0; echo; sudo -n python3 -I "$H/card-hand-on.py" "$D" "$O" go | tee "$O/go.txt"
