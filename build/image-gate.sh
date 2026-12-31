#!/bin/bash
# THE READ-BACK GATE on a finished card image, run by patch-image.sh (after BOOT is written back and the .zst made) and by check-image.sh.
#   bash build/image-gate.sh IMAGE [CHECKED_P2]
# Every partition is read back out of the image itself: p2 (the system drive) and p4 when the image has one (A/B images) get
# e2fsck -fn, p1 (BOOT) and p3 (R36GAMES, when there) fsck.fat -n; with CHECKED_P2 (the copy patch-image.sh checked clean) p2 must be byte for byte the same; and
# IMAGE.zst and IMAGE.xz, when there, pass zstd -t / xz -t and are decompressed through a pipe to the image's sha256. Any failure: "NOT SHIPPED", exit 1.
# PUBLIC=1 (a card for anyone): every text file under /opt, /etc, /home and /usr/local on p2 (and p4) is read in place with debugfs
# (no copy) and must hold none of PRIVATE: home LAN addresses (192.168.x but the 192.168.77.x local play net), private VPN
# 100.64-127.x.x, home folders. Names of people and machines are yours to add: PRIVATE_EXTRA below.
# Comment lines of stock Debian files in /etc (access.conf, openssl.cnf examples) are not ours and are passed over.
#   bash build/image-gate.sh --gate-list OUT.json   the same PUBLIC rules as a list a console carries (Settings > Storage > Make a card
# for a friend runs them on the card it wrote, settings/storage.mjs gate): the address patterns as they are; each private word only as
# its length, rolling hash (h = h*257 + byte, 32 bits) and sha256; each private title only as its sha256 (a title ending in *: its start's length and sha256). No private word travels.
set -uo pipefail
# (25 Dec 2026) the words build/unused-clean.sh looks for in a whole card, unused space too: only what no Debian file holds. The first one is also the test's
# OURS is yours to change: the name of a computer, a home folder, a business. Nothing may stand behind it on its line: unused-clean.sh reads it from here
OURS='MY-PRIVATE-WORD|[a-z]+@my-build-computer'
PRIVATE='192\.168\.([0-9]|[1-6][0-9]|7[0-689]|[89][0-9]|1[0-9][0-9]|2[0-5][0-9])\.|(^|[^0-9.])100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.[0-9]{1,3}\.[0-9]{1,3}|/home/[a-z]+/|/Users/[A-Za-z]+/'
# (17 Dec: names that must never ship, kept OUT of git in PRIVATE_EXTRA, one word per line; each word is matched in any case)
PX=${PRIVATE_EXTRA:-$HOME/.config/r36os/private-words.txt}; if [ -f "$PX" ]; then while IFS= read -r w; do w=$(printf '%s' "$w" | tr -cd 'A-Za-z'); [ -n "$w" ] || continue
  ci=$(printf '%s' "$w" | sed 's/./[\U&\L&]/g'); PRIVATE="$PRIVATE|(^|[^A-Za-z])$ci([^A-Za-z]|$)"; done < "$PX"; fi
export SKIPEXT='\.(png|jpg|jpeg|webp|glb|gltf|bin|ogg|opus|wav|mp3|mp4|ttf|otf|woff2?|ko|so(\.[0-9.]+)?|node|zst|gz|xz|r36v|ktx2?|basis|wasm|dtb|img)$'; export ETCKEEP='^/etc/(r36|ultra|systemd|ssh|wpa_supplicant|hostapd|dnsmasq)'
if [ "${1:-}" = --gate-list ]; then OUT=$2; re=""; lit=""; ti=""; js() { printf '"%s"' "$(printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g')"; }
  while IFS= read -r a; do META='[][()\^$.*+?{}]'; if [[ $a =~ $META ]]; then re="$re${re:+,}$(js "$a")"
    else h=0; for ((i = 0; i < ${#a}; i++)); do printf -v c '%d' "'${a:i:1}"; h=$(( (h * 257 + c) & 0xFFFFFFFF )); done
      lit="$lit${lit:+,}[${#a},$h,\"$(printf '%s' "$a" | sha256sum | cut -d' ' -f1)\"]"; fi
  done < <(awk -v s="$PRIVATE" 'BEGIN{d=0; t=""; for (i=1;i<=length(s);i++){c=substr(s,i,1); if(c=="\\"){t=t c substr(s,i+1,1); i++; continue}
      if(c=="("||c=="[")d++; if(c==")"||c=="]")d--; if(c=="|"&&d==0){print t; t=""} else t=t c} print t}')
  # (a title ending in * is a family of names: its fixed start travels as [length, sha256], matched against the start of each name)
  while read -r t; do case "$t" in ""|"#"*) continue;; *\*) p=${t%\*}; case "$p" in *[][*?]*) echo "a private title pattern this list cannot carry: $t"; exit 1;; esac
      ti="$ti${ti:+,}[${#p},\"$(printf '%s' "$p" | sha256sum | cut -d' ' -f1)\"]"; continue;; *[][*?]*) echo "a private title pattern this list cannot carry: $t"; exit 1;; esac
    ti="$ti${ti:+,}\"$(printf '%s' "$t" | sha256sum | cut -d' ' -f1)\""; done < "$(dirname "$0")/private-titles.txt"
  printf '{"about":"image-gate.sh PUBLIC rules for a card a console writes","re":[%s],"lit":[%s],"titles":[%s],"skipExt":%s,"etcKeep":%s}\n' "$re" "$lit" "$ti" "$(js "$SKIPEXT")" "$(js "$ETCKEEP")" > "$OUT"
  grep -qE "$PRIVATE" "$OUT" && { echo "the gate list holds a private string"; exit 1; }; echo "gate list: $OUT"; exit 0; fi
I=$1; CK=${2:-}; mkdir -p "${GATE_TMP:=$HOME/r36os-build/scratch-gate}"; W=$(mktemp -d "$GATE_TMP/r36gate.XXXXXX"); trap "rm -f "$W"/p1 "$W"/p2 "$W"/p3 "$W"/p4 "$W"/*.txt; rmdir "$W" 2>/dev/null" EXIT; bad=0
no() { echo "NOT SHIPPED: $*"; bad=1; }
# walk the tree one level a debugfs run (ls -p: /inode/mode/uid/gid/name/size/), then one run cats every text-sized file; debugfs
# echoes each "debugfs: cat <path>" line, so awk knows which file a hit is in
private() { local n=$1 lv=$W/lv$n out=$W/files$n; : > $out; printf 'ls -p %s\n' /opt /etc /home /usr/local > $lv
  while [ -s $lv ]; do debugfs -f $lv $W/p$n 2>/dev/null | awk -F/ -v out=$out '/^debugfs: ls -p /{d=substr($0,16); next}
      NF>=7 && $6!="." && $6!=".." { p=(d=="/"?"":d) "/" $6
        if ($3 ~ /^0?40/) print "ls -p " p; else if ($3 ~ /^0?100/ && $7<4000000 && p !~ ENVIRON["SKIPEXT"]) print "cat " p >> out }' > $lv.next; mv $lv.next $lv; done
  debugfs -f $out $W/p$n 2>/dev/null | LC_ALL=C awk -v re="$PRIVATE" '/^debugfs: cat /{f=substr($0,14); s=FNR; next} f ~ /^\/etc\// && f !~ ENVIRON["ETCKEEP"] && /^[ \t]*#/ {next} $0 ~ re {c++; if (c<=40) print f ": line " FNR - s; h[f]=1}
      END{for (k in h) nf++; if (c) {print c " lines in " nf " files" > "/dev/stderr"; exit 1}}' > $W/priv$n.txt 2> $W/privn$n.txt \
    && echo "p$n: no private strings in /opt /etc /home /usr/local ($(wc -l < $out) text files read)" \
    || { distro $n; if [ -s $W/priv$n.txt ]; then cat $W/priv$n.txt; no "private string in p$n: $(wc -l < $W/priv$n.txt) lines in $(cut -d: -f1 $W/priv$n.txt | sort -u | wc -l) files"; else echo "p$n: no private strings of ours in /opt /etc /home /usr/local"; fi; }
  rm -f $lv $out $W/priv$n.txt $W/privn$n.txt; }
# (18 Dec, 0.3.7) a hit in a file that is byte for byte its Debian package's (the md5 dpkg keeps for it: Conffiles in its status file,
# or the package's .md5sums) is the distro's own text: Debian's /etc/openal/alsoft.conf names its jack audio backend. It is told,
# and dropped from the hits; a file we changed, or one dpkg does not know, still fails.
distro() { local n=$1 f m; debugfs -R "dump /var/lib/dpkg/status $W/dst$n" $W/p$n 2>/dev/null; : > $W/dkeep$n
  for f in $(cut -d: -f1 $W/priv$n.txt | sort -u); do m=$(debugfs -R "cat $f" $W/p$n 2>/dev/null | md5sum | cut -d' ' -f1)
    if grep -qE "^ $f $m( |$)" $W/dst$n 2>/dev/null || { for s in $(debugfs -R "ls /var/lib/dpkg/info" $W/p$n 2>/dev/null | tr -s ' ' '\n' | grep '\.md5sums$'); do debugfs -R "cat /var/lib/dpkg/info/$s" $W/p$n 2>/dev/null; done | grep -qxF "$m  ${f#/}"; }
    then echo "p$n: $f is Debian's own file byte for byte (dpkg md5 $m): its text is not ours"; else echo "$f" >> $W/dkeep$n; fi; done
  grep -F -f <(sed 's/$/: /' $W/dkeep$n) $W/priv$n.txt > $W/priv$n.k 2>/dev/null; mv $W/priv$n.k $W/priv$n.txt; rm -f $W/dst$n $W/dkeep$n; }
for t in e2fsck fsck.fat sfdisk blkid zstd xz mcopy strings; do command -v $t >/dev/null || { apt-get -qq update >/dev/null; apt-get -qq install -y e2fsprogs dosfstools fdisk util-linux zstd xz-utils mtools binutils >/dev/null; break; }; done
# (18 Dec, 0.3.7) a tool the gate needs and still lacks stops the gate as an error of the BUILD BOX, never as a list of card faults:
# apt failed in a network drop and the R36S gate reported fsck, Mesa, codec and sound faults that were only missing tools
# (18 Dec, 0.3.8) the splash renders: gcc builds ultra-splash for the loader frame, film_check.py plays films with numpy and compares with PIL
command -v gcc >/dev/null && python3 -c "import PIL, numpy" 2>/dev/null || { apt-get -qq update >/dev/null; apt-get -qq install -y gcc libc6-dev python3-pil python3-numpy >/dev/null; }
for t in e2fsck fsck.fat sfdisk blkid zstd xz mcopy strings debugfs md5sum; do command -v $t >/dev/null || { echo "GATE TOOLS MISSING: $t (apt install failed?): the card was not checked"; exit 2; }; done
command -v gcc >/dev/null && python3 -c "import PIL, numpy" 2>/dev/null || { echo "GATE TOOLS MISSING: gcc, python3-pil or python3-numpy (the splash renders): the card was not checked"; exit 2; }
part() { sfdisk -d "$I" | awk -F'[=,]' -v n="$1 :" 'index($0, n){gsub(/ /,"");print $2, $4}'; }
# (29 Dec 2026: zeros take no room, conv=sparse into a new file: 2 GB of the build box for one card, not 8.3)
fs() { local n=$1 S N; read S N < <(part $n) || return 1; [ -n "$S" ] || return 1; dd if="$I" of=$W/p$n bs=512 skip=$S count=$N conv=sparse status=none; blkid -p -o value -s TYPE $W/p$n 2>/dev/null || true; }
check() { local n=$1 t=$2; case "$t" in
  ext2|ext3|ext4) e2fsck -fn $W/p$n > $W/fsck$n.txt 2>&1 && echo "p$n $t clean: $(tail -1 $W/fsck$n.txt)" || { tail -5 $W/fsck$n.txt; no "p$n ($t) is not clean"; } ;;
  vfat) fsck.fat -n $W/p$n > $W/fsck$n.txt 2>&1 && echo "p$n vfat clean" || { tail -5 $W/fsck$n.txt; no "p$n (vfat) is not clean"; } ;;
  *) no "p$n has no file system we know (${t:-none found})" ;; esac; }
