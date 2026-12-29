#!/bin/bash
# Checked-against: build/boards/board-card.sh, overlay panel.py (what it does with the r36-board.json this script writes), assemble.sh (the
# three start files), patch-image.sh (README.txt's first line; device.json inside the system part), mtools 4.0.43 (mformat with -i file@@offset).
# 28 Dec 2026.
# BOARD-CARD ON A PRETEND IMAGE. No console, no root. A tiny card image is made (an MBR, a FAT part with the three start files and
# pretend board files, and, when mke2fs and debugfs are there, a system part with /etc/r36/device.json), a stand-in table of kinds, and
# board-card.sh is run on it: what it writes, what it leaves alone, what it refuses.
#   bash build/boards/test-board-card.sh          needs mtools (mformat, mmd, mcopy, mtype, mdir, mdel) and python3 on the PATH
set -uo pipefail
H=$(cd "$(dirname "$0")" && pwd); BC="$H/board-card.sh"; PANEL="$H/../r36s-image/overlay/usr/local/lib/r36/panel.py"
for t in mformat mmd mcopy mtype mdir mdel python3; do command -v $t >/dev/null || { echo "test-board-card: $t is needed"; exit 2; }; done
export MTOOLS_SKIP_CHECK=1
T=$(mktemp -d "${TMPDIR:-/tmp}/board-card-test.XXXXXX"); bad=0; n=0
ok() { n=$((n + 1)); if [ "$1" = 0 ]; then echo "ok   $2"; else echo "FAIL $2"; bad=$((bad + 1)); fi; }
AT=1048576      # the BOOT part starts at sector 2048
ONE=rk3326-one.dtb; TWO=rk3326-two.dtb; THREE=rk3326-three.dtb; FOUR=rk3326-four.dtb

# ---- the stand-in table of kinds and device file
cat > "$T/kinds.json" <<EOF
{"format": 1, "kinds": [
 {"id": "kind-two", "runs": true, "line": "r36s", "dtb": "$TWO"},
 {"id": "kind-three-new", "runs": true, "line": "r36s", "dtb": "$THREE"},
 {"id": "kind-four-unlisted", "runs": true, "line": "r36s", "dtb": "$FOUR"},
 {"id": "kind-not-on-card", "runs": true, "line": "r36s", "dtb": "rk3326-absent.dtb"},
 {"id": "kind-no-file", "runs": true, "line": null, "dtb": null},
 {"id": "kind-ultra", "runs": true, "line": "r36-ultra", "dtb": "$TWO"},
 {"id": "kind-other-chip", "runs": false, "why_not": "It has another main chip (Allwinner A33). R36 Games OS is made for the RK3326 chip.", "dtb": null}
]}
EOF
echo "{\"id\": \"r36s\", \"name\": \"R36S\", \"panels\": [\"$ONE\", \"$TWO\"], \"more_boards\": [\"$THREE\", \"rk3326-absent.dtb\"]}" > "$T/device.json"
export KINDS="$T/kinds.json"

# ---- the pretend image: MBR, BOOT (FAT, bootable, 16 MB at 1 MB), and a system part at 17 MB when the tools are there
python3 - "$T" "$ONE" <<'PY'
import struct, sys
T, ONE = sys.argv[1:]
mbr = bytearray(512)
mbr[446:462] = struct.pack('<B3sB3sII', 0x80, b'\0\0\0', 0x0c, b'\0\0\0', 2048, 32768)
mbr[462:478] = struct.pack('<B3sB3sII', 0, b'\0\0\0', 0x83, b'\0\0\0', 34816, 12288)
mbr[510:512] = b'\x55\xaa'
with open(T + '/card.img', 'wb') as f: f.write(mbr); f.truncate(23 << 20)
c = 'DEFAULT a\n' + ''.join('LABEL %s\n  LINUX /Image\n  FDT /dtb/%s\n  APPEND root=PARTUUID=52365301-0%d rw r36slot=%s\n' % (l, ONE, k, l) for l, k in (('a', 2), ('b', 4)))
for n, extra in (('extlinux', 'LABEL trial\n  LINUX /trial-best/Image\n  FDT /trial-best/%s\n' % ONE), ('good', ''), ('factory', '')):
    with open(T + '/%s.conf' % n, 'w', newline='') as f: f.write(c + extra)
