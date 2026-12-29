#!/bin/bash
# Starts a card image in the emulator (no KVM: slow) with the card's own kernel, and reports which of our services came up.
# Like the console's own bootloader it reads BOOT's extlinux.conf and starts the DEFAULT label (the first label when there is none)
# with that label's APPEND, the screen and kernel messages moved to the serial port. Proves the system and services start, and the
# A/B slots (slot.sh); proves nothing about the console's own bootloader, screen, sound or pad.
# QEMU_APPEND=<kernel words> (or EXTRA=): more on the kernel line, e.g. systemd.run="/bin/sh -c ..." systemd.run_success_action=none
# docker run --rm -v <folder of the image>:/w -v $PWD:/r debian:trixie bash /r/build/qemu-boot.sh IMAGE SECONDS
#   ... qemu-boot.sh ab IMAGE   the A/B proof on a copy (/w/qemu/ab.img): a good update starts B and is kept; a broken one goes back
# CHECK=1: THE IN-GUEST CHECK (16 Dec: test7's r36-library crash-looped on a card without the Python standard library; its server
# listens on 127.0.0.1 only, so nothing outside the emulator can reach it, and a systemd.run= check on the kernel line never ran).
# The image is copied into the work folder, a check that exists only in that copy is written into its system drive (a script and a
# unit wanted by multi-user), the copy is started and then removed: the card image itself is never changed. Inside the emulator the
# check prints "QEMU-CHECK PASS ..." or "QEMU-CHECK FAIL ..." lines to the serial port before the first-start screen check's 90 s
# power-off: the Library answers on 127.0.0.1:8738 (any HTTP answer) and r36-library has NRestarts=0. Any FAIL, or no result: exit 1.
# (29 Dec 2026) and every service of ours is started once: one that stops, starts again, misses a file or complains is a FAIL (services-check.sh; what an emulator cannot have: services-known.txt).
set -euo pipefail; W=/w/qemu; mkdir -p $W
command -v socat >/dev/null || { apt-get -qq update >/dev/null; apt-get -qq install -y qemu-system-arm mtools fdisk socat e2fsprogs >/dev/null 2>&1; }
export MTOOLS_SKIP_CHECK=1
part() { sfdisk -d "$1" | awk -F'[=,]' -v n="$2 :" 'index($0,n){gsub(/ /,"");print $2, $4}'; }
boot1() { # boot1 IMAGE SECONDS [EXTRA [UNTIL]]: one start, as the bootloader would; UNTIL: a serial line that ends it (powered down)
  local I=$1 T=$2 X=${3:-} UNTIL=${4:-} S N L A; read S N < <(part "$I" 1)
  dd if="$I" of=$W/p1 bs=512 skip=$S count=$N status=none; mcopy -o -i $W/p1 ::Image $W/Image; mtype -i $W/p1 ::extlinux/extlinux.conf | tr -d '\r' > $W/ext.conf
  L=$(sed -n 's/^DEFAULT //p' $W/ext.conf); [ -n "$L" ] || L=$(sed -n 's/^LABEL //p' $W/ext.conf | head -1)
  A=$(awk -v l="$L" '/^LABEL /{on=($2==l)} on&&/APPEND/{sub(/^ *APPEND /,"");print;exit}' $W/ext.conf | sed -E 's/ (console|loglevel|systemd.show_status)=[^ ]*//g; s/ quiet//g')
  echo "== start: label ${L:-?}: $A $X"; : > $W/serial.txt
  timeout $T qemu-system-aarch64 -M virt -cpu cortex-a53 -smp 4 -m 1024 -kernel $W/Image -append "$A console=ttyAMA0 loglevel=6 $X" \
    -drive file="$I",format=raw,if=virtio,snapshot=${SNAP:-on} -device virtio-gpu-pci,xres=640,yres=480 -device virtio-keyboard-pci \
    -display none -serial file:$W/serial.txt -monitor unix:$W/mon.sock,server,nowait -nic none &
  # (18 Dec, 0.3.7) the cut kills qemu itself (the child of timeout, which is $Q): killing timeout alone left qemu running with the image locked
  local Q=$!; if [ -n "${CUT:-}" ]; then   # CUT=<seconds>: the power is pulled (qemu killed, no clean stop) that long after a slot write begins
    while kill -0 $Q 2>/dev/null; do grep -aq "r36 abtest: write:" $W/serial.txt && { sleep $CUT; kill -9 $(cat /proc/$Q/task/$Q/children 2>/dev/null) $Q; echo "== POWER CUT ${CUT} s into slot.sh write"; break; }; sleep 1; done; fi
  if [ -n "$UNTIL" ]; then while kill -0 $Q 2>/dev/null; do grep -aq "$UNTIL" $W/serial.txt && { sleep 5; echo system_powerdown | socat - UNIX-CONNECT:$W/mon.sock >/dev/null; break; }; sleep 2; done; fi
  wait $Q || true; grep -a -E "r36 slot|r36 abtest|Kernel panic|Failed|FAILED" $W/serial.txt | tail -12; }