# (25 Dec 2026) none of our words anywhere on a public card, its unused space included (build/unused-clean.sh)
if [ "${PUBLIC:-0}" = 1 ]; then bash "$(dirname "$0")/unused-clean.sh" look "$I" || no "one of our words is on the card, in a file or in its unused space"; fi
T1=$(fs 1) || no "no p1 in the table"; [ $bad = 0 ] && check 1 "$T1"
T2=$(fs 2) || no "no p2 in the table"; [ -f $W/p2 ] && check 2 "$T2"
if [ -n "$CK" ] && [ -f $W/p2 ]; then cmp -s $W/p2 "$CK" && echo "p2 is the checked copy, byte for byte" || no "p2 in the image is not the copy that was checked"; fi
if T3=$(fs 3); then check 3 "$T3"; fi
# THE RK915 GATE (16 Dec: test7 Wi-Fi never started, the driver could not find its firmware): build/rk915-gate.py on R36 Ultra cards
if [ -f $W/p2 ] && debugfs -R "cat /etc/r36/device.json" $W/p2 2>/dev/null | grep -q '"id": *"r36-ultra"'; then [ "${RK915_FIRMWARE:-1}" = 0 ] && echo "built-in Wi-Fi: this card carries no RK915 firmware, so it is off until you add your own (build/rk915-firmware.sh)" || TMPDIR=$W python3 -B "$(dirname "$0")/rk915-gate.py" $W/p2 || no "the RK915 Wi-Fi driver would not find its firmware"; fi
# THE BOARD FILES LOCKED (17 Dec: 0.3.5 shipped the base image's unlocked trees; the USB port started as a host): every tree on BOOT
# has the port start as a device, its 5 V switched by the role (vbus-supply), and vcc_host never forced on
if [ -f $W/p1 ]; then command -v fdtget >/dev/null || apt-get -qq install -y device-tree-compiler >/dev/null 2>&1; mkdir -p $W/dtb
  mcopy -n -i $W/p1 '::dtb/*.dtb' $W/dtb/ 2>/dev/null; nd=0
  for f in $W/dtb/*.dtb; do [ -f "$f" ] || continue; nd=$((nd+1)); b=$(basename $f)
    [ "$(fdtget -t s $f /usb@ff300000 role-switch-default-mode 2>/dev/null)" = peripheral ] || no "board file $b: the USB port does not start as a device"
    # (usb-safety, 17 Dec) a tree with a host 5 V switch must hand it to the controller; a tree with none (the R36S family) has nothing to hand
    sw=; for n in vcc_host regulator-vcc-host vcc-host vbus_host vbus-host-regulator; do fdtget $f /$n compatible >/dev/null 2>&1 && { sw=$n; break; }; done
    if [ -n "$sw" ]; then [ "$(fdtget -t x $f /usb@ff300000 vbus-supply 2>/dev/null)" = "$(fdtget -t x $f /$sw phandle 2>/dev/null)" ] || no "board file $b: the USB port's vbus-supply is not $sw"; fi
    for n in vcc_host regulator-vcc-host vcc-host vbus_host vbus-host-regulator; do for q in regulator-always-on regulator-boot-on; do fdtget $f /$n $q >/dev/null 2>&1 && no "board file $b: $n $q"; done; done
    # (0.3.7) the battery gauge values (battery-dtb.sh): a tree with a battery node never says voltage-min-design 3.3 V again
    for c in $(fdtget -l $f / 2>/dev/null); do [ "$(fdtget $f /$c compatible 2>/dev/null)" = simple-battery ] || continue; nb=$((${nb:-0}+1))
      [ "$(fdtget -t u $f /$c voltage-min-design-microvolt)" = 3000000 ] && [ "$(fdtget -t u $f /$c charge-full-design-microamp-hours)" = 3124000 ] && [ "$(fdtget -t u $f /$c voltage-max-design-microvolt)" = 4200000 ] || no "board file $b: battery gauge values not 3.0 V / 3124 mAh / 4.2 V"; break; done; done
  # (23 Dec) the processor's voltage by grade: the rows in a board file and the kernel that picks one go together. A row is the maker's and never above the plain voltage
  ng=0; for f in $W/dtb/*.dtb; do [ -f "$f" ] || continue; fdtget "$f" /opp-table-0/opp-1008000000 opp-microvolt-L1 >/dev/null 2>&1 || continue; ng=$((ng+1))
    [ "$(for k in 1 2 3; do fdtget -t u "$f" /opp-table-0/opp-1008000000 opp-microvolt-L$k | cut -d' ' -f1; done | xargs)" = "1125000 1125000 1050000" ] || no "processor voltage rows are not the maker's in $(basename $f)"; done
  mcopy -n -i $W/p1 ::/Image $W/kgrade 2>/dev/null; kg=$(grep -c "px30 grade" $W/kgrade 2>/dev/null || true); rm -f $W/kgrade
  if [ "$ng" -gt 0 ] && [ "${kg:-0}" = 0 ]; then no "voltage rows on the board files but no kernel driver to pick one (kernel patch 0007)"; elif [ "$ng" = 0 ] && [ "${kg:-0}" != 0 ]; then no "the kernel grades the chip but no board file has rows (cpu-grade-dtb.sh)"; else echo "processor voltage by grade: $ng board files with rows"; fi
  [ $nd -gt 0 ] && echo "board files locked: $nd trees (port a device at start, 5 V by role; battery gauge 3.0 V / 3124 mAh / 4.2 V in ${nb:-0})" || no "no board files on BOOT"; rm -f $W/dtb/*.dtb; rmdir $W/dtb; fi
# THE LIGHTS GATE (17 Dec: the 0.3.4 Ultra tree had no stick lights node; the service ran and its writes failed in silence): build/lights-gate.py
if [ -f $W/p1 ] && [ -f $W/p2 ]; then python3 -B "$(dirname "$0")/lights-gate.py" $W/p1 $W/p2 || no "the R36 Ultra lights would not light (lights-gate.py)"; fi
# THE PILL LOADER (0.3.7: 0.3.5 and 0.3.6 shipped a splash binary with no pill loader and nothing said so; there was no progress on a real
# Ultra): the card's ultra-splash is the repo's (built from r36s-image/ultra-splash.c, whose loader frame splash-fb-check.sh renders and
# checks), it carries the loader (it reads /run/r36-stage and /run/r36-menu-up), and r36-splash.service runs it with R36_LOADER=1
if [ -f $W/p2 ]; then debugfs -R "dump /usr/local/bin/ultra-splash $W/us" $W/p2 >/dev/null 2>&1 < /dev/null
  SU=$(debugfs -R "cat /etc/systemd/system/r36-splash.service" $W/p2 2>/dev/null < /dev/null)
  if [ ! -s $W/us ]; then no "no /usr/local/bin/ultra-splash on the card"
  elif [ "$(sha256sum < $W/us | cut -d' ' -f1)" != "$(sha256sum < "$(dirname "$0")/r36s-image/overlay/usr/local/bin/ultra-splash" | cut -d' ' -f1)" ]; then no "the card's ultra-splash is not the repo's (the one whose pill loader frame is checked)"
  elif ! grep -qa "r36-menu-up" $W/us || ! grep -qa "r36-stage" $W/us || ! grep -qa "pill loader ended" $W/us; then no "the card's ultra-splash has no pill loader"
  elif ! grep -qa "ultra-splash made from $(sha256sum < "$(dirname "$0")/r36s-image/ultra-splash.c" | cut -c1-64)" $W/us; then no "the card's ultra-splash is older than ultra-splash.c: run build/r36s-image/build-splash.sh (28 Dec 2026: else the gold bar stays)"
  elif ! grep -qE "^Environment=.*R36_LOADER=1" <<< "$SU"; then no "r36-splash.service does not run the pill loader (R36_LOADER=1)"
  else echo "pill loader: the card's ultra-splash is the checked one and r36-splash.service runs it with R36_LOADER=1"; fi; rm -f $W/us; fi
# THE ENTRY FILM, RENDERED (18 Dec 2026: the card's own power-on film, played picture by picture, has no gold line in the pill row;
# 0.3.6.2 and 0.3.7 drew one under the word as it landed, seen on the real Ultra as the old gold loader)
if [ -f $W/p2 ]; then for fl in splash-720x720.r36v splash-640x480.r36v; do debugfs -R "dump /opt/r36/splash/$fl $W/film" $W/p2 >/dev/null 2>&1 < /dev/null; [ -s $W/film ] || continue
  r=$(python3 -I "$(dirname "$0")/splash-look/film_check.py" scan $W/film) && echo "entry film $fl: no gold in the pill row" || no "the card's $fl draws gold in the pill row: $r"; rm -f $W/film; done; fi
# THE ENTRY LOADER LOOK, RENDERED PER CONSOLE (18 Dec 2026, 0.3.8 final). For each console
# profile the card carries (/opt/r36/splash/splash-WxH.r36v: 720x720 the R36 Ultra, 640x480 the R36S), the repo's ultra-splash (the gate
# above proves the card's binary is it) draws the stage 2 loader frame from THE CARD'S OWN FILM, as r36-splash.service runs it
# (R36_LOADER=1), on a one-page and a two-page buffer, and the pill row must equal the approved pill look (build/splash-look/
# pill-stage2-WxH.png, splash-look/film_check.py look). A card with no film for its own device fails.
if [ -f $W/p2 ]; then SL="$(dirname "$0")/splash-look"
  mkdir -p $W/sl/run; echo 2 > $W/sl/run/r36-stage; gcc -O2 -w -o $W/sl/us "$(dirname "$0")/r36s-image/ultra-splash.c" -lm || no "ultra-splash.c does not build (the splash render)"
  DID=$(debugfs -R "cat /etc/r36/device.json" $W/p2 2>/dev/null < /dev/null | python3 -c "import json,sys; print(json.load(sys.stdin).get('id',''))" 2>/dev/null)
  case "$DID" in r36-ultra) own=720x720;; r36s) own=640x480;; *) own=;; esac; nf=0
  for wh in 720x720 640x480; do w=${wh%x*}; h=${wh#*x}; debugfs -R "dump /opt/r36/splash/splash-$wh.r36v $W/sl/splash-$wh.r36v" $W/p2 >/dev/null 2>&1 < /dev/null
    if [ ! -s $W/sl/splash-$wh.r36v ]; then rm -f $W/sl/splash-$wh.r36v; [ "$wh" = "$own" ] && no "no power-on film for this console ($DID wants splash-$wh.r36v)"; continue; fi; nf=$((nf+1))
    for shape in "$h 0" "$((2*h)) $h"; do set -- $shape
      R36_RUN=$W/sl/run R36_LOADER=1 ULTRA_SPLASH_DIR=$W/sl $W/sl/us fbtest $W/sl/fb $w $h $1 $((w*4)) $2 >/dev/null 2>&1 || { no "splash $wh: the loader frame did not render"; continue; }
      r=$(python3 -I "$SL/film_check.py" look $W/sl/fb $w $h $((w*4)) $2 "$SL/pill-stage2-$wh.png") && echo "entry loader $wh (page at row $2): the card's film draws the approved coloured pills" || no "splash $wh: the loader frame is not the approved pill look: $r"; done
    rm -f $W/sl/splash-$wh.r36v $W/sl/fb; done
  [ $nf -gt 0 ] || no "no power-on film on the card"; rm -f $W/sl/us $W/sl/run/r36-stage; rmdir $W/sl/run $W/sl 2>/dev/null; fi
# NO GOLD BAR (0.3.7: a gold loader was reported at entry on a 0.3.6.2 Ultra; runtime be8fbf3a took the menu gold progress bar away and
# the approved entry is the splash coloured pills): the card menu must not carry the gold bar drawing (its gold [1, .808, .255] quad
# under the word, fed by the boot progress B.p)
if [ -f $W/p2 ]; then debugfs -R "cat /opt/r36/games/_home/home.mjs" $W/p2 2>/dev/null < /dev/null > $W/home.mjs
  if [ ! -s $W/home.mjs ]; then no "no /opt/r36/games/_home/home.mjs on the card"
  elif grep -qE "\[1, *\.808, *\.255\]|B\.p \+= \(to - B\.p\)" $W/home.mjs; then no "the menu still draws the gold progress bar (home.mjs: [1, .808, .255] / B.p)"
  else echo "no gold bar: the menu boot picture has no gold progress bar (the pills are the splash loader)"; fi; rm -f $W/home.mjs; fi
# THE TIME (0.3.7: the clock was right in UTC but the zone stayed Etc/UTC on cards made without a Wi-Fi time zone): NTP on Wi-Fi
# (systemd-timesyncd enabled), timeset.py for the card's "timezone"/"utc_time" and the app link's /v1/time, the RTC written after the sync
if [ -f $W/p2 ]; then st() { debugfs -R "stat $1" $W/p2 2>/dev/null < /dev/null | grep -q "Type:"; }
  st /etc/systemd/system/sysinit.target.wants/systemd-timesyncd.service || st /etc/systemd/system/multi-user.target.wants/systemd-timesyncd.service || no "systemd-timesyncd is not enabled (no NTP on Wi-Fi)"
  st /usr/local/lib/r36/timeset.py || no "no /usr/local/lib/r36/timeset.py (the card and the app cannot set the time)"
  c=$(debugfs -R "cat /usr/local/lib/r36/clock.sh" $W/p2 2>/dev/null < /dev/null); grep -q "timeset.py --rtc_write" <<< "$c" || no "clock.sh does not write the RTC after the NTP sync"
  echo "time: timesyncd enabled, timeset.py (zone, clock, RTC by RTC_SET_TIME: the card has no hwclock), clock.sh writes the RTC after the sync"; fi
# NO CHARGING SCREEN ON A RUNNING CONSOLE (0.3.7: on 0.3.6.2 a charger plugged into a running console sometimes brought the charging
# screen up over the menu, the link went, the cable buzzed): r36-charge.service never runs once the system has started
if [ -f $W/p2 ]; then CU=$(debugfs -R "cat /etc/systemd/system/r36-charge.service" $W/p2 2>/dev/null < /dev/null)
  if [ -n "$CU" ]; then grep -qx "ConditionPathExists=!/run/r36-stage" <<< "$CU" && grep -qx "RemainAfterExit=yes" <<< "$CU" && echo "charging screen: never on a running console (!/run/r36-stage, once per boot)" || no "r36-charge.service can run on a running console (no !/run/r36-stage guard)"; fi; fi
# THE LOG KEEPS A CRASH (0.3.7: the 0.3.6.2 Ultra's crash on a plug-in left no log): the journal persistent, capped at 32 MB
# (30 Dec 2026) THE SETTING THAT WINS. This looked at our own file only. Beside it lay the card builder's r36.conf with Storage=volatile, read after ours: every card since 0.3.7 passed here and kept its journal in memory. journald reads the
# files of that folder by name and the last word wins, so they are read here the same way (and Debian's own journald.conf before them)
if [ -f $W/p2 ]; then JS=; JM=; for f in /etc/systemd/journald.conf $(debugfs -R "ls -p /etc/systemd/journald.conf.d" $W/p2 2>/dev/null < /dev/null | awk -F/ '$6 ~ /\.conf$/ {print "/etc/systemd/journald.conf.d/" $6}' | LC_ALL=C sort); do
    JC=$(debugfs -R "cat $f" $W/p2 2>/dev/null < /dev/null); v=$(sed -n 's/^Storage=//p' <<< "$JC" | tail -1); [ -z "$v" ] || JS="$v (${f##*/})"; v=$(sed -n 's/^SystemMaxUse=//p' <<< "$JC" | tail -1); [ -z "$v" ] || JM=$v; done
  [ "${JS%% *}" = persistent ] && [ "$JM" = 32M ] && echo "journal: persistent, at most 32 MB (the last word wins: $JS)" || no "the journal is not kept on the card: Storage=${JS:-not set}, SystemMaxUse=${JM:-not set} (journald.conf.d, the last word wins)"; fi
