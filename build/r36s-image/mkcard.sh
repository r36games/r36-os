#!/bin/bash
# Checked-against: Debian 13 package names, debootstrap 1.0.141, the player's needs (ultra-run/compat/ULTRA-COMPAT-FIRMWARES.md: glibc,
# SDL2 on KMS, GLES 3, ALSA). The R36S card's system: plain Debian 13 arm64 from the public archive. Run as root on an arm64 machine.
#   sudo bash mkcard.sh <work folder>      -> <work folder>/croot, card-packages.txt (exact versions and source packages)
# On an x86 computer it runs the same way when qemu-user-static is registered for arm64 (binfmt, F flag): ../card-from-source.sh does it.
# MIRROR=<Debian archive> pins the versions: a snapshot.debian.org/archive/debian/<time> address gives the same packages any day;
# the card's own apt list always names deb.debian.org.
# THE ONE LIST OF WHAT EVERY CARD'S SYSTEM HAS (29 Dec 2026). mkcard.sh --packages prints it: the Raspberry Pi's build puts on what its older base lacks, and build/check-programs.py holds every finished card against it
set -e
P=systemd,systemd-sysv,systemd-timesyncd,udev,dbus,kmod,libsdl2-2.0-0,libgles2,libegl1,libegl-mesa0,libgbm1,libgl1-mesa-dri,libdrm2,libdrm-tests
P=$P,alsa-utils,python3-minimal,libpython3.13-stdlib,wpasupplicant,dhcpcd-base,iw,wireless-regdb,openssh-server,fdisk,parted,dosfstools,e2fsprogs,iproute2,iputils-ping
P=$P,nftables,procps,less,fonts-dejavu-core,usbutils,evtest,curl,ca-certificates,unzip,tzdata,util-linux,libfontconfig1,libstdc++6
# Settings > Bluetooth (USB adapters; neither console has its own): bluetoothd + bluetoothctl, rfkill, the common adapters firmware (Realtek RTL8761, Atheros, MediaTek)
P=$P,bluez,rfkill,firmware-realtek,firmware-atheros,firmware-mediatek
# the Media app's movie player (ultra-run/ultra_video.mjs): mpv for every file; gst-launch on the VPU for plain H.264 MP4/MOV:
# qtdemux (good), h264parse + v4l2slh264dec + waylandsink/kmssink (bad), avdec_aac (libav, the AAC decoder), autoaudiosink to ALSA (alsa)
P=$P,mpv,gstreamer1.0-tools,gstreamer1.0-plugins-base,gstreamer1.0-plugins-good,gstreamer1.0-plugins-bad,gstreamer1.0-libav,gstreamer1.0-alsa
# (dnsmasq-base: the app link's one address on the cable; hostapd: nearby play; exfatprogs: a player's own exFAT card. All three are on the released cards)
P=$P,dnsmasq-base,hostapd,exfatprogs
# (29 Dec 2026: the two R36 cards have these from an older base and this list did not name them, so the Raspberry Pi's card came out without. zstd: every update is unpacked with it (tar --zstd); ffmpeg: the live picture and a clip of the screen; qrencode)
P=$P,zstd,ffmpeg,qrencode
[ "${1:-}" != --packages ] || { echo "$P" | tr , '\n'; exit 0; }
cd "$1"; export LC_ALL=C
D=debootstrap_1.0.141_all.deb; mkdir -p dl deb
M=${MIRROR:-http://deb.debian.org/debian}
[ -s dl/$D ] || curl -fsSL -o dl/$D $M/pool/main/d/debootstrap/$D || curl -fsSL -o dl/$D http://snapshot.debian.org/archive/debian/20261214T000000Z/pool/main/d/debootstrap/$D
[ -x deb/usr/sbin/debootstrap ] || dpkg-deb -x dl/$D deb
export DEBOOTSTRAP_DIR=$PWD/deb/usr/share/debootstrap
[ -d croot ] && { echo "croot exists"; exit 1; }
nice -n 19 deb/usr/sbin/debootstrap --arch=arm64 --variant=minbase --components=main,non-free-firmware --include=$P trixie croot $M
[ "$M" = http://deb.debian.org/debian ] || for f in croot/etc/apt/sources.list croot/etc/apt/sources.list.d/*; do [ -f "$f" ] && sed -i "s#$M#http://deb.debian.org/debian#" "$f"; done
rm -f croot/var/cache/apt/archives/*.deb
chroot croot dpkg-query -W -f '${source:Package} ${source:Version} ${Package} ${Version} ${Architecture}\n' | sort > card-packages.txt
wc -l card-packages.txt; du -sh croot; echo CARD ROOT DONE
