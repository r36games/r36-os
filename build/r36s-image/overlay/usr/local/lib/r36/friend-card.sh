#!/bin/bash
# Checked-against: external.sh and 60-r36-external.rules (how the second TF slot is told from the card we started from),
# assemble.sh (the card's layout: bootloader in sectors 64..32767, disk number 52365301, p1 BOOT FAT, p2 ext4 r36system, p3 FAT
# R36GAMES; fstab and extlinux by PARTUUID), firstboot.sh (what a new card does at its first start), patch-image.sh PUBLIC=1 (the
# test link a card for anyone never holds) and image-gate.sh (the private strings and titles, as the hashed list
# /usr/local/lib/r36/private-gate.json that patch-image.sh writes from image-gate.sh's own list). 15 Dec 2026.
# MAKE A CARD FOR A FRIEND (Settings > Storage): a clean new R36 Games OS card from the running system, on a spare card in TF2
# (or, on a one-slot console, a card in a USB card reader).
#   friend-card.sh find              -> JSON: the spare cards the console sees, each with size, names, parts, used space, a few
#                                       top-level names, and ok/why (why not: the start card, the built-in storage, too small)
#   friend-card.sh write DEV [LANG]  -> erases DEV and makes the card; progress as JSON in $ST; exit 0 only when the card is ready
# (0.3.8: the shader cache, /var/cache/r36-mesa, is left out on purpose: the friend's console compiles for its own driver build and
# shader-warm.sh fills it there in the background.)
# The card gets: the bootloader and BOOT of this console (not its settings, start report or screen choice), the system (no saves,
# profiles, settings, account, privacy choices, Wi-Fi networks, paired pads, ssh keys, test link, logs), the games (the game
# folders in /opt/r36/games and on the games drive; no Saves, Screenshots, Movies, Music or Photos). It starts like a new card:
# firstboot, the screen check and new ssh keys run on the friend's console. BOOT/r36-settings.json holds the language. The update
# feed and its signing keys are part of the system (/opt/r36/ultra_update.mjs), so the friend's card updates like any other.
# Never written: the card the console started from (the disk mounted at /, whose PARTUUID must be the root= of /proc/cmdline), the
# built-in eMMC (type MMC), any disk with a partition mounted at / /boot/firmware or /games.
# (Sim only: R36_FC_ROOT/BOOT/GAMES/CMDLINE/SYS/STATE stand in for the running system; R36_FC_TYPES="loop3=SD" gives a loop device
# a slot type. Settings never sets these.)
set -u
ROOT=${R36_FC_ROOT:-/}; BOOT=${R36_FC_BOOT:-/boot/firmware}; GAMES=${R36_FC_GAMES:-/games}; CMDLINE=${R36_FC_CMDLINE:-/proc/cmdline}
SYS=${R36_FC_SYS:-/sys}; ST=${R36_FC_STATE:-/run/r36-friend-card.json}; BUSY=/run/r36-friend-card.busy
NODE=${R36_FC_NODE:-/opt/r36/node/bin/node}; GATEJS=${R36_FC_GATEJS:-$ROOT/opt/r36/settings/storage.mjs}
GATELIST=${R36_FC_GATELIST:-$ROOT/usr/local/lib/r36/private-gate.json}; ID=52365301; MB=2048   # (sectors in a MB)
GAMES_MIN=$((256 * MB))   # the smallest games drive a friend card gets
json() { local s=${1//\\/\\\\}; s=${s//\"/\\\"}; printf '"%s"' "$(printf '%s' "$s" | tr -d '\000-\037')"; }
src() { findmnt -no SOURCE -M "$1" 2>/dev/null | head -1; }
pk() { local d=${1#/dev/} p; p=$(lsblk -no PKNAME "/dev/$d" 2>/dev/null | head -1); [ -n "$p" ] && echo "$p" || echo "$d"; }
# the disk the console started from: the disk of the partition mounted at /, and its PARTUUID must be the one /proc/cmdline names
# (two of our cards share a disk number, so the PARTUUID alone could name the spare card too: the mount decides, the cmdline confirms)
bootdisk() { local s want got; s=$(src "$ROOT"); [ -b "$s" ] || return 1
  want=$(tr ' ' '\n' < "$CMDLINE" | sed -n 's/^root=PARTUUID=//p' | head -1); got=$(blkid -s PARTUUID -o value "$s" 2>/dev/null)
  [ -n "$want" ] && [ "${want,,}" = "${got,,}" ] || return 1; pk "$s"; }
# every disk that holds a partition the system runs from or keeps open as a system folder
held() { local m s; for m in "$ROOT" "$BOOT" "$GAMES" / /boot/firmware /games; do s=$(src "$m"); [ -b "$s" ] && pk "$s"; done | sort -u; }
dtype() { local b=$1 t kv; t=$(cat "$SYS/block/$b/device/type" 2>/dev/null)
  if [ -z "$t" ]; then case "$(readlink -f "$SYS/block/$b")" in */usb[0-9]*) t=USB ;; esac; fi
  for kv in ${R36_FC_TYPES:-}; do [ "${kv%%=*}" = "$b" ] && t=${kv#*=}; done; echo "$t"; }
slots() { local n; n=$(sed -n 's/.*"slots": *\([0-9]\).*/\1/p' "$ROOT/etc/r36/device.json" 2>/dev/null | head -1); echo "${n:-1}"; }
# the layout of this console's card (p1, p2 from its own table): the friend card gets the same p1 and p2, and p3 to its end
geom() { sfdisk -d "/dev/$1" 2>/dev/null | awk -F'[=,]' '$1 ~ /^\/dev\// {gsub(/ /,""); n++; print n, $2, $4}'; }
# what goes from the games drive: every game there (folders, zips, html files; and .r36/big, the big files of the games on the system drive) but the player's own things
games_list() { local e; [ -d "$GAMES" ] || return 0; for e in "$GAMES"/* "$GAMES"/.r36games "$GAMES"/.r36/big; do [ -e "$e" ] || continue
  case "${e##*/}" in Saves|Saves-old-*|Screenshots|Movies|Music|Photos|R36-REPORT*|.Trash*|"System Volume Information"|lost+found) continue ;; esac; echo "$e"; done; }
need() { local g s2 n2 gs k; g=$(geom "$1"); read _ s2 n2 <<< "$(sed -n 2p <<< "$g")"; [ -n "$n2" ] || { echo 0; return; }
  k=$(games_list | tr '\n' '\0' | xargs -0 -r du -sk --apparent-size 2>/dev/null | awk '{s+=$1} END{print s+0}')
  gs=$(( k * 2 * 11 / 10 + 64 * MB )); [ $gs -lt $GAMES_MIN ] && gs=$GAMES_MIN; echo $(( s2 + n2 + gs )); }
human() { awk -v b="$1" 'BEGIN{ if (b >= 1e9) printf "%.1f GB", b/1e9; else printf "%d MB", b/1e6 }'; }

look() {   # one disk as JSON (its parts with label, kind, size, used; a few top-level names), mounted read only just to look
  local b=$1 why=$2 bytes model parts="" top="" p mp own used fs lab sz o n=0 L=/run/r36-fc-look
  bytes=$(( $(cat "$SYS/block/$b/size" 2>/dev/null || echo 0) * 512 )); model=$(cat "$SYS/block/$b/device/name" "$SYS/block/$b/device/model" 2>/dev/null | head -1 | xargs)
  for p in $(lsblk -lnpo NAME "/dev/$b" 2>/dev/null | tail -n +2); do fs=$(blkid -s TYPE -o value "$p" 2>/dev/null); lab=$(blkid -s LABEL -o value "$p" 2>/dev/null)
    sz=$(( $(blockdev --getsz "$p" 2>/dev/null || echo 0) * 512 )); used=-1; mp=$(findmnt -no TARGET -S "$p" 2>/dev/null | head -1); own=0
    if [ -z "$mp" ] && [ -n "$fs" ]; then mkdir -p $L; case "$fs" in ext*) o=ro,noload ;; *) o=ro ;; esac
      mount -t "$fs" -o $o "$p" $L 2>/dev/null && { mp=$L; own=1; }; fi
    if [ -n "$mp" ]; then used=$(df -B1 --output=used "$mp" | tail -1 | tr -d ' ')
      for e in "$mp"/*; do [ -e "$e" ] && [ $n -lt 6 ] || continue; case "${e##*/}" in lost+found|"System Volume Information") continue ;; esac; top="$top${top:+,}$(json "${e##*/}")"; n=$((n + 1)); done
      [ $own = 1 ] && umount $L; fi
    parts="$parts${parts:+,}{\"dev\":$(json "$p"),\"label\":$(json "$lab"),\"fs\":$(json "$fs"),\"bytes\":$sz,\"used\":$used}"; done
  printf '{"dev":"%s","type":"%s","bytes":%s,"model":%s,"parts":[%s],"top":[%s],"ok":%s,"why":%s}' "$b" "$(dtype "$b")" "$bytes" "$(json "$model")" "$parts" "$top" \
    "$([ -z "$why" ] && echo true || echo false)" "$(json "$why")"; }

# why DEV may not be written ("" when it may): the one check that both find and write use
refuse() { local b=$1 boot t h min; boot=$(bootdisk) || { echo "The console could not tell which card it started from, so it makes no card"; return; }
  [ "$b" = "$boot" ] && { echo "This is the card the console started from"; return; }
  for h in $(held); do [ "$b" = "$h" ] && { echo "This card holds the running system"; return; }; done
  t=$(dtype "$b"); [ "$t" = MMC ] && { echo "This is the storage built into the console"; return; }
  case "$t" in SD|USB) ;; *) echo "This is not a card in a card slot or a USB card reader"; return ;; esac
  [ "$(cat "$SYS/block/$b/ro" 2>/dev/null)" = 1 ] && { echo "This card is locked: slide its lock switch up"; return; }
  [ "$(geom "$boot" | wc -l)" = 3 ] || { echo "This console's card has a layout this cannot copy"; return; }
  min=$(need "$boot"); [ "$(cat "$SYS/block/$b/size" 2>/dev/null || echo 0)" -ge "$min" ] || { echo "This card is too small: it needs at least $(human $((min * 512)))"; return; }
  echo ""; }