slots() { local S N; read S N < <(part "$1" 1); dd if="$1" of=$W/p1 bs=512 skip=$S count=$N status=none
  echo "   BOOT: $(mtype -i $W/p1 ::extlinux/extlinux.conf | grep DEFAULT | tr -d '\r') | $(mtype -i $W/p1 ::r36slot.txt | tr -d '\r' | tr '\n' ' ')"; }
if [ "$1" != ab ]; then D=$1
  # CHECK=1: the in-guest check (see the top), written into a copy of the image; the card image itself is never changed
  if [ "${CHECK:-0}" = 1 ]; then D=$W/check.img; trap 'rm -f $W/check.img $W/qemu-check.sh $W/r36-qemu-check.service $W/check-cmds' EXIT; cp --sparse=always "$1" $D
    cat > $W/qemu-check.sh <<'SH'
#!/bin/sh
# QEMU ONLY: written into a copy of the image by build/qemu-boot.sh CHECK=1, never on a card
exec > /dev/ttyAMA0 2>&1
sleep 20
if python3 -c 'import urllib.request, urllib.error, sys
try: urllib.request.urlopen("http://127.0.0.1:8738/", timeout=5)
except urllib.error.HTTPError: pass
except Exception: sys.exit(1)'; then echo "QEMU-CHECK PASS library answers on 127.0.0.1:8738"
else echo "QEMU-CHECK FAIL library does not answer on 127.0.0.1:8738"; fi
n=$(systemctl show r36-library -p NRestarts --value)
[ "$n" = 0 ] && echo "QEMU-CHECK PASS r36-library NRestarts=0" || echo "QEMU-CHECK FAIL r36-library NRestarts=$n"
# the landing sound (0.3.10, r36-landing): with no sound card (this guest has none) it ends by itself, says why, and holds nothing up
[ -x /usr/local/bin/r36-landing ] && grep -q "^silent: no sound card" /run/r36-landing 2>/dev/null && ! pidof r36-landing >/dev/null && echo "QEMU-CHECK PASS landing sound: no card here, ended by itself" || echo "QEMU-CHECK FAIL landing sound: $(cat /run/r36-landing 2>&1 | head -1)"
# (0.3.6.2) charging that always works: the early report (charger data) within 3 s of the start marker, kept in the full one; the
# charging screen's unit let the start go on (the emulator has no charger and no battery); the charger-on-at-power-off unit is up
python3 -I -c 'import json, sys
r = json.load(open("/boot/firmware/r36-report.json")); m, e = r.get("kernel_to_marker_seconds"), r.get("early_written_seconds")
print("QEMU-CHECK %s early report %s s after the marker (power section: %s)" % ("PASS" if m is not None and e is not None and e - m <= 3 and "power" in r else "FAIL", None if m is None or e is None else round(e - m, 2), "power" in r))' 2>/dev/null || echo "QEMU-CHECK FAIL early report: no r36-report.json"
if systemctl cat r36-charge.service >/dev/null 2>&1; then [ "$(systemctl is-failed r36-charge.service)" != failed ] && echo "QEMU-CHECK PASS r36-charge let the start go on (no charger here)" || echo "QEMU-CHECK FAIL r36-charge.service failed"
else echo "QEMU-CHECK FAIL no r36-charge.service on the card"; fi
[ "$(systemctl is-active r36-charge-on.service)" = active ] && echo "QEMU-CHECK PASS r36-charge-on active (the charger left on at power off)" || echo "QEMU-CHECK FAIL r36-charge-on.service is not active"
# (29 Dec 2026) every service of ours once, and what it says (build/services-check.sh)
sh /usr/local/lib/r36/services-check.sh
echo "QEMU-CHECK DONE"
SH
    printf '[Unit]\nDescription=QEMU ONLY: in-guest check (never on a card)\nAfter=r36-library.service\n[Service]\nType=oneshot\nExecStart=/bin/sh /usr/local/lib/r36/qemu-check.sh\n[Install]\nWantedBy=multi-user.target\n' > $W/r36-qemu-check.service
    read S2 N2 < <(part $D 2); P2="$D?offset=$((S2 * 512))"   # (29 Dec 2026: written into the copy in place; a second copy of the system drive took 3.5 GB more)
    printf 'write %s /usr/local/lib/r36/services-check.sh\nwrite %s /usr/local/lib/r36/services-known.txt\n' "$(dirname "$0")/services-check.sh" "$(dirname "$0")/services-known.txt" > $W/check-cmds
    printf 'write %s /usr/local/lib/r36/qemu-check.sh\nsif /usr/local/lib/r36/qemu-check.sh mode 0100755\nwrite %s /etc/systemd/system/r36-qemu-check.service\nsymlink /etc/systemd/system/multi-user.target.wants/r36-qemu-check.service /etc/systemd/system/r36-qemu-check.service\n' $W/qemu-check.sh $W/r36-qemu-check.service >> $W/check-cmds
    debugfs -w -f $W/check-cmds "$P2" >/dev/null 2>&1; debugfs -R "stat /etc/systemd/system/r36-qemu-check.service" "$P2" 2>/dev/null | grep -q Inode || { echo "CHECK: the check could not be written into the copy"; exit 1; }
    echo "in-guest check written into a copy of the image (the card image is unchanged)"; fi
  boot1 "$D" ${2:-600} "${EXTRA:-} ${QEMU_APPEND:-}"; grep -a -E "Started|Failed|FAILED|r36|login|Reached target" $W/serial.txt | tail -40
  if [ "${CHECK:-0}" = 1 ]; then C=$(sed "s/\x1b\[[0-9;]*m//g" $W/serial.txt | grep -a -o "QEMU-CHECK [A-Z]*.*" | tr -d '\r' | sort -u || true); echo "${C:-QEMU-CHECK: no lines}"; fi
  # THE RESTART SOAK (16 Dec: on test7 r36-library restarted 954 times and r36-wifi 597): over the whole run, every r36-* unit starts
  # once. The console shows each start ("Started r36-x" / "Starting r36-x"); a unit seen starting more than once is restarting: exit 1.
  R=$(sed "s/\x1b\[[0-9;]*m//g" $W/serial.txt | grep -a -o -E "Start(ed|ing) r36-[a-z0-9@._-]+\.service" | sed -E "s/Start(ed|ing) //" | sort | uniq -c | awk "\$1 > 2 {print}")
  if [ -n "$R" ]; then echo "RESTARTING UNITS (starts and start lines seen):"; echo "$R"; exit 1; fi; echo "restart soak: every r36 unit started once"
  if [ "${CHECK:-0}" = 1 ]; then echo "$C" | grep -q "QEMU-CHECK DONE" || { echo "IN-GUEST CHECK: no result (the check did not run or did not finish)"; exit 1; }
    echo "$C" | grep -q "QEMU-CHECK FAIL" && { echo "IN-GUEST CHECK FAILED"; exit 1; }; echo "in-guest check: passed"; fi
  exit 0; fi
