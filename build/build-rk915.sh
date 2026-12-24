#!/bin/bash
# The R36 Ultra's built-in Wi-Fi (Rockchip RK915, GPL-2.0, stolen/rk915 port used by ROCKNIX) as a module for the card's kernel.
# The kernel already carries ROCKNIX's 024-mainline-linux-hacks-for-rk915.patch (build-boot.sh applies the RK3326 device patches).
#   docker run --rm -v <kernel build folder>:/b -v <rk915 work>:/k -v <this folder>:/r:ro debian:bookworm bash /r/build-rk915.sh
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive ARCH=arm64 CROSS_COMPILE=aarch64-linux-gnu-
apt-get -qq update >/dev/null && apt-get -qq install -y --no-install-recommends gcc-aarch64-linux-gnu make bc flex bison libelf-dev libssl-dev kmod patch >/dev/null
K=/b/build/linux-6.12.79; KR=$(cat $K/include/config/kernel.release)
# the six patches of build/rk915-patches/, once
[ -e /k/src/.patched ] || { for p in $(ls /r/rk915-patches/*.patch | sort); do patch -d /k/src -p1 -s -N < "$p" || { echo "PATCH FAILED $p"; exit 1; }; done; touch /k/src/.patched; }
make -C $K M=/k/src CONFIG_RK915=m modules -j4 > /k/build.log 2>&1 || { tail -30 /k/build.log; echo "RK915 FAILED"; exit 1; }
mkdir -p /k/out/lib/modules/$KR/extra; cp /k/src/rk915.ko /k/out/lib/modules/$KR/extra/
modinfo /k/src/rk915.ko | grep -E "vermagic|license"; echo "RK915 DONE $KR"