# EVERY CONSOLE MAKES ITS OWN ID (23 Dec 2026): no id may be on the card, in either place systemd looks. The one the build's dbus left in gave every card the same USB serial
for p in p2 p4; do [ -f $W/$p ] || continue
  for f in /etc/machine-id /var/lib/dbus/machine-id; do [ -z "$(debugfs -R "cat $f" $W/$p 2>/dev/null < /dev/null | tr -d '[:space:]')" ] || no "$p has an id of its own in $f: every console from this card would be the same one"; done
  debugfs -R "stat /usr/bin/dbus-daemon" $W/$p 2>/dev/null < /dev/null | grep -q "^Inode" && { debugfs -R "stat /var/lib/dbus/machine-id" $W/$p 2>/dev/null < /dev/null | grep -q "Type: symlink" || no "$p: /var/lib/dbus/machine-id is not a link to /etc/machine-id"; }; done
# THE DRIVE NEVER LEAVES UNDER A GAME (0.3.7): usb-drive.sh offers the games drive only with no game running and never lazily unmounts
if [ -f $W/p2 ]; then UD=$(debugfs -R "cat /usr/local/lib/r36/usb-drive.sh" $W/p2 2>/dev/null < /dev/null)
  if grep -q "umount -l" <<< "$UD" || ! grep -q "gamebusy && return 1" <<< "$UD"; then no "usb-drive.sh can take the games drive from under a running game"; else echo "games drive: never given away under a game, no lazy unmount"; fi; fi
# THE RK915 SET_KEY LINE (0.3.7): the Ultra Wi-Fi driver logged "ERROR: set_key: not support cipher (fac06)" at every join on PMF
# networks (a normal software path) and unlocked a mutex it never took; build/rk915-patches/0006 fixes both. The card's driver must not carry it.
if [ -f $W/p2 ] && debugfs -R "cat /etc/r36/device.json" $W/p2 2>/dev/null < /dev/null | grep -q '"id": *"r36-ultra"'; then debugfs -R "dump /usr/lib/modules/6.12.79-r36s/extra/rk915.ko $W/rk.ko" $W/p2 >/dev/null 2>&1 < /dev/null
  if [ ! -s $W/rk.ko ]; then no "no rk915.ko on the R36 Ultra card"; elif grep -qa "not support cipher" $W/rk.ko; then no "rk915.ko still logs the set_key cipher error (build/rk915-patches/0006 not in it)"; else echo "rk915: set_key cipher line fixed (0006)"; fi; rm -f $W/rk.ko; fi
# THE BOOT-TIME BUDGET (17 Dec: the 0.3.5 Ultra menu took 17.6 to 19.9 s; the store client and the own-games copy started beside the menu
# and the film waited for udev): the start order that keeps it quick is on this card, build/boot-budget.py tree
if [ -f $W/p2 ]; then B=$W/bb; mkdir -p $B/etc/systemd/system $B/usr/local/lib/r36; BU="r36-splash.service r36-store.service r36-wifi@.service r36-library.service r36-usb-drive.service r36-link.service r36-home.service"
  for u in $BU; do debugfs -R "dump /etc/systemd/system/$u $B/etc/systemd/system/$u" $W/p2 >/dev/null 2>&1; done
  # (18 Dec, 0.3.8) every unit of ours, not only the list above: boot-budget.py also reads r36-readahead.service and every unit Before=r36-home
  for u in $(debugfs -R "ls -p /etc/systemd/system" $W/p2 2>/dev/null < /dev/null | awk -F/ '$6 ~ /\.service$/ {print $6}'); do [ -s $B/etc/systemd/system/$u ] || debugfs -R "dump /etc/systemd/system/$u $B/etc/systemd/system/$u" $W/p2 >/dev/null 2>&1 < /dev/null; done
  debugfs -R "dump /usr/local/lib/r36/home.sh $B/usr/local/lib/r36/home.sh" $W/p2 >/dev/null 2>&1
  python3 -B "$(dirname "$0")/boot-budget.py" tree $B > $W/bb.txt || { grep FAIL $W/bb.txt; no "the start order that keeps the boot quick is not on this card (boot-budget.py tree)"; }
  for u in $B/etc/systemd/system/*.service; do rm -f "$u"; done; rm -f $B/usr/local/lib/r36/home.sh
  rmdir $B/etc/systemd/system $B/etc/systemd $B/etc $B/usr/local/lib/r36 $B/usr/local/lib $B/usr/local $B/usr $B 2>/dev/null; fi
# OUR KERNEL MODULES MATCH THE KERNEL (16 Dec: a rk915.ko built for another kernel would be refused by this one): every .ko under
# /usr/lib/modules/<release>/extra (the ones we add) carries vermagic <release>
if [ -f $W/p2 ]; then for rel in $(debugfs -R "ls -p /usr/lib/modules" $W/p2 2>/dev/null | awk -F/ 'NF>5 && $6 !~ /^[.]/ {print $6}'); do
  for k in $(debugfs -R "ls -p /usr/lib/modules/$rel/extra" $W/p2 2>/dev/null | awk -F/ 'NF>5 && $6 ~ /\.ko$/ {print $6}'); do
    debugfs -R "dump /usr/lib/modules/$rel/extra/$k $W/ko" $W/p2 2>/dev/null; vm=$(strings $W/ko 2>/dev/null | sed -n 's/^vermagic=\([^ ]*\).*/\1/p' | head -1); rm -f $W/ko
    [ "$vm" = "$rel" ] && echo "module $k: vermagic $vm matches the kernel" || no "module $k is built for kernel ${vm:-unknown}, the card runs $rel"; done; done; fi
# THE PANEL DRIVER (16 Dec: an r2 run fell back off screen at 1024x768): the menu start (home.sh) exports SDL_VIDEODRIVER=kmsdrm, fixed
if [ -f $W/p2 ]; then HS=$(debugfs -R "cat /usr/local/lib/r36/home.sh" $W/p2 2>/dev/null < /dev/null)   # (whole file first: grep -q on a pipe under pipefail)
  grep -q "^export .*SDL_VIDEODRIVER=kmsdrm\b" <<< "$HS" && ! grep -q "SDL_VIDEODRIVER=\${SDL_VIDEODRIVER" <<< "$HS" && echo "menu start: SDL_VIDEODRIVER=kmsdrm" || no "home.sh does not set SDL_VIDEODRIVER=kmsdrm (the menu could run off screen)"; fi
