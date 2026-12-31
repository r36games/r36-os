#!/bin/bash
# Makes a new R36 Games OS card image from an earlier one plus this repo's overlay, with no mounts and no root on the host
# (debugfs for the system drive, mtools for BOOT): the base card comes from assemble.sh.
# Run inside: docker run --rm -v $HOME/r36os-build:/w debian:trixie bash /w/repo/build/patch-image.sh IN.img OUT.img VERSION DEVICE
set -euo pipefail
IN=$1; OUT=$2; V=$3; DEV=$4; R=${REPO:-/w/repo}; O=$R/build/r36s-image/overlay
offlist() { bash "$R/build/games-off.sh" "$R/devices" "$DEV" | tr '\n' ' '; }   # (devices/preload-off.txt: and what the console's games.txt says is waiting for a check: games-off.sh)
T=$(mktemp -d)
# the work folder (a copy of the system drive, about 3 GB) goes when this ends, however it ends: its files one by one, then the folder.
# Folders in it (the Mesa and Python stdlib trees) are never removed in bulk here (no recursive deletes): they are named for uftrash.
# The script's own exit status is kept (b3, 16 Dec: a passed gate exited 1 because the last rmdir failed).
trap 'rc=$?; for f in "$T"/* "$T"/.[!.]*; do [ -f "$f" ] || [ -L "$f" ] && rm -f "$f"; done; rmdir "$T" 2>/dev/null || echo "work folders left for uftrash: $T"; exit $rc' EXIT
command -v debugfs >/dev/null || { apt-get -qq update && apt-get -qq install -y e2fsprogs mtools python3 zstd fdisk >/dev/null; }
# KERNEL=<folder> (0.3.10): Image, modules/lib/modules/<release>, kernel.config and patches.txt, all of one build, in place of the base image's. The modules go as a whole: one left from another kernel would be refused at the start
if [ -n "${KERNEL:-}" ]; then for f in Image patches.txt kernel.config; do [ -s "$KERNEL/$f" ] || { echo "KERNEL: no $f in $KERNEL"; exit 1; }; done; KREL=$(ls "$KERNEL/modules/lib/modules"); [ "$(wc -w <<< "$KREL")" = 1 ] || { echo "KERNEL: one release wanted, not: $KREL"; exit 1; }
  bash $R/build/kernel-list.sh check $R/build/r36s-image/kernel-patches "$KERNEL/patches.txt" || exit 1; echo "kernel of its own: $KREL $(sha256sum < "$KERNEL/Image" | cut -c1-16)"; fi
# BENCH_KERNEL=<folder> (0.3.10): a second kernel for measuring, beside the usual one, for one start at a time (r36-kernel). Only with TEST_KEY
if [ -n "${BENCH_KERNEL:-}" ]; then [ -n "${TEST_KEY:-}" ] || { echo "BENCH_KERNEL: only on a test card (TEST_KEY)"; exit 1; }; BREL=$(ls "$BENCH_KERNEL/modules/lib/modules"); [[ "$BREL" == *-bench && "$BREL" != *[[:space:]]* && -s "$BENCH_KERNEL/Image" ]] || { echo "BENCH_KERNEL: not a measuring kernel: $BREL"; exit 1; }; echo "measuring kernel beside it: $BREL $(sha256sum < "$BENCH_KERNEL/Image" | cut -c1-16)"; fi
if [ -n "${TEST_KEY:-}" ]; then [[ "$V" =~ -TEST[0-9]*$ ]] || { echo "TEST_KEY: only for a card whose version ends in -TEST, not $V"; exit 1; }; grep -qE "^[0-9a-f]{64}$" "$TEST_KEY" || { echo "TEST_KEY: not the public half"; exit 1; }; cp "$TEST_KEY" $T/test-key.pub; echo "THIS IS A TEST CARD: it carries the test key"
elif [[ "$V" =~ -TEST[0-9]*$ ]]; then echo "a test card ($V) needs TEST_KEY, the public half (docs/test-cards.md): without it the console refuses every test runtime"; exit 1; fi
# UPDATES=off (25 Dec 2026): the card says of itself that automatic updates are off until somebody switches them on (/etc/r36/updates-off, read by ultra_updates_off.mjs). For a system of your own, which our update would replace. Not given: they are on
case "${UPDATES:-}" in off) echo off > $T/updates-off; echo "automatic updates: off on this card";; "") ;; *) echo "UPDATES is off or not there at all, not $UPDATES"; exit 1;; esac
# THE FAST SETTINGS (23 Dec 2026, build/trial): on an R36 Ultra test card with a kernel of its own, a second way to start beside the plain one. BEST_KERNEL=<Image>: its kernel, the one best-kernel.sha256 names
TRIALS=0; LTR=/var/tmp/r36trial.$$   # (inside the container, gone with it, as LX)
[ -n "${KERNEL:-}" ] && [ "$DEV" = r36-ultra ] && [[ "$V" =~ -TEST[0-9]*$ ]] && TRIALS=1
if [ $TRIALS = 1 ]; then [ "$(sha256sum < "${BEST_KERNEL:-/dev/null}" | cut -c1-64)" = "$(tr -d '[:space:]' < "$R/build/trial/best-kernel.sha256")" ] || { echo "BEST_KERNEL: not the kernel build/trial/best-kernel.sha256 names"; exit 1; }; fi
cp --sparse=always "$IN" "$OUT"
# partitions from the image's own table
read S1 N1 < <(sfdisk -d "$OUT" | awk -F'[=,]' '/1 :/{gsub(/ /,"");print $2, $4}')
read S2 N2 < <(sfdisk -d "$OUT" | awk -F'[=,]' '/2 :/{gsub(/ /,"");print $2, $4}')
# (27 Dec 2026) A copy taken out of the image is a new file every time, so its empty blocks stay holes: the same bytes, and only what is really there takes room. Never on a copy INTO the image, which has older bytes under it (build/test-copy-holes.sh).
dd if="$OUT" of=$T/p2 bs=512 skip=$S2 count=$N2 conv=sparse status=none
# THE SYSTEM DRIVE'S SIZE (19 Dec 2026): both system drives are SYS_MB on every card. It can never be changed over Wi-Fi, and games from the Store, the account and a
# computer are installed on it beside the room an update needs (3.2 times its download plus 64 MB). Before, the Ultra had about 330 MB free in all and the R36S 500: a
# few games and no update would go on, and the demo movies were lost at the first start (firstboot.sh wants them plus 300 MB). image-gate.sh checks the room left.
SYS_MB=${SYS_MB:-3584}; GR=$(( SYS_MB * 2048 - N2 ))
if [ $GR -gt 0 ]; then [ "$(sfdisk -d "$OUT" | grep -c '4 :')" = 0 ] || { echo "SYSTEM DRIVE: the base already has two, it cannot grow"; exit 1; }
  read S3 N3 < <(sfdisk -d "$OUT" | awk -F'[=,]' '/3 :/{gsub(/ /,"");print $2, $4}')
  [ $(( (S3+N3)*512 )) = $(stat -c %s "$OUT") ] || { echo "SYSTEM DRIVE: p3 is not the end of the image"; exit 1; }
  dd if="$OUT" of=$T/p3 bs=512 skip=$S3 count=$N3 conv=sparse status=none; truncate -s $(( (S3+GR+N3)*512 )) "$OUT"
  dd if=$T/p3 of="$OUT" bs=512 seek=$((S3+GR)) conv=notrunc status=none; rm -f $T/p3
  sfdisk -d "$OUT" | sed -E "/2 :/s/size= *$N2,/size=$((N2+GR)),/; /3 :/s/start= *$S3,/start=$((S3+GR)),/" | sfdisk -q --no-reread "$OUT"
  [ "$(sfdisk -d "$OUT" | awk -F'[=,]' '/3 :/{gsub(/ /,"");print $2}')" = $((S3+GR)) ] || { echo "SYSTEM DRIVE: partition table not changed"; exit 1; }
  truncate -s $(( (N2+GR)*512 )) $T/p2; e2fsck -fy $T/p2 >/dev/null 2>&1; resize2fs $T/p2 >/dev/null 2>&1 || { echo "SYSTEM DRIVE: p2 not grown"; exit 1; }; N2=$((N2+GR))
  echo "SYSTEM DRIVE: $SYS_MB MB (grown by $((GR/2048)) MB)"; fi
