#!/bin/bash
# Checked-against: build/update-vm/update-vm.sh (the same emulator; that one runs whole updates with a feed, this one only starts a card and looks at its games drive). 26 Dec 2026. On the build computer, as the plain user, no network, the card image only read, every change in memory.
# grow-vm.sh old|new CASE...   old: the firstboot.sh and unit the image came with; new: the ones of this tree. Cases: grow-runs.sh
set -u; H=$(cd "$(dirname "$0")" && pwd); O=$H/../r36s-image/overlay; P=${P:-$HOME/r36os-build/one-readback}; Q=${Q:-$HOME/r36os-build/q/root}; I=${I:-$HOME/r36os-build/r36games-os-test-r36-ultra.img}; N=grow-vm-$1
exec docker run --rm --init --name $N --user "$(id -u):$(id -g)" --network none --read-only --cap-drop ALL --security-opt no-new-privileges --memory 3600m --memory-swap 3600m --cpus 2.5 --cpu-shares 128 \
  --tmpfs /w:rw,exec,size=1900m,mode=1777 -v "$H:/s:ro" -v "$(readlink -f $O):/o:ro" -v "$I:/b/card.img:ro" -v $P:/p:ro -v $Q:/q/root:ro -e HOME=/w -e TMPDIR=/w -e PATH=/q/root/usr/sbin:/q/root/usr/bin:/usr/sbin:/usr/bin:/sbin:/bin -e LD_LIBRARY_PATH=/q/root/usr/lib/x86_64-linux-gnu debian:trixie bash /s/grow-runs.sh "$@"