# THE IMPORT GATE (16 Dec: test7 shipped Python files whose modules were not on the card): build/import-gate.py
if [ -f $W/p2 ]; then python3 -B "$(dirname "$0")/import-gate.py" $W/p2 || no "a Python file of ours imports a module the card does not have"; fi
# THE PROGRAMS (29 Dec 2026: the Raspberry Pi's public card had no zstd, and every update is unpacked with tar --zstd): every program our system calls, and every package of the one list, is on this card: build/check-programs.py
if [ -f $W/p2 ]; then python3 -I "$(dirname "$0")/check-programs.py" --image $W/p2 || no "a program our system calls, or a package every card has, is not on the card"; fi
# OUR MESA on every RK3326 card, R36 Ultra and R36S (16 Dec: test7 ran Debian's stock Mesa and BLACKLINE at 11 fps): /usr/lib/ultra-mesa
# with the whole set the menu loads (glvnd's libEGL dispatches to libEGL_mesa; libgallium holds Panfrost and the kmsro path the
# rockchip display uses; SDL kmsdrm opens gbm through dri_gbm), and every one of them must load on this card: so-gate.py resolves
# every symbol against the card's own libraries (the Pi-built 26.0.4 needed wayland 1.24's wl_fixes_interface and never loaded).
# MESA_OPTIONAL=1 lets a card without it through, said out loud.
if [ -f $W/p2 ] && debugfs -R "cat /etc/r36/device.json" $W/p2 2>/dev/null | grep -qE '"id": *"r36(-ultra|s)"'; then
  M=/usr/lib/ultra-mesa/lib; G=$(debugfs -R "ls -p $M" $W/p2 2>/dev/null | awk -F/ 'NF>5 {print $6}' | grep -m1 '^libgallium-.*\.so$')
  if [ -n "$G" ] && GATE_TMP=$GATE_TMP python3 "$(dirname "$0")/so-gate.py" $W/p2 $M/libEGL_mesa.so.0 $M/$G $M/libgbm.so.1 $M/gbm/dri_gbm.so > $W/mesa.txt 2>&1; then
    echo "our Mesa: /usr/lib/ultra-mesa ($G, libEGL_mesa, gbm); $(tail -1 $W/mesa.txt)"
  elif [ "${MESA_OPTIONAL:-0}" = 1 ]; then echo "WARNING (MESA_OPTIONAL=1): /usr/lib/ultra-mesa missing or does not load on this card, it runs Debian's stock Mesa"; head -5 $W/mesa.txt 2>/dev/null
  else head -10 $W/mesa.txt 2>/dev/null; no "/usr/lib/ultra-mesa missing or does not load on this RK3326 card: it would run Debian's stock Mesa"; fi; fi

# THE GAMES DRIVE IS THERE BEFORE ANYTHING USES IT (19 Dec 2026: the menu could start first and put saves in the empty folder underneath, and the first start could
# format the card's own films away): both units wait for games.mount by name, the wait is at most 10 s, and nothing lies hidden under the two mounted folders
if [ -f $W/p2 ]; then for u in r36-home r36-firstboot; do debugfs -R "cat /etc/systemd/system/$u.service" $W/p2 2>/dev/null < /dev/null | grep -qE '^After=.*\bgames\.mount\b' || no "$u.service does not wait for the games drive (games.mount)"; done
  debugfs -R "cat /etc/fstab" $W/p2 2>/dev/null < /dev/null | grep -q '/games vfat .*nofail.*x-systemd.device-timeout=10s' || no "fstab: /games has no time limit, or is not nofail"
  for d in /games /boot/firmware; do h=$(debugfs -R "ls -p $d" $W/p2 2>/dev/null < /dev/null | awk -F/ '$6!="" && $6!="." && $6!=".." {print $6}' | tr '\n' ' '); [ -z "$h" ] || no "hidden under $d on the system drive: $h"; done; fi
if [ -f $W/p2 ]; then for x in here other; do debugfs -R "cat /usr/local/lib/r36/home.sh" $W/p2 2>/dev/null < /dev/null | grep -q "saves-join.sh $x" || no "home.sh does not look for hidden saves (saves-join.sh $x)"; done
  debugfs -R "stat /usr/local/lib/r36/saves-join.sh" $W/p2 2>/dev/null < /dev/null | grep -q "^Inode" || no "saves-join.sh is not on the card"; fi
# ROOM ON THE SYSTEM DRIVE (19 Dec 2026): what a game or an update can really use (free less the part kept for root). An update of 150 MB needs 3.2 times that plus 64 MB;
# at least 600 MB of games must fit beside it. Both system drives are the same size, or an update could not be written into the other.
if [ -f $W/p2 ]; then rm_=$(dumpe2fs -h $W/p2 2>/dev/null | awk -F: '/^Free blocks/{f=$2} /^Reserved block count/{r=$2} /^Block size/{b=$2} END{printf "%d", (f-r)*b/1000000}')
  [ "${rm_:-0}" -ge 1150 ] && echo "room on the system drive: $rm_ MB for games and updates" || no "only ${rm_:-0} MB free on the system drive: an update of 150 MB (544 MB) and 600 MB of games need 1150"
  read -r _ za < <(part 2); read -r _ zb < <(part 4); [ -n "${za:-}" ] && { [ -z "${zb:-}" ] || [ "$za" = "$zb" ]; } && echo "system drives: ${za:-?} and ${zb:-none} sectors" || no "the two system drives are not the same size (${za:-?} and ${zb:-?} sectors)"; fi
# THE LOADING PICTURE'S TOP LEFT CORNER (23 Dec 2026, on a real console): SDL's own mouse arrow is put away before a window is made, read out of the add-on that is on the card, not its source. Both consoles: they carry the same add-on
if [ -f $W/p2 ]; then debugfs -R "dump /opt/r36/out/a64/ultra_native.node $W/native.node" $W/p2 >/dev/null 2>&1 < /dev/null
  python3 -B "$(dirname "$0")/arrow-gate.py" $W/native.node || no "the card's native add-on shows a mouse arrow over the loading picture, or could not be read (arrow-gate.py)"; rm -f $W/native.node; fi
