#!/bin/bash
# Checked-against: build/card-vm/go-vm.sh, vm.sh (24 and 25 Dec: the same emulator and the same way to start a card). 25 Dec 2026. On the build computer, as the plain user.
# UPDATES THAT ARRIVE BY THEMSELVES, on a card's own system in an emulator (update-vm-runs.sh). No network, no rights; the card image is only read. Every change goes to MEMORY (the box's drives are nearly full): 4 GB in all, 2.8 of them for the emulator.
#   WD: a new empty folder on a drive with 6 GB of room, used instead of memory (then 2 GB of memory do, so two can run side by side, each with a NAME of its own)
#   update-vm.sh RUN...      runs as in update-vm-runs.sh; D (default /dev/shm/updates-0313) holds the test updates, the throwaway public key and base.qcow2
set -u; H=$(cd "$(dirname "$0")" && pwd); D=${D:-/dev/shm/updates-0313}; P=${P:-$HOME/r36os-build/one-readback}; Q=${Q:-$HOME/r36os-build/q/root}; I=${I:-$HOME/r36os-build/r36games-os-test-r36-ultra.img}
[ -x $Q/usr/bin/qemu-system-aarch64 ] && [ -f "$I" ] || { echo 'NOT RUN: no qemu or no card image'; exit 2; }; N=${NAME:-updates-vm}; a=$(free -m | awk '/^Mem/{print $7}'); [ "$a" -gt ${NEED:-7000} ] || { echo "NOT RUN: only $a MB of memory free"; exit 2; }
M=4096; T=(--tmpfs /w:rw,exec,size=${W:-2200}m,mode=1777); [ -z "${WD:-}" ] || { M=2048; T=(-v "$WD:/w"); }
exec ~/the runtime/tools/heavy --mem ${M}M --max "${MAX:-30m}" --name "$N" -- docker run --rm --init --name "$N" --user "$(id -u):$(id -g)" --network none --read-only --cap-drop ALL --security-opt no-new-privileges --memory ${M}m --memory-swap ${M}m --cpus 2.5 --cpu-shares 128 \
  "${T[@]}" -v "$H:/s:ro" -v "$D:/d" -v "${K:-$D}:/k" -v "$I:/b/card.img:ro" -v $P:/p:ro -v $Q:/q/root:ro -e V=${V:-0.3.14} -e O=${O:-0.3.13} -e BEFORE=${BEFORE:-} -e MID=${MID:-} -e HOME=/w -e TMPDIR=/w -e PATH=/q/root/usr/sbin:/q/root/usr/bin:/usr/sbin:/usr/bin:/sbin:/bin -e LD_LIBRARY_PATH=/q/root/usr/lib/x86_64-linux-gnu debian:trixie bash /s/update-vm-runs.sh "$@"
