#!/bin/bash
# Checked-against: build-boot.sh (same sources, the same patches of the distribution, its settings of 14 Dec; that one cross-compiles on x86 and also builds the
# bootloader), a Raspberry Pi 5 with Debian 13 arm64, 14 Dec 2026.
# build-kernel-arm.sh: the R36S card's kernel, device trees and modules, built natively on an ARM machine inside a chroot.
# It has none of our own patches (kernel-patches/) and not the settings for a crash: the kernel on our cards is build-boot.sh's.
#   sudo chroot <build root> nice -n 19 bash /b/tools/build-kernel-arm.sh      (/b = ~/r36s-card, bind mounted)
set -euo pipefail
B=/b; A=$B/src/avf/projects/ROCKNIX; D=$A/devices/RK3326; O=$B/out; J=${JOBS:-4}
KV=6.12.79; JOY=7f3272ff6bd002c718291465ae5e5d752ccb24b8; export KBUILD_BUILD_USER=r36games KBUILD_BUILD_HOST=build LC_ALL=C
mkdir -p $B/build $O/dtb
get() { [ -s "$B/dl/$2" ] || { curl -fsSL --retry 5 -o "$B/dl/$2.part" "$1" && mv "$B/dl/$2.part" "$B/dl/$2"; }; }
get https://cdn.kernel.org/pub/linux/kernel/v6.x/linux-$KV.tar.xz linux-$KV.tar.xz
get https://github.com/AveyondFly/rocknix-joypad/archive/$JOY.tar.gz joypad-$JOY.tar.gz
( cd $B/dl && sha256sum linux-$KV.tar.xz joypad-$JOY.tar.gz ) > $O/SOURCES.kernel.txt
K=$B/build/linux-$KV
if [ ! -f $K/.patched ]; then
  echo "== $(date) unpack and patch"; tar -C $B/build -xf $B/dl/linux-$KV.tar.xz
  for d in $A/packages/linux/patches/mainline $D/patches/linux $A/packages/linux/patches/6.12-LTS; do
    for p in $(ls $d/*.patch | sort); do patch -d $K -p1 -s -N < "$p" || { echo "PATCH FAILED $p"; exit 1; }; done; done
  rsync -a $D/linux/dts/ $K/arch/arm64/boot/dts/
  cp $A/packages/linux-drivers/generic-dsi/sources/panel-generic-dsi.c $K/drivers/gpu/drm/panel/
  grep -q panel-generic-dsi $K/drivers/gpu/drm/panel/Makefile || echo 'obj-y += panel-generic-dsi.o' >> $K/drivers/gpu/drm/panel/Makefile
  touch $K/.patched
fi
echo "== $(date) config"; cp $D/linux/linux.aarch64.conf $K/.config
c() { $K/scripts/config --file $K/.config "$@"; }
c --set-str INITRAMFS_SOURCE "" --set-str DEFAULT_HOSTNAME r36games --set-str LOCALVERSION "-r36s" --enable DRM_PANFROST --disable DRM_LIMA \
  --enable JOYSTICK_XPAD --enable JOYSTICK_XPAD_FF --enable USB_CONFIGFS_MASS_STORAGE --enable USB_CONFIGFS_NCM --enable USB_CONFIGFS_RNDIS \
  --enable USB_USBNET --enable USB_NET_CDC_NCM --enable NETFILTER --enable NF_CONNTRACK --enable NF_NAT --enable NF_TABLES --enable NF_TABLES_IPV4 --enable NFT_NAT --enable NFT_MASQ \
  --enable RTL8XXXU_UNTESTED --module RTW88 --module RTW88_USB --module RTW88_8821CU --module RTW88_8822BU --module RTW88_8723DU --module RTW88_8822CU \
  --module MT7601U --module MT76x0U --module MT76x2U --enable SWAP --enable ZRAM --enable EXT4_FS --enable VFAT_FS --enable EXFAT_FS \
  --enable DEVTMPFS_MOUNT --enable IKCONFIG --enable IKCONFIG_PROC --enable PSTORE --enable PSTORE_RAM --enable TMPFS_POSIX_ACL \
  --enable SND_SOC_SIMPLE_AMPLIFIER --enable SND_SIMPLE_CARD --disable DEBUG_INFO --enable DEBUG_INFO_NONE --disable DEBUG_INFO_DWARF_TOOLCHAIN_DEFAULT --disable DEBUG_INFO_BTF \
  --disable BTRFS_FS --disable XFS_FS --disable NFS_FS --disable CIFS --disable MEDIA_DIGITAL_TV_SUPPORT --disable MEDIA_ANALOG_TV_SUPPORT --disable WLAN_VENDOR_QUANTENNA
# what the OS features stand on (Bluetooth pads, USB network, Wi-Fi dongles, sleep, zram, governors, i2c-dev): the base config
# has them all (6.12.79, 15 Dec); named here (left as the base sets them, modules stay modules) so a new base config cannot drop one without the build stopping
FEAT="I2C_CHARDEV BT BT_HCIBTUSB BT_RTL BT_HIDP UHID HID_PLAYSTATION HID_NINTENDO HID_MICROSOFT INPUT_JOYDEV USB_CONFIGFS_NCM USB_CONFIGFS_ECM USB_NET_CDC_NCM NF_TABLES NFT_MASQ USB_DWC2_DUAL_ROLE USB_OTG CFG80211 MAC80211 PM_SLEEP SUSPEND ZRAM CPU_FREQ_GOV_SCHEDUTIL DEVFREQ_GOV_SIMPLE_ONDEMAND"
make -C $K -s olddefconfig
for o in $FEAT; do grep -qE "^CONFIG_$o=[ym]" $K/.config || { echo "KERNEL OPTION LOST: $o"; exit 1; }; done
if [ "${1:-}" = config ]; then exit 0; fi
echo "== $(date) device trees"
for f in $D/linux/dts/rockchip/rk3326-*.dts; do n=$(basename "${f%.dts}"); make -C $K -s rockchip/$n.dtb >$B/build/dtb.log 2>&1 && cp $K/arch/arm64/boot/dts/rockchip/$n.dtb $O/dtb/ || { echo "DTB FAILED $n"; tail -2 $B/build/dtb.log; }; done; ls $O/dtb | wc -l
echo "== $(date) kernel"; make -C $K -j$J Image modules > $B/build/kernel-make.log 2>&1 || { grep -n -E "error|Error" $B/build/kernel-make.log | head -20; echo "KERNEL FAILED"; exit 1; }
echo "== $(date) joypad driver"
Y=$B/build/rocknix-joypad-$JOY
[ -d $Y ] || { tar -C $B/build -xf $B/dl/joypad-$JOY.tar.gz; for p in $A/packages/linux-drivers/rocknix-joypad/patches/*.patch; do patch -d $Y -p1 -s -N < $p || { echo "PATCH FAILED $p"; exit 1; }; done; }
DEVICE=RK3326 make -C $K M=$Y modules
make -C $K -s INSTALL_MOD_PATH=$O/modules INSTALL_MOD_STRIP=1 modules_install
KR=$(cat $K/include/config/kernel.release); install -D -m644 -t $O/modules/lib/modules/$KR/rocknix-joypad/ $Y/*.ko; depmod -b $O/modules $KR
cp $K/arch/arm64/boot/Image $O/Image; cp $K/.config $O/kernel.config; echo "kernel $KR" >> $O/SOURCES.kernel.txt
du -sh $O/Image $O/modules; echo "== $(date) KERNEL DONE"
