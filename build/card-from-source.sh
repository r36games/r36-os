#!/bin/bash
# Checked-against: r36s-image/build-boot.sh (kernel, board files, modules, bootloader from pinned sources), r36s-image/build-splash.sh (the
# small C programs), r36s-image/mkcard.sh (Debian 13 arm64 system), r36s-image/lock-dtb.sh, r36s-image/assemble.sh (the base card),
# patch-image.sh (a device's own card from the base), build-rk915.sh, make-rto.sh, ultra-run/pack/build-pack.sh. 23 Dec 2026.
#
# THE WHOLE CARD IMAGE FROM SOURCE, for one console, on a Linux computer with Docker:
#   make image DEVICE=r36s            (or: bash build/card-from-source.sh r36s)
# Needs: docker (step 4 runs one --privileged container: it registers qemu for arm64 and mounts the image's parts), git, curl, python3,
# about 25 GB free and a few hours the first time (the kernel). Nothing is installed on your computer.
# The player is taken from the last commit of this repo: commit your changes first.
# Out: dist/r36games-os-<VERSION>-<DEVICE>.img.zst and its .sha256.
#   VERSION=<x.y.z>    default: the repo's last tag (v0.3.18.2 -> 0.3.18.2), else 0.3.18.2
#   WORK=<folder>      default: work/ in the repo (downloads and the kernel build are kept and reused; each card is new)
#   MIRROR=<Debian>    default: one day's snapshot of the Debian archive, so the packages are the same whenever you build
#   JOBS=<n>           at most this many compile jobs (default: what the computer has room for, build/jobs.sh: a processor and 2 GB of memory each)
#   UPDATES=off        the card comes with automatic updates switched off. Without it they are on, as on our own cards: ours would then replace a system you changed
#   ULTRA_MESA=<tar>   our Mesa from ultra-mesa-deb13.sh; without it the card uses Debian's, which is slower in 3D games
#   R36 Ultra Wi-Fi firmware: not in this repo (no licence is stated for it). rk915-firmware.sh adds your own copy first
set -euo pipefail
[[ "${UPDATES:-}" = "" || "$UPDATES" = off ]] || { echo "card-from-source: UPDATES is off or not there at all, not $UPDATES" >&2; exit 1; }
O=$(cd "$(dirname "$0")/.." && pwd); DEV=${1:-${DEVICE:-r36s}}
die() { echo "card-from-source: $*" >&2; exit 1; }
[ -f "$O/devices/$DEV/device.json" ] || die "no devices/$DEV/device.json (devices: $(cd "$O/devices" && ls -d */ | tr -d /| tr '\n' ' '))"
for t in docker git curl python3; do command -v $t >/dev/null || die "needs $t"; done
git -C "$O" rev-parse HEAD >/dev/null 2>&1 || die "run from a git clone (the player is taken from a commit)"
V=${VERSION:-$(git -C "$O" describe --tags --abbrev=0 2>/dev/null | sed 's/^v//' || true)}; V=${V:-0.3.18.2}
W=${WORK:-$O/work}; mkdir -p "$W/cache" "$O/dist"; W=$(cd "$W" && pwd); J=$(bash "$O/build/jobs.sh" "${JOBS:-}")
MIRROR=${MIRROR:-http://snapshot.debian.org/archive/debian/20261214T000000Z}; U=$(id -u):$(id -g)
js() { python3 -c "import json,sys;d=json.load(open(sys.argv[1]));print($2)" "$1"; }
BASE=$(js "$O/devices/$DEV/device.json" "d.get('base','r36s')"); [ ! -f "$O/devices/$BASE/build-card.sh" ] || die "the $DEV card is put together on the board itself: devices/$BASE/build-card.sh says how"; [ "$BASE" = r36s ] || die "devices/$DEV: base '$BASE' has no base card (only r36s, the RK3326 card)"
BOARD=$(js "$O/devices/$BASE/device.json" "d['panels'][0].removesuffix('.dtb')")
CARD=$W/card-$DEV-$V-$(date +%Y%m%d%H%M%S); mkdir -p "$CARD"
echo "== R36 Games OS $V for $DEV (base $BASE, board $BOARD), automatic updates ${UPDATES:-on}, $J jobs, work $CARD"

# 1. what the player needs beside its own files, the player itself from the last commit, and the card's small C programs
[ -f "$O/ultra-run/out/a64/ultra_native.node" ] || bash "$O/ultra-run/native/build-arm64.sh"
docker run --rm -u "$U" -e HOME=/tmp -v "$O":/r -w /r node:22-bookworm bash ultra-run/pack/build-pack.sh | tail -2
cp "$O/dist/r36-player-base.zip" "$CARD/pack.zip"
RTO=$CARD/rto; OUT=$RTO PUBLIC=1 LOOK=0 START=0 bash "$O/build/make-rto.sh" "$O" HEAD
bash "$O/build/r36s-image/build-splash.sh"

# 2. kernel, board files, modules, bootloader (cross-compiled; the build folder is kept, a second run only re-links)
JOBS=$J CPUS=$J MEM_GB=$(( J > 1 ? J * 2 : 3 )) B=$W/cache/boot bash "$O/build/r36s-image/build-boot.sh" | tail -3
mkdir -p "$CARD/boot"; cp -r "$W/cache/boot/out/." "$CARD/boot/"
# a device folder's own board files (devices/<id>/*.dts) are compiled in the same kernel tree and go on BOOT beside the others
if ls "$O/devices/$DEV/"*.dts >/dev/null 2>&1; then
  docker run --rm -v "$W/cache/boot":/b -v "$O/devices/$DEV":/d:ro -v "$CARD/boot/dtb":/o debian:bookworm bash -c "set -e
    apt-get -qq update >/dev/null; apt-get -qq install -y --no-install-recommends gcc-aarch64-linux-gnu make bison flex device-tree-compiler bc >/dev/null
    K=/b/build/linux-6.12.79; for f in /d/*.dts; do n=\$(basename \${f%.dts}); cp \$f \$K/arch/arm64/boot/dts/rockchip/
      make -C \$K -s ARCH=arm64 CROSS_COMPILE=aarch64-linux-gnu- rockchip/\$n.dtb DTC_FLAGS=-@; cp \$K/arch/arm64/boot/dts/rockchip/\$n.dtb /o/; echo \"board file \$n\"; done
    chown -R $U /o"
fi

# 3. the R36 Ultra's Wi-Fi module (GPL-2.0) from source with the patches in rk915-patches/, for the device step
FW=1
if [ "$DEV" = r36-ultra ]; then
  RK=e2fd61651c272aab7bd7e76ba05e5682d7c1d211; K=$W/cache/rk915-six; mkdir -p "$K/src"
  [ -s "$K/rk915-$RK.tar.gz" ] || curl -fsSL -o "$K/rk915-$RK.tar.gz" "https://github.com/AveyondFly/rk915/archive/$RK.tar.gz"
  [ -f "$K/src/Makefile" ] || tar -C "$K/src" --strip-components=1 -xzf "$K/rk915-$RK.tar.gz"
  docker run --rm -v "$W/cache/boot":/b -v "$K":/k -v "$O/build":/r:ro debian:bookworm bash -c "bash /r/build-rk915.sh && chown -R $U /k" | tail -2
  KR=$(ls "$K/out/lib/modules"); mkdir -p "$RTO/usr/lib/modules/$KR/extra"; cp "$K/out/lib/modules/$KR/extra/rk915.ko" "$RTO/usr/lib/modules/$KR/extra/"
  for f in rk915_fw.bin rk915_patch.bin; do [ -f "$O/devices/r36-ultra/overlay/usr/lib/firmware/rockchip/$f" ] || FW=0; done
  [ $FW = 1 ] || echo "== no RK915 firmware: the built-in Wi-Fi is off on this card (build/rk915-firmware.sh adds your own copy)"
fi

# 4. the base card, as root in one privileged container: qemu for arm64, the Debian system, locked board files, the image
mkdir -p "$CARD/splash/r36s"; cp "$O/devices/r36s/splash/"*.r36v "$O/devices/r36s/splash/landing.wav" "$CARD/splash/"
cp "$O/devices/r36s/splash/boot/"*.bmp "$CARD/splash/r36s/"; cp "$O/build/r36s-image/overlay/usr/local/bin/ultra-splash" "$CARD/splash/"
cp -r "$O/build/r36s-image" "$CARD/tools"; cp "$O/build/image-gate.sh" "$O/build/private-titles.txt" "$O/build/hand-back.sh" "$CARD/tools/"
docker run --rm --privileged -e MIRROR="$MIRROR" -e VERSION="$V-base" -e BOARD="$BOARD" -e OWNER="$U" -v "$CARD":/c debian:trixie bash -c '
set -euo pipefail; export DEBIAN_FRONTEND=noninteractive
# (however this step ends: the folder can then be deleted without sudo)
trap "bash /c/tools/hand-back.sh /c $OWNER" EXIT
apt-get -qq update >/dev/null; apt-get -qq install -y --no-install-recommends curl ca-certificates qemu-user-static \
  device-tree-compiler e2fsprogs dosfstools mtools fdisk python3 unzip zstd xz-utils >/dev/null
[ -f /proc/sys/fs/binfmt_misc/register ] || mount -t binfmt_misc binfmt_misc /proc/sys/fs/binfmt_misc
[ -e /proc/sys/fs/binfmt_misc/qemu-aarch64 ] || printf "%s" ":qemu-aarch64:M::\x7fELF\x02\x01\x01\x00\x00\x00\x00\x00\x00\x00\x00\x00\x02\x00\xb7\x00:\xff\xff\xff\xff\xff\xff\xff\x00\xff\xff\xff\xff\xff\xff\xff\xff\xfe\xff\xff\xff:/usr/bin/qemu-aarch64-static:F" > /proc/sys/fs/binfmt_misc/register
bash /c/tools/mkcard.sh /c | tail -2
bash /c/tools/lock-dtb.sh /c/boot/dtb
bash /c/tools/assemble.sh /c | tail -3'
IN=$CARD/out/r36games-r36s-$V-base.img; [ -f "$IN" ] || die "no base image"

# 5. the device's own card from the base (its board files, overlay, settings, the player), read back and checked, then compressed
N=r36games-os-$V-$DEV.img; MESA=(-e MESA_OPTIONAL=1)
if [ -n "${ULTRA_MESA:-}" ]; then MESA=(-e ULTRA_MESA=/mesa.tar -v "$(realpath "$ULTRA_MESA")":/mesa.tar:ro); fi
docker run --rm -e REPO=/repo -e PUBLIC=1 -e UPDATES="${UPDATES:-}" -e RTO=/rto -v "$RTO":/rto:ro -e RK915_FIRMWARE=$FW -e BUILD_COMMIT="$(git -C "$O" rev-parse --short HEAD)" -e RTO_COMMIT="$(git -C "$O" rev-parse --short HEAD)" \
  "${MESA[@]}" -v "$O":/repo:ro -v "$CARD/out":/out debian:trixie \
  bash -c "bash /repo/build/patch-image.sh /out/$(basename "$IN") /out/$N $V $DEV && chown $U /out/$N*" | tail -6
cp "$CARD/out/$N.zst" "$CARD/out/$N.sha256" "$O/dist/"
echo "== done: dist/$N.zst"; echo "   $CARD can be deleted. $W/cache makes the next build shorter"