with open(T + '/README.txt', 'w', newline='') as f: f.write('R36 Games OS for R36S, 0.0.0-test\r\nA pretend card.\r\n')
with open(T + '/Image', 'wb') as f: f.write(b'not a kernel' * 100)
PY
IMG="$T/card.img"
mformat -i "$IMG@@$AT" -T 32768 -v BOOT :: && mmd -i "$IMG@@$AT" ::extlinux ::dtb || { echo "test-board-card: the pretend BOOT could not be made"; exit 2; }
for f in extlinux good factory; do mcopy -i "$IMG@@$AT" "$T/$f.conf" ::extlinux/$f.conf; done
mcopy -i "$IMG@@$AT" "$T/README.txt" ::README.txt; mcopy -i "$IMG@@$AT" "$T/Image" ::Image
for d in $ONE $TWO $THREE $FOUR; do printf "\\xd0\\x0d\\xfe\\xed\\0\\0\\0\\x$(printf %02x $((8 + ${#d})))%s" "$d" > "$T/$d"; mcopy -i "$IMG@@$AT" "$T/$d" ::dtb/$d; done
INSIDE=0
if command -v mke2fs >/dev/null && command -v debugfs >/dev/null; then
  mkdir -p "$T/sys/etc/r36" && cp "$T/device.json" "$T/sys/etc/r36/device.json" && mke2fs -q -t ext4 -d "$T/sys" "$T/p2.img" 6M >/dev/null 2>&1 && dd if="$T/p2.img" of="$IMG" bs=1M seek=17 conv=notrunc status=none && INSIDE=1
fi
sum() { sha256sum < "$1" | cut -c1-64; }
boot() { mtype -i "$1@@$AT" "::$2" 2>/dev/null; }
fdts() { for f in factory good extlinux; do boot "$1" extlinux/$f.conf | grep 'FDT /dtb/' | sed 's#.*/dtb/##'; done | tr '\n' ' '; }
others() { { boot "$1" Image; boot "$1" README.txt; for d in $ONE $TWO $THREE $FOUR; do boot "$1" dtb/$d; done; mdir -i "$1@@$AT" -b ::dtb/; } | sha256sum | cut -c1-64; }
S0=$(sum "$IMG"); O0=$(others "$IMG")
[ $INSIDE = 1 ] && echo "(the pretend image has a system part with /etc/r36/device.json inside)" || echo "(no mke2fs or debugfs here: the device file is given with DEVICE_JSON in every case; reading it out of the image is NOT tested)"
[ $INSIDE = 1 ] || export DEVICE_JSON="$T/device.json"

