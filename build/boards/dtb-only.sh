#!/bin/bash
# Checked-against: build/r36s-image/build-boot.sh (kernel tarball, the patch order, the fork's dts folder, our own series, "make rockchip/<n>.dtb
# DTC_FLAGS=-@"), build/card-from-source.sh (a device folder's own .dts; lock-dtb.sh on the base card), build/patch-image.sh lines 268 to 343 at
# 8e198ef (the board-file steps of a device's card, "more_boards" included), Linux 6.12.79 scripts/Makefile.dtbs (cmd_dtc, dtc_cpp_flags) and scripts/dtc/Makefile, and the
# board files read off four card images (0.3.0 and 0.3.6.2 R36S, 0.3.10-TEST4 and 0.3.13.1 R36 Ultra). 28 Dec 2026.
#
# dtb-only.sh: every RK3326 board file (device tree, .dtb) of the R36S card, from the same sources as build-boot.sh, WITHOUT the kernel build,
# without Docker and without root. A first run takes about two minutes on a small computer, a later one well under a minute.
#   bash dtb-only.sh <work folder> <output folder> [<folder of extra .dts/.dtsi>] [<AveyondFly/distribution_rocknix commit>]
# Needs: bash, gcc (as the preprocessor and to build dtc), python3, curl, tar, xz, patch, sha256sum; flex, bison, m4, fdtput, fdtget (when
# they are not installed and apt-get and dpkg are there, their packages are downloaded and unpacked into the work folder: no root).
# Out:   raw/        as compiled: what build-boot.sh leaves in out/dtb
#        base/       after lock-dtb.sh: what the base card carries
#        <device>/   after the board-file steps patch-image.sh runs for devices/<device> (its values from device.json)
#        each with LIST.txt (name, bytes, sha256, model); PATCHES.txt (every patch: applied, applied in part, skipped), TOOLS.txt, WARNINGS.txt
# Settings (environment), each as patch-image.sh has it:
#   AS_CARD=1     the two settings the shipped cards were made with (proved byte for byte, see README.md): EMMC_READ=1 and SKIP_OURS = the patches
#                 kernel-patches/HELD keeps out of the shipped kernel that touch a board file (today: 0001-px30-gpu-energy-model.patch)
#   EMMC_READ=1   the device's own screen trees see the built-in storage (the 0.3.6.2 and 0.3.13.1 cards were made with it); default 0
#   CPU_GRADE=0   no voltage rows L1 to L3 (a card whose kernel has no px30 grade driver); default 1, as today's kernel
#   SKIP_OURS="0001-px30-gpu-energy-model.patch ..."   leave these of our own kernel-patches/linux out (kernel-patches/HELD); default none
#   BATTERY_STEP=0 CRASH_STEP=0   leave battery-dtb.sh (0.3.7) or crash-dtb.sh (0.3.10) out: only to compare with a card made before them; default 1
#   DEVICES="r36s r36-ultra"   default: every devices/<id> whose first screen tree is in the compiled set
# The work folder is never emptied by this script. A tree is kept per set of sources (tree-<hash>) and used again; the downloads are kept.
set -euo pipefail
[ $# -ge 2 ] || { sed -n '2,25p' "$0"; exit 2; }
mkdir -p "$1" "$2"; W=$(cd "$1" && pwd); OUT=$(cd "$2" && pwd); EXTRA=${3:-}; AVF=${4:-c371e7c542ba29cfedb5ce4a8fabf618cb284c8e}
HERE=$(cd "$(dirname "$0")" && pwd); T=$HERE/../r36s-image; DEVS=$HERE/../../devices
KV=6.12.79; KSUM=4bfa751f33de2a5d7ecb4ff964743a027fc726a2225a76a18f92f0582aa0790b   # (kernel.org sha256sums.asc; the same sum is in BOOT/licences/SOURCES.txt of every card)
[ -d "$T/kernel-patches/linux" ] || { echo "dtb-only: no $T/kernel-patches/linux (run it from the OS repo: build/boards/dtb-only.sh)"; exit 1; }
[ -z "$EXTRA" ] || { [ -d "$EXTRA" ] && EXTRA=$(cd "$EXTRA" && pwd); } || { echo "dtb-only: no folder $EXTRA"; exit 1; }
export LC_ALL=C
mkdir -p "$W/dl" "$W/debs" "$W/pkg"

# ---- tools without root
P=$W/pkg; NEED=
for t in flex bison m4; do command -v $t >/dev/null 2>&1 || [ -x "$P/usr/bin/$t" ] || NEED="$NEED $t"; done
command -v fdtput >/dev/null 2>&1 || [ -x "$P/usr/bin/fdtput" ] || NEED="$NEED device-tree-compiler libfdt1"
if [ -n "$NEED" ]; then
  command -v apt-get >/dev/null 2>&1 && command -v dpkg >/dev/null 2>&1 || { echo "dtb-only: install these, or run where apt-get and dpkg are:$NEED"; exit 1; }
  echo "== tools: downloading$NEED (unpacked into $P, nothing installed)"
  ( cd "$W/debs" && apt-get download $NEED >/dev/null )
  for d in "$W"/debs/*.deb; do dpkg -x "$d" "$P"; done
fi
export PATH="$P/usr/bin:$PATH"
MA=$(gcc -print-multiarch 2>/dev/null || true); export LD_LIBRARY_PATH="$P/usr/lib/$MA:$P/usr/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
[ ! -d "$P/usr/share/bison" ] || export BISON_PKGDATADIR="$P/usr/share/bison"
[ ! -x "$P/usr/bin/m4" ] || export M4="$P/usr/bin/m4"
for t in gcc python3 curl tar xz patch sha256sum flex bison fdtput fdtget; do command -v $t >/dev/null 2>&1 || { echo "dtb-only: needs $t"; exit 1; }; done

# ---- sources: the kernel tarball (checked) and the fork at the pinned commit
[ -s "$W/dl/linux-$KV.tar.xz" ] || { echo "== fetching linux-$KV.tar.xz"; curl -fsSL --retry 5 -o "$W/dl/linux-$KV.tar.xz.part" "https://cdn.kernel.org/pub/linux/kernel/v6.x/linux-$KV.tar.xz" && mv "$W/dl/linux-$KV.tar.xz.part" "$W/dl/linux-$KV.tar.xz"; }
[ -s "$W/dl/linux-$KV.sha256.ok" ] || { [ "$(sha256sum < "$W/dl/linux-$KV.tar.xz" | cut -c1-64)" = $KSUM ] || { echo "dtb-only: linux-$KV.tar.xz is not the file kernel.org lists ($KSUM)"; exit 1; }; echo $KSUM > "$W/dl/linux-$KV.sha256.ok"; }
[ -s "$W/dl/avf-$AVF.tar.gz" ] || { echo "== fetching the fork at $AVF"; curl -fsSL --retry 5 -o "$W/dl/avf-$AVF.tar.gz.part" "https://github.com/AveyondFly/distribution_rocknix/archive/$AVF.tar.gz" && mv "$W/dl/avf-$AVF.tar.gz.part" "$W/dl/avf-$AVF.tar.gz"; }
# only what a device tree is compiled from: the arm64 trees, the binding headers (and the one header they link to outside), the compiler's own source (kept as one small tar for the next tree)
PARTS=$W/dl/linux-$KV-dt-parts.tar
if [ ! -s "$PARTS" ]; then echo "== taking the device tree parts out of linux-$KV.tar.xz"
  mkdir -p "$W/parts-$$"; tar -C "$W/parts-$$" -xJf "$W/dl/linux-$KV.tar.xz" linux-$KV/arch/arm64/boot/dts linux-$KV/include/dt-bindings linux-$KV/scripts/dtc linux-$KV/scripts/Makefile.dtbs linux-$KV/include/uapi/linux/input-event-codes.h linux-$KV/COPYING linux-$KV/LICENSES
  tar -C "$W/parts-$$" -cf "$PARTS.part" linux-$KV && mv "$PARTS.part" "$PARTS"; fi
SA=$W/src/avf-$AVF
if [ ! -f "$SA/.ready" ]; then mkdir -p "$SA"
  tar -C "$SA" --strip-components=1 -xzf "$W/dl/avf-$AVF.tar.gz" --wildcards '*/projects/ROCKNIX/packages/linux/patches/*' '*/projects/ROCKNIX/devices/RK3326/patches/linux/*' '*/projects/ROCKNIX/devices/RK3326/linux/dts/*' '*/LICENSE*' '*/licenses/GPL*'
  touch "$SA/.ready"; fi
A=$SA/projects/ROCKNIX; D=$A/devices/RK3326
SKIP_OURS=${SKIP_OURS:-}
# AS_CARD=1: as the cards we ship are made: without those of our own patches that kernel-patches/HELD keeps out of the shipped kernel (only the
# ones that touch a board file matter here), and with the built-in storage readable in the device's own screen trees
if [ "${AS_CARD:-0}" = 1 ]; then EMMC_READ=1
  for h in $(sed -n 's#^linux/\([^ ]*\.patch\) .*#\1#p' "$T/kernel-patches/HELD"); do
    if grep -qE '^\+\+\+ b/(arch/arm64/boot/dts/|include/dt-bindings/|scripts/dtc/)' "$T/kernel-patches/linux/$h" 2>/dev/null; then SKIP_OURS="${SKIP_OURS:+$SKIP_OURS }$h"; fi; done
  echo "== as a card is made: EMMC_READ=1, left out (HELD): ${SKIP_OURS:-nothing}"; fi
OURS=$(for p in $(ls "$T"/kernel-patches/linux/*.patch | sort); do case " $SKIP_OURS " in *" $(basename "$p") "*) ;; *) echo "$p";; esac; done)

# ---- the tree: one per set of sources, named by what went into it
H=$( { echo "$KV $KSUM $AVF dt-parts-1"; sha256sum < "$W/dl/avf-$AVF.tar.gz"; for p in $OURS; do basename "$p"; sha256sum < "$p"; done; } | sha256sum | cut -c1-12)
K=$W/tree-$H/linux-$KV; PL=$W/tree-$H/PATCHES.txt
if [ ! -f "$W/tree-$H/.ready" ]; then echo "== tree $H: unpacking and patching"
  mkdir -p "$W/tree-$H/filtered"; tar -C "$W/tree-$H" -xf "$PARTS"
  { echo "# Patches in build-boot.sh's order. Kept: the parts under arch/arm64/boot/dts/, include/dt-bindings/ (with include/uapi/linux/input-event-codes.h, which it links to) and scripts/dtc/ (all a board file is made from)."
    echo "# applied = every file of the patch is such a part; applied-in-part = only those parts of it (the other files are listed); skipped = it touches none."
    echo "# kernel linux-$KV.tar.xz $KSUM; fork AveyondFly/distribution_rocknix $AVF (tarball sha256 $(sha256sum < "$W/dl/avf-$AVF.tar.gz" | cut -c1-64))"; } > "$PL"
  n=0
  # the order the distribution uses: mainline, device, then 6.12-LTS; then (after the fork's dts folder) our own series
  for step in "$A/packages/linux/patches/mainline" "$D/patches/linux" "$A/packages/linux/patches/6.12-LTS" DTS OURS; do
    if [ "$step" = DTS ]; then cp -a "$D/linux/dts/." "$K/arch/arm64/boot/dts/"; echo "copied-over projects/ROCKNIX/devices/RK3326/linux/dts ($(ls "$D/linux/dts/rockchip" | wc -l) files in rockchip/)" >> "$PL"; continue; fi
    if [ "$step" = OURS ]; then LIST=$OURS; for s in $SKIP_OURS; do echo "left-out-by-SKIP_OURS kernel-patches/linux/$s" >> "$PL"; done; else LIST=$(ls "$step"/*.patch | sort); fi
    for p in $LIST; do n=$((n + 1)); F=$W/tree-$H/filtered/$(printf '%03d' $n)-$(basename "$p")
      S=$(python3 - "$p" "$F" <<'PY'
import re, sys
src, dst = sys.argv[1], sys.argv[2]
keep = re.compile(rb'^(arch/arm64/boot/dts/|include/dt-bindings/|scripts/dtc/|scripts/Makefile\.dtbs$|include/uapi/linux/input-event-codes\.h$)')
lines = open(src, 'rb').read().split(b'\n')
sections, cur, i = [], None, 0          # a section = the lines of one file's change
hunk = re.compile(rb'^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@')
def path_of(sec):
    paths = []
    for l in sec:
        if l.startswith(b'@@ '): break
        m = re.match(rb'^diff --git a/(\S+) b/(\S+)', l)
        if m: paths += [m.group(1), m.group(2)]
        m = re.match(rb'^(?:---|\+\+\+) (\S+)', l)
        if m and m.group(1) != b'/dev/null': paths.append(m.group(1).split(b'/', 1)[1] if b'/' in m.group(1) else m.group(1))
        m = re.match(rb'^rename (?:from|to) (\S+)', l)
        if m: paths.append(m.group(1))
    return paths
while i < len(lines):
    l = lines[i]
    if l.startswith(b'diff --git '):
        cur = [l]; sections.append(cur); i += 1; continue
    if l.startswith(b'--- ') and i + 1 < len(lines) and lines[i + 1].startswith(b'+++ '):
        if cur is None or any(x.startswith(b'+++ ') for x in cur):
            cur = []; sections.append(cur)
        cur += [l, lines[i + 1]]; i += 2; continue
    m = hunk.match(l)
    if m and cur is not None:
        old = int(m.group(2)) if m.group(2) is not None else 1
        new = int(m.group(4)) if m.group(4) is not None else 1
        cur.append(l); i += 1
        while (old > 0 or new > 0) and i < len(lines):
            h = lines[i]; c = h[:1]
            if c == b'-': old -= 1
            elif c == b'+': new -= 1
            elif c == b'\\': pass
            else: old -= 1; new -= 1
            cur.append(h); i += 1
        if i < len(lines) and lines[i].startswith(b'\\'): cur.append(lines[i]); i += 1
        continue
    if cur is not None and not any(x.startswith(b'@@ ') for x in cur): cur.append(l)   # extended header lines (index, mode, rename)
    i += 1
kept, dropped = [], []
for s in sections:
    ps = path_of(s)
    (kept if any(keep.match(p) for p in ps) else dropped).append((s, ps))
open(dst, 'wb').write(b''.join(b'\n'.join(s) + b'\n' for s, _ in kept))
names = lambda L: ' '.join(sorted({(ps[-1] if ps else b'?').decode() for _, ps in L}))
if not kept: print('skipped\t-\t' + names(dropped))
elif not dropped: print('applied\t' + names(kept) + '\t-')
else: print('applied-in-part\t' + names(kept) + '\tnot taken: ' + names(dropped))
PY
)
      case "$S" in skipped*) ;; *) patch -d "$K" -p1 -s -N < "$F" || { echo "PATCH FAILED $p"; exit 1; };; esac
      printf '%s\t%s\t%s\n' "${S%%$'\t'*}" "${p#$SA/}" "${S#*$'\t'}" | sed "s#$T/#build/r36s-image/#" >> "$PL"
    done
  done
  # the compiler: the kernel's own scripts/dtc, as kbuild builds it (no YAML)
  DS=$K/scripts/dtc; DB=$W/tree-$H/dtc-build; mkdir -p "$DB"
  flex -o "$DB/dtc-lexer.lex.c" "$DS/dtc-lexer.l"; bison -o "$DB/dtc-parser.tab.c" --defines="$DB/dtc-parser.tab.h" -t -l "$DS/dtc-parser.y"
  gcc -O2 -w -DNO_YAML -I"$DS" -I"$DS/libfdt" -I"$DB" -o "$DB/dtc" "$DS"/dtc.c "$DS"/flattree.c "$DS"/fstree.c "$DS"/data.c "$DS"/livetree.c "$DS"/treesource.c "$DS"/srcpos.c "$DS"/checks.c "$DS"/util.c "$DB/dtc-lexer.lex.c" "$DB/dtc-parser.tab.c"
  touch "$W/tree-$H/.ready"
fi
DTC=$W/tree-$H/dtc-build/dtc; R=$K/arch/arm64/boot/dts/rockchip; IP=$K/scripts/dtc/include-prefixes
cp "$PL" "$OUT/PATCHES.txt"
{ echo "dtc (the kernel's own scripts/dtc of linux-$KV, built here): $("$DTC" --version)"; echo "fdtput, fdtget (the after-steps): $(fdtput --version 2>&1 | head -1) from $(command -v fdtput)"
  echo "preprocessor: $(gcc --version | head -1)"; echo "$(flex --version | head -1); $(bison --version | head -1)"; echo "tree: $W/tree-$H"; } > "$OUT/TOOLS.txt"

# ---- compile, as kbuild's cmd_dtc with DTC_FLAGS=-@ (the preprocessor, then dtc; warning switches change no byte)
mkdir -p "$OUT/raw" "$OUT/tmp"; : > "$OUT/WARNINGS.txt"; FAILED=0; N=0
for f in "$D"/linux/dts/rockchip/rk3326-*.dts ${EXTRA:+"$EXTRA"/*.dts}; do [ -f "$f" ] || continue; n=$(basename "${f%.dts}")
  case "$f" in "$D"/*) SRC=$R/$n.dts; XI=;; *) SRC=$f; XI="-I$R"; echo "extra board file: $n (from $EXTRA)";; esac
  if gcc -E -Wp,-MMD,"$OUT/tmp/$n.d" -nostdinc $XI -I"$IP" -undef -D__DTS__ -x assembler-with-cpp -o "$OUT/tmp/$n.dts.tmp" "$SRC" 2>> "$OUT/WARNINGS.txt" &&
     "$DTC" -o "$OUT/raw/$n.dtb" -b 0 -i"$(dirname "$SRC")/" ${XI:+-i"$R/"} -i"$IP" -@ "$OUT/tmp/$n.dts.tmp" 2>> "$OUT/WARNINGS.txt"; then N=$((N + 1))
  else echo "DTB FAILED $n"; FAILED=$((FAILED + 1)); rm -f "$OUT/raw/$n.dtb"; fi
done
# nothing a tree was made from may lie outside the parts taken (a header from elsewhere would mean a part is missing)
cat "$OUT"/tmp/*.d | tr ' \\' '\n\n' | grep -E '^/' | sort -u | grep -v -E "^($K/arch/arm64/boot/dts/|$K/include/dt-bindings/|$K/include/uapi/linux/input-event-codes\.h|$K/scripts/dtc/include-prefixes/${EXTRA:+|$EXTRA/})" > "$OUT/tmp/outside.txt" || true
[ ! -s "$OUT/tmp/outside.txt" ] || { echo "dtb-only: a tree reads a file outside the parts taken:"; head -5 "$OUT/tmp/outside.txt"; exit 1; }
echo "== compiled $N board files ($FAILED failed), $(grep -c -i warning "$OUT/WARNINGS.txt" || true) compiler warnings in WARNINGS.txt"

# ---- the base card's step, then each device's (patch-image.sh, the same order and words)
mkdir -p "$OUT/base"; cp "$OUT"/raw/*.dtb "$OUT/base/"; bash "$T/lock-dtb.sh" "$OUT/base" | tail -1
DEVICES=${DEVICES:-$(for j in "$DEVS"/*/device.json; do python3 -c "import json,sys,os;d=json.load(open(sys.argv[1]));p=d.get('panels') or [''];print(d['id'] if os.path.isfile(os.path.join(sys.argv[2],p[0])) else '')" "$j" "$OUT/raw"; done)}
for DEV in $DEVICES; do J=$DEVS/$DEV/device.json; O=$OUT/$DEV; mkdir -p "$O"; cp "$OUT"/base/*.dtb "$O/"; echo "== $DEV"
  PANELS=$(python3 -c "import json,sys;print(' '.join(json.load(open(sys.argv[1]))['panels']))" "$J")
  # (8e198ef) "more_boards": board files of kinds not yet seen on a real console: the charging cap below and no other edit of the device's own
  MORE=$(python3 -c "import json,sys;d=json.load(open(sys.argv[1]));print(' '.join(x for x in d.get('more_boards', []) if x not in d['panels']))" "$J")
  bash "$T/lock-dtb.sh" "$O" | tail -1
  BATENV=$(python3 -c "import json,sys;b=json.load(open(sys.argv[1])).get('battery') or {};print(' '.join('%s=%d' % (e, b[k]) for e, k in (('BAT_VMIN_UV', 'voltage-min-design-microvolt'), ('BAT_FULL_UAH', 'charge-full-design-microamp-hours'), ('BAT_VMAX_UV', 'voltage-max-design-microvolt')) if k in b))" "$J")
  [ "${BATTERY_STEP:-1}" != 1 ] || env $BATENV bash "$T/battery-dtb.sh" "$O" | tail -2
  [ "${CRASH_STEP:-1}" != 1 ] || CRASH_MEMORY=$(python3 -c "import json,sys;print(0 if json.load(open(sys.argv[1])).get('crash_memory') is False else 1)" "$J") bash "$T/crash-dtb.sh" "$O"
  if [ "${EMMC_READ:-0}" = 1 ]; then for n in $(python3 -c "import json,sys;d=json.load(open(sys.argv[1]));print(' '.join(d.get('storage_read', d['panels'])))" "$J"); do [ -f "$O/$n" ] || { echo "no $n"; exit 1; }
      fdtput -t s "$O/$n" /mmc@ff390000 status okay; [ "$(fdtget -t s "$O/$n" /mmc@ff390000 status)" = okay ] || { echo "eMMC not opened in $n"; exit 1; }; done; echo "built-in storage visible (read only) in the device's screen trees"; fi
  CUA=$(python3 -c "import json,sys;print(json.load(open(sys.argv[1])).get('charge_ua',''))" "$J")
  if [ -n "$CUA" ]; then for n in $PANELS $MORE; do [ -f "$O/$n" ] || continue; fdtget "$O/$n" /battery constant-charge-current-max-microamp >/dev/null 2>&1 || continue
      fdtput -t u "$O/$n" /battery constant-charge-current-max-microamp $CUA; done; echo "charging at most $CUA uA"; fi
  for n in $PANELS; do [ -f "$O/$n" ] || continue; fdtget "$O/$n" /opp-table-0/opp-1008000000 opp-hz >/dev/null 2>&1 || continue
    for o in 408000000:950000 600000000:950000 816000000:1050000; do X=/opp-table-0/opp-${o%%:*}; fdtput -c "$O/$n" $X; fdtput -t u "$O/$n" $X opp-hz 0 ${o%%:*}; fdtput -t u "$O/$n" $X opp-microvolt ${o#*:} ${o#*:} 1350000; fdtput -t u "$O/$n" $X clock-latency-ns 40000; done
    [ "${CPU_GRADE:-1}" != 1 ] || bash "$T/cpu-grade-dtb.sh" "$O/$n" >/dev/null; done; echo "processor low steps 408, 600, 816 MHz in the screen trees (voltage rows by grade: ${CPU_GRADE:-1})"
  for n in $PANELS; do [ -f "$O/$n" ] || continue; fdtget "$O/$n" /mmc@ff380000/wifi@1 interrupts >/dev/null 2>&1 || continue
    PH=$(fdtget "$O/$n" /i2c@ff180000/pmic@20 phandle) || { echo "no rk817 phandle in $n"; exit 1; }
    fdtput -t u "$O/$n" /sdio-pwrseq clocks $PH 1; fdtput -t s "$O/$n" /sdio-pwrseq clock-names ext_clock; fdtput -t u "$O/$n" /sdio-pwrseq post-power-on-delay-ms 200
    fdtput -t u "$O/$n" /mmc@ff380000/wifi@1 interrupts 1 1; echo "Wi-Fi tree as k612: $n"; done
  for n in $PANELS; do [ -f "$O/$n" ] || continue; fdtget "$O/$n" /retrogame_joypad_s2_f1 button-adc-deadzone >/dev/null 2>&1 || continue
    fdtput -t u "$O/$n" /retrogame_joypad_s2_f1 poll-interval 4; echo "pad poll every 4 ms: $n"; done
  for n in $PANELS; do [ -f "$O/$n" ] || continue; case "$(fdtget "$O/$n" / model 2>/dev/null)" in *R36Ultra*) ;; *) continue;; esac
    DTS=$("$DTC" -I dtb -O dts -q "$O/$n") || { echo "dtc cannot read $n"; exit 1; }
    grep -q '"r36ultra,led"' <<< "$DTS" && { echo "stick lights node already in $n"; continue; }
    G0=$(fdtget "$O/$n" /pinctrl/gpio@ff040000 phandle) && PN=$(fdtget "$O/$n" /pinctrl/pcfg-pull-none phandle) || { echo "no gpio0 or pcfg-pull-none phandle in $n"; exit 1; }
    grep -qE "gpios = <$(printf '0x%x' $G0) 0x0(b|c) " <<< "$DTS" && { echo "GPIO0_B3/B4 already used in $n: no stick lights node"; exit 1; }
    NP=$(( $(sed -n 's/.*phandle = <\(0x[0-9a-f]*\)>.*/\1/p' <<< "$DTS" | sort -u | while read h; do echo $((h)); done | sort -n | tail -1) + 1 ))
    cp "$O/$n" "$O/$n.before-led"
    fdtput -p -c "$O/$n" /pinctrl/joyled/joyled-pins && fdtput -t u "$O/$n" /pinctrl/joyled/joyled-pins rockchip,pins 0 11 0 $PN 0 12 0 $PN && fdtput -t u "$O/$n" /pinctrl/joyled/joyled-pins phandle $NP &&
    fdtput -c "$O/$n" /joyleds && fdtput -t s "$O/$n" /joyleds compatible r36ultra,led && fdtput -t u "$O/$n" /joyleds pulse-gpios $G0 11 0 && fdtput -t u "$O/$n" /joyleds irq-gpios $G0 12 0 &&
    fdtput -t s "$O/$n" /joyleds pinctrl-names default && fdtput -t u "$O/$n" /joyleds pinctrl-0 $NP && fdtput -t s "$O/$n" /joyleds status okay || { echo "stick lights node edit failed in $n"; exit 1; }
    echo "stick lights node: $n (pins phandle $NP); the unedited tree is $n.before-led"; done
done

# ---- the lists
for S in raw base $DEVICES; do python3 - "$OUT/$S" <<'PY'
import hashlib, os, struct, sys
d = sys.argv[1]
def model(b):
    try:
        if struct.unpack_from('>I', b, 0)[0] != 0xD00DFEED: return ''
        st, ss = struct.unpack_from('>II', b, 8); p, depth = st, 0
        while True:
            t = struct.unpack_from('>I', b, p)[0]; p += 4
            if t == 1: p = (b.index(b'\0', p) + 4) & ~3; depth += 1
            elif t == 2:
                depth -= 1
                if depth <= 0: return ''
            elif t == 3:
                ln, no = struct.unpack_from('>II', b, p); p += 8; v = b[p:p + ln]; p = (p + ln + 3) & ~3
                if depth == 1 and b[ss + no:b.index(b'\0', ss + no)] == b'model': return v.rstrip(b'\0').decode('utf-8', 'replace')
            elif t != 4: return ''
    except Exception: return ''
rows = []
for n in sorted(os.listdir(d)):
    if n == 'LIST.txt': continue
    b = open(os.path.join(d, n), 'rb').read(); rows.append('%s\t%d\t%s\t%s' % (n, len(b), hashlib.sha256(b).hexdigest(), model(b)))
open(os.path.join(d, 'LIST.txt'), 'w', newline='').write('# name\tbytes\tsha256\tmodel\n' + '\n'.join(rows) + '\n')
print('%s: %d files' % (d, len(rows)))
PY
done
echo "== done: $OUT (raw, base,$(printf ' %s' $DEVICES)); patches in PATCHES.txt, tools in TOOLS.txt"
[ "$FAILED" = 0 ]
