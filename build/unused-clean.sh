#!/bin/bash
# Checked-against: e2fsck -E discard on a file (it makes holes where no file lies), build/patch-image.sh (debugfs takes a file off the list, its bytes stay), image-gate.sh. 25 Dec 2026.
# NOTHING OF OURS IN THE UNUSED SPACE OF A CARD. A file that is taken off a card leaves its bytes behind, so the unused space is emptied and looked at as well.
#   unused-clean.sh clear SYSTEM.img     an ext4 drive as a file: the space no file uses is made empty, then looked at
#   unused-clean.sh look IMAGE           any image, whole: exit 1 when one of our words is anywhere in it, used or not. The text itself is not printed, only where
set -uo pipefail; export PATH=$PATH:/usr/sbin:/sbin; OURS=$(sed -n "s/^OURS='\(.*\)'$/\1/p" "$(dirname "$0")/image-gate.sh"); [ -n "$OURS" ] || { echo "no OURS in image-gate.sh"; exit 1; }
look() { local n; n=$(LC_ALL=C grep -aobE "$OURS" "$1" | cut -d: -f1); [ -z "$n" ] && { echo "unused space: none of our words in $(basename "$1")"; return 0; }; echo "OUR WORDS IN $(basename "$1") at $(head -5 <<< "$n" | tr '\n' ' ')($(wc -l <<< "$n") places)"; return 1; }
case ${1:-} in
  clear) e2fsck -fy -E discard "$2" > /dev/null 2>&1; e2fsck -fn "$2" > /dev/null 2>&1 || { echo "the drive is not clean after its unused space was emptied"; exit 1; }; look "$2";;
  look) [ -f "$2" ] || { echo "no image $2"; exit 1; }; look "$2";;
  *) echo 'unused-clean.sh clear|look FILE'; exit 2;;
esac