# PRELOAD=<folder>: each folder in it is a game (index.html + ultra-game.json) put on the card as a built-in, /opt/r36/games/<folder>
# (the R36S has no Wi-Fi: a card for anyone ships with its games). Built-in, not on R36GAMES: a game on the drive is copied onto the
# system at every start, so it would be on the card twice, and a drive holding games is never grown to fill the card. A newer copy put
# on R36GAMES later takes the built-in's place (import-games.mjs, one game one tile). Developer notes, test folders and build-time tools (each game's tools/: bakes, shot scripts) stay off the card.
pre() { ( cd "$PRELOAD" && find . -mindepth 1 \( -name ultra-pc-test -o -name tests -o -path "./*/tools" -o -name '.*' \) -prune -o "$@" ); }
# (27 Dec 2026) Notes stay off, but a game's credits and licences go on with it, as in the Store: the console's credits screen reads credits/CREDITS.md.
NOMD=(! -name '*.md' -o -name CREDITS.md -o -name LICENSE.md -o -name LICENCE.md)
SKIPG=()
if [ -n "${PRELOAD:-}" ]; then
  for g in "$PRELOAD"/*/; do [ -f "$g/index.html" ] && [ -f "$g/ultra-game.json" ] || { echo "PRELOAD: $g is not a game folder"; exit 1; }; done
  GB=$(pre \( -type d -printf '4096\n' \) -o \( -type f \( "${NOMD[@]}" \) -printf '%s\n' \) | awk '{s+=int(($1+4095)/4096)*4096} END{print s}')
  echo "preloaded games: $(ls -d "$PRELOAD"/*/ | wc -l), $((GB/1048576)) MB"
  # one game, one tile: a runtime-overlay or base game with a preloaded game's id (ultra-game.json id, else folder name) is left out
  # (RTO_SKIP: more game folders to leave out, e.g. glam-online, the same game as glam-to-slam-ultra under another id)
  key() { python3 -c "import json,sys,os;p=sys.argv[1];j={}
try: j=json.load(open(os.path.join(p,'ultra-game.json')))
except Exception: pass
print(j.get('id') or os.path.basename(p.rstrip('/')))" "$1"; }
  KEYS=" $(for g in "$PRELOAD"/*/; do key "$g"; basename "$g"; done | tr '\n' ' ') "
  for g in ${RTO:+"$RTO"/opt/r36/games/*/}; do n=$(basename "$g"); case "$KEYS ${RTO_SKIP:-} " in *" $(key "$g") "*|*" $n "*) SKIPG+=("$n");; esac; done
  for n in ${RTO_SKIP:-}; do SKIPG+=("$n"); done; echo "left out of the runtime overlay: ${SKIPG[*]:-none}"
fi
for n in $(offlist); do SKIPG+=("$n"); done   # (left off: not from the runtime overlay, and gone if the base image had it)
# every file, then every folder (deepest first) under $1 on the system drive, as debugfs commands
rmtree() { local lv=$T/rt.lv; printf 'ls -p %s\n' "$1" > $lv; : > $T/rt.f; echo "$1" > $T/rt.d
  while [ -s $lv ]; do debugfs -f $lv $T/p2 2>/dev/null | awk -F/ -v F=$T/rt.f -v D=$T/rt.d '/^debugfs: ls -p /{d=substr($0,16); next}
    NF>=7 && $6!="." && $6!=".." { p=d "/" $6; if ($3 ~ /^0?40/) {print "ls -p " p; print p >> D} else print "rm " p >> F }' > $lv.n; mv $lv.n $lv; done
  cat $T/rt.f; sort -r $T/rt.d | sed 's/^/rmdir /'; rm -f $lv $T/rt.f $T/rt.d; }
cp "$R/devices/$DEV/device.json" $T/device.json; echo "R36 Games OS for $DEV $V" > $T/version
# (19 Dec) the menu waits for the games drive (r36-home.service After=games.mount): a card whose games part is missing must not hold it for 90 s
debugfs -R "cat /etc/fstab" $T/p2 2>/dev/null | sed -E "s#^(PARTUUID=[^ ]+ /games vfat )([^ ]*)#\1\2,x-systemd.device-timeout=10s#; s#(,x-systemd.device-timeout=10s)+#\1#" > $T/fstab; grep -q "/games vfat .*x-systemd.device-timeout=10s" $T/fstab || { echo "FSTAB: no /games line"; exit 1; }
# PANEL=<dtb> (test cards for a console whose screen is known): only that panel is listed, so the first-start screen check
# (panel.py: 90 s with no press switches the screen tree and powers off) is skipped. A public card keeps every panel.
if [ -n "${PANEL:-}" ] && [ "${PUBLIC:-0}" != 1 ]; then python3 - "$T/device.json" "$PANEL" <<'PY' || exit 1
import json, sys; f, p = sys.argv[1], sys.argv[2]; d = json.load(open(f)); assert p in d.get('panels', []), 'PANEL %s is not one of %s' % (p, d.get('panels'))
d['panels'] = [p]; json.dump(d, open(f, 'w'), indent=1); print('device.json: one panel,', p)
PY
fi
{
 # every file of the overlay, as it is in the repo (folders made first; an existing file is replaced)
 # (__pycache__ is never shipped: Python remakes it on the console, and a copy compiled on the build computer holds its paths)
 ( cd "$O" && find . -mindepth 1 -name __pycache__ -prune -o -type d -print | sort ) | while read -r d; do echo "mkdir ${d#.}"; done
 ( cd "$O" && find . -name __pycache__ -prune -o -type f -print | sort ) | while read -r f; do f=${f#.}; m=$(stat -c %a "$O$f"); echo "rm $f"; echo "write $O$f $f"; echo "sif $f mode 0100$m"; echo "sif $f uid 0"; echo "sif $f gid 0"; done
 # (0.3.8) root only, whatever mode git checked it out with (git keeps only the x bit): the GPU counter switch (docs/gpu-counters.md)
 echo "sif /usr/local/sbin/r36-gpu-counters mode 0100700"
 # the device folder's own overlay (devices/<id>/overlay: its splash size, drivers, firmware, services), after the common one
 DO=$R/devices/$DEV/overlay; if [ -d "$DO" ]; then ( cd "$DO" && find . -mindepth 1 -name __pycache__ -prune -o -type d -print | sort ) | while read -r d; do echo "mkdir ${d#.}"; done
   ( cd "$DO" && find . -name __pycache__ -prune -o -type f -print | sort ) | while read -r f; do f=${f#.}; m=$(stat -c %a "$DO$f"); echo "rm $f"; echo "write $DO$f $f"; echo "sif $f mode 0100$m"; echo "sif $f uid 0"; echo "sif $f gid 0"; done
   # (16 Dec: the device overlay's links too: /usr/lib/firmware/rk915_*.bin -> rockchip/, where the RK915 driver looks)
   ( cd "$DO" && find . -name __pycache__ -prune -o -type l -print | sort ) | while read -r f; do f=${f#.}; echo "rm $f"; echo "symlink $f $(readlink "$DO$f")"; done; fi
 if [ -d "$DO/etc/systemd/system" ]; then for u in "$DO"/etc/systemd/system/*.service; do for t in multi-user sysinit; do grep -q "^WantedBy=$t.target" "$u" && echo "symlink /etc/systemd/system/$t.target.wants/$(basename "$u") /etc/systemd/system/$(basename "$u")"; done; done; fi   # (sysinit: r36-charge, the charging screen)
 # RTO=<folder>: a second overlay, the runtime as built from a commit (opt/r36: the player, its native part for arm64, the home menu)
 PR=(); for n in "${SKIPG[@]}"; do PR+=(-path "./opt/r36/games/$n" -o); done; PR+=(-false)
 if [ -n "${RTO:-}" ]; then ( cd "$RTO" && find . -mindepth 1 \( "${PR[@]}" \) -prune -o -type d -print | sort ) | while read -r d; do echo "mkdir ${d#.}"; done
   ( cd "$RTO" && find . \( "${PR[@]}" \) -prune -o -type f -print | sort ) | while read -r f; do f=${f#.}; echo "rm $f"; echo "write $RTO$f $f"; echo "sif $f mode 0100644"; echo "sif $f uid 0"; echo "sif $f gid 0"; done; fi
 # (28 Dec 2026) the sums of the menu's own files, as an update carries them (menu-mend.sh)
 if [ -n "${RTO:-}" ]; then bash $R/build/menu-files.sh $T/menu-files.txt $O $([ ! -d "$DO" ] || echo "$DO") "$RTO" >&2 && { echo "rm /usr/local/lib/r36/menu-files.txt"; echo "write $T/menu-files.txt /usr/local/lib/r36/menu-files.txt"; echo "sif /usr/local/lib/r36/menu-files.txt mode 0100644"; }; fi
 # (18 Dec, 0.3.7) the runtime overlay owns the top-level modules of /opt/r36: a module the base image has and the runtime no longer
 # ships goes (ultra_levels.mjs, gone from the runtime in 36fac906, stayed from the base and carried a private name onto the 0.3.7 cards)
 if [ -n "${RTO:-}" ] && [ -d "$RTO/opt/r36" ]; then debugfs -R "ls -p /opt/r36" $T/p2 2>/dev/null | awk -F/ '$3 ~ /^0?100/ && $6 ~ /\.(mjs|js)$/ {print $6}' \
   | while read -r m; do [ -e "$RTO/opt/r36/$m" ] || { echo "rm /opt/r36/$m"; echo "stale runtime module from the base removed: /opt/r36/$m" >&2; }; done; fi
 # the preloaded games: a game folder of the same name already on the base (0.3.0's bumper-park) and every left-out game goes first,
 # file by file, so no old file stays in a new game
 if [ -z "${PRELOAD:-}" ]; then for n in "${SKIPG[@]}"; do debugfs -R "stat /opt/r36/games/$n" $T/p2 2>/dev/null | head -1 | grep -q Inode && rmtree /opt/r36/games/$n; done; fi
 if [ -n "${PRELOAD:-}" ]; then for n in "${SKIPG[@]}" $(ls "$PRELOAD"); do debugfs -R "stat /opt/r36/games/$n" $T/p2 2>/dev/null | head -1 | grep -q Inode && rmtree /opt/r36/games/$n; done
   pre -type d -print | sort | while read -r d; do echo "mkdir /opt/r36/games/${d#./}"; done
   # every preloaded game's player is the console's current one (the same rule make-rto keeps for the runtime's own games): a game's
   # shell/player.mjs is a copy of kit/player/index.mjs, and the copies in the 9 R36S games still turned kid mode on for every R36S (16 Dec)
   KPL=${RTO:+$RTO/opt/r36/kit/player/index.mjs}
   pre -type f \( "${NOMD[@]}" \) -print | sort | while read -r f; do f=${f#./}; src=$PRELOAD/$f; case "$f" in */shell/player.mjs) [ -n "$KPL" ] && [ -f "$KPL" ] && grep -q "export function readPlayer" "$src" && src=$KPL;; esac; echo "write $src /opt/r36/games/$f"; echo "sif /opt/r36/games/$f mode 0100644"; echo "sif /opt/r36/games/$f uid 0"; echo "sif /opt/r36/games/$f gid 0"; done; fi
 for u in r36-firstboot r36-panel r36-usb-drive; do echo "symlink /etc/systemd/system/multi-user.target.wants/$u.service /etc/systemd/system/$u.service"; done
 # every unit of the system overlay wanted by multi-user is enabled too (r36-store for Studio and the Library, ultra-live-agent), the same rule as assemble.sh
 for u in "$O"/etc/systemd/system/*.service; do grep -q "^WantedBy=multi-user.target" "$u" && echo "symlink /etc/systemd/system/multi-user.target.wants/$(basename "$u") /etc/systemd/system/$(basename "$u")"; done
 # (20 Dec 2026) the doors systemd holds for a program that starts when somebody asks (r36-library.socket): on, and the library itself no longer on by its own
 echo "rm /etc/systemd/system/multi-user.target.wants/r36-library.service"; echo "mkdir /etc/systemd/system/sockets.target.wants"
 for u in "$O"/etc/systemd/system/*.socket; do grep -qs "^WantedBy=sockets.target" "$u" && echo "symlink /etc/systemd/system/sockets.target.wants/$(basename "$u") /etc/systemd/system/$(basename "$u")"; done
 # the Wi-Fi client of the base system stays off: a dongle's radio is started by r36-wifi@.service
 [ "$DEV" = r36-ultra ] && for x in rk915_fw.bin rk915_patch.bin; do echo "rm /usr/lib/firmware/$x"; echo "symlink /usr/lib/firmware/$x rockchip/$x"; done   # (where the RK915 driver looks; the files themselves are yours to add, build/rk915-firmware.sh)
 echo "rm /etc/r36/device.json"; echo "write $T/device.json /etc/r36/device.json"
 echo "rm /etc/r36/version"; echo "write $T/version /etc/r36/version"
 echo "rm /etc/fstab"; echo "write $T/fstab /etc/fstab"; echo "sif /etc/fstab mode 0100644"; echo "sif /etc/fstab uid 0"; echo "sif /etc/fstab gid 0"
 # /etc/r36/build.json (16 Dec): which build this is, so a readback, the device report and Settings > About can tell b2, b3 and b4 apart.
 # BUILD_COMMIT and RTO_COMMIT come from the host (no git in this container); the runtime commit falls back to the RTO folder name (rto-<...>-<sha>).
 # BUILD_NAME (b4, 16 Dec): the build field only, e.g. 0.3.1-b4; /etc/r36/version keeps the plain version, which the updater and Settings read as the release
 RC=${RTO_COMMIT:-$(basename "${RTO:-none}" | sed -n 's/.*-\([0-9a-f]\{7,40\}\)$/\1/p')}
 printf '{"build": "%s", "device": "%s", "runtime": "%s", "build_commit": "%s", "made": "%s"}\n' "${BUILD_NAME:-$V}" "$DEV" "$RC" "${BUILD_COMMIT:-}" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > $T/build.json
 echo "rm /etc/r36/build.json"; echo "write $T/build.json /etc/r36/build.json"
 echo "mkdir /opt/r36/apps"
 # the image gate's PUBLIC rules as a list the console carries (hashed: no private word travels), for Settings > Storage > Make a card for a friend
 bash "$R/build/image-gate.sh" --gate-list $T/private-gate.json >&2 && { echo "rm /usr/local/lib/r36/private-gate.json"; echo "write $T/private-gate.json /usr/local/lib/r36/private-gate.json"; }
 # no address from the computer that made the base: the network writes resolv.conf when Wi-Fi connects (0.3.0 shipped one)
 printf "# filled in by the network when Wi-Fi connects\n" > $T/resolv.conf; echo "rm /etc/resolv.conf"; echo "write $T/resolv.conf /etc/resolv.conf"
 # (23 Dec 2026) EVERY CONSOLE MAKES ITS OWN ID, on a card made from an older base too: assemble.sh stopped leaving dbus's id in the base, but the bases in the store were made before that. The second place is a link to the first, which is empty
 echo "rm /var/lib/dbus/machine-id"; echo "symlink /var/lib/dbus/machine-id /etc/machine-id"
 # THE FULL PYTHON STANDARD LIBRARY (16 Dec: the base has python3-minimal only, so r36-library (http), r36-wifi and power-dark.py (mmap)
 # crash-looped on test7): build/pystdlib.py adds libpython3.13-stdlib of the card's own Python version and what it needs, every .deb
 # checked against build/pystdlib.lock (PYSTD_WRITE_LOCK=1 writes the lock instead); the card's dpkg status lists them as installed
 if [ "${PYSTD:-1}" = 1 ]; then debugfs -R "dump /var/lib/dpkg/status $T/dpkg-status" $T/p2 2>/dev/null; PS=$T/pystd
   python3 -B "$R/build/pystdlib.py" $T/dpkg-status $PS "${PYSTD_LOCK:-$R/build/pystdlib.lock}" $([ "${PYSTD_WRITE_LOCK:-0}" = 1 ] && echo --write-lock) >&2 || { echo "PYSTD: the Python standard library could not be added" >&2; exit 1; }
   ( cd $PS/root && find . -mindepth 1 -type d ! -path "./usr/share/doc*" | sort ) | while read -r d; do echo "mkdir ${d#.}"; done
   ( cd $PS/root && find . -type f ! -path "./usr/share/doc/*" | sort ) | while read -r f; do f=${f#.}; m=$(stat -c %a "$PS/root$f"); echo "rm $f"; echo "write $PS/root$f $f"; echo "sif $f mode 0100$m"; done
   ( cd $PS/root && find . -type l ! -path "./usr/share/doc/*" | sort ) | while read -r f; do f=${f#.}; echo "rm $f"; echo "symlink $f $(readlink "$PS/root$f")"; done
   echo "rm /var/lib/dpkg/status"; echo "write $PS/status /var/lib/dpkg/status"; fi
 # NATIVE=<ultra_native.node for arm64> (16 Dec: the runtime's native half, mixer included, came only from the base image, so a fix in
 # native/ultra_audio.c never reached a card): written to /opt/r36/out/a64/ultra_native.node
 if [ -n "${NATIVE:-}" ]; then [ -s "$NATIVE" ] || { echo "NATIVE: no $NATIVE" >&2; exit 1; }
   echo "rm /opt/r36/out/a64/ultra_native.node"; echo "write $NATIVE /opt/r36/out/a64/ultra_native.node"; echo "sif /opt/r36/out/a64/ultra_native.node mode 0100755"; fi
 # ULTRA_MESA=<tarball of the ultra-mesa tree> (Mesa 26 + our Panfrost patch, built for this Debian): unpacked into /usr/lib/ultra-mesa,
 # folders, files (their modes) and the library links as they are in the tarball; home.sh points the menu at it
 if [ -n "${ULTRA_MESA:-}" ]; then MD=$T/ultra-mesa; mkdir -p $MD && tar -xf "$ULTRA_MESA" -C $MD || { echo "ULTRA_MESA: cannot unpack $ULTRA_MESA" >&2; exit 1; }
   [ -d $MD/usr/lib/ultra-mesa ] && MD=$MD/usr/lib/ultra-mesa; [ -d $MD/ultra-mesa ] && MD=$MD/ultra-mesa; echo "mkdir /usr/lib/ultra-mesa"
   ( cd $MD && find . -mindepth 1 -type d | sort ) | while read -r d; do echo "mkdir /usr/lib/ultra-mesa/${d#./}"; done
   ( cd $MD && find . -type f | sort ) | while read -r f; do f=${f#./}; m=$(stat -c %a "$MD/$f"); echo "write $MD/$f /usr/lib/ultra-mesa/$f"; echo "sif /usr/lib/ultra-mesa/$f mode 0100$m"; done
   ( cd $MD && find . -type l | sort ) | while read -r f; do f=${f#./}; echo "symlink /usr/lib/ultra-mesa/$f $(readlink "$MD/$f")"; done; fi
 # PUBLIC=1: no ssh at all (16 Dec 2026). Debian's ssh.service is turned off and masked
 if [ "${PUBLIC:-0}" = 1 ]; then for f in /etc/systemd/system/multi-user.target.wants/ssh.service /etc/systemd/system/sshd.service /etc/systemd/system/sockets.target.wants/ssh.socket /etc/systemd/system/ssh.service /etc/systemd/system/ssh.socket; do echo "rm $f"; done
   echo "symlink /etc/systemd/system/ssh.service /dev/null"; echo "symlink /etc/systemd/system/ssh.socket /dev/null"; fi
 # PUBLIC=1: a card for anyone. A cable link with ssh, if the base card had one, is taken out
 if [ "${PUBLIC:-0}" = 1 ]; then for f in /etc/systemd/system/multi-user.target.wants/r36-cable.service /etc/systemd/system/r36-cable.service /etc/systemd/system/multi-user.target.wants/r36-testlink.service /etc/systemd/system/r36-testlink.service /etc/r36/sshd_wifi /usr/local/lib/r36/cable.sh /etc/r36/test_key /etc/r36/sshd_test /var/lib/r36/host_key /var/lib/r36/host_key.pub; do echo "rm $f"; done; fi
 # THE TEST KEY (0.3.10, test-door.mjs): its public half, only on a card whose version ends in -TEST. Every other card has any left over taken off
 echo "rm /etc/r36/updates-off"; if [ "${UPDATES:-}" = off ]; then echo "write $T/updates-off /etc/r36/updates-off"; echo "sif /etc/r36/updates-off mode 0100644"; fi
 echo "rm /etc/r36/test-key.pub"; if [ -n "${TEST_KEY:-}" ]; then echo "write $T/test-key.pub /etc/r36/test-key.pub"; echo "sif /etc/r36/test-key.pub mode 0100644"; fi
 # (last of all, so nothing older goes over it: the device folder carries a Wi-Fi driver for the usual kernel)
 if [ -n "${KERNEL:-}" ]; then rmtree /usr/lib/modules/$KREL; (cd "$KERNEL/modules/lib/modules" && find "$KREL" -type d | sort | sed 's#^#mkdir /usr/lib/modules/#'; find "$KREL" -type f | sort | while read -r f; do echo "rm /usr/lib/modules/$f"; echo "write $KERNEL/modules/lib/modules/$f /usr/lib/modules/$f"; echo "sif /usr/lib/modules/$f mode 0100644"; done)
   [ -z "${BENCH_KERNEL:-}" ] || { (cd "$BENCH_KERNEL/modules/lib/modules" && find "$BREL" -type d | sort | sed 's#^#mkdir /usr/lib/modules/#'; find "$BREL" -type f | sort | while read -r f; do echo "write $BENCH_KERNEL/modules/lib/modules/$f /usr/lib/modules/$f"; echo "sif /usr/lib/modules/$f mode 0100644"; done)
     echo "write $R/build/bench/r36-kernel.sh /usr/local/sbin/r36-kernel"; echo "sif /usr/local/sbin/r36-kernel mode 0100755"; echo "write $R/build/bench/r36-kernel-back.service /etc/systemd/system/r36-kernel-back.service"; echo "sif /etc/systemd/system/r36-kernel-back.service mode 0100644"; echo "symlink /etc/systemd/system/sysinit.target.wants/r36-kernel-back.service ../r36-kernel-back.service"; }
   # the fast settings (23 Dec): only a card whose version ends in -TEST has the program that starts them
   if [ "$TRIALS" = 1 ]; then echo "write $R/build/trial/r36-trial.sh /usr/local/sbin/r36-trial"; echo "sif /usr/local/sbin/r36-trial mode 0100755"; echo "write $R/build/trial/r36-trial-back.service /etc/systemd/system/r36-trial-back.service"; echo "sif /etc/systemd/system/r36-trial-back.service mode 0100644"; echo "symlink /etc/systemd/system/sysinit.target.wants/r36-trial-back.service ../r36-trial-back.service"
     echo "write $R/build/trial/r36-trial-end.service /etc/systemd/system/r36-trial-end.service"; echo "sif /etc/systemd/system/r36-trial-end.service mode 0100644"; echo "symlink /etc/systemd/system/multi-user.target.wants/r36-trial-end.service ../r36-trial-end.service"; fi
   echo "rm /etc/r36/kernel-patches.txt"; echo "write $KERNEL/patches.txt /etc/r36/kernel-patches.txt"; echo "sif /etc/r36/kernel-patches.txt mode 0100644"; fi
} > $T/cmds
debugfs -w -f $T/cmds $T/p2 > $T/dbw.log 2>&1; grep -v "^debugfs\|File not found\|^$" $T/dbw.log || true
# (18 Dec, 0.3.7) a full disk is loud: a write debugfs could not finish, or a work or out folder with no room, stops the build
if grep -qiE "No space left|Could not allocate|ENOSPC|short write" $T/dbw.log; then echo "BUILD FAILED: no space while writing the system drive (debugfs: $(grep -iE 'No space left|Could not allocate|ENOSPC|short write' $T/dbw.log | head -1))"; exit 1; fi
# every module read back, and none on the card that the kernel did not bring
if [ -n "${KERNEL:-}" ]; then mkdir -p $T/km; (cd "$KERNEL/modules/lib/modules" && find "$KREL" -type f | sort) > $T/km.want; awk -v t=$T/km '{print "dump /usr/lib/modules/" $0 " " t "/" NR}' $T/km.want > $T/km.cmd; debugfs -f $T/km.cmd $T/p2 >/dev/null 2>&1
  n=0; km=0; while read -r f; do n=$((n + 1)); cmp -s "$KERNEL/modules/lib/modules/$f" $T/km/$n || { echo "KERNEL: not on the card as built: $f"; km=1; }; rm -f $T/km/$n; done < $T/km.want; rmdir $T/km; [ $km = 0 ] || exit 1
  have=$(rmtree /usr/lib/modules/$KREL | grep -c '^rm '); [ "$have" = "$n" ] || { echo "KERNEL: $have files on the card, $n in the kernel's folder"; exit 1; }; echo "kernel modules: $n files on the card, each as built, no other"; fi
if [ -n "${PRELOAD:-}" ]; then for g in $(ls "$PRELOAD"); do for f in index.html ultra-game.json; do debugfs -R "dump /opt/r36/games/$g/$f $T/pl" $T/p2 2>/dev/null; cmp -s "$PRELOAD/$g/$f" $T/pl || { echo "PRELOAD: $g/$f not on the system drive"; exit 1; }; done; done; rm -f $T/pl
  for n in "${SKIPG[@]}"; do [ -d "$PRELOAD/$n" ] && continue; debugfs -R "stat /opt/r36/games/$n" $T/p2 2>/dev/null | head -1 | grep -q Inode && { echo "PRELOAD: $n still on the card"; exit 1; }; done
  echo "preloaded games on the system drive: $(ls "$PRELOAD" | tr '\n' ' ')"; fi
for f in /etc/r36/version /etc/r36/build.json /etc/r36/device.json /usr/local/lib/r36/private-gate.json /usr/local/lib/r36/panel.py /etc/systemd/system/multi-user.target.wants/r36-panel.service /etc/systemd/system/r36-wifi@.service /etc/udev/rules.d/80-r36-wifi.rules /usr/sbin/dhcpcd /usr/sbin/wpa_supplicant /usr/sbin/wpa_cli; do debugfs -R "stat $f" $T/p2 2>/dev/null | head -1 | grep -q Inode || { echo "MISSING $f"; exit 1; }; done
# debugfs leaves new folders' checksums for e2fsck to fill in (found on a test2 card, 15 Dec: "directory passes checks but fails
# checksum", read errors in the kernel): repair them here, then the image must check clean or nothing ships
e2fsck -fy $T/p2 >/dev/null 2>&1 || true
e2fsck -fn $T/p2 > $T/fsck.txt 2>&1 || { cat $T/fsck.txt; echo "SYSTEM DRIVE NOT CLEAN: not shipped"; exit 1; }; tail -1 $T/fsck.txt
# (25 Dec 2026) the space no file uses is emptied: a file taken off with debugfs leaves its bytes behind. A test card keeps its key's file, so only there one of our words may be found
bash "$R/build/unused-clean.sh" clear $T/p2 || { debugfs -R "stat /etc/r36/test_key" $T/p2 2>/dev/null | grep -q Inode && [ "${PUBLIC:-0}" != 1 ] || { echo "OUR WORDS ON THE SYSTEM DRIVE: not shipped"; exit 1; }; echo "(a test card: its own key)"; }
if [ "${PUBLIC:-0}" = 1 ]; then for f in /etc/r36/test_key /etc/r36/sshd_test /etc/r36/sshd_wifi /etc/systemd/system/r36-testlink.service /usr/local/lib/r36/cable.sh /etc/systemd/system/r36-cable.service; do debugfs -R "stat $f" $T/p2 2>/dev/null | grep -q Inode && { echo "TEST LINK STILL IN $f: not a public card"; exit 1; }; done; echo "public card: no test link"; fi
# the device's own firmware (devices/<id>/overlay/usr/lib/firmware: the Ultra's RK915 Wi-Fi files, when you added them) is in
# the image byte for byte, PUBLIC or not: nothing on the way may drop or change it
if [ -d "$DO/usr/lib/firmware" ]; then ( cd "$DO" && find usr/lib/firmware -type f -name '*.bin' ) | while read -r f; do rm -f $T/fwcheck
  debugfs -R "dump /$f $T/fwcheck" $T/p2 2>/dev/null; cmp -s "$DO/$f" $T/fwcheck || { echo "FIRMWARE MISSING OR CHANGED: /$f"; exit 1; }; done || exit 1
  echo "device firmware in the image: $(cd "$DO" && find usr/lib/firmware -type f -name '*.bin' | wc -l) files"; fi
dd if=$T/p2 of="$OUT" bs=512 seek=$S2 conv=notrunc status=none  # no sparse: it skips zero blocks and leaves stale input bytes after the clean check (6 bad folder checksums on test3)
# BOOT: the readme's version line
dd if="$OUT" of=$T/p1 bs=512 skip=$S1 count=$N1 conv=sparse status=none
if [ -n "${KERNEL:-}" ]; then MTOOLS_SKIP_CHECK=1 mcopy -o -i $T/p1 "$KERNEL/Image" ::Image && [ "$(MTOOLS_SKIP_CHECK=1 mcopy -n -i $T/p1 ::Image - | sha256sum)" = "$(sha256sum < "$KERNEL/Image")" ] || { echo "KERNEL: Image not on BOOT as built"; exit 1; }; MTOOLS_SKIP_CHECK=1 mdir -b -i $T/p1 :: | grep -iE 'image\.|\.(gz|lz4)$' && { echo "KERNEL: BOOT holds a packed kernel too, which may be started instead"; exit 1; }; echo "kernel on BOOT: as built"; fi
if [ -n "${BENCH_KERNEL:-}" ]; then MTOOLS_SKIP_CHECK=1 mcopy -o -i $T/p1 "$BENCH_KERNEL/Image" ::Image-bench && [ "$(MTOOLS_SKIP_CHECK=1 mcopy -n -i $T/p1 ::Image-bench - | sha256sum)" = "$(sha256sum < "$BENCH_KERNEL/Image")" ] || { echo "BENCH_KERNEL: not on BOOT as built"; exit 1; }
  debugfs -R "ls -p /usr/lib/modules/$BREL/extra" $T/p2 2>/dev/null | grep -q '\.ko/' && echo "measuring kernel on the card, for one start at a time" || { echo "BENCH_KERNEL: its modules are not on the system drive"; exit 1; }; fi
DNAME=$(python3 -c "import json;print(json.load(open('$T/device.json'))['name'])")
MTOOLS_SKIP_CHECK=1 mtype -i $T/p1 ::README.txt | sed "1s/.*/R36 Games OS for $DNAME, $V\r/" > $T/README.txt
MTOOLS_SKIP_CHECK=1 mcopy -o -i $T/p1 $T/README.txt ::README.txt
# (0.3.10: the desktop app reads here which newer words of r36-setup.json this card knows, before it writes them)
printf '{"format": 1, "reads": ["ask", "pin"]}\n' > $T/reads.json; MTOOLS_SKIP_CHECK=1 mcopy -o -i $T/p1 $T/reads.json ::r36-setup-reads.json
# the device's own screen tree first, when the image came from another device's build
FDT0=$(python3 -c "import json;print(json.load(open('$T/device.json'))['panels'][0])")
MTOOLS_SKIP_CHECK=1 mtype -i $T/p1 ::extlinux/extlinux.conf | tr -d '\r' > $T/ext0.conf
CURF=$(sed -n 's#.*FDT /dtb/##p' $T/ext0.conf | head -1); if ! python3 -c "import json,sys;sys.exit(0 if '$CURF' in json.load(open('$T/device.json'))['panels'] else 1)"; then
  sed -i "s#FDT /dtb/.*#FDT /dtb/$FDT0#" $T/ext0.conf; MTOOLS_SKIP_CHECK=1 mcopy -o -i $T/p1 $T/ext0.conf ::extlinux/extlinux.conf; echo "screen tree: $FDT0"; fi
# no text on the screen at any start: the kernel's messages go to the serial port only, no cursor, no service lines
MTOOLS_SKIP_CHECK=1 mtype -i $T/p1 ::extlinux/extlinux.conf | sed -E '/APPEND/{s/ console=tty0//; s/ console=ttyS2[^ ]*//g; s/ loglevel=[0-9]+//; s/ quiet//; s/ (vt.global_cursor_default|systemd.show_status|rd.udev.log_level|udev.log_level|logo.nologo|fbcon)=?[^ ]*//g; s/$/ console=ttyS2,115200n8 quiet loglevel=0 vt.global_cursor_default=0 systemd.show_status=false rd.udev.log_level=0 udev.log_level=0 logo.nologo fbcon=vc:2-6/}' | tr -d '\r' > $T/extlinux.conf
grep -q 'loglevel=0' $T/extlinux.conf || { echo "extlinux not changed"; exit 1; }
# AB=1 (the default): two system drives (slot.sh). A card made with one gets system B as p4 between the system and R36GAMES (the image
# grows by the system drive's size, zeros), a label per slot in extlinux.conf, good.conf, r36slot.txt and assemble.sh's boot.scr
AB=${AB:-1}; HAS4=$(sfdisk -d "$OUT" | grep -c '4 :' || true)
if [ "$AB" = 1 ] && [ "$HAS4" = 0 ]; then
  python3 - $T/extlinux.conf <<'P'
import re, sys
t = open(sys.argv[1]).read().replace('\r', ''); body = re.sub(r'^(DEFAULT|LABEL) .*\n', '', t[t.index('LABEL'):], flags=re.M); out = 'DEFAULT a\n'
for l, n in (('a', '02'), ('b', '04')):
    b = re.sub(r'root=PARTUUID=52365301-0\d', 'root=PARTUUID=52365301-' + n, body); b = re.sub(r' (panic|r36slot)=\S+', '', b)
    out += 'LABEL %s\n' % l + re.sub(r'(APPEND .*)', r'\1 panic=10 r36slot=' + l, b)
open(sys.argv[1], 'w').write(out)
P
  printf 'r36good=a\nr36try=\nr36tries=0\n' > $T/r36slot.txt; MTOOLS_SKIP_CHECK=1 mcopy -o -i $T/p1 $T/r36slot.txt ::r36slot.txt
  MTOOLS_SKIP_CHECK=1 mcopy -o -i $T/p1 $T/extlinux.conf ::extlinux/good.conf; MTOOLS_SKIP_CHECK=1 mcopy -o -i $T/p1 $T/extlinux.conf ::extlinux/factory.conf
  sed -n "/^cat > \"\$S\/boot.cmd\" <<'C'/,/^C\$/p" $R/build/r36s-image/assemble.sh | sed '1d;$d' > $T/boot.cmd; grep -q r36try $T/boot.cmd || { echo "no A/B boot script in assemble.sh"; exit 1; }
  python3 $R/build/r36s-image/mkscr.py $T/boot.cmd $T/boot.scr; MTOOLS_SKIP_CHECK=1 mcopy -o -i $T/p1 $T/boot.scr ::boot.scr
fi
MTOOLS_SKIP_CHECK=1 mcopy -o -i $T/p1 $T/extlinux.conf ::extlinux/extlinux.conf; cat $T/extlinux.conf
# (the 41 boards, 28 Dec) every board file device.json names is on BOOT, or nothing is built: a card that lacks one cannot start on that kind, and before this
# line nobody was told. A base image from before then lacks the ones of devices/<id>/*.dts: BOARD_DTBS=<folder> (raw/ of build/boards/dtb-only.sh, or
# out/dtb of build-boot.sh with the same sources) gives them. Only a file that is NOT on BOOT is taken, so no board file a card already has changes here.
for n in $(python3 -c "import json;print(' '.join(json.load(open('$T/device.json')).get('more_boards', [])))"); do
  [ -z "$(MTOOLS_SKIP_CHECK=1 mdir -b -i $T/p1 ::dtb/$n 2>/dev/null)" ] || continue
  [ -n "${BOARD_DTBS:-}" ] && [ -s "$BOARD_DTBS/$n" ] || { echo "board file $n (device.json more_boards) is not on the base image: give BOARD_DTBS=<raw folder of build/boards/dtb-only.sh>"; exit 1; }
  MTOOLS_SKIP_CHECK=1 mcopy -o -i $T/p1 "$BOARD_DTBS/$n" ::dtb/$n || exit 1; echo "board file added: $n"; done
# THE BOARD FILES LOCKED (17 Dec: the 0.3.5 cards had the base image's trees unlocked: the USB port started as a host with no
# vbus-supply, and the built-in storage open). lock-dtb.sh on every tree on BOOT: storage off, the port a device at start, its 5 V
# switched by the role only. EMMC_READ below then opens the storage again, read only, in the device's own screen trees.
command -v fdtput >/dev/null || apt-get -qq install -y device-tree-compiler >/dev/null 2>&1
mkdir -p $T/lockdtb && MTOOLS_SKIP_CHECK=1 mcopy -o -i $T/p1 '::dtb/*.dtb' $T/lockdtb/ && bash $R/build/r36s-image/lock-dtb.sh $T/lockdtb || { echo "board files not locked"; exit 1; }
# (0.3.7) the battery gauge: voltage-min-design 3.0 V, 3124 mAh, max 4.2 V in every tree with a battery node (battery-dtb.sh: one reading at
# 3.3 V zeroed the rk817 gauge); the image gate reads them back on every tree on BOOT
# ONE SOURCE: the values are the device's own (devices/<id>/device.json "battery", e9b8190), applied to every tree on BOOT
BATENV=$(python3 -c "import json;b=json.load(open('$T/device.json')).get('battery') or {};print(' '.join('%s=%d' % (e, b[k]) for e, k in (('BAT_VMIN_UV', 'voltage-min-design-microvolt'), ('BAT_FULL_UAH', 'charge-full-design-microamp-hours'), ('BAT_VMAX_UV', 'voltage-max-design-microvolt')) if k in b))")
env $BATENV bash $R/build/r36s-image/battery-dtb.sh $T/lockdtb || { echo "battery values not set"; exit 1; }
# (0.3.10) memory kept for the kernel's last words (crash-dtb.sh); device.json "crash_memory": false leaves it out
CRASH_MEMORY=$(python3 -c "import json;print(0 if json.load(open('$T/device.json')).get('crash_memory') is False else 1)") bash $R/build/r36s-image/crash-dtb.sh $T/lockdtb || { echo "crash memory not set"; exit 1; }
for f in $T/lockdtb/*.dtb; do MTOOLS_SKIP_CHECK=1 mcopy -o -i $T/p1 $f ::dtb/$(basename $f) || exit 1; done
# EMMC_READ=1: the device's candidate trees let the system see the built-in storage (made read only by udev at once, see
# 10-r36-emmc-readonly.rules) so the screen reader can learn which screen the console has
# (the 41 boards, 28 Dec) device.json "storage_read": only these of the "panels" are opened. The reader runs once, at the first start, which is always with
# the first of them; every board file not seen on a real console keeps the storage off. With no such key: all "panels", as before.
if [ "${EMMC_READ:-0}" = 1 ]; then command -v fdtput >/dev/null || apt-get -qq install -y device-tree-compiler >/dev/null 2>&1
  for n in $(python3 -c "import json;print(' '.join((lambda d:d.get('storage_read', d['panels']))(json.load(open('$T/device.json')))))"); do
    MTOOLS_SKIP_CHECK=1 mcopy -o -i $T/p1 ::dtb/$n $T/$n || { echo "no $n on BOOT"; exit 1; }
    fdtput -t s $T/$n /mmc@ff390000 status okay; [ "$(fdtget -t s $T/$n /mmc@ff390000 status)" = okay ] || { echo "eMMC not opened in $n"; exit 1; }
    MTOOLS_SKIP_CHECK=1 mcopy -o -i $T/p1 $T/$n ::dtb/$n; done; echo "built-in storage visible (read only) in the device's screen trees"; fi
# charge_ua in device.json: the most current the battery is charged with, as the console's own firmware does (R36S stock: 500 mA;
# the community trees ask 1.5 A, and a tested R36S ran hot on a computer's port while charging and playing, 15 Dec)
# (the 41 boards, 28 Dec) "more_boards" in device.json: board files of kinds not yet seen on a real console. They get this cap and nothing else of the
# device's own edits: the built-in storage stays off in them (EMMC_READ above is for "panels" only), and the first start tries one only when the
# card's r36-board.json names it (panel.py). With no "more_boards" this line does what it did.
CUA=$(python3 -c "import json;print(json.load(open('$T/device.json')).get('charge_ua',''))"); if [ -n "$CUA" ]; then command -v fdtput >/dev/null || apt-get -qq install -y device-tree-compiler >/dev/null 2>&1
  for n in $(python3 -c "import json;d=json.load(open('$T/device.json'));print(' '.join(d['panels'] + [x for x in d.get('more_boards', []) if x not in d['panels']]))"); do
    MTOOLS_SKIP_CHECK=1 mcopy -o -i $T/p1 ::dtb/$n $T/$n 2>/dev/null || continue; fdtget $T/$n /battery constant-charge-current-max-microamp >/dev/null 2>&1 || continue
    fdtput -t u $T/$n /battery constant-charge-current-max-microamp $CUA; MTOOLS_SKIP_CHECK=1 mcopy -o -i $T/p1 $T/$n ::dtb/$n; done; echo "charging at most $CUA uA"; fi
# the processor's low steps (upstream px30.dtsi: 408 and 600 MHz at 0.95 V, 816 at 1.05 V): the console trees only list 1008 MHz and up, so the menu idled at 1008
command -v fdtput >/dev/null || apt-get -qq install -y device-tree-compiler >/dev/null 2>&1
MTOOLS_SKIP_CHECK=1 mcopy -o -n -i $T/p1 ::Image $T/Image.on-card || { echo 'no kernel on BOOT'; exit 1; }   # (the kernel this card starts: the voltage rows go on only if it can pick one)
for n in $(python3 -c "import json;print(' '.join(json.load(open('$T/device.json'))['panels']))"); do
  MTOOLS_SKIP_CHECK=1 mcopy -o -i $T/p1 ::dtb/$n $T/$n 2>/dev/null || continue; fdtget $T/$n /opp-table-0/opp-1008000000 opp-hz >/dev/null 2>&1 || continue
  for o in 408000000:950000 600000000:950000 816000000:1050000; do N=/opp-table-0/opp-${o%%:*}; fdtput -c $T/$n $N; fdtput -t u $T/$n $N opp-hz 0 ${o%%:*}; fdtput -t u $T/$n $N opp-microvolt ${o#*:} ${o#*:} 1350000; fdtput -t u $T/$n $N clock-latency-ns 40000; done
  bash $R/build/r36s-image/cpu-grade-dtb.sh --kernel $T/Image.on-card $T/$n || exit 1
  MTOOLS_SKIP_CHECK=1 mcopy -o -i $T/p1 $T/$n ::dtb/$n; done; echo "processor low steps 408, 600, 816 MHz in the screen trees"
# RK915 Wi-Fi as the 13-15 Dec card had it (its Wi-Fi joined):
# the chip's 32 kHz sleep clock (RK817 clkout 1, xin32k) is claimed by sdio-pwrseq as ext_clock, so the kernel never turns it off as
# unused; the host-wake line is edge rising (1 = IRQ_TYPE_EDGE_RISING); 200 ms after power on. test7/8 trees had no ext_clock and level high.
for n in $(python3 -c "import json;print(' '.join(json.load(open('$T/device.json'))['panels']))"); do
  MTOOLS_SKIP_CHECK=1 mcopy -o -i $T/p1 ::dtb/$n $T/$n 2>/dev/null || continue; fdtget $T/$n /mmc@ff380000/wifi@1 interrupts >/dev/null 2>&1 || continue
  PH=$(fdtget $T/$n /i2c@ff180000/pmic@20 phandle) || { echo "no rk817 phandle in $n"; exit 1; }
  fdtput -t u $T/$n /sdio-pwrseq clocks $PH 1; fdtput -t s $T/$n /sdio-pwrseq clock-names ext_clock; fdtput -t u $T/$n /sdio-pwrseq post-power-on-delay-ms 200
  fdtput -t u $T/$n /mmc@ff380000/wifi@1 interrupts 1 1
  [ "$(fdtget $T/$n /sdio-pwrseq clock-names)" = ext_clock ] && [ "$(fdtget $T/$n /mmc@ff380000/wifi@1 interrupts)" = "1 1" ] || { echo "Wi-Fi tree edit failed in $n"; exit 1; }
  MTOOLS_SKIP_CHECK=1 mcopy -o -i $T/p1 $T/$n ::dtb/$n; echo "Wi-Fi tree as k612: $n (ext_clock rk817 xin32k, host-wake edge rising)"; done
# the Ultra stick polled every 4 ms, not 10 (measured 13 Dec; ultra-run/compat/unlocks2-20261212/dtb/ultra-unlocks2.dts:
# poll-interval = <0x04> on the joypad node beside button-adc-deadzone). Only a tree that has that node; a failed edit stops the build
for n in $(python3 -c "import json;print(\" \".join(json.load(open(\"$T/device.json\"))[\"panels\"]))"); do
  MTOOLS_SKIP_CHECK=1 mcopy -o -i $T/p1 ::dtb/$n $T/$n 2>/dev/null || continue; fdtget $T/$n /retrogame_joypad_s2_f1 button-adc-deadzone >/dev/null 2>&1 || continue
  fdtput -t u $T/$n /retrogame_joypad_s2_f1 poll-interval 4 && [ "$(fdtget $T/$n /retrogame_joypad_s2_f1 poll-interval)" = 4 ] || { echo "pad poll-interval edit failed in $n"; exit 1; }
  MTOOLS_SKIP_CHECK=1 mcopy -o -i $T/p1 $T/$n ::dtb/$n; echo "pad poll every 4 ms: $n"; done
# the stick lights (17 Dec: 0.3.4's lights never lit): the kernel's r36ultra-led driver (leds-r36ultra, built in) makes
# /sys/class/leds/joyled only from an "r36ultra,led" node, and the R36 Ultra tree had none (the -v2 tree, the 12 Dec 6.12 card and the
# 13 Dec k612 card all had it; the stock firmware's udt,ledmodules node drives the same two lines). Added to each R36 Ultra screen tree (model
# R36Ultra) that has no such node: pulse GPIO0_B3, irq GPIO0_B4, no pull, as the -v2 tree. A line already used by any
# other node, or a failed edit, stops the build. ultra-lights writes /sys/class/leds/joyled/pulse; lights-gate.py checks the card.
for n in $(python3 -c "import json;print(\" \".join(json.load(open(\"$T/device.json\"))[\"panels\"]))"); do
  MTOOLS_SKIP_CHECK=1 mcopy -o -i $T/p1 ::dtb/$n $T/$n 2>/dev/null || continue; case "$(fdtget $T/$n / model 2>/dev/null)" in *R36Ultra*) ;; *) continue;; esac
  DTS=$(dtc -I dtb -O dts -q $T/$n) || { echo "dtc cannot read $n"; exit 1; }   # (whole tree first: grep -q on a pipe under pipefail)
  grep -q '"r36ultra,led"' <<< "$DTS" && { echo "stick lights node already in $n"; continue; }
  G0=$(fdtget $T/$n /pinctrl/gpio@ff040000 phandle) && PN=$(fdtget $T/$n /pinctrl/pcfg-pull-none phandle) || { echo "no gpio0 or pcfg-pull-none phandle in $n"; exit 1; }
  grep -qE "gpios = <$(printf '0x%x' $G0) 0x0(b|c) " <<< "$DTS" && { echo "GPIO0_B3/B4 already used in $n: no stick lights node"; exit 1; }
  NP=$(( $(sed -n 's/.*phandle = <\(0x[0-9a-f]*\)>.*/\1/p' <<< "$DTS" | sort -u | while read h; do echo $((h)); done | sort -n | tail -1) + 1 ))
  fdtput -p -c $T/$n /pinctrl/joyled/joyled-pins && fdtput -t u $T/$n /pinctrl/joyled/joyled-pins rockchip,pins 0 11 0 $PN 0 12 0 $PN && fdtput -t u $T/$n /pinctrl/joyled/joyled-pins phandle $NP &&
  fdtput -c $T/$n /joyleds && fdtput -t s $T/$n /joyleds compatible r36ultra,led && fdtput -t u $T/$n /joyleds pulse-gpios $G0 11 0 && fdtput -t u $T/$n /joyleds irq-gpios $G0 12 0 &&
  fdtput -t s $T/$n /joyleds pinctrl-names default && fdtput -t u $T/$n /joyleds pinctrl-0 $NP && fdtput -t s $T/$n /joyleds status okay || { echo "stick lights node edit failed in $n"; exit 1; }
  [ "$(fdtget $T/$n /joyleds compatible)" = r36ultra,led ] && [ "$(fdtget $T/$n /joyleds pulse-gpios)" = "$G0 11 0" ] && [ "$(fdtget $T/$n /joyleds pinctrl-0)" = $NP ] && [ "$(fdtget $T/$n /pinctrl/joyled/joyled-pins phandle)" = $NP ] || { echo "stick lights node reads back wrong in $n"; exit 1; }
  # (17 Dec) the tree that boots is edited, so prove the edit is ONLY the lights node: take the two added nodes back out of a copy and
  # the tree must read exactly as before; the unedited tree stays on BOOT beside it as <name>.before-led (the recovery doc's fallback)
  cp $T/$n $T/$n.chk && fdtput -r $T/$n.chk /joyleds && fdtput -r $T/$n.chk /pinctrl/joyled || { echo "lights node check: cannot remove the nodes again in $n"; exit 1; }
  [ "$(dtc -I dtb -O dts -q -s $T/$n.chk)" = "$(dtc -I dtb -O dts -q -s <(printf "%s" "$DTS" | dtc -I dts -O dtb -q -o - 2>/dev/null))" ] || { echo "lights node check: $n changed outside the lights node"; exit 1; }
  echo "lights node check: $n differs from its unedited tree only by /joyleds and /pinctrl/joyled"
  MTOOLS_SKIP_CHECK=1 mcopy -o -i $T/p1 ::dtb/$n $T/$n.before-led && MTOOLS_SKIP_CHECK=1 mcopy -o -i $T/p1 $T/$n.before-led ::dtb/$n.before-led || { echo "cannot keep the unedited $n on BOOT"; exit 1; }
  MTOOLS_SKIP_CHECK=1 mcopy -o -i $T/p1 $T/$n ::dtb/$n; echo "stick lights node: $n (r36ultra,led, GPIO0_B3 pulse, B4 irq, pins phandle $NP)"; done
# (last, from the finished board files: the plain ones stay as they are)
if [ "$TRIALS" = 1 ]; then for n in $(python3 -c "import json;print(' '.join(json.load(open('$T/device.json'))['panels']))"); do
    MTOOLS_SKIP_CHECK=1 mcopy -o -i $T/p1 ::dtb/$n $T/$n && bash $R/build/trial/trial-dtb.sh $T/$n $LTR || { echo "no trial board files for $n"; exit 1; }; done
  cp "$BEST_KERNEL" $LTR/trial-best/Image; for t in best mem gpu; do MTOOLS_SKIP_CHECK=1 mcopy -s -o -i $T/p1 $LTR/trial-$t ::/ || { echo "trial board files not on BOOT"; exit 1; }; done; fi
dd if=$T/p1 of="$OUT" bs=512 seek=$S1 conv=notrunc status=none
# MEDIA=<folder>: the demo movies and music for this console, <folder>/<DEVICE>/{Movies,Music} (each with CREDITS.txt and the
# .credits.json that library.py gives the Media list as each item's credit line), copied onto R36GAMES as /Movies and /Music.
# Kept outside git (hundreds of MB). .r36media lists them, so the first start still counts
# a drive holding only these as new and grows it (firstboot.sh keeps them across the grow). Nothing plays them on its own.
if [ -n "${MEDIA:-}" ]; then MD=$MEDIA/$DEV; for f in Movies/CREDITS.txt Music/CREDITS.txt Movies/.credits.json Music/.credits.json; do [ -f "$MD/$f" ] || { echo "MEDIA: no $MD/$f"; exit 1; }; done
  read S3 N3 < <(sfdisk -d "$OUT" | awk -F'[=,]' '/3 :/{gsub(/ /,"");print $2, $4}')
  dd if="$OUT" of=$T/p3m bs=512 skip=$S3 count=$N3 conv=sparse status=none
  ( cd "$MD" && find Movies Music -type f ! -name CREDITS.txt ! -name .credits.json | sort ) > $T/.r36media
  MTOOLS_SKIP_CHECK=1 mcopy -s -o -i $T/p3m "$MD/Movies" "$MD/Music" ::/ && MTOOLS_SKIP_CHECK=1 mcopy -o -i $T/p3m $T/.r36media ::.r36media || { echo "MEDIA: R36GAMES has no room for $(du -sh "$MD" | cut -f1)"; exit 1; }
  while read -r f; do MTOOLS_SKIP_CHECK=1 mtype -i $T/p3m "::$f" | cmp -s - "$MD/$f" || { echo "MEDIA: $f not on R36GAMES"; exit 1; }; done < $T/.r36media
  dd if=$T/p3m of="$OUT" bs=512 seek=$S3 conv=notrunc status=none; rm -f $T/p3m; echo "media on R36GAMES: $(wc -l < $T/.r36media) files, $(du -sh "$MD" | cut -f1)"; fi
if [ "$AB" = 1 ] && [ "$HAS4" = 0 ]; then
  read S3 N3 < <(sfdisk -d "$OUT" | awk -F'[=,]' '/3 :/{gsub(/ /,"");print $2, $4}')
  dd if="$OUT" of=$T/ub bs=512 skip=64 count=32704 conv=sparse status=none; dd if="$OUT" of=$T/p3 bs=512 skip=$S3 count=$N3 conv=sparse status=none; truncate -s $((N2 * 512)) $T/p4
  dd if="$OUT" of=$T/p2 bs=512 skip=$S2 count=$N2 conv=sparse status=none; rm -f "$OUT"
  python3 $R/build/r36s-image/mkimg.py "$OUT" $T/ub $T/p1 $T/p2 $T/p3 $T/p4 52365301; sfdisk -l "$OUT" | tail -4; echo "A/B: system B added"; fi
( cd "$(dirname "$OUT")" && sha256sum "$(basename "$OUT")" > "$(basename "$OUT").sha256" && zstd -q -19 -T4 -f "$(basename "$OUT")" && sha256sum "$(basename "$OUT").zst" >> "$(basename "$OUT").sha256" )
# the read-back gate (image-gate.sh): every partition read back out of the finished image and checked, p2 the very copy checked
# above, the .zst unpacked to the same sha256. A failed gate renames the outputs .NOT-SHIPPED so nothing half-checked is copied out.
bash "$R/build/image-gate.sh" "$OUT" $T/p2 || { for f in "$OUT" "$OUT.zst" "$OUT.sha256"; do [ -e "$f" ] && mv -f "$f" "$f.NOT-SHIPPED"; done; echo "NOT SHIPPED $V"; exit 1; }
# (29 Dec 2026) and it is started: a copy in the emulator, every service of ours once, any that stops or complains is a no (qemu-boot.sh CHECK=1, services-check.sh). STARTED=0: only for a card nobody gets
if [ "${STARTED:-1}" = 1 ]; then CHECK=1 bash "$R/build/qemu-boot.sh" "$OUT" 900 || { for f in "$OUT" "$OUT.zst" "$OUT.sha256"; do mv -f "$f" "$f.NOT-SHIPPED"; done; echo "NOT SHIPPED $V: the started card has a service that stops or complains"; exit 1; }; else echo "NOT STARTED in the emulator (STARTED=0)"; fi
cat "$OUT.sha256"; ls -la "$OUT"*; echo "PATCHED $V"
