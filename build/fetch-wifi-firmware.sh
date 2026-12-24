#!/bin/bash
# USB Wi-Fi dongles' firmware for the card, from Debian 13's non-free-firmware packages (licences kept beside them).
# docker run --rm -v $HOME/r36os-build/repo:/r debian:trixie bash /r/build/fetch-wifi-firmware.sh
set -euo pipefail
echo 'deb http://deb.debian.org/debian trixie main non-free-firmware' > /etc/apt/sources.list.d/nf.list
apt-get -qq update >/dev/null; cd /tmp; apt-get -qq download firmware-realtek firmware-misc-nonfree >/dev/null 2>&1; ls *.deb
for f in *.deb; do dpkg -x $f x; done
O=/r/build/r36s-image/overlay/usr/lib/firmware; mkdir -p $O/rtlwifi $O/mediatek $O/licences
cp -a x/usr/lib/firmware/rtw88 $O/ 2>/dev/null || true
cp -a x/usr/lib/firmware/rtlwifi/rtl8188e* x/usr/lib/firmware/rtlwifi/rtl8192cu* x/usr/lib/firmware/rtlwifi/rtl8192eu* x/usr/lib/firmware/rtlwifi/rtl8723bu* x/usr/lib/firmware/rtlwifi/rtl8188fu* $O/rtlwifi/ 2>/dev/null || true
cp -a x/usr/lib/firmware/mt7601u.bin $O/ 2>/dev/null || true
cp -a x/usr/lib/firmware/mediatek/mt7610u.bin x/usr/lib/firmware/mediatek/mt7662u* $O/mediatek/ 2>/dev/null || true
cp x/usr/share/doc/firmware-realtek/copyright $O/licences/firmware-realtek.txt; cp x/usr/share/doc/firmware-misc-nonfree/copyright $O/licences/firmware-misc-nonfree.txt
chown -R $(stat -c %u:%g /r) $O; du -sh $O; find $O -type f | wc -l