# ---- the A/B proof, on copies (/w/qemu/ab-*.img). Test only, nothing here goes on a card: BOOT gets r36-panel-ok (no screen check
# waiting 90 s for a button) and system A a test unit, r36-abtest.service, written with debugfs: each start it reads BOOT/abtest
# (write:<bundle> runs slot.sh write /games/<bundle>; menu stands in for home.sh's menu-up, as the menu cannot draw here without
# KVM; none: does nothing, the guard decides), then switches off. Updates on R36GAMES: ab-good (a new version line), ab-bad (home.sh exits).
command -v debugfs >/dev/null || apt-get -qq install -y e2fsprogs >/dev/null 2>&1
mkdir -p $W/t/ab-good/etc/r36 $W/t/ab-bad/etc/r36 $W/t/ab-bad/usr/local/lib/r36; echo "R36 Games OS for r36s 9.9.9-abgood" > $W/t/ab-good/etc/r36/version
echo "R36 Games OS for r36s 9.9.9-abbad" > $W/t/ab-bad/etc/r36/version; printf '#!/bin/bash\necho "a broken menu"; exit 1\n' > $W/t/ab-bad/usr/local/lib/r36/home.sh
cat > $W/t/abtest.sh <<'T'
#!/bin/bash
B=/boot/firmware; mountpoint -q $B || mount PARTUUID=52365301-01 $B; [ -f $B/abtest ] || { echo "r36 abtest: no test this start" > /dev/kmsg; exit 0; }
A=$(tr -d '\r\n' < $B/abtest); rm -f $B/abtest; sync; echo "r36 abtest: $A" > /dev/kmsg
echo "r36 abtest: running $(cat /etc/r36/version) on slot $(sed -n 's/.*r36slot=\([ab]\).*/\1/p' /proc/cmdline)" > /dev/kmsg
case $A in ota) ULTRA_OS_TRUST_KEYS=$(cat /games/ota/pub.txt) ULTRA_NET_METERED=0 /opt/r36/node/bin/node /games/ota/run.mjs > /dev/kmsg 2>&1; R=$?;;
  write:*) bash /usr/local/lib/r36/slot.sh write /games/${A#write:} > /run/abtest-write.log 2>&1; R=$?; tail -5 /run/abtest-write.log | sed 's/^/r36 abtest: slot.sh: /' > /dev/kmsg;; menu) touch /run/r36-menu-up; bash /usr/local/lib/r36/slot.sh good; R=$?;; *) exit 0;; esac
echo "r36 abtest: done ($R), switching off" > /dev/kmsg; sync; systemctl poweroff
T
printf '[Unit]\nDescription=TEST ONLY: A/B proof step\nAfter=r36-setup.service games.mount\nRequires=games.mount\n[Service]\nType=oneshot\nExecStart=/bin/bash /usr/local/lib/r36/abtest.sh\n[Install]\nWantedBy=multi-user.target\n' > $W/t/r36-abtest.service
echo ok > $W/t/r36-panel-ok
prep() { local I=$1 S N; cp --sparse=always "$2" $I
  read S N < <(part $I 3); dd if=$I of=$W/p3 bs=512 skip=$S count=$N status=none; mcopy -o -s -i $W/p3 $W/t/ab-good $W/t/ab-bad ::/; [ -d $W/t/ota ] && mcopy -o -s -i $W/p3 $W/t/ota ::/; dd if=$W/p3 of=$I bs=512 seek=$S conv=notrunc status=none
  read S N < <(part $I 1); dd if=$I of=$W/p1 bs=512 skip=$S count=$N status=none; mcopy -o -i $W/p1 $W/t/r36-panel-ok ::r36-panel-ok; dd if=$W/p1 of=$I bs=512 seek=$S conv=notrunc status=none
  read S N < <(part $I 2); dd if=$I of=$W/p2 bs=512 skip=$S count=$N status=none
  debugfs -w -f - $W/p2 >/dev/null 2>&1 <<D
rm /usr/local/lib/r36/abtest.sh
write $W/t/abtest.sh /usr/local/lib/r36/abtest.sh
sif /usr/local/lib/r36/abtest.sh mode 0100755
rm /etc/systemd/system/r36-abtest.service
write $W/t/r36-abtest.service /etc/systemd/system/r36-abtest.service
mkdir /etc/systemd/system/multi-user.target.wants
symlink /etc/systemd/system/multi-user.target.wants/r36-abtest.service /etc/systemd/system/r36-abtest.service
D
  # debugfs cat does not follow links: check the unit itself, then where the wants link points
  { debugfs -R "cat /etc/systemd/system/r36-abtest.service" $W/p2 2>/dev/null | grep -q abtest.sh &&
    debugfs -R "stat /etc/systemd/system/multi-user.target.wants/r36-abtest.service" $W/p2 2>/dev/null | grep -q 'link dest: "/etc/systemd/system/r36-abtest.service"'; } ||
    { echo "test unit not written"; exit 1; }
  dd if=$W/p2 of=$I bs=512 seek=$S conv=notrunc status=none; rm -f $W/p2; }
step() { local S N; read S N < <(part "$1" 1); dd if="$1" of=$W/p1 bs=512 skip=$S count=$N status=none
  if [ -n "$2" ]; then echo "$2" > $W/t/abtest; mcopy -o -i $W/p1 $W/t/abtest ::abtest; else mdel -i $W/p1 ::abtest 2>/dev/null || true; fi
  dd if=$W/p1 of="$1" bs=512 seek=$S conv=notrunc status=none; }
# OTA=<folder with manifest.json, manifest.json.sig, bundle.tar.zst, pub.txt> (build/sign-update.sh with a TEST key, URL=http://127.0.0.1:8099/
# bundle.tar.zst): the whole Wi-Fi update inside the guest, the console's own ultra_update.mjs and slot.sh against a feed on the guest itself
if [ -n "${OTA:-}" ]; then mkdir -p $W/t/ota; cp "$OTA"/manifest.json "$OTA"/manifest.json.sig "$OTA"/bundle.tar.zst "$OTA"/pub.txt $W/t/ota/
  cat > $W/t/ota/run.mjs <<'J'
// TEST ONLY (qemu-boot.sh ab): the feed on 127.0.0.1:8099 from /games/ota (the bundle at the manifest's /api/os/<dev>/<ver>/bundle, as the site serves it, and /bundle.tar.zst), then one asked-for pass of the console's own updater
import fs from 'node:fs'; import http from 'node:http'; import crypto from 'node:crypto';
const D = '/games/ota', man = fs.readFileSync(D + '/manifest.json', 'utf8'), sig = JSON.parse(fs.readFileSync(D + '/manifest.json.sig', 'utf8'));
const srv = http.createServer((q, r) => q.url.startsWith('/api/os/') && q.url.endsWith('/latest') ? r.end(JSON.stringify({manifest: man, sig})) : (q.url === '/bundle.tar.zst' || /^\/api\/os\/[^/]+\/[^/]+\/bundle$/.test(q.url)) ? fs.createReadStream(D + '/bundle.tar.zst').pipe(r) : (r.statusCode = 404, r.end('{}')));
await new Promise(k => srv.listen(8099, '127.0.0.1', k));
const {makeBundleUpdater} = await import('/opt/r36/ultra_update.mjs');
const sha = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const up = makeBundleUpdater({L: {state: '/opt/r36/state'}, api: async p => (await fetch('http://127.0.0.1:8099' + p)).json(), base: () => 'http://127.0.0.1:8099',
  log: (...a) => console.log('r36 ota:', ...a), busy: async () => null, lastBusyAt: () => 0, sha: async f => sha(f),
  download: async (url, dst, size, want, onBytes) => { const b = Buffer.from(await (await fetch(url)).arrayBuffer()); onBytes(b.length); fs.writeFileSync(dst + '.part', b); if (sha(dst + '.part') !== want) throw new Error('checksum'); fs.renameSync(dst + '.part', dst); }});
const s = await up.tick(null, true); console.log('r36 ota: result', JSON.stringify({have: s.have, latest: s.latest, job: s.job, slots: s.slots})); srv.close(); process.exit(s.job.phase === 'done' ? 0 : 1);
J
fi
P=${PROOF:-$W}; mkdir -p $P; export SNAP=off
{ echo "A/B proof $(date -Is) on $(basename "$2") (qemu virt, no KVM; test unit r36-abtest.service on copies only)"
  echo "==== GOOD UPDATE (copy ab-good.img)"; G=$W/ab-good.img; prep $G "$2"; slots $G
  echo "-- start 1: A is good; the update ab-good is written into B and B goes on trial"; step $G write:ab-good; boot1 $G 2400; slots $G
  # (18 Dec, 0.3.7) how long this write took (kernel seconds from "abtest: write:" to "slot b written"): the power cut below lands at
  # half of it, so it is always in the middle of the write (a fixed 60 s landed after a 48 s write and cut nothing)
  WS=$(awk 'function t(  x) { x=$0; sub(/^\[ */, "", x); sub(/\].*/, "", x); return x+0 } /r36 abtest: write:/{a=t()} /r36 slot: slot b written/{b=t()} END{if (a && b) printf "%d", (b-a)/2; else print 20}' $W/serial.txt); [ "$WS" -ge 5 ] 2>/dev/null || WS=20
  echo "-- start 2: B on trial; the menu is up (stand-in for home.sh's menu-up) so slot.sh good keeps B"; step $G menu; boot1 $G 2400 "r36guard=1500"; slots $G
  grep -a -E "r36 abtest" $W/serial.txt | tail -4
  echo "-- start 3 (check): B starts again as the good slot"; step $G ""; boot1 $G 600 "" "r36 slot: slot b (good)"; slots $G
  echo "==== BROKEN UPDATE (copy ab-bad.img): home.sh exits, the menu never draws"; D=$W/ab-bad.img; prep $D "$2"; slots $D
  echo "-- start 1: A is good; the broken update ab-bad is written into B, on trial"; step $D write:ab-bad; boot1 $D 2400; slots $D
  echo "-- start 2: B on trial; no menu within the guard (300 s): it switches off, DEFAULT is already A"; step $D ""; boot1 $D 2400 "r36guard=300"; slots $D
  grep -a -E "a broken menu|r36-home" $W/serial.txt | tail -3
  echo "-- start 3: the next start is A by itself, B noted as went back"; boot1 $D 600 "" "did not start: back on"; slots $D
  rm -f $G $D
  echo "==== POWER CUT IN THE MIDDLE OF AN UPDATE (copy ab-cut.img)"; C=$W/ab-cut.img; prep $C "$2"; slots $C
  echo "-- start 1: the update ab-good is being written into B; the power goes $WS s in (half the measured write)"; step $C write:ab-good; CUT=$WS boot1 $C 2400; slots $C
  echo "-- start 2: A starts, as it always was; nothing on trial"; step $C ""; boot1 $C 600 "" "r36 slot: slot a (good)"; slots $C; { grep -a "r36 abtest: running" $W/serial.txt | tail -1 || true; }
  echo "-- start 3: the same update again after the cut: written whole, on trial"; step $C write:ab-good; boot1 $C 2400; slots $C; rm -f $C
  if [ -n "${OTA:-}" ]; then
  echo "==== THE WHOLE WI-FI UPDATE (copy ab-ota.img): signed feed, the console's own updater, slot.sh, trial, kept"; O=$W/ab-ota.img; prep $O "$2"; slots $O
  echo "-- start 1: the updater checks the signed manifest, downloads, checks sha256, unpacks and writes B"; step $O ota; boot1 $O 3000; slots $O; { grep -a "r36 ota:" $W/serial.txt | tail -6 || true; }
  echo "-- start 2: B on trial; the menu is up: kept"; step $O menu; boot1 $O 2400 "r36guard=1500"; slots $O; { grep -a "r36 abtest: running" $W/serial.txt | tail -1 || true; }
  echo "-- start 3 (check): B is the good slot and runs the new version"; step $O ""; boot1 $O 600 "" "r36 slot: slot b (good)"; slots $O; { grep -a "r36 abtest: running" $W/serial.txt | tail -1 || true; }; rm -f $O
  fi
} 2>&1 | tee $P/ab-proof.txt