find_cards() { local b t out="" boot="" min=0
  boot=$(bootdisk) && min=$(( $(need "$boot") * 512 ))
  for b in $(ls "$SYS/block"); do case "$b" in ram*|zram*|mtdblock*|*boot[0-9]|*rpmb|dm-*|sr*) continue ;; esac
    t=$(dtype "$b"); case "$t" in SD|USB) ;; *) continue ;; esac   # (the built-in storage, type MMC, is never offered)
    [ "$b" = "$boot" ] && continue; [ "$(cat "$SYS/block/$b/size" 2>/dev/null || echo 0)" -gt 0 ] || continue
    out="$out${out:+,}$(look "$b" "$(refuse "$b")")"; done
  printf '{"slots":%s,"min":%s,"cards":[%s]}\n' "$(slots)" "$min" "$out"; }

# ---- write ----
W=/run/r36-fc; PCT=0; WATCH=; DEV=
phase() { PCT=$2; printf '{"phase":"%s","pct":%s,"text":%s,"dev":"%s","at":%s}\n' "$1" "$2" "$(json "$3")" "$DEV" "$(date +%s)" > "$ST.tmp"; mv -f "$ST.tmp" "$ST"; echo "friend-card: $1 $2% $3"; }
cleanup() { [ -n "$WATCH" ] && kill "$WATCH" 2>/dev/null; WATCH=; for m in $W/src $W/b $W/r $W/g; do mountpoint -q $m && umount $m; done; sync; rm -f "$BUSY"; }
fail() { cleanup; phase failed "$PCT" "$1"; exit 1; }
copy_watch() { local to=$1 total=$2 from=$3 span=$4 text=$5 u p was=-1; while sleep 2; do u=$(df -B1 --output=used "$to" | tail -1 | tr -d ' ')
    [ "$u" -gt "$total" ] && u=$total; p=$(( from + u * span / (total + 1) )); [ $p = $was ] || phase copy $p "$text" > /dev/null; was=$p; done; }

