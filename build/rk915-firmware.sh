#!/bin/bash
# Checked-against: devices/r36-ultra/overlay/etc/systemd/system/r36-ultra-wifi.service (the two names, folders and sums), rk915-SOURCE.txt. 23 Dec 2026.
# The R36 Ultra's built-in Wi-Fi needs two firmware files with no stated licence, so this repo does not carry them. This adds YOUR copy, for
# your own console, to devices/r36-ultra/overlay/ (git ignores both names). Do not hand out a card that has them.
#   bash build/rk915-firmware.sh FOLDER    looks for both under FOLDER: the system drive of the card that came with your console, only read
#   bash build/rk915-firmware.sh fetch     takes them from the Wi-Fi driver's public repo, at a fixed commit
# Either way each file must match the known sum, or nothing is kept.
set -euo pipefail
O=$(cd "$(dirname "$0")/.." && pwd)/devices/r36-ultra/overlay/usr/lib/firmware/rockchip; C=e2fd61651c272aab7bd7e76ba05e5682d7c1d211
SUMS="rk915_fw.bin:f2d3a67176eaf06bce02a50ffc292c89c5f02fe33ba66daf18dec3389377e9e4 rk915_patch.bin:d63f8d62e0ae0d7b21fd7b031a6e8360bcf90b722516c7e1278ed72c2e62c275"
[ $# = 1 ] || { sed -n '2,7p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
T=$(mktemp -d); trap 'rm -f "$T"/rk915_*.bin; rmdir "$T"' EXIT
for x in $SUMS; do n=${x%%:*}; h=${x#*:}
  if [ "$1" = fetch ]; then echo "$n: from github.com/AveyondFly/rk915 (no licence is stated for this file)"; curl -fsSL -o "$T/$n" "https://raw.githubusercontent.com/AveyondFly/rk915/$C/firmware/$n"
  else while IFS= read -r f; do if [ "$(sha256sum < "$f" | cut -d' ' -f1)" = "$h" ]; then cp "$f" "$T/$n"; echo "$n: from $f"; break; fi; done < <(find "$1" -type f -name "$n" 2>/dev/null); fi
  [ -f "$T/$n" ] && [ "$(sha256sum < "$T/$n" | cut -d' ' -f1)" = "$h" ] || { echo "$n: not found, or not the version this driver is known to work with. Nothing added."; exit 1; }; done
mkdir -p "$O"; for x in $SUMS; do n=${x%%:*}; cp "$T/$n" "$O/$n"; done; echo "added to devices/r36-ultra/overlay: the next R36 Ultra card you build carries them"
