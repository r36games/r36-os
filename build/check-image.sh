#!/bin/bash
# Reads a built card image without mounting it: our scripts parse, the version, and which of our services start.
# docker run --rm -v $HOME/r36os-build:/w -v $HOME/r36os-build/repo:/r debian:trixie bash /r/build/check-image.sh IMAGE
set -euo pipefail; I=$1; W=/w/check; mkdir -p $W
command -v debugfs >/dev/null || { apt-get -qq update >/dev/null; apt-get -qq install -y e2fsprogs fdisk python3 >/dev/null; }
read S N < <(sfdisk -d "$I" | awk -F'[=,]' '/2 :/{gsub(/ /,"");print $2, $4}')
dd if="$I" of=$W/p2 bs=512 skip=$S count=$N status=none
g() { debugfs -R "cat $1" $W/p2 2>/dev/null; }
for f in setup.sh firstboot.sh report.sh home.sh; do g /usr/local/lib/r36/$f > $W/$f; bash -n $W/$f && echo "$f parses"; done
g /usr/local/lib/r36/panel.py > $W/panel.py; python3 -m py_compile $W/panel.py && echo "panel.py parses"
g /etc/r36/version; g /etc/r36/device.json | python3 -c "import json,sys;d=json.load(sys.stdin);print('panels',len(d['panels']),'clock',d['clock_max_khz'])"
echo "starts: $(debugfs -R 'ls /etc/systemd/system/multi-user.target.wants' $W/p2 2>/dev/null | grep -o 'r36-[a-z]*\.service' | sort -u | tr '\n' ' ')"
echo "sysinit: $(debugfs -R 'ls /etc/systemd/system/sysinit.target.wants' $W/p2 2>/dev/null | grep -o 'r36-[a-z]*\.service' | sort -u | tr '\n' ' ')"
# the same read-back gate patch-image.sh runs: e2fsck p2 (and p4), fsck.fat p1, the .zst against the image
bash "$(dirname "$0")/image-gate.sh" "$I"