# ONE TILE FOR EACH GAME (23 Dec 2026: cards with the runtime's own example game on them showed PAPER WING twice, for Duskwing is that game's newer self): no game twice by folder, id or name, on either system or the games drive
[ ! -f $W/p3 ] || command -v mdir >/dev/null || apt-get -qq install -y mtools >/dev/null
if [ -f $W/p2 ]; then python3 -B "$(dirname "$0")/one-tile-gate.py" $W/p2 "$([ -f $W/p3 ] && echo $W/p3)" $([ -f $W/p4 ] && echo $W/p4) $([ -n "${LOCK:-}" ] && [ -f "$(dirname "$LOCK")/games.txt" ] && echo --games="$(dirname "$LOCK")/games.txt") || no "a game has two tiles, or the games could not be read (one-tile-gate.py)"; fi
# THE MENU SHOWS EVERY PRELOADED GAME (16 Dec 2026: a tested R36S ran b4 and BLACKLINE was not on its menu: the home menu turned kid mode on
# for every R36S and hid every game not marked kidSafe). Each preloaded game (PRELOAD) must pass the launcher's own
# list rule (pack/launcher.mjs games(): a manifest, not menu:false, not home or settingsApp, not needsWifi) and be in the home menu's pool
# on a fresh card (no kid profile); kid mode must come from the kid profile, never from the console model.
if [ -f $W/p2 ]; then OFF=""; LG=""; if [ -n "${LOCK:-}" ]; then OFF=$(bash "$(dirname "$0")/games-off.sh" "$(dirname "$LOCK")/.." "$(basename "$(dirname "$LOCK")")" | tr '\n' ' '); LG=$(awk '/^game\./{sub(/^game\./,"",$1); print $1}' "$LOCK"); fi
  # (19 Dec) every game the lock carries is looked for, and a game left off (devices/preload-off.txt) must be gone
  MG="$(for g in $LG ${PRELOAD:+$(ls "$PRELOAD")}; do case " $OFF " in *" $g "*) ;; *) echo "$g";; esac; done | sort -u)"
  for g in $OFF; do debugfs -R "stat /opt/r36/games/$g" $W/p2 2>/dev/null < /dev/null | grep -q ^Inode && no "game $g is on the card, but devices/preload-off.txt or the console's games.txt leaves it off"; done
  dl=$(debugfs -R "cat /opt/r36/pack/launcher.mjs" $W/p2 2>/dev/null < /dev/null); hm=$(debugfs -R "cat /opt/r36/games/_home/home.mjs" $W/p2 2>/dev/null < /dev/null)
  printf '%s' "$dl" | grep -qF 'c.menu === false || c.home || c.settingsApp || (c.needsWifi && !online())' || no "the launcher list rule changed: teach the menu gate the new one (pack/launcher.mjs games())"
  kl=$(printf '%s\n' "$hm" | grep -E '^(const|let) KID *=')
  [ -n "$kl" ] || no "home menu: no KID line found (teach the menu gate the new form)"
  printf '%s' "$kl" | grep -qE 'ultraDevice|\.id *=== *.r36' && no "home menu: kid mode is set by the console model (it hides games on every such console)"
  printf '%s' "$kl" | grep -qE 'isKid|kidModeOn' || no "home menu: kid mode does not come from the kid profile (settings/profiles.mjs isKid)"
  # (19 Dec) the name alone proves nothing: when the menu calls kidModeOn, the card's own profiles.mjs must decide it with isKid, never the console model
  if grep -q kidModeOn <<< "$kl"; then km=$(debugfs -R "cat /opt/r36/settings/profiles.mjs" $W/p2 2>/dev/null < /dev/null | sed -n '/^export function kidModeOn/,/^ *try /p')
    grep -qE 'return [^;]*isKid\(' <<< "$km" || no "settings/profiles.mjs: kidModeOn does not ask the kid profile (isKid)"
    grep -qE 'ultraDevice|r36' <<< "$km" && no "settings/profiles.mjs: kidModeOn looks at the console model"; fi
  # (0.3.2) kid mode OFF by default: Settings' default is off, and no game's player copy turns it on for a console model
  US=$(debugfs -R "cat /opt/r36/ultra_settings.mjs" $W/p2 2>/dev/null < /dev/null); grep -q "kid: 'off'" <<< "$US" || no "Settings: kid mode is not off by default (access.kid)"
  for f in $(debugfs -R "ls -p /opt/r36/games" $W/p2 2>/dev/null < /dev/null | awk -F/ '$6!="" && $6!="." && $6!=".." {print $6}'); do
    PJ=$(debugfs -R "cat /opt/r36/games/$f/shell/player.mjs" $W/p2 2>/dev/null < /dev/null); SH=$(debugfs -R "cat /opt/r36/games/$f/shell/ultra-shell.mjs" $W/p2 2>/dev/null < /dev/null)
    grep -q "dev === 'r36s'" <<< "$PJ" && grep -q "player.mjs" <<< "$SH" && no "game $f: its player turns kid mode on for the R36S"; done   # (a player.mjs the shell does not load is a stale base file, not used)
  KP=$(debugfs -R "cat /opt/r36/kit/player/index.mjs" $W/p2 2>/dev/null < /dev/null); grep -q "dev === 'r36s'" <<< "$KP" && no "kit/player turns kid mode on for the R36S"
  # (16 Dec) no stub game (a manifest with no index.html: a tile that cannot start) on any card; no demo game on a PUBLIC=1 card
  for f in $(debugfs -R "ls -p /opt/r36/games" $W/p2 2>/dev/null < /dev/null | awk -F/ '$6!="" && $6!="." && $6!=".." && $3 ~ /^0?40/ {print $6}'); do
    MF=$(debugfs -R "stat /opt/r36/games/$f/ultra-game.json" $W/p2 2>/dev/null < /dev/null); IX=$(debugfs -R "stat /opt/r36/games/$f/index.html" $W/p2 2>/dev/null < /dev/null)
    grep -q "^Inode" <<< "$MF" && ! grep -q "^Inode" <<< "$IX" && no "game $f is a stub (ultra-game.json, no index.html)"
    [ "${PUBLIC:-0}" = 1 ] && [ "$f" = demo ] && no "the demo game is on a public card"; done
  # ONE START DOOR (19 Dec 2026): the launcher on the card is the tested one, and everything else that starts a game goes through it. Kids only hides (25 Dec 2026): build/kid-gate.sh and build/doors-gate.sh on the finished card
  printf '%s\n' "$dl" > $W/launcher.mjs; cmp -s $W/launcher.mjs "$(dirname "$0")/r36s-image/overlay/opt/r36/pack/launcher.mjs" || no "the launcher on the card is not this repo's tested one"
  for f in usr/local/lib/r36/link.mjs usr/local/lib/r36/devkit-link.mjs opt/r36/ultra_store_client.mjs; do debugfs -R "cat /$f" $W/p2 2>/dev/null < /dev/null > $W/door; grep -q '/start?game=' $W/door || no "$f no longer starts games through the launcher"; grep -qE "spawn[^;]{0,80}ultra-run\.mjs" $W/door && no "$f starts a game itself, past the launcher"; done
  shown=""; for g in $MG; do
    why=$(debugfs -R "cat /opt/r36/games/$g/ultra-game.json" $W/p2 2>/dev/null < /dev/null | python3 -I -c 'import json,sys
try: c=json.load(sys.stdin)
except Exception: print("no manifest"); sys.exit()
r=[k for k in ("home","settingsApp","needsWifi") if c.get(k)]+(["menu:false"] if c.get("menu") is False else [])
print(", ".join(r))')
    [ -z "$why" ] && shown="$shown $g" || no "preloaded game $g is not on the menu ($why)"; done
  [ $bad = 0 ] && echo "menu: every preloaded game is on the launcher list:$shown (kid mode from the kid profile only)"; fi
# THE APP LINK (16 Dec 2026, link.mjs, usb-drive.sh): the cable link that the R36 Games app finds by itself. The link service and its
# DHCP are on; the gadget sets the fixed MACs (console 02:55:4c:54:52:02, computer 02:55:4c:54:52:01) and 10.55.0.2/30, offers RNDIS
# (Windows) and NCM; dnsmasq hands out only 10.55.0.1 on the cable; the runtime has the "Trust this computer?" card and starts it.
# PUBLIC=1: no ssh of any kind is on: ssh.service and ssh.socket masked, no sshd unit enabled, no test link.
if [ -f $W/p2 ]; then dc() { debugfs -R "cat $1" $W/p2 2>/dev/null < /dev/null; }; st() { debugfs -R "stat $1" $W/p2 2>/dev/null < /dev/null | grep -q "^Inode"; }
  for u in r36-link r36-link-dhcp; do st /etc/systemd/system/multi-user.target.wants/$u.service && echo "app link: $u enabled" || no "$u.service is not enabled (app link)"; done
  dc /etc/systemd/system/r36-link.service | grep -qE "^ExecStart=/opt/r36/node/bin/node( --max-semi-space-size=[0-9]+)? /usr/local/lib/r36/link.mjs$" || no "r36-link.service does not run link.mjs"   # (22 Dec 2026: since 7e76770 the link starts with a 1 MB young memory; our node, that one flag at most, link.mjs and nothing after it)
  LK=$(dc /usr/local/lib/r36/link.mjs); for s in "ADDR = E.R36_LINK_ADDR || '10.55.0.2'" "/v1/pair" "crypto.verify(" "ask.json" "'replay'" "/v1/logs" "/v1/heat" "/v1/runtime/" "RTDENY.test(rel)" "wifiAddrs()" "link-mdns.mjs" "computers.json" "forget.json" "tooMany(req, 'pair'" "transport: via(req)"; do grep -qF "$s" <<< "$LK" || no "link.mjs lacks: $s"; done
  MD=$(dc /usr/local/lib/r36/link-mdns.mjs); for s in "_r36games._tcp.local" "addMembership" "proto: 1"; do grep -qF "$s" <<< "$MD" || no "link-mdns.mjs lacks: $s (the app link on Wi-Fi)"; done
  UD=$(dc /usr/local/lib/r36/usb-drive.sh); for s in "LINK_DEV=02:55:4c:54:52:02" "LINK_HOST=02:55:4c:54:52:01" "LINK_IP=10.55.0.2" "\$LINK_IP/30" "functions/rndis.link" "interface.rndis/compatible_id" "ln -s \$N \$C2/"; do
    grep -qF "$s" <<< "$UD" || no "usb-drive.sh lacks: $s"; done
  # (0.3.5, 17 Dec, the Windows drop loop) the gadget stays put on a computer: UDC written only at start, take and address removal wait
  # GAP seconds (a bus reset is not an unplug), the drive offered once per plug-in
  [ "$(grep -v '^\s*#' <<< "$UD" | grep -oE '> *UDC\b' | wc -l)" = 4 ] || no "usb-drive.sh writes UDC outside start, the empty bind and rewake's one pair"   # (23 Dec 2026: rewake lets go and binds again when the port never woke. Each write is counted, not each line: rewake has two on one line)
  grep -qF '[ $DEV -ge 2 ] && rewake "$S" $NOW "$U" && continue' <<< "$UD" || no "usb-drive.sh lacks the wake for a port that never attached"
  for s in 'GAP=3' '-ge $GAP ] && { GAVE=0; ASK=0; }' '[ "${GAVE:-0}" = 0 ]' 'elif [ -e $F ] && { [ ${OFF:-0} -ge $GAP ]'; do grep -qF -- "$s" <<< "$UD" || no "usb-drive.sh lacks the stay-put rule: $s"; done
  # (0.3.6, 17 Dec) the port role from VBUS (usb-role.sh): installed and enabled on every card, before the gadget, and the gadget binds
  # only once the role reads device (no role write of its own outside Play over cable)
  # (20 Dec 2026) the media library starts when somebody asks: its door is on, and it is not on by itself
  if st /etc/systemd/system/r36-library.socket; then st /etc/systemd/system/sockets.target.wants/r36-library.socket && ! st /etc/systemd/system/multi-user.target.wants/r36-library.service && echo "media library: its door is on" || no "r36-library.socket is not enabled, or r36-library.service still is (Media would stay empty, or the program always there)"; fi
  st /etc/systemd/system/multi-user.target.wants/r36-usb-role.service && echo "usb role: r36-usb-role enabled" || no "r36-usb-role.service is not enabled (USB port role from VBUS)"
  UR=$(dc /etc/systemd/system/r36-usb-role.service); grep -qxF "ExecStart=/bin/bash /usr/local/lib/r36/usb-role.sh" <<< "$UR" && grep -qxF "Before=r36-usb-drive.service" <<< "$UR" || no "r36-usb-role.service does not run usb-role.sh before r36-usb-drive"
  UW=$(dc /usr/local/lib/r36/usb-role.sh); for s in "TAG=r36-usb-role" "udevadm monitor --udev --subsystem-match=power_supply" '[ "$cur" = "$want" ] && return 0' 'r36-cable-host'; do grep -qF -- "$s" <<< "$UW" || no "usb-role.sh lacks: $s"; done
  for s in '[ $DEV -ge 2 ] && echo $U > UDC' 'usb-role.sh --once'; do grep -qF -- "$s" <<< "$UD" || no "usb-drive.sh lacks the role rule: $s"; done
  grep -v '^\s*#' <<< "$UD" | grep -qF 'echo device > $RS/role' && no "usb-drive.sh still writes the device role (usb-role.sh owns it)"
  # (usb-safety, 17 Dec: a computer on the OTG port and a charger in the other port glitched an Ultra on 0.3.5) the interlock: the
  # port is a device unless Play over cable is granted, granted only with no outside VBUS, ended by a charger or a silent far end;
  # usb-drive.sh never writes the role at all; the interlock test passes in the release preflight
  grep -v '^\s*#' <<< "$UD" | grep -qE '> *\$RS/role' && no "usb-drive.sh writes the role (usb-role.sh alone may, behind the interlock)"
  for s in 'refuse "${WHY:-VBUS unknown}"' 'this board has no VBUS sense on the OTG port' 'nothing answered on the cable in' 'vcc_host|vbus_host' 'want=device; now='; do grep -qF -- "$s" <<< "$UW" || no "usb-role.sh lacks the interlock: $s"; done; grep -v '^[[:space:]]*#' <<< "$UW" | grep -qF -- 'log "power: $PK"' || no 'usb-role.sh lacks the interlock: log "power: $PK" (in the program, not in a comment)'
  if debugfs -R "cat /etc/r36/device.json" $W/p2 2>/dev/null | grep -q '"id": *"r36-ultra"'; then
    # (0.3.6.1, 17 Dec) the charge-only start after ANY off, as on 0.3.5: a flat battery or a forced off leaves no clean-off mark, and
    # 0.3.6's clean-off condition booted a flat Ultra fully instead of charging it. devices/r36-ultra/test-charge-start.sh proves the rule.
    RC2=$(dc /etc/systemd/system/r36-charge.service); grep -qF 'ultra-charge' <<< "$RC2" && ! grep -qF 'clean-off' <<< "$RC2" || no "r36-charge.service: not the charge-only start, or still asks for a clean power off"
    st /etc/systemd/system/sysinit.target.wants/r36-charge.service && ! st /etc/systemd/system/r36-clean-off.service && echo "charging screen: after any off, when the charger switched it on" || no "r36-charge.service not enabled, or r36-clean-off.service still on the card"; fi
  # (0.3.6.2, 17 Dec: both consoles failed to charge overnight on 0.3.5; the R36S had no charge-only start, so a charger or a weak
  # battery started it fully and it browned out) the R36S charge-only start: the fast answer, the screen program, its pictures and the
  # board's safe and critical voltages; devices/r36s/test-charge-start.sh proves the rule in the release preflight
  if debugfs -R "cat /etc/r36/device.json" $W/p2 2>/dev/null < /dev/null | grep -q '"id": *"r36s"'; then
    RC3=$(dc /etc/systemd/system/r36-charge.service); grep -qxF 'ExecCondition=/bin/sh /usr/local/lib/r36/charge-start.sh' <<< "$RC3" && grep -qF '/usr/local/lib/r36/r36s-charge.py' <<< "$RC3" || no "R36S r36-charge.service: not the charge-only start (charge-start.sh, r36s-charge)"
    st /etc/systemd/system/sysinit.target.wants/r36-charge.service || no "R36S r36-charge.service is not enabled in sysinit"
    for f in /usr/local/lib/r36/r36s-charge.py /usr/local/lib/r36/charge-start.sh /opt/r36/splash/charge-digits-640x480.r36d /opt/r36/splash/empty-640x480.bgra.gz /opt/r36/splash/charge-640x480-{0,1,2,3,4,5}.bgra.gz /opt/r36/splash/charge-low-640x480-{0,1,2}.bgra.gz; do st $f || no "R36S charging screen: $f is missing"; done
    dc /etc/r36/device.json | grep -q '"safe_start_mv"' && dc /etc/r36/device.json | grep -q '"critical_mv"' || no "R36S device.json has no power safe_start_mv / critical_mv"
    [ $bad = 0 ] && echo "R36S charging screen: charger start or a battery under the safe voltage holds the start; no charger under the critical voltage: Battery empty, off"; fi
  # (0.3.6.2) both consoles: the charger chip in one place, the charger on at every power off, the early report with the charger data
  st /usr/local/lib/r36/pmic.py || no "pmic.py is missing (charger chip)"
  st /etc/systemd/system/multi-user.target.wants/r36-charge-on.service && dc /etc/systemd/system/r36-charge-on.service | grep -qF 'pmic.charge_on()' || no "r36-charge-on.service is not on (the charger left on while off)"
  DR=$(dc /usr/local/lib/r36/devreport.py); for s in 'def early(r)' "'early_written_seconds'" 'def charging(kind, why)' "'charge_log'"; do grep -qF "$s" <<< "$DR" || no "devreport.py lacks the early report: $s"; done
  KY=$(dc /usr/local/lib/r36/r36-keys.py); for s in 'def empty_policy(' 'pmic.hold_limits(c)' "subprocess.run(['systemctl', 'poweroff'])"; do grep -qF "$s" <<< "$KY" || no "r36-keys.py lacks the power rules: $s"; done
  [ $bad = 0 ] && echo "power: pmic.py, the charger on at every power off, input limits held, the clean stop at the empty level, the early report"
  DQ=$(dc /etc/r36/link-dnsmasq.conf); for s in "port=0" "interface=usb0" "interface=usb1" "bind-dynamic"; do printf "%s\n" "$DQ" | grep -qxF "$s" || no "link-dnsmasq.conf lacks: $s"; done
  printf "%s\n" "$DQ" | grep -qE "^dhcp-range=10\.55\.0\.1,10\.55\.0\.1,255\.255\.255\.252(,[0-9]+[smh]?)?$" || no "link-dnsmasq.conf lacks the one-address range 10.55.0.1/30"
  { [ "$(printf "%s\n" "$DQ" | grep -c "^dhcp-range=")" = 1 ] && ! printf "%s\n" "$DQ" | grep -qE "^interface=(wlan|eth|br)"; } || no "link-dnsmasq.conf serves more than the cable"
  dc /etc/systemd/system/r36-link-dhcp.service | grep -q "conf-file=/etc/r36/link-dnsmasq.conf" || no "r36-link-dhcp.service does not use link-dnsmasq.conf"
  st /usr/sbin/dnsmasq || no "no dnsmasq for the app link"
  TR=$(dc /opt/r36/ultra_trust.mjs); grep -q "export function mountTrust" <<< "$TR" || no "no trust card (/opt/r36/ultra_trust.mjs mountTrust)"
  UR=$(dc /opt/r36/ultra-run.mjs); grep -q "ultra_trust.mjs" <<< "$UR" || no "ultra-run.mjs does not start the trust card"
  [ $bad = 0 ] && echo "app link: service, DHCP (10.55.0.1 only), fixed MACs, 10.55.0.2/30, RNDIS + NCM, trust card: present"
  if [ "${PUBLIC:-0}" = 1 ]; then for f in /etc/systemd/system/multi-user.target.wants/ssh.service /etc/systemd/system/multi-user.target.wants/sshd.service /etc/systemd/system/sshd.service \
      /etc/systemd/system/sockets.target.wants/ssh.socket /etc/systemd/system/multi-user.target.wants/r36-testlink.service /etc/systemd/system/multi-user.target.wants/r36-cable.service /etc/r36/sshd_test /etc/r36/sshd_wifi /etc/r36/test_key; do
      st $f && no "ssh on a public card: $f"; done
    for u in ssh.service ssh.socket; do [ "$(debugfs -R "stat /etc/systemd/system/$u" $W/p2 2>/dev/null < /dev/null | sed -n "s/^Fast link dest: \"\(.*\)\"/\1/p")" = /dev/null ] || no "ssh on a public card: $u is not masked"; done
    for d in /etc/systemd/system/multi-user.target.wants /etc/systemd/system/sockets.target.wants; do debugfs -R "ls $d" $W/p2 2>/dev/null < /dev/null | tr -s " " "\n" | grep -qiE "^(ssh|sshd|dropbear)[^ ]*\.(service|socket)$" && no "ssh on a public card: an ssh unit in $d"; done
    [ $bad = 0 ] && echo "public card: no ssh (ssh.service and ssh.socket masked, no sshd unit on)"; fi; fi
# RUMBLE DETECTION (17 Dec 2026, rumble.py): the motor is found on the console, so the finder and its unit must be on the card
if [ -f $W/p2 ]; then for p in /usr/local/lib/r36/rumble.py /etc/systemd/system/multi-user.target.wants/r36-rumble.service; do debugfs -R "stat $p" $W/p2 2>/dev/null | grep -q "^Inode" \
    && echo "rumble detection: $p" || no "$p is missing (rumble detection)"; done; fi
# HARDWARE DETECTION (18 Dec 2026, hardware.py): board variant, stick lights and speaker amplifier found on the console; setup.sh runs it
if [ -f $W/p2 ]; then debugfs -R "stat /usr/local/lib/r36/hardware.py" $W/p2 2>/dev/null | grep -q "^Inode" && echo "hardware detection: hardware.py" || no "/usr/local/lib/r36/hardware.py is missing (hardware detection)"
  debugfs -R "cat /usr/local/lib/r36/setup.sh" $W/p2 2>/dev/null | grep -q "hardware.py setup" && echo "hardware detection: setup.sh runs it" || no "setup.sh does not run hardware.py setup"; fi
# 0.3.8 ON THE CARD (devkit-038.md, gpu-counters.md; the release verifier, 18 Dec: none of these had a gate line)
if [ -f $W/p2 ]; then dc() { debugfs -R "cat $1" $W/p2 2>/dev/null < /dev/null; }; st() { debugfs -R "stat $1" $W/p2 2>/dev/null < /dev/null; }
  # THE DEVKIT: the routes are on the card, behind developer mode, which is off on a new card (every route answers 404)
  DK=$(dc /usr/local/lib/r36/devkit-link.mjs); LK=$(dc /usr/local/lib/r36/link.mjs)
  if [ -z "$DK" ]; then no "no devkit-link.mjs (the 0.3.8 devkit routes)"
  elif ! grep -q "import {makeDevkit} from './devkit-link.mjs'" <<< "$LK" || ! grep -qF "P === '/v1/launch' || P === '/v1/stop' || P.startsWith('/v1/dev/')" <<< "$LK"; then no "link.mjs does not route /v1/launch, /v1/stop and /v1/dev/* to the devkit"
  elif ! grep -qF "if (!devOn()) { req.resume(); return send(res, 404" <<< "$DK"; then no "the devkit routes are not behind developer mode (404 when off)"
  elif grep -q '"on" *: *true' <<< "$(dc /opt/r36/state/developer.json)"; then no "developer mode is on on a new card (/opt/r36/state/developer.json)"
  else echo "devkit: /v1/launch, /v1/stop, /v1/dev/* on the link, developer mode off by default (every route 404)"; fi
  # THE GPU COUNTERS: the switch is on the card, root only, and nothing turns it on at boot (no modprobe.d option, no command line)
  GS=$(st /usr/local/sbin/r36-gpu-counters)
  if ! grep -q "^Inode" <<< "$GS"; then no "no /usr/local/sbin/r36-gpu-counters"
  elif ! grep -qE "Mode: +0700 " <<< "$GS" || ! grep -qE "^User: +0 " <<< "$GS"; then no "r36-gpu-counters is not root only (mode 0700, uid 0): $(grep -oE "Mode: +[0-7]+" <<< "$GS")"
  else on=""; for d in /etc/modprobe.d /usr/lib/modprobe.d /lib/modprobe.d /etc/modules-load.d; do for f in $(debugfs -R "ls $d" $W/p2 2>/dev/null < /dev/null | tr -s " " "\n" | grep -E "\.conf$"); do
      dc $d/$f | grep -v "^ *#" | grep -q "unstable_ioctls" && on="$on $d/$f"; done; done
    for f in boot.cmd extlinux/extlinux.conf cmdline.txt; do [ -f $W/p1 ] && MTOOLS_SKIP_CHECK=1 mcopy -n -i $W/p1 "::$f" - 2>/dev/null | grep -q "unstable_ioctls" && on="$on BOOT/$f"; done
    [ -z "$on" ] && echo "gpu counters: r36-gpu-counters root only (0700), off at every boot (no modprobe.d or command line option)" || no "the GPU counters are turned on at boot:$on"; fi
  # THE SHADER CACHE: the launcher's environment (home.sh, before it starts pack/launcher.mjs, whose games get process.env) and any
  # /etc/ultra-gl.env name the system-drive cache; shader-warm.sh is on the card, executable, and started from home.sh
  HS=$(dc /usr/local/lib/r36/home.sh); LA=$(dc /opt/r36/pack/launcher.mjs); GE=$(dc /etc/ultra-gl.env)
  cl=$(grep -n "export MESA_SHADER_CACHE_DIR=/var/cache/r36-mesa" <<< "$HS" | head -1 | cut -d: -f1); ll=$(grep -n "pack/launcher.mjs" <<< "$HS" | grep -v "^[0-9]*: *#" | tail -1 | cut -d: -f1)
  if [ -z "$cl" ] || [ -z "$ll" ] || [ "$cl" -gt "$ll" ]; then no "home.sh does not export MESA_SHADER_CACHE_DIR=/var/cache/r36-mesa before it starts the launcher"
  elif ! grep -qF "const env = {...process.env" <<< "$LA"; then no "launcher.mjs does not hand its environment (the shader cache) to the games"
  elif [ -n "$GE" ] && ! grep -q "MESA_SHADER_CACHE_DIR=/var/cache/r36-mesa" <<< "$GE"; then no "/etc/ultra-gl.env is on the card and names another shader cache"
  else echo "shader cache: /var/cache/r36-mesa in the launcher's environment (home.sh -> launcher.mjs -> every game)${GE:+ and /etc/ultra-gl.env}"; fi
  WS=$(st /usr/local/lib/r36/shader-warm.sh)
  grep -q "^Inode" <<< "$WS" && grep -qE "Mode: +0[0-7]*[157][0-7][0-7] " <<< "$WS" && grep -q "/usr/local/lib/r36/shader-warm.sh" <<< "$HS" && echo "shader warm: shader-warm.sh on the card, executable, started from home.sh" || no "shader-warm.sh is not on the card, not executable, or not started from home.sh"
  # THE RUNTIME LOADER HAND-OFF (runtime fb345c8b): one loading card, the runtime's; an old game shell's own drawLoading is handed to it
  UL=$(dc /opt/r36/ultra_loader.mjs); UR=$(dc /opt/r36/ultra-run.mjs)
  grep -q "^export function ownLoading" <<< "$UL" && grep -qF "globalThis.__ultraCard" <<< "$UL" && grep -qF "def('__ultraCard', drawCard)" <<< "$UR" && echo "loader hand-off: ultra_loader.mjs hands every game shell's loading screen to the runtime's card" || no "the runtime on the card has no loader hand-off (ultra_loader.mjs ownLoading / ultra-run.mjs __ultraCard, runtime fb345c8b)"
fi
# DEVICE REPORTS (16 Dec 2026: a console that fails must leave a report on BOOT): the writer is on the card and its three units are on
if [ -f $W/p2 ]; then debugfs -R "stat /usr/local/lib/r36/devreport.py" $W/p2 2>/dev/null | grep -q "^Inode" || no "devreport.py is missing (no device reports)"
  for u in r36-boot-mark r36-report r36-report-final; do debugfs -R "stat /etc/systemd/system/multi-user.target.wants/$u.service" $W/p2 2>/dev/null | grep -q "^Inode" \
    && echo "device reports: $u enabled" || no "$u.service is not enabled (device reports)"; done; fi
# DEVICE REPORTS (16 Dec 2026: a console that fails must leave a report on BOOT): the writer is on the card and its three units are on
if [ -f $W/p2 ]; then debugfs -R "stat /usr/local/lib/r36/devreport.py" $W/p2 2>/dev/null | grep -q "^Inode" || no "devreport.py is missing (no device reports)"
  for u in r36-boot-mark r36-report r36-report-final; do debugfs -R "stat /etc/systemd/system/multi-user.target.wants/$u.service" $W/p2 2>/dev/null | grep -q "^Inode" \
    && echo "device reports: $u enabled" || no "$u.service is not enabled (device reports)"; done; fi
# (A/B, s5-ab-slots: a new card's system B, p4, is zeros until the first update writes it: an empty slot, not a broken one)
# THE SPLASH SOUND (17 Dec 2026: the R36 Ultra's power-on film landed in silence while the R36S played its sound: the film runs in sysinit,
# before r36-keys puts the rk817 Playback Mux on the speaker). On every card whose device.json names its "sound": the landing sound is
# there, the player starts r36-landing with it, that program plays on the card the device profile names through the same default device
# as every program (/etc/asound.conf), and every mixer control it sets, and every route value boards.json gives, is in that codec.
if [ -f $W/p2 ]; then DJ=$(debugfs -R "cat /etc/r36/device.json" $W/p2 2>/dev/null < /dev/null)
  if [[ $DJ == *'"sound"'* ]]; then ss() { debugfs -R "stat $1" $W/p2 2>/dev/null < /dev/null | head -1; }
    SX=$(python3 -c 'import json, sys; s = json.loads(sys.argv[1])["sound"]; print(s["card"]); print(s["module"]); print("\n".join(s["controls"]))' "$DJ" 2>/dev/null)
    SC=$(sed -n 1p <<< "$SX"); SM=$(sed -n 2p <<< "$SX"); SCTL=$(sed -n '3,$p' <<< "$SX")
    for f in /opt/r36/splash/landing.wav /usr/local/bin/r36-landing /usr/local/bin/ultra-splash /etc/asound.conf /etc/r36/boards.json; do
      [[ $(ss $f) == Inode* ]] || no "splash sound: $f is missing"; done
    debugfs -R "dump /usr/local/bin/ultra-splash $W/us" $W/p2 2>/dev/null < /dev/null; US=$(strings $W/us 2>/dev/null); rm -f $W/us
    [[ $US == *r36-landing* ]] && echo "splash sound: started with the film, on the film's clock (r36-landing)" || no "splash sound: the film does not start r36-landing"
    debugfs -R "dump /usr/local/bin/r36-landing $W/rl" $W/p2 2>/dev/null < /dev/null; SS=$(strings -n 2 $W/rl 2>/dev/null); rm -f $W/rl
    for l in "hw:$SC" default "Master Playback Volume" "Playback Mux" "Internal Speakers Switch" /run/r36-landing /run/r36-audio-ready "apart %.0f ms"; do [[ $SS == *"$l"* ]] || no "splash sound: r36-landing does not name '$l'"; done
    [[ $(ss /usr/lib/aarch64-linux-gnu/libasound.so.2) == Inode* ]] || no "splash sound: libasound.so.2 is not on the card"
    AC=$(debugfs -R "cat /etc/asound.conf" $W/p2 2>/dev/null < /dev/null)
    [[ $AC == *'pcm.!default'* && $AC == *"\"hw:$SC,0\""* ]] && echo "splash sound: the default device is hw:$SC,0, the same as the runtime" || no "splash sound: /etc/asound.conf's default is not on card $SC"
    KO=""; for rel in $(debugfs -R "ls -p /usr/lib/modules" $W/p2 2>/dev/null < /dev/null | awk -F/ 'NF>5 && $6 !~ /^[.]/ {print $6}'); do
      p=/usr/lib/modules/$rel/kernel/sound/soc/codecs/$SM.ko; [[ $(ss $p) == Inode* ]] && KO=$p; done
    # (the 0.3.4 kernel has snd-soc-rk817 built in: modules.builtin names it, and its control names are in BOOT's Image)
    KS=""; if [ -n "$KO" ]; then debugfs -R "dump $KO $W/ko" $W/p2 2>/dev/null < /dev/null; KS=$(strings -n 2 $W/ko 2>/dev/null); rm -f $W/ko
    else for rel in $(debugfs -R "ls -p /usr/lib/modules" $W/p2 2>/dev/null < /dev/null | awk -F/ 'NF>5 && $6 !~ /^[.]/ {print $6}'); do
        MB=$(debugfs -R "cat /usr/lib/modules/$rel/modules.builtin" $W/p2 2>/dev/null < /dev/null)
        if grep -Fxq "kernel/sound/soc/codecs/$SM.ko" <<< "$MB" && [ -f $W/p1 ] && mcopy -n -i $W/p1 ::/Image $W/kimg 2>/dev/null; then KO="built into the kernel"; KS=$(strings -n 2 $W/kimg); fi; rm -f $W/kimg; done; fi
    if [ -z "$KS" ]; then no "splash sound: the codec $SM is neither a module on the card nor built into BOOT's kernel"; else echo "splash sound: codec $SM: ${KO}"
      while IFS= read -r c; do [ -n "$c" ] || continue; grep -Fxq "$c" <<< "$KS" && echo "splash sound: $SM has the control '$c'" || no "splash sound: $SM has no control '$c'"; done <<< "$SCTL"
      for c in "Master Playback Volume" "Playback Mux"; do grep -Fxq "$c" <<< "$SCTL" || no "splash sound: r36-landing sets '$c', which device.json's sound.controls does not list"; done
      BJ=$(debugfs -R "cat /etc/r36/boards.json" $W/p2 2>/dev/null < /dev/null)
      for v in $(python3 -c 'import json, sys; b = json.loads(sys.argv[1]); print(" ".join(sorted({e.get(k, d) for e in [b["default"]] + list(b["boards"].values()) for k, d in (("speaker", "SPK"), ("headphones", "HP"))})))' "$BJ" 2>/dev/null); do
        grep -Fxq "$v" <<< "$KS" && echo "splash sound: route '$v' is a Playback Mux value of $SM" || no "splash sound: boards.json route '$v' is not a value of $SM"; done; fi
  else echo "splash sound: device.json has no \"sound\" (not checked)"; fi; fi
if T4=$(fs 4); then if [ -z "$T4" ] && cmp -s -n $((64*1024*1024)) $W/p4 /dev/zero; then echo "p4: system B empty (zeros), written by the first update"; else check 4 "$T4"; fi; fi
if [ "${PUBLIC:-0}" = 1 ]; then for n in 2 4; do [ -f $W/p$n ] || continue; case "$(blkid -p -o value -s TYPE $W/p$n 2>/dev/null)" in ext2|ext3|ext4) private $n ;; esac; done; fi
# (29 Dec 2026) NO PRIVATE KEY, TOKEN OR PASSWORD, on any card, in any part of it: named by file only (build/secret-gate.py; what a person has looked at: secret-known.txt)
for n in 1 2 3 4; do [ -f $W/p$n ] || continue; case "$(blkid -p -o value -s TYPE $W/p$n 2>/dev/null)" in ext2|ext3|ext4) k=--ext4;; vfat) k=--fat;; *) continue;; esac; python3 -I "$(dirname "$0")/secret-gate.py" $k $W/p$n | sed "s/^/p$n: /"; [ ${PIPESTATUS[0]} = 0 ] || no "p$n holds a key, a token or a password, or could not be read"; done
# PUBLIC=1: OUR MESA (/usr/lib/ultra-mesa) is compiled on our build computers, so its libraries can carry build paths and machine
# names (__FILE__, debug info) that the text scan above never opens: every file there is read in place with strings -a against PRIVATE
if [ "${PUBLIC:-0}" = 1 ]; then for n in 2 4; do [ -f $W/p$n ] || continue; debugfs -R "stat /usr/lib/ultra-mesa" $W/p$n 2>/dev/null < /dev/null | grep -q Inode || continue
  printf 'ls -p %s\n' /usr/lib/ultra-mesa > $W/mv; : > $W/mf
  while [ -s $W/mv ]; do debugfs -f $W/mv $W/p$n 2>/dev/null < /dev/null | awk -F/ -v out=$W/mf '/^debugfs: ls -p /{d=substr($0,16); next} NF>=7 && $6!="." && $6!=".." { p=d "/" $6; if ($3 ~ /^0?40/) print "ls -p " p; else if ($3 ~ /^0?100/) print p >> out }' > $W/mv.n; mv $W/mv.n $W/mv; done
  c=0; h=0; while IFS= read -r f; do c=$((c+1)); m=$(debugfs -R "cat $f" $W/p$n 2>/dev/null < /dev/null | strings -a | LC_ALL=C grep -m1 -E "$PRIVATE"); [ -n "$m" ] && { echo "$f"; h=1; }; done < $W/mf
  [ $h = 0 ] && echo "p$n: our Mesa, $c files read with strings: no private strings" || no "private string in our Mesa (p$n /usr/lib/ultra-mesa)"; rm -f $W/mv $W/mv.n $W/mf; done; fi
