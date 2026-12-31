#!/bin/bash
# Checked-against: build/r36s-image/assemble.sh and build/patch-image.sh at system commit bca1e3d (0.3.14: what goes onto a card's system
# drive, in which order, which units are on, the layout BOOT / system A / system B / R36GAMES with disk id 52365301, both system drives
# 3584 MB), build/make-rto.sh (the runtime folder), our own packing script (the native part goes to opt/r36/out/a64), the first Pi card
# (started on a real Pi 4B 27 Dec 2026: the Pi's own kernel and start files, HDMI sound), ultra-splash.c (it needs a 32-bit
# framebuffer and a film of the screen's size). 28 Dec 2026.
# THE RASPBERRY PI 4 CARD OF R36 GAMES OS, put together on a Raspberry Pi itself (arm64, Debian 13), as root:
#   sudo RTO=<runtime folder of make-rto.sh> PACK=<the player's base: node, node_modules, fonts> RT=<runtime source ultra-run>
#        SPLASH=<films from make_splash.mjs> [BTPAIR=<r36-bt-pair, compiled>] VERSION=0.3.15 BUILD_NAME=0.3.15-rpi4-try1 RTC=<runtime commit> OSC=<system commit>
#        bash devices/rpi4/build-card.sh <work folder with croot/>
# The same system files as an R36 card; only these are the Pi's own: the kernel and start files (Raspberry Pi's packages), HDMI sound,
# the console's name, the pad pairing approver, and the services for parts a Pi does not have left off.
# TWO SIDES, AS ON EVERY R36 (slot.sh): config.txt names cmdline-a.txt or cmdline-b.txt, the side known to start; tryboot.txt is the same file with the other side, and the Pi's firmware reads it for one start
# only, when an update asks for it. The kernel on BOOT serves both sides, and an update leaves it alone.
#   DEBS=<folder>   extra packages put on (the newer BlueZ a PS3 pad needs)
#   DEBCACHE=<folder> packages an earlier build fetched, used again where they are still the ones asked for (apt compares their sums), and what this one fetches is added: on a slow line that is a quarter of an hour
#   GATE_LIST=<file> the list for Make a card for a friend, made where the list of private words is (build/image-gate.sh --gate-list); without it it is made here, from the rules in the source alone
#   TEST=1          a test card, never to be handed on: ssh for root with KEY=<authorized_keys>, the Wi-Fi in WPA=<wpa.conf>, a webcam
#                   tool, the HDMI picture forced on with no screen there, the Wi-Fi country REGDOM (default AU)
# Out: <work folder>/out/r36games-os-<VERSION>-rpi4.img, .img.zst and .sha256 (a TEST card's name ends in -TEST). Every build is a new folder.
set -euo pipefail
W=$(realpath "$1"); V=${VERSION:?}; BN=${BUILD_NAME:-$V}; DEV=rpi4; HERE=$(cd "$(dirname "$0")" && pwd); TEST=${TEST:-0}; OS=${OS:-$HERE/../..}
for v in RTO PACK RT SPLASH RTC OSC; do [ -n "${!v:-}" ] || { echo "needs $v"; exit 1; }; done
OS=$(realpath "$OS"); RTO=$(realpath "$RTO"); PACK=$(realpath "$PACK"); RT=$(realpath "$RT"); SPLASH=$(realpath "$SPLASH")
ID=52365301; N=${NAME:-r36games-os-$BN-$DEV}; [ "$TEST" = 1 ] && N=$N-TEST; S=$W/build/$N; OUT=$W/out; ROOT_MB=${ROOT_MB:-3584}; BOOT_MB=256; GAMES_MB=1024
export PATH=/usr/sbin:/sbin:$PATH DEBIAN_FRONTEND=noninteractive
[ "$(id -u)" = 0 ] || { echo "run as root"; exit 1; }
[ -e "$S" ] && { echo "$S exists: every build gets a new BUILD_NAME"; exit 1; }
[ -n "${BTPAIR:-}" ] || { mkdir -p "$W/bt"; BTPAIR=$W/bt/r36-bt-pair; gcc -O2 -Wall -o "$BTPAIR" "$HERE/src/r36-bt-pair.c" -lsystemd || { echo "needs gcc and libsystemd-dev, or BTPAIR"; exit 1; }; }; BTPAIR=$(realpath "$BTPAIR")
for t in mkfs.vfat mke2fs sfdisk python3 zstd; do command -v $t >/dev/null || { echo "needs $t"; exit 1; }; done
T=$OS/build/r36s-image
for f in "$W/croot/etc/debian_version" "$T/overlay/usr/local/lib/r36/home.sh" "$T/overlay/opt/r36/pack/launcher.mjs" "$RTO/opt/r36/ultra-run.mjs" "$PACK/node/bin/node" "$PACK/node_modules" "$RT/out/a64/ultra_native.node" "$RT/menu-sounds" "$RT/device-art" "$RT/splash/landing.wav" \
  "$SPLASH/splash-1280x720.r36v" "$SPLASH/off-1280x720.r36v" "$BTPAIR" "$HERE/device.json" "$HERE/services-off" "$HERE/overlay/etc/asound.conf" "$HERE/overlay/usr/local/lib/r36/wifi-5g.sh" "$HERE/overlay/opt/ultra-device.json" "$RTO/opt/r36/ultra_padkind.mjs"; do [ -e "$f" ] || { echo "missing $f"; exit 1; }; done
