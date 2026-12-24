#!/bin/bash
# The second TF slot, as External storage: mount <dev> | umount <dev> | eject | state.
# Only an SD card that is not the card we started from is mounted; the built-in eMMC (type MMC) is never touched.
set -u
MP=${R36_EXTERNAL:-/media/external}; F=${R36_EXTERNAL_STATE:-/run/r36-external}; SB=${R36_SYSBLOCK:-/sys/block}   # (R36_SYSBLOCK: a fake tree, build/r36s-image/test-tf-slots.sh)
state() {
  if mountpoint -q "$MP"; then
    L=$(blkid -s LABEL -o value "$(findmnt -no SOURCE "$MP")" 2>/dev/null)
    FREE=$(df -B1 --output=avail "$MP" | tail -1 | tr -d ' ')
    printf '{"mounted":true,"label":"%s","free":%s}\n' "${L//\"/}" "${FREE:-0}" > "$F.tmp"
  else printf '{"mounted":false,"label":"","free":0}\n' > "$F.tmp"; fi
  mv -f "$F.tmp" "$F"
}
case "${1:-state}" in
  mount)
    D=/dev/${2#/dev/}; B=$(lsblk -no PKNAME "$D" 2>/dev/null); [ -n "$B" ] || B=${D#/dev/}
    [ "$(cat $SB/$B/device/type 2>/dev/null)" = SD ] || exit 0
    [ "$(cat /run/r36-friend-card.busy 2>/dev/null)" = "$B" ] && exit 0   # (a card being made for a friend: Settings > Storage, friend-card.sh)
    ROOT=$(lsblk -no PKNAME "$(findmnt -no SOURCE /)" 2>/dev/null); [ "$B" = "$ROOT" ] && exit 0
    T=$(blkid -s TYPE -o value "$D"); case "$T" in vfat|exfat|ext4) ;; *) exit 0 ;; esac
    mountpoint -q "$MP" && exit 0; mkdir -p "$MP"
    case "$T" in ext4) O=noatime ;; exfat) O=noatime,umask=0022,iocharset=utf8 ;; *) O=noatime,umask=0022,iocharset=utf8,flush ;; esac
    fsck -a "$D" >/dev/null 2>&1; mount -t "$T" -o "$O" "$D" "$MP" && echo "external: $D on $MP"; state ;;
  umount)   # the card was pulled out: drop the mount at once
    D=/dev/${2#/dev/}; [ "$(findmnt -no SOURCE "$MP" 2>/dev/null)" = "$D" ] && umount -l "$MP"; state ;;
  eject)
    mountpoint -q "$MP" || { echo "no external card"; state; exit 0; }
    sync; if umount "$MP"; then echo "external card can be taken out"; else echo "external card is in use; close what is open on it"; state; exit 1; fi
    state ;;
  *) state; cat "$F" ;;
esac
