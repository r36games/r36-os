#!/bin/bash
# Checked-against: AveyondFly/distribution_rocknix c371e7c (projects/ROCKNIX/packages/linux/package.mk, devices/RK3326/packages/u-boot,
# bootloader/rkhelper, packages/tools/rkbin, linux-drivers/{rocknix-joypad,generic-dsi}), 14 Dec 2026.
#
# build-boot.sh: the R36S card's kernel, device trees, modules and bootloader, from source, in a Debian container.
#   host (any Linux with docker):  bash build-boot.sh                  everything stays in $HOME/r36s-card-build
#   CPUS (4), JOBS (4) and MEM_GB (3): the most it may use. Docker refuses more processors than there are, so ../jobs.sh keeps the first two to what this computer has
# Output: out/Image out/dtb/*.dtb out/modules/ out/uboot.bin out/uboot.bin.uart5 out/mkimage out/SOURCES.txt
set -euo pipefail
B=${B:-$HOME/r36s-card-build}; mkdir -p "$B"
if [ ! -f /.dockerenv ]; then
  H=$(cd "$(dirname "$0")/.." && pwd); CPUS=$(bash "$H/jobs.sh" "${CPUS:-4}"); JOBS=$(bash "$H/jobs.sh" "${JOBS:-4}"); MEM_GB=${MEM_GB:-3}
  exec docker run --rm --name r36s-card-boot --cpus "$CPUS" --cpu-shares 128 --memory "${MEM_GB}g" --memory-swap "$((MEM_GB + 1))g" -v "$B":/b -v "$(cd "$(dirname "$0")" && pwd)":/t:ro \
    -e OWNER="$(id -u):$(id -g)" -e JOBS="$JOBS" -e GPU_OPP="${GPU_OPP:-}" -e HELD="${HELD:-0}" debian:bookworm nice -n 19 bash /t/build-boot.sh
fi
B=/b; S=$B/src; A=$S/avf/projects/ROCKNIX; D=$A/devices/RK3326; O=$B/out; J=${JOBS:-4}
trap 'chown -R "$OWNER" $B/out $B/build $B/dl 2>/dev/null || true' EXIT
KV=6.12.79; UV=v2025.10; JOY=7f3272ff6bd002c718291465ae5e5d752ccb24b8; RKB=74213af1e952c4683d2e35952507133b61394862
export DEBIAN_FRONTEND=noninteractive ARCH=arm64 CROSS_COMPILE=aarch64-linux-gnu- KBUILD_BUILD_USER=r36games KBUILD_BUILD_HOST=build
echo "== $(date) tools"
apt-get -qq update >/dev/null && apt-get -qq install -y --no-install-recommends gcc-aarch64-linux-gnu gcc g++ make bc bison flex \
  libssl-dev libelf-dev python3 python3-dev python3-setuptools python3-pyelftools swig device-tree-compiler curl ca-certificates xz-utils \
  kmod rsync cpio perl patch bzip2 libgnutls28-dev uuid-dev file >/dev/null
mkdir -p $B/dl $B/build $O/dtb
held() { [ "${HELD:-0}" != 1 ] && grep -q "^$1 " /t/kernel-patches/HELD && echo "held back: $1"; }
get() { [ -s "$B/dl/$2" ] || { curl -fsSL --retry 5 -o "$B/dl/$2.part" "$1" && mv "$B/dl/$2.part" "$B/dl/$2"; }; }
get https://cdn.kernel.org/pub/linux/kernel/v6.x/linux-$KV.tar.xz linux-$KV.tar.xz
get https://github.com/u-boot/u-boot/archive/refs/tags/$UV.tar.gz u-boot-$UV.tar.gz
get https://github.com/AveyondFly/rocknix-joypad/archive/$JOY.tar.gz joypad-$JOY.tar.gz
get https://github.com/rockchip-linux/rkbin/archive/$RKB.tar.gz rkbin-$RKB.tar.gz
# the distribution's RK3326 patches, board files and drivers (GPL-2.0), at the pinned commit, when src/avf is not there yet
AVF=c371e7c542ba29cfedb5ce4a8fabf618cb284c8e
if [ ! -d $S/avf/projects/ROCKNIX ]; then get https://github.com/AveyondFly/distribution_rocknix/archive/$AVF.tar.gz avf-$AVF.tar.gz
  mkdir -p $S/avf; tar -C $S/avf --strip-components=1 -xzf $B/dl/avf-$AVF.tar.gz --wildcards '*/projects/ROCKNIX/*'; fi