# PUBLIC=1: no private title (build/private-titles.txt) is a game folder on the card
if [ "${PUBLIC:-0}" = 1 ]; then PT="$(dirname "$0")/private-titles.txt"; for n in 2 4; do [ -f $W/p$n ] || continue
  for g in $(debugfs -R "ls -p /opt/r36/games" $W/p$n 2>/dev/null | awk -F/ 'NF>5 && $6 !~ /^[.]/ {print $6}'); do
    while read -r t; do case "$t" in ""|"#"*) continue;; esac; case "$g" in $t) echo "NOT SHIPPED: private title $g in /opt/r36/games (p$n)"; exit 1;; esac; done < "$PT"; done; done
  # (and on the games drive, p3: a card a console made for a friend carries the player's games there)
  if [ -f $W/p3 ]; then for g in $(MTOOLS_SKIP_CHECK=1 mdir -b -i $W/p3 :: 2>/dev/null | sed -n 's#^::/\([^/]*\)/$#\1#p'); do
    while read -r t; do case "$t" in ""|"#"*) continue;; esac; case "$g" in $t) echo "NOT SHIPPED: private title $g on the games drive (p3)"; exit 1;; esac; done < "$PT"; done; fi
  echo "public card: no private title"; fi
# PUBLIC=1, only when you keep hash lists in build/pack-hashes/: no file of a pack you must not ship is on the card under any name: every regular
# file of 64 bytes or more under /opt /usr/local /home on p2 (and p4), and every file on p3 (R36GAMES, mtools), is hashed in place
# (one debugfs run streams them all, sized by its own ls -p) against build/pack-hashes/*.txt.
if [ "${PUBLIC:-0}" = 1 ] && [ -d "$(dirname "$0")/pack-hashes" ]; then t0=$SECONDS; PH=$(dirname "$0")/pack-hashes; awk '!/^#/ && NF{print $1}' "$PH"/*.txt > $W/ph.txt 2>/dev/null
  [ "$(wc -l < $W/ph.txt)" -gt 0 ] || no "no pack hash lists in $PH"
  for n in 2 4; do [ -f $W/p$n ] || continue; case "$(blkid -p -o value -s TYPE $W/p$n 2>/dev/null)" in ext2|ext3|ext4) ;; *) continue;; esac
    printf 'ls -p %s\n' /opt /usr/local /home > $W/lv; : > $W/pf
    while [ -s $W/lv ]; do debugfs -f $W/lv $W/p$n 2>/dev/null | awk -F/ -v out=$W/pf '/^debugfs: ls -p /{d=substr($0,16); next}
        NF>=7 && $6!="." && $6!=".." { p=(d=="/"?"":d) "/" $6; if ($3 ~ /^0?40/) print "ls -p " p; else if ($3 ~ /^0?100/ && $7>=64) print $7 "\t" p >> out }' > $W/lv.next; mv $W/lv.next $W/lv; done
    cut -f2- $W/pf | sed 's/^/cat /' > $W/pc
    debugfs -f $W/pc $W/p$n 2>/dev/null | python3 -I -c 'import sys,hashlib
h=set(open(sys.argv[1]).read().split()); i=sys.stdin.buffer; n=0
for l in open(sys.argv[2]):
  s,p=l.rstrip("\n").split("\t",1); s=int(s); d=hashlib.sha256()
  if not i.readline().startswith(b"debugfs: cat "): print("HIT (read out of step, not checked) "+p); break
  while s: b=i.read(min(s,1<<20)); s-=len(b); d.update(b); s=0 if not b else s
  n+=1
  if d.hexdigest() in h: print("HIT "+p)
print("COUNT %d"%n)' $W/ph.txt $W/pf > $W/phit
    grep "^HIT " $W/phit | head -30 | while read -r _ f; do echo "NOT SHIPPED: listed file $f (p$n)"; done; grep -q "^HIT " $W/phit && bad=1 \
      || echo "p$n: no private pack file ($(sed -n 's/^COUNT //p' $W/phit) files hashed in /opt /usr/local /home)"; done
  if [ -f $W/p3 ] && [ "$T3" = vfat ]; then command -v mcopy >/dev/null || apt-get -qq install -y mtools >/dev/null
    c=0; while IFS= read -r f; do c=$((c+1)); h=$(mcopy -n -i $W/p3 "$f" - 2>/dev/null | sha256sum | cut -d" " -f1)
      grep -qx "$h" $W/ph.txt && { echo "NOT SHIPPED: listed file ${f#::} (p3)"; bad=1; }; done < <(mdir -i $W/p3 -/ -b :: 2>/dev/null | grep -v "/$")
    echo "p3: $c files hashed against the pack lists"; fi
  echo "pack hash check: $((SECONDS-t0)) s"; rm -f $W/ph.txt $W/lv $W/pf $W/pc $W/phit; fi
# PUBLIC=1: R36GAMES (p3, FAT) gets the same private-string and private-title checks as the system drive, read in place with mtools
if [ "${PUBLIC:-0}" = 1 ] && [ -f $W/p3 ] && [ "$T3" = vfat ]; then c=0; PT="$(dirname "$0")/private-titles.txt"
  while IFS= read -r f; do case "$f" in */) n=$(basename "${f%/}"); while read -r t; do case "$t" in ""|"#"*) continue;; esac; case "$n" in $t) no "private title $n on p3";; esac; done < "$PT"; continue;; esac
    case "${f,,}" in *.png|*.jpg|*.jpeg|*.webp|*.glb|*.bin|*.ogg|*.opus|*.wav|*.mp3|*.mp4|*.ttf|*.woff|*.woff2|*.zst|*.gz|*.xz|*.ktx2|*.wasm|*.img) continue;; esac
    c=$((c+1)); MTOOLS_SKIP_CHECK=1 mcopy -n -i $W/p3 "$f" - 2>/dev/null | LC_ALL=C grep -aqE "$PRIVATE" && no "private string in p3 ${f#::}"; done < <(MTOOLS_SKIP_CHECK=1 mdir -i $W/p3 -/ -b :: 2>/dev/null)
  echo "p3: $c files read for private strings, folder names checked against private titles"; fi
