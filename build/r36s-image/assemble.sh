#!/bin/bash
# Checked-against: an earlier card builder of ours (MBR, our own disk number, mke2fs -d, checks read back from the image),
# AveyondFly/distribution_rocknix bootloader/mkimage (bootloader at sector 64), a tested R36S 14 Dec (both of its bootloaders try the SD
# card first and read /extlinux/extlinux.conf from the partition marked bootable). Run as root on an arm64 machine, or any Linux with qemu for arm64.
#   sudo VERSION=0.3.10 BOARD=rk3326-r36s-type2-with-amplifier bash assemble.sh <work folder>
# Needs in <work folder>: croot/ + card-packages.txt (mkcard.sh), boot/ (build-boot.sh's out/), pack.zip (R36 Games OS), splash/, tools/
# (this folder). Makes <work folder>/out/r36games-r36s-<VERSION>.img and its sha256. Every build is a new folder; nothing is reused.
# Layout: sectors 64..32767 bootloader; p1 FAT "BOOT"; p2 ext4 system A; p4 system B (empty: slot.sh writes an update there, same
# size as A, so the image is ROOT_MB larger, zeros); p3 FAT32 "R36GAMES" (your own games), last on the card so it can grow.
set -euo pipefail
W=$(realpath "$1"); cd "$W"; BD=$W/${BOOTDIR:-boot}; T=$W/tools; V=${VERSION:?}; BOARD=${BOARD:?}; ID=52365301; N=r36games-r36s-$V; S=$W/build/$N; O=$W/out
[ -e "$S" ] && { echo "$S exists: every build gets a new VERSION"; exit 1; }
mkdir -p "$S"/{up,wk,root,boot,games,m} "$O"
mount -t overlay overlay -o lowerdir="$W/croot",upperdir="$S/up",workdir="$S/wk" "$S/root"
R=$S/root; trap 'umount "$S/m" 2>/dev/null || true; umount "$R" 2>/dev/null || true' EXIT
# ---- our files
cp -r "$T/overlay/." "$R/"
echo "R36 Games OS for R36S $V" > "$R/etc/r36/version"
mkdir -p "$S/pack" "$R/opt/r36"; unzip -q "$W/pack.zip" 'ports/r36-games-os/*' -d "$S/pack"; cp -r "$S/pack/ports/r36-games-os/." "$R/opt/r36/"; chmod 755 "$R/opt/r36/node/bin/node"
mkdir -p "$R/opt/r36/splash" "$R/opt/r36/state" "$R/games" "$R/boot/firmware" "$R/var/lib/r36" "$R/usr/local/share/fonts"
cp "$W"/splash/{splash-640x480.r36v,off-640x480.r36v,landing.wav} "$R/opt/r36/splash/"; install -m755 "$W/splash/ultra-splash" "$R/usr/local/bin/ultra-splash"
cp "$R"/opt/r36/fonts/*.ttf "$R/usr/local/share/fonts/"; chown -R 0:0 "$R/opt/r36" "$R/usr/local" "$R/etc/r36" "$R/etc/systemd/system"
echo '{"id": "r36s", "profile": "r36s", "board": "r36s", "brand": "R36 Games OS", "kids": true, "maxRating": "everyone10", "experience": {"powerKey": true, "fn": "home"}}' > "$R/opt/ultra-device.json"
# ---- kernel modules, and the pad driver by name
KR=$(ls "$BD/modules/lib/modules" | head -1); mkdir -p "$R/usr/lib/modules"; cp -r "$BD/modules/lib/modules/$KR" "$R/usr/lib/modules/"; rm -f "$R/usr/lib/modules/$KR/build"
ls "$R/usr/lib/modules/$KR/rocknix-joypad" | sed 's/\.ko$//' > "$R/etc/modules-load.d/r36-pad.conf"
# ---- settings
printf 'PARTUUID=%s-02 / ext4 defaults,noatime 0 0\nPARTUUID=%s-01 /boot/firmware vfat defaults,nofail,noatime,umask=0022 0 0\nPARTUUID=%s-03 /games vfat defaults,nofail,noatime,umask=0022,iocharset=utf8,flush 0 0\n' $ID $ID $ID > "$R/etc/fstab"
echo r36games > "$R/etc/hostname"; printf '127.0.0.1 localhost r36games\n::1 localhost\n' > "$R/etc/hosts"; : > "$R/etc/machine-id"
# (23 Dec 2026) EVERY CONSOLE MAKES ITS OWN ID. An empty /etc/machine-id is filled at the first start, and systemd takes /var/lib/dbus/machine-id first when there is one: the one Debian's dbus made while this
# system was put together was left in, so every card gave the same id (a34150bfc878 as the USB serial, on an R36S and on an Ultra). It is a link to the real one now
mkdir -p "$R/var/lib/dbus"; rm -f "$R/var/lib/dbus/machine-id" "$R/var/lib/systemd/random-seed"; ln -s /etc/machine-id "$R/var/lib/dbus/machine-id"
mkdir -p "$R"/etc/systemd/{logind,journald,system}.conf.d
printf '[Login]\nHandlePowerKey=ignore\nHandlePowerKeyLongPress=ignore\nNAutoVTs=0\nReserveVT=0\n' > "$R/etc/systemd/logind.conf.d/r36.conf"
# (30 Dec 2026: no journal setting is written here any more. A file r36.conf with Storage=volatile was, after the overlay's own files, and it won over the overlay's r36-persistent.conf: the journal of every card lay in memory. Both files come with the overlay now)
printf '[Manager]\nDefaultTimeoutStopSec=8s\nDefaultTimeoutStartSec=30s\n' > "$R/etc/systemd/system.conf.d/r36.conf"
# (/etc/asound.conf, the one mixer for every program, comes with the overlay above, so patch-image.sh cards get it too)
# the image gate's PUBLIC rules as a list the console carries (Settings > Storage > Make a card for a friend checks the card it writes)
for g in "$T/image-gate.sh" "$T/../image-gate.sh"; do [ -f "$g" ] && { bash "$g" --gate-list "$R/usr/local/lib/r36/private-gate.json"; break; }; done; [ -s "$R/usr/local/lib/r36/private-gate.json" ]
# the keys Debian made while this system was put together never ship: each console makes its own when it needs one
for k in rsa ecdsa ed25519; do rm -f "$R/etc/ssh/ssh_host_${k}_key" "$R/etc/ssh/ssh_host_${k}_key.pub"; done
U="r36-setup r36-home r36-keys r36-clock r36-splash r36-report"
# (every unit the overlays bring that asks for multi-user is on too, as patch-image.sh does: the store on 8083 Studio and the Library use,
# the library, the live agent, the USB port)
U="$U $(cd "$R/etc/systemd/system" && grep -l "^WantedBy=multi-user.target" *.service 2>/dev/null | sed "s/[.]service$//" | tr "\n" " ")"
for u in $U; do chroot "$R" systemctl enable -q $u.service; done
for u in $(cd "$R/etc/systemd/system" && grep -ls "^WantedBy=sockets.target" r36-*.socket || true); do chroot "$R" systemctl enable -q "$u"; done   # (20 Dec 2026: the doors systemd holds, r36-library.socket)
for u in getty@tty1.service apt-daily.timer apt-daily-upgrade.timer dpkg-db-backup.timer e2scrub_all.timer e2scrub_reap.service fstrim.timer ssh.service ssh.socket wpa_supplicant.service dhcpcd.service systemd-networkd-wait-online.service \
    man-db.timer logrotate.timer systemd-tmpfiles-clean.timer keyboard-setup.service console-setup.service systemd-pstore.service \
    ModemManager.service NetworkManager-wait-online.service systemd-time-wait-sync.service getty-static.service; do
  chroot "$R" systemctl mask -q $u 2>/dev/null || true; done
mkdir -p "$R/etc/systemd/system-generators"; ln -s /dev/null "$R/etc/systemd/system-generators/systemd-ssh-generator"   # (no ssh sockets of any kind)
chroot "$R" systemctl set-default -q multi-user.target
# ---- BOOT
B=$S/boot; mkdir -p "$B/extlinux" "$B/dtb" "$B/licences"; cp "$BD/Image" "$B/Image"; cp "$BD"/dtb/*.dtb "$B/dtb/"; [ -f "$B/dtb/$BOARD.dtb" ]
# two system drives (slot.sh): DEFAULT names the one that starts; good.conf the one known to start; r36slot.txt for boot.scr and slot.sh
{ echo 'DEFAULT a'; for L in a:02 b:04; do printf 'LABEL %s\n  LINUX /Image\n  FDT /dtb/%s.dtb\n  APPEND root=PARTUUID=%s-%s rootfstype=ext4 rw rootwait panic=10 r36slot=%s console=tty0 consoleblank=0 loglevel=4 systemd.show_status=false vt.global_cursor_default=0 net.ifnames=0\n' ${L%:*} "$BOARD" $ID ${L#*:} ${L%:*}; done; } > "$B/extlinux/extlinux.conf"
cp "$B/extlinux/extlinux.conf" "$B/extlinux/good.conf"; cp "$B/extlinux/extlinux.conf" "$B/extlinux/factory.conf"; printf 'r36good=a\nr36try=\nr36tries=0\n' > "$B/r36slot.txt"
cat > "$S/boot.cmd" <<'C'
# our own bootloader's script (a board whose built-in bootloader reads extlinux.conf by itself never runs this)
test -n "${distro_bootpart}" || setenv distro_bootpart 1
setenv kernel_addr_r "0x09000000"
setenv fdtoverlay_addr_r "0x08000000"
# A/B (slot.sh): a slot on trial gets one start from here; a trial whose system never got far enough to hand DEFAULT back is not
# started again: the next start reads good.conf, the slot known to start
setenv r36conf /extlinux/extlinux.conf; setenv r36try
if load ${devtype} ${devnum}:${distro_bootpart} 0x0c000000 /r36slot.txt; then env import -t 0x0c000000 ${filesize}; fi
# the fast settings of a test card (r36-trial, "t") belong to ONE console: r36fast.txt holds a check number of the chip's own number, mixed with a word made up on that console. Another console, or
# one that gives no number: the plain start, and the try is left as it is (r36-trial back begins the record again)
if test "${r36try}" = "t"; then
  setenv r36id none; setenv r36salt; setenv r36now other
  if load ${devtype} ${devnum}:${distro_bootpart} 0x0c000000 /r36fast.txt; then env import -t 0x0c000000 ${filesize} r36id r36salt; fi
  if test -n "${serial#}"; then if test -n "${r36salt}"; then
    env export -t 0x0c000000 r36salt serial#; crc32 0x0c000000 ${filesize} 0x0c001000; setexpr.b r36n1 *0x0c001000; setexpr.b r36n2 *0x0c001001; setexpr.b r36n3 *0x0c001002; setexpr.b r36n4 *0x0c001003
    setenv r36now ${r36n1}-${r36n2}-${r36n3}-${r36n4}; fi; fi
  if test "${r36now}" != "${r36id}"; then setenv r36conf /extlinux/good.conf; setenv r36try; fi
fi
if test -n "${r36try}"; then
  if test "${r36tries}" = "0"; then setenv r36conf /extlinux/good.conf
  else setenv r36tries 0; env export -t 0x0c000000 r36good r36try r36tries; fatwrite ${devtype} ${devnum}:${distro_bootpart} 0x0c000000 /r36slot.txt ${filesize}; fi
fi
sysboot ${devtype} ${devnum}:${distro_bootpart} any 0x100000 ${r36conf}
# sysboot comes back only when it could not start that file (a BOOT write cut by a power loss): the slot known to start, then the
# card's first file, then slot A's own (factory.conf, written once by the card maker and never again)
sysboot ${devtype} ${devnum}:${distro_bootpart} any 0x100000 /extlinux/good.conf
sysboot ${devtype} ${devnum}:${distro_bootpart} any 0x100000 /extlinux/extlinux.conf
sysboot ${devtype} ${devnum}:${distro_bootpart} any 0x100000 /extlinux/factory.conf
C
python3 "$T/mkscr.py" "$S/boot.cmd" "$B/boot.scr"
cp "$W"/splash/r36s/*.bmp "$B/"; cp "$BD/LICENSE.rockchip" "$BD"/SOURCES*.txt "$W/card-packages.txt" "$B/licences/"
printf 'R36 Games OS for R36S, %s\r\n\r\nYour own games go on the drive called R36GAMES, not here.\r\nIf the screen stays black, send us R36-REPORT.txt from this drive.\r\nThis card never writes to the storage inside the console. Take it out and the console starts as it always did.\r\n' "$V" > "$B/README.txt"
# ---- your games drive
printf 'Put your games here: a file from Game Builder (My Game.html), a game zip, or a game folder.\r\nEject this drive, put the card back in the R36S and switch on. The game is on the menu.\r\n' > "$S/games/PUT YOUR GAMES HERE.txt"; : > "$S/games/.r36games"
# ---- the image
mke2fs -q -F -t ext4 -L r36system -E hash_seed=$ID-0002-4000-8000-0000000000bb -d "$R" "$S/p2.img" "${ROOT_MB:-1920}M"; e2fsck -fn "$S/p2.img" | tail -1
fat() { mkfs.vfat -F 32 -C -n "$1" -i "$2" "$3" $(($4 * 1024)) >/dev/null; mount -o loop "$3" "$S/m"; cp -r "$5/." "$S/m/"; sync; df -h "$S/m" | tail -1; umount "$S/m"; }
fat BOOT 52365301 "$S/p1.img" 256 "$B"; fat R36GAMES 52365303 "$S/p3.img" 1024 "$S/games"; truncate -s "${ROOT_MB:-1920}M" "$S/p4.img"
python3 "$T/mkimg.py" "$O/$N.img" "$BD/${UBOOT:-uboot.bin}" "$S/p1.img" "$S/p2.img" "$S/p3.img" "$S/p4.img" $ID; rm -f "$S/p1.img" "$S/p2.img" "$S/p3.img" "$S/p4.img"
sfdisk -l "$O/$N.img"; ( cd "$O" && sha256sum "$N.img" > "$N.img.sha256" ); du -sh "$R" | cut -f1; ls -la "$O"; echo "IMAGE DONE $N"