( cd $B/dl && sha256sum linux-$KV.tar.xz u-boot-$UV.tar.gz joypad-$JOY.tar.gz rkbin-$RKB.tar.gz ) > $O/SOURCES.txt

# ---- kernel
K=$B/build/linux-$KV
if [ ! -f $K/.patched ]; then
  echo "== $(date) kernel source and patches"
  tar -C $B/build -xf $B/dl/linux-$KV.tar.xz
  # the order the distribution uses: mainline, device, default, mainline-rockchip, then 6.12-LTS
  for d in $A/packages/linux/patches/mainline $D/patches/linux $A/packages/linux/patches/6.12-LTS; do
    for p in $(ls $d/*.patch | sort); do patch -d $K -p1 -s -N < "$p" || { echo "PATCH FAILED $p"; exit 1; }; done
  done
  rsync -a $D/linux/dts/ $K/arch/arm64/boot/dts/
  # the one panel driver every R36S device tree uses
  cp $A/packages/linux-drivers/generic-dsi/sources/panel-generic-dsi.c $K/drivers/gpu/drm/panel/
  grep -q panel-generic-dsi $K/drivers/gpu/drm/panel/Makefile || echo 'obj-y += panel-generic-dsi.o' >> $K/drivers/gpu/drm/panel/Makefile
  # our own series on top (kernel-patches/linux, ported fixes credited in kernel-patches/CREDITS); kernel-patches/optional only when asked.
  # A patch named in kernel-patches/HELD is not in the kernel on our cards, so it is left out here too; HELD=1 puts them in
  for p in $(ls /t/kernel-patches/linux/*.patch | sort); do held linux/$(basename $p) && continue; patch -d $K -p1 -s -N < "$p" || { echo "PATCH FAILED $p"; exit 1; }; done
  [ "${GPU_OPP:-}" != andr36oid ] || for p in /t/kernel-patches/optional/*.patch; do patch -d $K -p1 -s -N < "$p" || { echo "PATCH FAILED $p"; exit 1; }; done
  touch $K/.patched
fi
echo "== $(date) kernel config"
cp $D/linux/linux.aarch64.conf $K/.config
c() { $K/scripts/config --file $K/.config "$@"; }
c --set-str INITRAMFS_SOURCE "" --set-str DEFAULT_HOSTNAME r36games --set-str LOCALVERSION "-r36s" --enable DRM_PANFROST --disable DRM_LIMA \
  --enable JOYSTICK_XPAD --enable JOYSTICK_XPAD_FF --enable USB_CONFIGFS_MASS_STORAGE --enable USB_CONFIGFS_NCM --enable USB_CONFIGFS_RNDIS \
  --enable RTL8XXXU_UNTESTED --module RTW88 --module RTW88_USB --module RTW88_8821CU --module RTW88_8822BU --module RTW88_8723DU --module RTW88_8822CU \
  --module MT7601U --module MT76x0U --module MT76x2U --enable SWAP --enable ZRAM --enable EXT4_FS --enable VFAT_FS --enable EXFAT_FS \
  --enable DEVTMPFS_MOUNT --enable IKCONFIG --enable IKCONFIG_PROC --enable PSTORE --enable PSTORE_RAM --enable TMPFS_POSIX_ACL \
  --enable SND_SOC_SIMPLE_AMPLIFIER --enable SND_SIMPLE_CARD --disable DEBUG_INFO --enable DEBUG_INFO_NONE --disable DEBUG_INFO_DWARF_TOOLCHAIN_DEFAULT --disable DEBUG_INFO_BTF \
  --disable BTRFS_FS --disable XFS_FS --disable NFS_FS --disable CIFS --disable MEDIA_DIGITAL_TV_SUPPORT --disable MEDIA_ANALOG_TV_SUPPORT
# the other cooling rule belongs to the GPU's heat budget (patch 0001): it goes in with that patch, or not at all
held linux/0001-px30-gpu-energy-model.patch || c --disable THERMAL_DEFAULT_GOV_STEP_WISE --enable THERMAL_DEFAULT_GOV_POWER_ALLOCATOR
# (0.3.10) a crash leaves its words behind (crash-dtb.sh, crash-save.py): a processor that stands still in the kernel is found and written down. What to do then is set in /etc/sysctl.d/61-r36-crash.conf
c --enable DEBUG_KERNEL --enable SOFTLOCKUP_DETECTOR --enable HARDLOCKUP_DETECTOR --enable DETECT_HUNG_TASK --enable PSTORE_CONSOLE
# the emulator's parts, so the very kernel that ships can be started with no device (../qemu-boot.sh)
c --enable PCI --enable PCI_HOST_GENERIC --enable VIRTIO_MENU --enable VIRTIO_PCI --enable VIRTIO_MMIO --enable VIRTIO_BLK --enable VIRTIO_INPUT --enable DRM_VIRTIO_GPU \
  --enable SERIAL_AMBA_PL011 --enable SERIAL_AMBA_PL011_CONSOLE --enable ARM_PSCI_FW --enable ARCH_VIRT
# what the OS features stand on (Bluetooth pads, USB network, Wi-Fi dongles, sleep, zram, governors, i2c-dev): the base config
# has them all (6.12.79, 15 Dec); named here (left as the base sets them, modules stay modules) so a new base config cannot drop one without the build stopping
FEAT="I2C_CHARDEV BT BT_HCIBTUSB BT_RTL BT_HIDP UHID HID_PLAYSTATION HID_NINTENDO HID_MICROSOFT INPUT_JOYDEV USB_CONFIGFS_NCM USB_CONFIGFS_ECM USB_DWC2_DUAL_ROLE USB_OTG CFG80211 MAC80211 PM_SLEEP SUSPEND ZRAM CPU_FREQ_GOV_SCHEDUTIL DEVFREQ_GOV_SIMPLE_ONDEMAND PSTORE_RAM PSTORE_CONSOLE SOFTLOCKUP_DETECTOR HARDLOCKUP_DETECTOR DETECT_HUNG_TASK"
make -C $K -s olddefconfig
for o in $FEAT; do grep -qE "^CONFIG_$o=[ym]" $K/.config || { echo "KERNEL OPTION LOST: $o"; exit 1; }; done
echo "== $(date) kernel build"
make -C $K -j$J Image modules > $B/build/kernel-make.log 2>&1 || { grep -n -E 'error|Error' $B/build/kernel-make.log | head -20; echo KERNEL FAILED; exit 1; }
test -f $K/arch/arm64/boot/Image
# every RK3326 board tree the project has
for f in $D/linux/dts/rockchip/rk3326-*.dts; do n=$(basename "${f%.dts}"); make -C $K -s rockchip/$n.dtb DTC_FLAGS=-@ 2>&1 | grep -E " error|Error" && echo "DTB FAILED $n" || cp $K/arch/arm64/boot/dts/rockchip/$n.dtb $O/dtb/ ; done
echo "== $(date) joypad driver"
Y=$B/build/rocknix-joypad-$JOY
[ -d $Y ] || { tar -C $B/build -xf $B/dl/joypad-$JOY.tar.gz; for p in $A/packages/linux-drivers/rocknix-joypad/patches/*.patch; do patch -d $Y -p1 -s -N < $p || { echo "PATCH FAILED $p"; exit 1; }; done
  for p in /t/kernel-patches/joypad/*.patch; do held joypad/$(basename $p) && continue; patch -d $Y -p1 -s -N < $p || { echo "PATCH FAILED $p"; exit 1; }; done; }
DEVICE=RK3326 make -C $K M=$Y modules
mkdir -p $O/modules; make -C $K -s INSTALL_MOD_PATH=$O/modules INSTALL_MOD_STRIP=1 modules_install
KR=$(cat $K/include/config/kernel.release); install -D -m644 $Y/*.ko -t $O/modules/lib/modules/$KR/rocknix-joypad/; depmod -b $O/modules $KR
cp $K/arch/arm64/boot/Image $O/Image; cp $K/.config $O/kernel.config; echo "kernel $KR" >> $O/SOURCES.txt

# ---- bootloader: Rockchip's DDR start-up, loader and BL31 (rkbin LICENSE: copy and distribute allowed), then U-Boot from source
echo "== $(date) bootloader"
R=$B/build/rkbin-$RKB; [ -d $R ] || tar -C $B/build -xf $B/dl/rkbin-$RKB.tar.gz
U=$B/build/u-boot-${UV#v}
if [ ! -f $U/.patched ]; then
  tar -C $B/build -xf $B/dl/u-boot-$UV.tar.gz
  for p in $D/packages/u-boot/patches/*.patch; do patch -d $U -p1 -s -N < $p || { echo "PATCH FAILED $p"; exit 1; }; done
  rsync -a $D/packages/u-boot/sources/ $U/; touch $U/.patched
fi
DDR0=$(ls $R/bin/rk33/rk3326_ddr_333MHz_v*.bin | head -1); ML=$(ls $R/bin/rk33/rk3326_miniloader_v1.4*.bin | head -1); BL=$(ls $R/bin/rk33/rk3326_bl31_v1.3*.elf | head -1)
# memory speed and debug port through Rockchip's own ddrbin_tool: 666 MHz is what the stock R36S systems run
cp $DDR0 $B/build/ddr.bin; T="python3 $R/tools/ddrbin_tool.py rk3326"
$T -g $B/build/ddr.txt $B/build/ddr.bin; sed -i -E 's#^(lp2_freq|ddr3_freq|lp3_freq|ddr4_freq|lp4_freq)=.*#\1=666#' $B/build/ddr.txt; $T $B/build/ddr.txt $B/build/ddr.bin
cp $B/build/ddr.bin $B/build/ddr5.bin; $T -g $B/build/ddr5.txt $B/build/ddr5.bin; sed -i 's|uart id=.*$|uart id=5|' $B/build/ddr5.txt; $T $B/build/ddr5.txt $B/build/ddr5.bin
pack() { # pack <ddr> <out>   (bootloader/rkhelper)
  ( cd $U && ./tools/mkimage -n px30 -T rksd -d $1 -C bzip2 idbloader.img >/dev/null && cat $ML >> idbloader.img
    $R/tools/loaderimage --pack --uboot u-boot-dtb.bin uboot.img 0x00200000 >/dev/null
    printf '[BL30_OPTION]\nSEC=0\n[BL31_OPTION]\nSEC=1\nPATH=%s\nADDR=0x00010000\n[BL32_OPTION]\nSEC=0\n[BL33_OPTION]\nSEC=0\n[OUTPUT]\nPATH=trust.img\n' $BL > trust.ini
    $R/tools/trust_merger --verbose trust.ini >/dev/null
    rm -f $2; dd if=idbloader.img of=$2 bs=512 status=none; dd if=uboot.img of=$2 bs=512 seek=16320 conv=notrunc status=none; dd if=trust.img of=$2 bs=512 seek=24512 conv=notrunc status=none ); }
make -C $U -s ARCH=arm rk3326-handheld_defconfig; $U/scripts/config --file $U/.config --enable FAT_WRITE --enable CMD_FS_GENERIC
make -C $U -s ARCH=arm olddefconfig; make -C $U -s -j$J ARCH=arm tools u-boot-dtb.bin; pack $B/build/ddr.bin $O/uboot.bin
$U/scripts/config --file $U/.config --set-val DEBUG_UART_BASE 0xFF178000 --set-str DEVICE_TREE_INCLUDES "rk3326-odroid-go2-emmc.dtsi rk3326-odroid-go2-uart5.dtsi"
make -C $U -s ARCH=arm olddefconfig; make -C $U -s -j$J ARCH=arm u-boot-dtb.bin; pack $B/build/ddr5.bin $O/uboot.bin.uart5
cp $U/tools/mkimage $O/mkimage; cp $U/.config $O/uboot.config; cp $R/LICENSE $O/LICENSE.rockchip
printf 'rkbin %s\nddr %s\nminiloader %s\nbl31 %s\nddr speed 666 MHz\n' $RKB $(basename $DDR0) $(basename $ML) $(basename $BL) >> $O/SOURCES.txt
ls -la $O $O/dtb | head -120; echo "== $(date) BOOT PARTS DONE"
