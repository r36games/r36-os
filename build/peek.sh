#!/bin/bash
# Prints files from a card image's system drive, for reading what a build holds: peek.sh IMAGE PATH...
set -euo pipefail; I=$1; shift; W=/w/check; mkdir -p $W
command -v debugfs >/dev/null || { apt-get -qq update >/dev/null; apt-get -qq install -y e2fsprogs fdisk >/dev/null 2>&1; }
read S N < <(sfdisk -d "$I" | awk -F'[=,]' '/2 :/{gsub(/ /,"");print $2, $4}'); dd if="$I" of=$W/p2 bs=512 skip=$S count=$N status=none
for p in "$@"; do echo "=== $p"; [ "${CAT:-1}" = 1 ] && debugfs -R "cat $p" $W/p2 2>/dev/null || debugfs -R "ls -l $p" $W/p2 2>/dev/null; done