write_card() {
  DEV=${1#/dev/}; local b=$DEV lang=${2:-en} why boot g s1 n1 s2 n2 P1 P2 P3 total p m f E
  [[ "$lang" =~ ^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})?$ ]] || lang=en
  phase check 0 "Checking the card"
  [ -b "/dev/$b" ] || fail "The card is gone: put it back in and look again"
  why=$(refuse "$b"); [ -z "$why" ] || fail "$why"
  boot=$(bootdisk); echo "$b" > "$BUSY"   # (external.sh leaves this card alone while it is made)
  [ -s "$GATELIST" ] || fail "This console has no privacy check list: update the console first"
  for p in $(lsblk -lnpo NAME "/dev/$b" | tail -n +2); do for m in $(findmnt -no TARGET -S "$p"); do umount "$m" 2>/dev/null || fail "The card is in use: close what is open on it"; done; done
  [ -x /usr/local/lib/r36/external.sh ] && /usr/local/lib/r36/external.sh state >/dev/null 2>&1
  g=$(geom "$boot"); read _ s1 n1 <<< "$(sed -n 1p <<< "$g")"; read _ s2 n2 <<< "$(sed -n 2p <<< "$g")"
  [ "$s1" = 32768 ] || fail "This console's card has a layout this cannot copy"
  phase erase 2 "Erasing the card"
  wipefs -qa $(lsblk -lnpo NAME "/dev/$b" | tail -n +2) "/dev/$b" >/dev/null 2>&1
  # the bootloader (sectors 1..32767) as this console starts from it; then a new table with our disk number
  dd if="/dev/$boot" of="/dev/$b" bs=512 skip=1 seek=1 count=32767 conv=fsync status=none || fail "The card could not be written: try another card"
  printf 'label: dos\nlabel-id: 0x%s\nstart=%s, size=%s, type=c, bootable\nstart=%s, size=%s, type=83\nstart=%s, type=c\n' $ID $s1 $n1 $s2 $n2 $((s2 + n2)) \
    | sfdisk -q --no-reread --wipe always "/dev/$b" >/dev/null 2>&1 || fail "The card could not be written: try another card"
  blockdev --rereadpt "/dev/$b" 2>/dev/null || partx -u "/dev/$b" 2>/dev/null; partx -a "/dev/$b" 2>/dev/null; udevadm settle 2>/dev/null; sleep 1
  P1=$(lsblk -lnpo NAME "/dev/$b" | sed -n 2p); P2=$(lsblk -lnpo NAME "/dev/$b" | sed -n 3p); P3=$(lsblk -lnpo NAME "/dev/$b" | sed -n 4p)
  [ -b "$P1" ] && [ -b "$P2" ] && [ -b "$P3" ] || fail "The card did not take its new parts: take it out, put it back and try again"
  for p in $P1 $P2 $P3; do for m in $(findmnt -no TARGET -S "$p"); do umount "$m"; done; done
  mkdir -p $W/src $W/b $W/r $W/g
  # ---- p1 BOOT: this console's start files, without its settings, its start report and its screen choice
  phase copy 4 "Copying the start files"
  mkfs.vfat -F 32 -n BOOT -i $ID "$P1" >/dev/null || fail "The card could not be written: try another card"
  mount -t vfat "$P1" $W/b || fail "The card could not be opened"
  tar -C "$BOOT" -cf - --exclude=./r36-settings.json --exclude='./R36-REPORT*' --exclude='./r36-panel-*' --exclude='./r36-board*' --exclude='./System Volume Information' . \
    | tar -C $W/b -xf - --no-same-owner --no-same-permissions 2>/dev/null; [ -s $W/b/extlinux/extlinux.conf ] || fail "The start files did not copy"
  printf '{"language": "%s"}\n' "$lang" > $W/b/r36-settings.json
  # ---- p2 the system: the running system's own files (a bind mount shows / without what is mounted on it)
  phase copy 8 "Copying the system"
  mkfs.ext4 -q -F -L r36system "$P2" || fail "The card could not be written: try another card"
  mount -t ext4 "$P2" $W/r || fail "The card could not be opened"; mount --bind "$ROOT" $W/src && mount -o remount,bind,ro $W/src || fail "The system could not be read"
  total=$(df -B1 --output=used "$ROOT" | tail -1 | tr -d ' '); copy_watch $W/r "$total" 8 62 "Copying the system" & WATCH=$!
  tar -C $W/src -cf - --numeric-owner --xattrs --xattrs-include='*' --acls --sparse \
    --exclude='./opt/r36/state/*' --exclude=./opt/r36/state-trash --exclude=./opt/r36/exports --exclude='./var/lib/r36/*' \
    --exclude='./etc/ssh/ssh_host_*' --exclude=./var/lib/systemd/random-seed --exclude='./var/lib/systemd/timesync/*' --exclude='./var/log/journal/*' \
    --exclude='./etc/NetworkManager/system-connections/*' --exclude='./var/lib/NetworkManager/*' --exclude='./var/lib/iwd/*' --exclude='./var/lib/bluetooth/*' \
    --exclude='./tmp/*' --exclude='./var/tmp/*' --exclude=./root/.ssh --exclude='./root/.*_history' --exclude=./root/.cache --exclude='./var/cache/r36-mesa/*' --exclude='./home/*/.ssh' --exclude='./home/*/.*_history' --exclude='./home/*/.cache' \
    --exclude=./etc/r36/test_key --exclude=./etc/r36/sshd_test --exclude=./usr/local/lib/r36/cable.sh --exclude=./etc/systemd/system/r36-cable.service \
    --exclude=./etc/systemd/system/multi-user.target.wants/r36-cable.service --exclude='./lost+found/*' . \
    | tar -C $W/r -xpf - --numeric-owner --xattrs --xattrs-include='*' --acls || fail "The system did not copy: try another card"
  kill $WATCH 2>/dev/null; WATCH=
  : > $W/r/etc/machine-id; mkdir -p $W/r/var/lib/dbus; rm -f $W/r/var/lib/dbus/machine-id; ln -s /etc/machine-id $W/r/var/lib/dbus/machine-id; chmod 1777 $W/r/tmp $W/r/var/tmp 2>/dev/null
  find $W/r/var/log -type f -exec truncate -s 0 {} + 2>/dev/null
  # (a Wi-Fi network in the system's Wi-Fi template is taken out: the friend joins their own)
  for f in $W/r/etc/wpa_supplicant/*.conf; do [ -f "$f" ] && awk '/^[ \t]*network=\{/{s=1} !s{print} s && /^[ \t]*\}/{s=0}' "$f" > "$f.new" && mv "$f.new" "$f"; done
  grep -q "^PARTUUID=$ID-02 / " $W/r/etc/fstab && grep -q "^PARTUUID=$ID-03 /games " $W/r/etc/fstab || fail "The system's drive list is not the one this card needs"
  umount $W/src
  # ---- p3 R36GAMES: the games on the games drive, then the empty Media folders
  phase copy 72 "Copying the games"
  mkfs.vfat -F 32 -n R36GAMES -i 52365303 "$P3" >/dev/null || fail "The card could not be written: try another card"
  mount -t vfat -o iocharset=utf8 "$P3" $W/g || fail "The card could not be opened"
  if [ -n "$(games_list)" ]; then ( cd "$GAMES" && games_list | sed "s#^$GAMES/#./#" | tr '\n' '\0' | tar -cf - --null -T - ) | tar -C $W/g -xf - --no-same-owner --no-same-permissions 2>/dev/null; fi
  mkdir -p $W/g/Movies $W/g/Music $W/g/Photos $W/g/Screenshots $W/g/Saves; : > $W/g/.r36games
  [ -e "$W/g/PUT YOUR GAMES HERE.txt" ] || printf 'Put your games here: a file from Game Builder (My Game.html), a game zip, or a game folder.\r\nEject this drive, put the card back in the R36S and switch on. The game is on the menu.\r\n' > "$W/g/PUT YOUR GAMES HERE.txt"
  sync; umount $W/b $W/r $W/g || fail "The card could not be closed"
  # ---- verify: each part checks clean, then read back and compared with what it came from
  phase verify 80 "Checking the card"
  fsck.fat -n "$P1" >/dev/null 2>&1 || fail "The new card does not check clean (start files): try another card"
  e2fsck -fn "$P2" >/dev/null 2>&1 || fail "The new card does not check clean (system): try another card"
  fsck.fat -n "$P3" >/dev/null 2>&1 || fail "The new card does not check clean (games): try another card"
  [ "$(sfdisk --disk-id "/dev/$b" 2>/dev/null)" = "0x$ID" ] || fail "The card's table did not write"
  cmp -s <(dd if="/dev/$boot" bs=512 skip=64 count=32704 status=none) <(dd if="/dev/$b" bs=512 skip=64 count=32704 status=none) || fail "The card's bootloader did not write"
  mount -t vfat -o ro "$P1" $W/b && mount -t ext4 -o ro,noload "$P2" $W/r && mount -t vfat -o ro "$P3" $W/g && mount --bind "$ROOT" $W/src || fail "The new card could not be read back"
  ( cd "$BOOT" && find . -type f ! -name r36-settings.json ! -name 'R36-REPORT*' ! -name 'r36-panel-*' ! -name 'r36-board*' ! -path './System Volume Information/*' -print0 | xargs -0 sha256sum ) > $W/p1.sum
  ( cd $W/b && sha256sum -c --quiet $W/p1.sum ) > $W/p1.bad 2>&1 || { head -3 $W/p1.bad; fail "The start files read back different: try another card"; }
  grep -q "\"language\": \"$lang\"" $W/b/r36-settings.json || fail "The language did not write"
  E=$W/b/extlinux/extlinux.conf; grep -q "root=PARTUUID=$ID-02" $E && [ -s $W/b/Image ] && [ -s "$W/b$(sed -n 's/^ *FDT //p' $E | head -1 | tr -d '\r')" ] || fail "The card's start files are not complete"
  # the system: every program and setting file of ours, and 300 more files picked at random, the same as on this console
  ( cd $W/src && { find ./opt/r36 -maxdepth 2 -type f \( -name '*.mjs' -o -name '*.json' \) ! -path './opt/r36/state/*'
      find ./usr/local/lib/r36 ./etc/systemd/system ./etc/r36 -type f ! -name test_key ! -name sshd_test ! -name cable.sh ! -name r36-cable.service
      echo ./etc/fstab; echo ./opt/r36/node/bin/node; find ./usr/bin ./usr/lib ./opt/r36/games -xdev -type f 2>/dev/null | shuf -n 300; } | sort -u | tr '\n' '\0' | xargs -0 sha256sum ) > $W/p2.sum 2>/dev/null
  ( cd $W/r && sha256sum -c --quiet $W/p2.sum ) > $W/p2.bad 2>&1 || { head -3 $W/p2.bad; fail "The system read back different: try another card"; }
  for f in opt/r36/ultra_update.mjs etc/r36/version etc/r36/device.json; do [ -s "$W/r/$f" ] || fail "The card's system is not complete"; done
  ls $W/r/etc/ssh/ssh_host_* >/dev/null 2>&1 && fail "The card still holds this console's keys"
  [ -z "$(ls -A $W/r/opt/r36/state 2>/dev/null)" ] && [ -z "$(ls -A $W/r/var/lib/r36 2>/dev/null)" ] && [ -z "$(ls -A $W/g/Saves)" ] || fail "The card still holds this console's saves or settings"
  echo "friend-card: read back: p1 $(wc -l < $W/p1.sum) files and p2 $(wc -l < $W/p2.sum) files the same as this console; all three parts check clean"
  # ---- the image gate's private-string and private-title checks (PUBLIC rules) on the card as written
  phase gate 92 "Checking nothing private is on the card"
  "$NODE" "$GATEJS" gate "$GATELIST" $W/r $W/g > $W/gate.txt 2>&1 || { cat $W/gate.txt; fail "Something private is on this console. The card was not finished: erase it before you give it away"; }
  cat $W/gate.txt
  cleanup; phase ready 100 "Card ready: put it in your friend's R36"; }

case "${1:-find}" in
  find) find_cards ;;
  why) refuse "${2#/dev/}" ;;
  write) [ -n "${2:-}" ] || { echo "usage: friend-card.sh write DEV [LANG]"; exit 2; }
    exec 9> /run/r36-friend-card.lock; flock -n 9 || { echo "a card is being made already"; exit 1; }
    trap 'fail "Stopped before the card was finished: make it again"' INT TERM; write_card "$2" "${3:-en}" ;;
  *) echo "usage: friend-card.sh find | why DEV | write DEV [LANG]"; exit 2 ;;
esac