# ---- 1. a kind's id
out=$(bash "$BC" "$IMG" kind-two 2>&1); rc=$?; O="$T/card-kind-two.img"
ok $rc "a kind's id: it ends well  $( [ $rc = 0 ] || echo "$out" | tail -3)"
[ -f "$O" ]; ok $? "the image is made beside the first, named after the kind"
[ "$(sum "$IMG")" = "$S0" ]; ok $? "the image given is not changed by one byte"
[ "$(fdts "$O")" = "$TWO $TWO $TWO $TWO $TWO $TWO " ]; ok $? "the three start files name the kind's board file on both system drives ($(fdts "$O"))"
boot "$O" extlinux/extlinux.conf | grep -q "FDT /trial-best/$ONE" && [ "$(boot "$O" extlinux/extlinux.conf | sed "s#/dtb/$TWO#/dtb/$ONE#")" = "$(boot "$IMG" extlinux/extlinux.conf)" ]; ok $? "a trial label's own folder and every other line of extlinux.conf are as they were"
boot "$O" r36-board.json | python3 -c "import json,sys;b=json.load(sys.stdin);sys.exit(0 if (b['format'], b['kind'], b['dtb'], b['how'], b['sure'], b['candidates']) == (1, 'kind-two', '$TWO', 'made for this board', True, ['$TWO']) else 1)"; ok $? "r36-board.json: format 1, the kind, the board file, \"made for this board\", sure"
[ "$(boot "$O" r36-panel-ok)" = "$TWO app" ]; ok $? "r36-panel-ok: \"<board file> app\""
[ "$(others "$O")" = "$O0" ]; ok $? "the kernel, README.txt and every board file on BOOT are as they were, and no file was added to BOOT/dtb"
echo "$out" | grep -q "starts with: $TWO" && echo "$out" | grep -q "extlinux/extlinux.conf .*FDT /dtb/$TWO, FDT /dtb/$TWO"; ok $? "it prints what the card now starts, read back from the image"
if [ $INSIDE = 1 ]; then echo "$out" | grep -q "device lists from .*inside the image"; ok $? "the device's lists were read out of the image's own system part"
  cmp -s <(dd if="$IMG" bs=1M skip=17 status=none) <(dd if="$O" bs=1M skip=17 status=none); ok $? "the system part is the same to the byte"; fi
# the console agrees: panel.py, given this BOOT with r36-panel-ok taken away, finds everything right and writes the same r36-panel-ok
if python3 -c "import os,sys;sys.exit(0 if hasattr(os,'sync') else 1)"; then
  B="$T/boot"; mkdir -p "$B/extlinux" "$B/dtb"; for f in extlinux good factory; do boot "$O" extlinux/$f.conf > "$B/extlinux/$f.conf"; done; boot "$O" r36-board.json > "$B/r36-board.json"; for d in $ONE $TWO $THREE $FOUR; do boot "$O" dtb/$d > "$B/dtb/$d"; done
  mkdir -p "$T/bin"; printf '#!/bin/sh\necho "$*" >> %s/asked\n' "$T" > "$T/bin/systemctl"; chmod +x "$T/bin/systemctl"
  R36_BOOT="$B" R36_DEVICE="$T/device.json" R36_PANEL_WAIT=0 PATH="$T/bin:$PATH" python3 -B "$PANEL" > "$T/panel.out" 2>&1; rc=$?
  [ $rc = 0 ] && [ "$(cat "$B/r36-panel-ok")" = "$TWO app" ] && [ ! -e "$T/asked" ] && grep -q "named by the app" "$T/panel.out"; ok $? "panel.py reads this r36-board.json as a board the app is sure of: nothing to put right, the same r36-panel-ok, no restart"
  for f in "$B"/extlinux/*.conf "$B"/dtb/*.dtb "$B"/r36-*; do rm -f "$f"; done; rmdir "$B/extlinux" "$B/dtb" "$B"; rm -f "$T/bin/systemctl" "$T/panel.out"; rmdir "$T/bin"
else echo "(not Linux: panel.py is not run on what board-card.sh wrote)"; fi

# ---- 2. a board file's name; the out image named; in place; again
out=$(bash "$BC" "$IMG" $THREE "$T/three.img" 2>&1); rc=$?
[ $rc = 0 ] && [ "$(fdts "$T/three.img")" = "$THREE $THREE $THREE $THREE $THREE $THREE " ] && boot "$T/three.img" r36-board.json | grep -q '"kind": "kind-three-new"' && [ "$(boot "$T/three.img" r36-panel-ok)" = "$THREE app" ]; ok $? "a board file's name, one of \"more_boards\": the same edits, and the kind that names it is written down  $( [ $rc = 0 ] || echo "$out" | tail -2)"
out=$(bash "$BC" "$IMG" $ONE "$T/one.img" 2>&1); rc=$?
[ $rc = 0 ] && boot "$T/one.img" r36-board.json | grep -q '"kind": null' && [ "$(boot "$T/one.img" extlinux/extlinux.conf)" = "$(boot "$IMG" extlinux/extlinux.conf)" ] && [ "$(boot "$T/one.img" r36-panel-ok)" = "$ONE app" ]; ok $? "the board file the image names already, in no kind: start files untouched, r36-board.json with no kind, r36-panel-ok"
cp "$IMG" "$T/mine.img"; printf 'read\n' > "$T/left"; for f in r36-panel-read r36-panel-try r36-board-result.json r36-board-log.txt; do mcopy -i "$T/mine.img@@$AT" "$T/left" ::$f; done
out=$(bash "$BC" "$T/mine.img" kind-two "$T/mine.img" 2>&1); rc=$?
[ $rc = 0 ] && [ "$(fdts "$T/mine.img")" = "$TWO $TWO $TWO $TWO $TWO $TWO " ] && [ ! -e "$T/mine-kind-two.img" ]; ok $? "OUT the same file as IMAGE: that file itself is edited  $( [ $rc = 0 ] || echo "$out" | tail -2)"
left=0; for f in r36-panel-read r36-panel-try r36-board-result.json r36-board-log.txt; do boot "$T/mine.img" $f >/dev/null && left=1; done; ok $left "what an earlier first start left on a used card (the reading mark, the count, the result, the log) is taken off"
S1=$(sum "$T/mine.img"); out=$(bash "$BC" "$T/mine.img" kind-two "$T/mine.img" 2>&1); rc=$?
[ $rc = 0 ] && [ "$(fdts "$T/mine.img")" = "$TWO $TWO $TWO $TWO $TWO $TWO " ] && [ "$(boot "$T/mine.img" r36-panel-ok)" = "$TWO app" ]; ok $? "run a second time on its own result: the same card"
out=$(bash "$BC" "$T/mine.img" $THREE "$T/mine.img" 2>&1); rc=$?
[ $rc = 0 ] && [ "$(fdts "$T/mine.img")" = "$THREE $THREE $THREE $THREE $THREE $THREE " ] && [ "$(boot "$T/mine.img" r36-panel-ok)" = "$THREE app" ] && boot "$T/mine.img" r36-board.json | grep -q "\"dtb\": \"$THREE\""; ok $? "a card made for one board made over for another: all of it follows"

# ---- 3. what it refuses (each: an error, the reason in words, no image made, the image given untouched)
refuses() { # what, the words wanted, then board-card's own arguments
  local what=$1 want=$2; shift 2; local before; before=$(ls "$T" | sort | sha256sum); out=$(bash "$BC" "$@" 2>&1); rc=$?
  [ $rc != 0 ] && echo "$out" | grep -q -- "$want" && [ "$(ls "$T" | sort | sha256sum)" = "$before" ] && [ "$(sum "$IMG")" = "$S0" ]; ok $? "refused: $what  ($(echo "$out" | tail -1 | cut -c1-150))"; }
refuses "a kind that cannot run this system, with the reason" "another main chip (Allwinner A33)" "$IMG" kind-other-chip
refuses "a kind with no board file yet" "no board file yet" "$IMG" kind-no-file
refuses "a kind nobody knows" 'no kind "kind-nowhere"' "$IMG" kind-nowhere
refuses "a kind whose board file is not in the image's BOOT/dtb" "is not in this image's BOOT/dtb" "$IMG" kind-not-on-card
refuses "a board file that is not in the image's BOOT/dtb" "is not in this image's BOOT/dtb" "$IMG" rk3326-nowhere.dtb
refuses "a board file on BOOT/dtb but in neither \"panels\" nor \"more_boards\"" 'neither "panels" nor "more_boards"' "$IMG" kind-four-unlisted
refuses "the same by its file name" 'neither "panels" nor "more_boards"' "$IMG" $FOUR
refuses "a kind of the other card line" "uses the r36-ultra card" "$IMG" kind-ultra
refuses "a name that is a path" "not a board file name" "$IMG" ../x/$TWO
refuses "an OUT that is there already" "is there already" "$IMG" kind-two "$T/three.img"
refuses "an image that is not there" "no such image" "$T/none.img" kind-two
cp "$IMG" "$T/noext.img"; mdel -i "$T/noext.img@@$AT" ::extlinux/extlinux.conf; S2=$(sum "$T/noext.img")
refuses "an image whose BOOT has no extlinux/extlinux.conf" "no extlinux/extlinux.conf" "$T/noext.img" kind-two; [ "$(sum "$T/noext.img")" = "$S2" ]; ok $? "and that image is left as it was"
cp "$IMG" "$T/short.img"; head -c 12 "$T/$TWO" > "$T/half"; mcopy -i "$T/short.img@@$AT" -o "$T/half" ::dtb/$TWO; S3=$(sum "$T/short.img")
refuses "a board file that is cut short in the image" "is not whole in this image's BOOT/dtb" "$T/short.img" kind-two; [ "$(sum "$T/short.img")" = "$S3" ]; ok $? "and that image is left as it was"
mdel -i "$T/short.img@@$AT" ::extlinux/good.conf ::extlinux/factory.conf; mcopy -i "$T/short.img@@$AT" -o "$T/$TWO" ::dtb/$TWO
out=$(bash "$BC" "$T/short.img" kind-two "$T/old.img" 2>&1); rc=$?; [ $rc = 0 ] && [ "$(fdts "$T/old.img")" = "$TWO $TWO " ] && [ "$(boot "$T/old.img" r36-panel-ok)" = "$TWO app" ] && ! boot "$T/old.img" extlinux/good.conf >/dev/null; ok $? "an image with no good.conf and no factory.conf: the one start file there is follows, none is made up  $( [ $rc = 0 ] || echo "$out" | tail -2)"
head -c 4096 /dev/zero > "$T/blank.img"; refuses "a file with no partition table" "no partition table" "$T/blank.img" kind-two
printf '\xfd7zXZ\0\0\0\0\0' > "$T/packed.img.xz"; refuses "a packed image" "unpack it first" "$T/packed.img.xz" kind-two
out=$(KINDS="$T/no-kinds.json" bash "$BC" "$IMG" kind-two 2>&1); rc=$?; [ $rc != 0 ] && echo "$out" | grep -q "no table of kinds"; ok $? "refused: a kind's id with no table of kinds"
out=$(KINDS="$T/no-kinds.json" bash "$BC" "$IMG" $TWO "$T/nokinds.img" 2>&1); rc=$?; [ $rc = 0 ] && boot "$T/nokinds.img" r36-board.json | grep -q '"kind": null'; ok $? "a board file's name needs no table of kinds"
# ---- 4. where the device's lists come from
printf '{"id": "r36s", "name": "R36S", "panels": ["%s"]}\n' "$ONE" > "$T/narrow.json"
out=$(DEVICE_JSON="$T/narrow.json" bash "$BC" "$IMG" kind-two "$T/narrow.img" 2>&1); rc=$?; [ $rc != 0 ] && echo "$out" | grep -q 'neither "panels" nor "more_boards"' && [ ! -e "$T/narrow.img" ]; ok $? "DEVICE_JSON given: its lists count (a board file outside them is refused)"
out=$(bash "$BC" 2>&1); rc=$?; [ $rc = 2 ] && echo "$out" | grep -q "board-card.sh IMAGE KIND_OR_BOARD_FILE"; ok $? "no arguments: how to use it"

for f in card.img card-kind-two.img three.img one.img mine.img noext.img short.img old.img half nokinds.img blank.img packed.img.xz p2.img kinds.json device.json narrow.json left README.txt Image extlinux.conf good.conf factory.conf $ONE $TWO $THREE $FOUR sys/etc/r36/device.json; do rm -f "$T/$f"; done
rmdir "$T/sys/etc/r36" "$T/sys/etc" "$T/sys" 2>/dev/null; rmdir "$T" 2>/dev/null || echo "(left behind: $T)"
echo "board card: $((n - bad)) passed, $bad failed"; [ $bad = 0 ]
