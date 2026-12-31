#!/bin/bash
# Checked-against: ultra-run/native/build-arm64.sh (the same Debian 10 container: one file runs on every glibc from 2.28 up), build/r36s-image/build-splash.sh
# (the sum of the source goes into the program, so a gate can see that they belong together), test-lights.py. 29 Dec 2026.
# Builds overlay/usr/local/bin/ultra-lamp (arm64) from ultra-lamp.c. Needs docker.   bash devices/r36-ultra/build-lamp.sh      The R36S has the same file in its overlay: copy it there too
set -euo pipefail
D=$(cd "$(dirname "$0")" && pwd); O=overlay/usr/local/bin/ultra-lamp; F=$(sha256sum < "$D/ultra-lamp.c" | cut -c1-64)
docker run --rm -e F=$F -e O=$O -e ME=$(id -u):$(id -g) -v "$D":/s -w /s debian:buster bash -c '
set -e; export DEBIAN_FRONTEND=noninteractive
printf "deb http://archive.debian.org/debian buster main\ndeb http://archive.debian.org/debian-security buster/updates main\n" > /etc/apt/sources.list
apt-get -o Acquire::Check-Valid-Until=false update -qq; apt-get install -y -qq --no-install-recommends gcc-aarch64-linux-gnu libc6-dev-arm64-cross binutils-aarch64-linux-gnu > /dev/null
aarch64-linux-gnu-gcc -O2 -Wall -Wextra -Werror -s "-DBUILT_FROM=\"$F\"" -o $O.new ultra-lamp.c -lm; chown $ME $O.new
G=$(aarch64-linux-gnu-objdump -T $O.new | grep -o "GLIBC_2\.[0-9]*" | sort -t. -k2,2n -u | tail -1); [ -n "$G" ] && [ "${G#GLIBC_2.}" -le 28 ] || { echo "asks for ${G:-no glibc at all}: refused"; exit 1; }'
grep -qa "ultra-lamp built from $F" "$D/$O.new" || { echo "the source's sum is not in the program"; exit 1; }
chmod 755 "$D/$O.new"; mv "$D/$O.new" "$D/$O"; echo "built $O ($(wc -c < "$D/$O") bytes) from $F"; sha256sum "$D/$O"