mkdir -p "$S"/{up,wk,root,m,games} "$OUT"
[ -z "${DEBCACHE:-}" ] || { mkdir -p "$DEBCACHE" "$S/up/var/cache/apt/archives"; cp -l "$DEBCACHE"/*.deb "$S/up/var/cache/apt/archives/" 2>/dev/null || true; }
mount -t overlay overlay -o lowerdir="$W/croot",upperdir="$S/up",workdir="$S/wk" "$S/root"
R=$S/root
loose() { for m in boot/firmware dev/pts dev proc sys; do mountpoint -q "$R/$m" && umount "$R/$m"; done; true; }
trap 'loose; umount "$S/m" 2>/dev/null || true; umount "$R" 2>/dev/null || true' EXIT

# ---- our files, in the order a card gets them: the player's base, the system's files, the runtime, the native part, then this console's own
mkdir -p "$R/opt/r36"; cp -r "$PACK/." "$R/opt/r36/"; chmod 755 "$R/opt/r36/node/bin/node"
cp -r "$T/overlay/." "$R/"
cp -r "$RTO/." "$R/"
# (29 Dec 2026) THE BASE ONLY, as an update brings it (build/sign-update.sh, the same list): of the runtime's games only the system's own folders. A person's games come by themselves after the sign-in, or from the Store
SF=$R/usr/local/lib/r36/system-folders; [ -s "$SF" ] || { echo "no list of system folders"; exit 1; }; mkdir -p "$S/left-out"
for d in "$R"/opt/r36/games/* "$R"/opt/r36/games/.[!.]*; do [ -e "$d" ] || continue; n=$(basename "$d"); grep -qxF "$n" "$SF" || { mv "$d" "$S/left-out/"; echo "in the runtime, not on the card: $n"; }; done
[ -d "$R/opt/r36/games/_home" ] || { echo "no menu in the runtime folder"; exit 1; }
for d in menu-sounds device-art; do mkdir -p "$R/opt/r36/$d"; cp -r "$RT/$d/." "$R/opt/r36/$d/"; done   # (the source's own, where the base's are older. 29 Dec 2026: no folder of keys any more, the keys a console trusts stand in the runtime's own files)
mkdir -p "$R/opt/r36/out/a64"; install -m 755 "$RT/out/a64/ultra_native.node" "$R/opt/r36/out/a64/ultra_native.node"
cp -r "$HERE/overlay/." "$R/"
install -m 755 "$BTPAIR" "$R/usr/local/lib/r36/r36-bt-pair"; chmod 755 "$R/usr/local/lib/r36/wifi-5g.sh"
# (the pads: the runtime knows a PlayStation, Xbox, Nintendo or plain controller by itself, ultra_padkind.mjs, and the bottom button chooses on each; a runtime without it is refused above)
mkdir -p "$R/opt/r36/splash" "$R/opt/r36/state" "$R/games" "$R/boot/firmware" "$R/var/lib/r36" "$R/usr/local/share/fonts" "$R/etc/r36"
# the start film, the power-off picture and the update line in this screen's sizes (ultra-splash takes them by the framebuffer's size), and the start sound
for s in 1280x720 1920x1080; do for f in splash-$s.r36v off-$s.r36v update-en-$s.r36t updpct-$s.r36t; do [ -s "$SPLASH/$f" ] && cp "$SPLASH/$f" "$R/opt/r36/splash/"; done; done
cp "$RT/splash/landing.wav" "$R/opt/r36/splash/"
cp "$R"/opt/r36/fonts/*.ttf "$R/usr/local/share/fonts/"
cp "$HERE/device.json" "$R/etc/r36/device.json"; echo "R36 Games OS for $DEV $V" > "$R/etc/r36/version"
# (29 Dec 2026) the sums of the menu's own files, as on every R36 card and in every update: menu-mend.sh reads them. From the same three folders, in the same order, as patch-image.sh
bash "$OS/build/menu-files.sh" "$S/menu-files.txt" "$T/overlay" "$HERE/overlay" "$RTO"; install -m 644 "$S/menu-files.txt" "$R/usr/local/lib/r36/menu-files.txt"
printf '{"build": "%s", "device": "%s", "runtime": "%s", "build_commit": "%s", "made": "%s"}\n' "$BN" "$DEV" "$RTC" "$OSC" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$R/etc/r36/build.json"
chown -R 0:0 "$R/opt/r36" "$R/usr/local" "$R/etc/r36" "$R/etc/systemd/system" "$R/etc/asound.conf" "$R/etc/udev/rules.d" "$R/etc/modprobe.d/r36-rpi4-sound.conf"

# ---- settings, as assemble.sh and patch-image.sh (the games drive gets 10 s to show up, so a card without it does not hold the menu)
printf 'PARTUUID=%s-02 / ext4 defaults,noatime 0 0\nPARTUUID=%s-01 /boot/firmware vfat defaults,nofail,noatime,umask=0022 0 0\nPARTUUID=%s-03 /games vfat defaults,nofail,noatime,umask=0022,iocharset=utf8,flush,x-systemd.device-timeout=10s 0 0\n' $ID $ID $ID > "$R/etc/fstab"
echo r36games > "$R/etc/hostname"; printf '127.0.0.1 localhost r36games\n::1 localhost\n' > "$R/etc/hosts"; : > "$R/etc/machine-id"
mkdir -p "$R/var/lib/dbus"; rm -f "$R/var/lib/dbus/machine-id" "$R/var/lib/systemd/random-seed"; ln -s /etc/machine-id "$R/var/lib/dbus/machine-id"
mkdir -p "$R"/etc/systemd/{logind,journald,system}.conf.d
printf '[Login]\nHandlePowerKey=ignore\nHandlePowerKeyLongPress=ignore\nNAutoVTs=0\nReserveVT=0\n' > "$R/etc/systemd/logind.conf.d/r36.conf"
# (30 Dec 2026: no journal setting is written here any more. A file r36.conf with Storage=volatile was, after the overlay's own files, and it won over the overlay's r36-persistent.conf: the journal of every card lay in memory. Both files come with the overlay now)
printf '[Manager]\nDefaultTimeoutStopSec=8s\nDefaultTimeoutStartSec=30s\n' > "$R/etc/systemd/system.conf.d/r36.conf"
if [ -n "${GATE_LIST:-}" ]; then cp "$GATE_LIST" "$R/usr/local/lib/r36/private-gate.json"; else bash "$OS/build/image-gate.sh" --gate-list "$R/usr/local/lib/r36/private-gate.json" || echo "NOT MADE: the list for Make a card for a friend"; fi
for k in rsa ecdsa ed25519; do rm -f "$R/etc/ssh/ssh_host_${k}_key" "$R/etc/ssh/ssh_host_${k}_key.pub"; done

# ---- the Pi's start-up files and kernel: Raspberry Pi's own packages, with BOOT mounted where their tools write
truncate -s ${BOOT_MB}M "$S/p1.img"; mkfs.vfat -F 32 -n BOOT -i ${ID} "$S/p1.img" >/dev/null
mount -o loop "$S/p1.img" "$R/boot/firmware"
for m in proc sys dev dev/pts; do mount --bind /$m "$R/$m"; done
cp /usr/share/keyrings/raspberrypi-archive-keyring.pgp "$R/usr/share/keyrings/"; cp /etc/apt/sources.list.d/raspi.sources "$R/etc/apt/sources.list.d/"
rm -f "$R/etc/resolv.conf"; cp -L /etc/resolv.conf "$R/etc/resolv.conf"
printf '#!/bin/sh\nexit 101\n' > "$R/usr/sbin/policy-rc.d"; chmod 755 "$R/usr/sbin/policy-rc.d"   # (nothing starts while it is put together)
[ ! -e "$R/usr/sbin/start-stop-daemon.REAL" ] || mv -f "$R/usr/sbin/start-stop-daemon.REAL" "$R/usr/sbin/start-stop-daemon"   # (debootstrap's stand-in, left in a base whose making was cut short: 0.3.16.1 went out with it)
chroot "$R" apt-get -qq update
# Raspberry Pi's own build of GStreamer's "bad" set asks for a library neither it nor Debian 13 has (libopenexr-3-1-30 3.2.12, 29 Dec 2026), so an upgrade threw the whole set out. Debian's stays, the one every R36 card has
printf 'Package: gstreamer1.0-plugins-bad libgstreamer-plugins-bad1.0-0\nPin: release o=Debian\nPin-Priority: 1001\n' > "$R/etc/apt/preferences.d/r36-build"
PKG="linux-image-rpi-v8 raspi-firmware firmware-brcm80211 bluez-firmware"; [ "$TEST" = 1 ] && PKG="$PKG v4l-utils"
chroot "$R" apt-get -y -qq --no-install-recommends install $PKG > "$S/apt-pi.log" 2>&1 || { tail -20 "$S/apt-pi.log"; exit 1; }
chroot "$R" apt-get -y -qq --no-install-recommends dist-upgrade > "$S/apt-upgrade.log" 2>&1 || { tail -20 "$S/apt-upgrade.log"; exit 1; }   # (Mesa and the rest as Raspberry Pi ship them for this chip)
# WHAT EVERY CARD'S SYSTEM HAS (build/r36s-image/mkcard.sh, the one list), once more after the upgrade. croot can be older than the list, and an upgrade can throw a package out: 0.3.16.1 went out without zstd, so no Pi made from it could unpack an
# update, and without gstreamer1.0-plugins-bad, which the upgrade had removed (29 Dec 2026)
chroot "$R" apt-get -y -qq --no-install-recommends install $(bash "$T/mkcard.sh" --packages) > "$S/apt-system.log" 2>&1 || { tail -20 "$S/apt-system.log"; exit 1; }
if [ -n "${DEBS:-}" ]; then mkdir -p "$R/tmp/debs"; cp "$DEBS"/*.deb "$R/tmp/debs/"; chroot "$R" sh -c 'dpkg -i /tmp/debs/*.deb' > "$S/apt-debs.log" 2>&1 || { tail -20 "$S/apt-debs.log"; exit 1; }; rm -f "$R"/tmp/debs/*.deb; rmdir "$R/tmp/debs"; fi
[ -z "${DEBCACHE:-}" ] || cp -ln "$S"/up/var/cache/apt/archives/*.deb "$DEBCACHE/" 2>/dev/null || true
chroot "$R" apt-get clean; rm -f "$R/etc/apt/preferences.d/r36-build" "$R/usr/sbin/policy-rc.d" "$R"/var/lib/apt/lists/*_Packages "$R"/var/lib/apt/lists/*_Sources
chroot "$R" dpkg-query -W -f '${source:Package} ${source:Version} ${Package} ${Version} ${Architecture}\n' | sort > "$S/card-packages.txt"
# every program our system calls, and every package of the one list, is on this card (29 Dec 2026)
python3 -I "$OS/build/check-programs.py" --card "$R" "$DEV" || { echo "NOT MADE: a program or a package is missing on the card, see the lines above"; exit 1; }
KR=$(ls "$R/usr/lib/modules" | grep rpi-v8 | head -1); [ -n "$KR" ] || { echo "no Pi kernel modules"; exit 1; }
B=$R/boot/firmware
[ -s "$B/kernel8.img" ] || cp "$R/boot/vmlinuz-$KR" "$B/kernel8.img"
for f in start4.elf fixup4.dat bcm2711-rpi-4-b.dtb bcm2711-rpi-400.dtb; do [ -s "$B/$f" ] || { [ -s "$R/usr/lib/raspi-firmware/$f" ] && cp "$R/usr/lib/raspi-firmware/$f" "$B/"; } || { [ -s "$R/usr/lib/linux-image-$KR/broadcom/$f" ] && cp "$R/usr/lib/linux-image-$KR/broadcom/$f" "$B/"; } || { echo "BOOT has no $f"; ls "$B"; exit 1; }; done
for f in bcm2711-rpi-cm4.dtb bcm2711-rpi-cm4s.dtb; do [ -s "$B/$f" ] || { [ -s "$R/usr/lib/linux-image-$KR/broadcom/$f" ] && cp "$R/usr/lib/linux-image-$KR/broadcom/$f" "$B/"; } || true; done   # (Compute Module 4: there, not yet named as supported)
[ -d "$B/overlays" ] || { mkdir -p "$B/overlays"; cp "$R/usr/lib/linux-image-$KR"/overlays/* "$B/overlays/"; }
# only this family's files stay on BOOT: no other Pi's kernel, board file or start-up file, and no initramfs (ext4 and the card reader are in the kernel)
for f in "$B"/kernel*.img "$B"/initramfs* "$B"/bcm27*.dtb "$B"/start*.elf "$B"/fixup*.dat "$B"/bootcode.bin; do [ -e "$f" ] || continue
  case "$(basename "$f")" in kernel8.img|bcm2711-rpi-4-b.dtb|bcm2711-rpi-400.dtb|bcm2711-rpi-cm4.dtb|bcm2711-rpi-cm4s.dtb|start4.elf|fixup4.dat) ;; *) rm -f "$f";; esac; done
# the picture: 1280x720 at 60 on the HDMI port nearest the power plug, with a 32-bit framebuffer (the start film is drawn into it)
VID="video=HDMI-A-1:1280x720-32@60"; EXTRA=""
[ "$TEST" = 1 ] && { VID="${VID}D"; EXTRA=" cfg80211.ieee80211_regdom=${REGDOM:-AU}"; }
for x in a:02 b:04; do echo "console=tty1 root=PARTUUID=$ID-${x#*:} rootfstype=ext4 rw rootwait fsck.repair=yes panic=10 r36slot=${x%:*} consoleblank=0 loglevel=4 systemd.show_status=false vt.global_cursor_default=0 net.ifnames=0 $VID$EXTRA" > "$B/cmdline-${x%:*}.txt"; done
rm -f "$B/cmdline.txt"
printf '# R36 Games OS on a Raspberry Pi 4 or 400.\narm_64bit=1\nkernel=kernel8.img\ncmdline=cmdline-a.txt\ndisable_splash=1\nboot_delay=0\ndtoverlay=vc4-kms-v3d\nmax_framebuffers=2\ndisable_fw_kms_setup=1\ndisable_overscan=1\ndtparam=audio=on\narm_boost=1\ncamera_auto_detect=0\ndisplay_auto_detect=0\n' > "$B/config.txt"
sed 's/^cmdline=cmdline-a[.]txt$/cmdline=cmdline-b.txt/' "$B/config.txt" > "$B/tryboot.txt"; grep -qx 'cmdline=cmdline-b.txt' "$B/tryboot.txt" || { echo "BOOT has no start file for the other side"; exit 1; }
printf 'r36good=a\nr36try=\nr36tries=0\n' > "$B/r36slot.txt"; printf '{"id": "%s"}\n' "$DEV" > "$B/r36-device.json"; mkdir -p "$B/licences"; cp "$S/card-packages.txt" "$B/licences/"
DNAME=$(python3 -c "import json;print(json.load(open('$HERE/device.json'))['name'])")
printf 'R36 Games OS for the %s, %s\r\n\r\nYour own games go on the drive called R36GAMES, not here.\r\nPlug a screen into the HDMI port nearest the power plug, and a controller into USB.\r\n' "$DNAME" "$V" > "$B/README.txt"

# ---- services, as assemble.sh: its own six and every unit the overlays bring that asks for multi-user, less the ones for parts a Pi does not have
U="r36-setup r36-home r36-keys r36-clock r36-splash r36-report $(cd "$R/etc/systemd/system" && grep -l "^WantedBy=multi-user.target" *.service 2>/dev/null | sed "s/[.]service$//" | tr "\n" " ")"
OFF=$(tr "\n" " " < "$HERE/services-off")   # (an update leaves these off too: build/sign-update.sh)
for u in $U; do case " $OFF " in *" $u "*) continue;; esac; chroot "$R" systemctl enable -q $u.service 2>/dev/null || echo "not enabled: $u"; done
for u in $(cd "$R/etc/systemd/system" && grep -ls "^WantedBy=sockets.target" r36-*.socket || true); do chroot "$R" systemctl enable -q "$u"; done
chroot "$R" systemctl enable -q r36-bt-pair.service
for u in $OFF; do rm -f "$R"/etc/systemd/system/*.wants/$u.service; done   # (a unit file of ours cannot be masked: it is simply not wanted by anything)
MASK="getty@tty1.service apt-daily.timer apt-daily-upgrade.timer dpkg-db-backup.timer e2scrub_all.timer e2scrub_reap.service fstrim.timer wpa_supplicant.service dhcpcd.service systemd-networkd-wait-online.service man-db.timer logrotate.timer systemd-tmpfiles-clean.timer keyboard-setup.service console-setup.service systemd-pstore.service ModemManager.service NetworkManager-wait-online.service systemd-time-wait-sync.service getty-static.service"
[ "$TEST" = 1 ] || { MASK="$MASK ssh.service ssh.socket"; mkdir -p "$R/etc/systemd/system-generators"; ln -sf /dev/null "$R/etc/systemd/system-generators/systemd-ssh-generator"; }
for u in $MASK; do chroot "$R" systemctl mask -q $u 2>/dev/null || true; done
[ "$TEST" = 1 ] || rm -f "$R"/etc/systemd/system/*.wants/ssh.service "$R"/etc/systemd/system/*.wants/ssh.socket   # (masked, so it could not start; the console gate wants no link to it either)
chroot "$R" systemctl set-default -q multi-user.target
if [ "$TEST" = 1 ]; then echo "THIS IS A TEST CARD: ssh for root by key, a Wi-Fi network written in"
  mkdir -p "$R/root/.ssh" "$R/etc/ssh/sshd_config.d" "$R/etc/systemd/system/ssh.service.d"; install -m 600 "${KEY:?}" "$R/root/.ssh/authorized_keys"; chmod 700 "$R/root/.ssh"
  printf 'PermitRootLogin prohibit-password\nPasswordAuthentication no\n' > "$R/etc/ssh/sshd_config.d/r36-test.conf"
  printf '[Service]\nExecStartPre=\nExecStartPre=/usr/bin/ssh-keygen -A\n' > "$R/etc/systemd/system/ssh.service.d/keys.conf"
  chroot "$R" systemctl enable -q ssh.service
  [ -n "${WPA:-}" ] && install -m 600 "$WPA" "$R/var/lib/r36/wpa.conf"; fi
loose; : > "$R/etc/resolv.conf"
echo "units on: $(ls "$R"/etc/systemd/system/multi-user.target.wants | tr '\n' ' ')"

# ---- your games drive
printf 'Put your games here: a file from Game Builder (My Game.html), a game zip, or a game folder.\r\nEject this drive, put the card back in and switch on. The game is on the menu.\r\n' > "$S/games/PUT YOUR GAMES HERE.txt"; : > "$S/games/.r36games"
truncate -s ${GAMES_MB}M "$S/p3.img"; mkfs.vfat -F 32 -n R36GAMES -i 52365303 "$S/p3.img" >/dev/null; mount -o loop "$S/p3.img" "$S/m"; cp -r "$S/games/." "$S/m/"; sync; umount "$S/m"

# ---- the image: BOOT, system A, system B (empty, same size), R36GAMES last so it can grow
IMG=$OUT/$N.img; s1=2048; n1=$((BOOT_MB * 2048)); s2=$((s1 + n1)); n2=$((ROOT_MB * 2048)); s4=$((s2 + n2)); s3=$((s4 + n2)); n3=$((GAMES_MB * 2048))
truncate -s $(( (s3 + n3) * 512 )) "$IMG"
# (29 Dec 2026: the system drive is made where it belongs in the image, not beside it and copied in: 1.6 GB less room at the end of a build)
mke2fs -q -F -t ext4 -L r36system -E offset=$((s2 * 512)),hash_seed=$ID-0002-4000-8000-0000000000bb -d "$R" "$IMG" "${ROOT_MB}M"; e2fsck -fn "$IMG?offset=$((s2 * 512))" | tail -1
printf 'label: dos\nlabel-id: 0x%s\nunit: sectors\n1 : start=%s, size=%s, type=c, bootable\n2 : start=%s, size=%s, type=83\n3 : start=%s, size=%s, type=c\n4 : start=%s, size=%s, type=83\n' $ID $s1 $n1 $s2 $n2 $s3 $n3 $s4 $n2 | sfdisk -q "$IMG"
dd if="$S/p1.img" of="$IMG" bs=1M seek=$((s1 / 2048)) conv=notrunc,sparse status=none
dd if="$S/p3.img" of="$IMG" bs=1M seek=$((s3 / 2048)) conv=notrunc,sparse status=none
rm -f "$S/p1.img" "$S/p3.img"
sfdisk -l "$IMG" | tail -5; ( cd "$OUT" && sha256sum "$N.img" > "$N.img.sha256" && stat -c %s "$N.img" > "$N.img.size" && [ "${ZST:-0}" = 1 ] && zstd -q -T0 -6 -f "$N.img" -o "$N.img.zst" && sha256sum "$N.img.zst" > "$N.img.zst.sha256" || true )
du -sh "$R" | cut -f1; ls -la "$OUT"; echo "IMAGE DONE $N"