a=$(sha256sum < "$I" | cut -d' ' -f1)
for z in zst xz; do [ -f "$I.$z" ] || continue; c=zstd; [ $z = xz ] && c=xz
  $c -tq "$I.$z" && echo "$z: $c -t passes" || no "$I.$z fails $c -t"
  b=$($c -dc "$I.$z" | sha256sum | cut -d' ' -f1); [ "$a" = "$b" ] && echo "$z unpacks to the image: $a" || no "the .$z does not unpack to the image ($b, image $a)"; done
# THE ASSET GATE (17 Dec 2026: the 0.3.4 public runtime shipped DUSTLINE without its assets/ folder and its ground drew black): every
# asset path a game on the card names as a plain string literal in its own .html/.mjs/.js is a file on the card (build/asset-gate.sh,
# read in place with debugfs, p2 and p4 when it holds a system)
for n in 2 4; do [ -f $W/p$n ] || continue; case "$(blkid -p -o value -s TYPE $W/p$n 2>/dev/null)" in ext2|ext3|ext4) ;; *) continue;; esac
  ST=$(debugfs -R "stat /opt/r36/games" $W/p$n 2>/dev/null < /dev/null); grep -q "^Inode" <<< "$ST" || continue
  AG=$(GATE_TMP=$W bash "$(dirname "$0")/asset-gate.sh" --ext2 $W/p$n) && echo "p$n $(tail -1 <<< "$AG")" || { printf '%s\n' "$AG" | head -40; no "p$n: a game names asset files that are not on the card"; }; done
