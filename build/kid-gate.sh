#!/bin/bash
# Checked-against: build/image-gate.sh (reads the files, starts nothing), build/test-kid-start.sh (the cases). 19 Dec 2026.
# KIDS ONLY HIDES, PROVEN ON A FINISHED CARD IMAGE: the launcher, the one rating rule and every game's own ultra-game.json are read out of the image; which games the menu shows with Kids on, and that every game still starts,
# Kids on or off. The menu itself, page by page, is doors-gate.sh. The image is only read.   NODE=<node 22> bash build/kid-gate.sh IMAGE
set -euo pipefail; I=$1; H=$(cd "$(dirname "$0")" && pwd); W=$(mktemp -d "${TMPDIR:-/tmp}/kid-gate.XXXXXX"); P=$(command -v sfdisk || echo /usr/sbin/sfdisk); D=$(command -v debugfs || echo /usr/sbin/debugfs)
read -r S N < <("$P" -d "$I" | awk -F'[=,]' '/2 :/{gsub(/ /,"");print $2, $4}'); dd if="$I" of=$W/p2 bs=1M iflag=skip_bytes,count_bytes skip=$((S*512)) count=$((N*512)) conv=sparse status=none
mkdir -p $W/rt $W/games; for d in settings kit lang; do "$D" -R "rdump /opt/r36/$d $W/rt" $W/p2 2>/dev/null; done; "$D" -R "rdump /opt/r36/pack $W" $W/p2 2>/dev/null
for f in $("$D" -R "ls -p /opt/r36" $W/p2 2>/dev/null | awk -F/ '$6 ~ /\.mjs$/ {print $6}'); do "$D" -R "dump /opt/r36/$f $W/rt/$f" $W/p2 2>/dev/null; done
for g in $("$D" -R "ls -p /opt/r36/games" $W/p2 2>/dev/null | awk -F/ '$3 ~ /^0?40/ && $6 !~ /^[._]/ {print $6}'); do mkdir -p $W/games/$g; "$D" -R "dump /opt/r36/games/$g/ultra-game.json $W/games/$g/ultra-game.json" $W/p2 2>/dev/null; done
rm -f $W/p2; [ -s $W/pack/launcher.mjs ] && [ -s $W/rt/settings/profiles.mjs ] && [ "$(ls $W/games | wc -l)" -ge 5 ] || { echo "kid-gate: the launcher, the kid rule or the games could not be read out of $I"; exit 1; }
echo "games on the card: $(ls $W/games | tr '\n' ' ')"; PACK=$W/pack R36_RT=$W/rt REAL=$W/games bash $H/test-kid-start.sh