# THE TEST KEY (0.3.10): a card that carries it lets a trusted computer run what we signed for testing. No customer's card ever does: only a version that ends in -TEST may, whatever the build was told
# THE MEASURING KERNEL ONLY ON A TEST CARD (0.3.10): it lets its user read what every program does. On any card without the test key there is no trace of it; on one that has it, the usual kernel is the one that starts
if [ -f $W/p2 ] && [ -f $W/p1 ]; then BK=0; mdir -b -i $W/p1 :: 2>/dev/null | grep -qi 'image-bench' && BK=1; debugfs -R "ls -p /usr/lib/modules" $W/p2 2>/dev/null < /dev/null | grep -q -- '-bench/' && BK=$((BK + 2)); debugfs -R "stat /usr/local/sbin/r36-kernel" $W/p2 2>/dev/null < /dev/null | grep -q '^Inode' && BK=$((BK + 4))
  HK=$(debugfs -R "cat /etc/r36/test-key.pub" $W/p2 2>/dev/null < /dev/null | tr -d '[:space:]'); EX=$(mtype -i $W/p1 ::extlinux/extlinux.conf 2>/dev/null | tr -d '\r')
  if [ $BK = 0 ]; then echo "no measuring kernel on this card"; elif [ -z "$HK" ]; then no "a measuring kernel, or part of one, on a card that is not a test card ($BK)"; elif [ $BK != 7 ]; then no "the measuring kernel is only partly on this card ($BK of 7)"
  elif grep -q 'bench' <<< "$EX"; then no "the measuring kernel would start by itself"; else echo "test card: a measuring kernel beside the usual one, which is the one that starts"; fi; fi
# THE HARDWARE TRIALS ONLY ON A TEST CARD (23 Dec 2026, evening): the fast settings (graphics 600 MHz, memory 786 MHz, graphics voltage by grade and its kernel). All of it or none, never the start that comes by itself, and each
# board file is the plain one with its named changes (made again here, byte for byte). On ANY card the plain board files have neither step and the graphics ceiling is at most 480 for an R36 Ultra: 600 has been tried on one console only
if [ -f $W/p2 ] && [ -f $W/p1 ]; then TC=0; for t in best mem gpu; do mdir -b -i $W/p1 ::/trial-$t 2>/dev/null < /dev/null | grep -qi '\.dtb' && TC=$((TC + 1)); done; mdir -b -i $W/p1 ::/trial-best 2>/dev/null < /dev/null | grep -qi '/Image' && TC=$((TC + 1))
  for f in /usr/local/sbin/r36-trial /etc/systemd/system/r36-trial-back.service /etc/systemd/system/sysinit.target.wants/r36-trial-back.service /etc/systemd/system/r36-trial-end.service /etc/systemd/system/multi-user.target.wants/r36-trial-end.service; do debugfs -R "stat $f" $W/p2 2>/dev/null < /dev/null | grep -q '^Inode' && TC=$((TC + 1)); done
  mkdir -p $W/fast; mcopy -n -o -i $W/p1 '::dtb/*.dtb' $W/fast/ 2>/dev/null; for f in $W/fast/*.dtb; do [ -f "$f" ] || continue; for n in /opp-table-1/opp-600000000 /dmc_opp_table/opp-786000000; do [ -z "$(fdtget -t u "$f" $n opp-hz 2>/dev/null)" ] || [ "$(fdtget "$f" $n status 2>/dev/null)" = disabled ] || no "the plain board file $(basename $f) has ${n##*/}: a step no console for sale may have"; done; rm -f "$f"; done; rmdir $W/fast
  GD=$(debugfs -R "cat /etc/r36/device.json" $W/p2 2>/dev/null < /dev/null); if grep -q '"id": "r36-ultra"' <<< "$GD"; then GM=$(sed -n 's/.*"gpu_max_mhz": *\([0-9]*\).*/\1/p' <<< "$GD"); [ "${GM:-0}" -ge 1 ] && [ "$GM" -le 480 ] || no "the graphics ceiling in device.json is ${GM:-none}, not 480 or less"; fi
  TV=$(debugfs -R "cat /etc/r36/version" $W/p2 2>/dev/null < /dev/null | tr -d '\n'); TX=$(for f in extlinux.conf good.conf factory.conf; do mtype -i $W/p1 ::extlinux/$f 2>/dev/null; done; mdir -b -i $W/p1 :: 2>/dev/null | grep -iE 'r36-trial|r36fast' | sed 's/^/trial /'; mtype -i $W/p1 ::r36slot.txt 2>/dev/null | tr -d '\r' | grep '^r36try=.' | sed 's/^/trial /')
  if [ $TC = 0 ]; then echo "no hardware trials on this card"; elif ! [[ "$TV" =~ -TEST[0-9]*$ ]]; then no "hardware trials on a card that is not a test card ($TV)"; elif [ $TC != 9 ]; then no "the hardware trials are only partly on this card ($TC of 9)"
  elif ! mtype -i $W/p1 ::boot.scr 2>/dev/null | grep -aq 'r36fast.txt'; then no "boot.scr does not ask whose console it is before a fast start"
  elif grep -q trial <<< "$TX"; then no "a hardware trial would start by itself, or the card already belongs to a console"
  elif [ "$(mtype -i $W/p1 ::trial-best/Image 2>/dev/null | sha256sum | cut -c1-64)" != "$(tr -d '[:space:]' < "$(dirname "$0")/trial/best-kernel.sha256")" ]; then no "the fast settings' kernel is not the one named in build/trial/best-kernel.sha256"
  else tn=0; mkdir -p $W/tr/w; TF=$(mdir -b -i $W/p1 ::/trial-best 2>/dev/null | tr -d '\r' | sed 's#.*/##' | grep 'dtb$'); for f in $TF; do mcopy -n -o -i $W/p1 ::/dtb/$f $W/tr/$f && bash "$(dirname "$0")/trial/trial-dtb.sh" $W/tr/$f $W/tr/w > /dev/null || { no "trial board files cannot be made again from $f"; continue; }
      for t in best mem gpu; do mtype -i $W/p1 ::/trial-$t/$f 2>/dev/null | cmp -s - $W/tr/w/trial-$t/$f && tn=$((tn + 1)) || no "trial-$t/$f is not the plain board file with its named changes"; rm -f $W/tr/w/trial-$t/$f; done; rm -f $W/tr/$f; done
    if [ $tn = 0 ]; then no "no trial board file could be read"; elif [ $tn = $(( $(wc -w <<< "$TF") * 3 )) ]; then echo "test card: hardware trials, the plain start is the usual one, $tn board files, each the plain one with its named changes"; fi; rmdir $W/tr/w/trial-* $W/tr/w $W/tr; fi; fi
# AUTOMATIC UPDATES (25 Dec 2026): off only on a card that was asked for that way (UPDATES=off), on either system, and then really off: never by accident, and never on when somebody counts on off
if [ -f $W/p2 ]; then UO=0; for n in 2 4; do [ -f $W/p$n ] && debugfs -R "stat /etc/r36/updates-off" $W/p$n 2>/dev/null < /dev/null | grep -q '^Inode' && UO=$((UO + n)); done
  if [ "${UPDATES:-}" = off ]; then [ $((UO & 2)) = 2 ] && echo "automatic updates: off, as asked" || no "UPDATES=off was asked for and the card does not say so"; elif [ $UO != 0 ]; then no "automatic updates are off on this card and nobody asked for that (UPDATES=off)"; else echo "automatic updates: on"; fi; fi
if [ -f $W/p2 ]; then TK=$(debugfs -R "cat /etc/r36/test-key.pub" $W/p2 2>/dev/null < /dev/null | tr -d '\n'); TV=$(debugfs -R "cat /etc/r36/version" $W/p2 2>/dev/null < /dev/null | tr -d '\n')
  TW=$(tr -d '[:space:]' < "$(dirname "$0")/test-ed25519.pub"); TS=0; for n in 2 4; do [ -f $W/p$n ] && debugfs -R "stat /etc/r36/test-key.pub" $W/p$n 2>/dev/null < /dev/null | grep -q '^Inode' && TS=1; done
  # (23 Dec 2026: TEST3 went out without the key, this line only said so, and the console answered 404 to every test runtime. A test card without it is no test card.)
  if [[ "$TV" =~ -TEST[0-9]*$ ]]; then if [ -z "$TK" ]; then no "a test card without the test key ($TV): build it with TEST_KEY"; elif [ "$TK" = "$TW" ]; then echo "test key: on this test card ($TV), ours and no other"; else no "a test card with a key that is not our test key ($TV)"; fi
  elif [ $TS = 1 ]; then no "the card carries the test key and is not a test card ($TV)"; else echo "test key: not on this card"; fi; fi
rm -f $W/p1 $W/p2 $W/p3 $W/p4 $W/fsck*.txt; rmdir $W
[ $bad = 0 ] && echo "IMAGE GATE PASSED" || exit 1
