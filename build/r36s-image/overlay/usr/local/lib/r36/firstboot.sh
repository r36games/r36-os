#!/bin/bash
# First start on a new card: grow the R36GAMES drive to fill the card, once.
set -u
DONE=/var/lib/r36/resized
P3=$(findfs PARTUUID=52365301-03 2>/dev/null); DISK=/dev/$(lsblk -no PKNAME "$P3" 2>/dev/null)
# (19 Dec: the drive must be mounted to say what it holds. Not mounted, it looked empty, and the card's own films would have been formatted away)
mountpoint -q /games || mount /games 2>/dev/null
if [ -b "$DISK" ] && [ -b "$P3" ] && mountpoint -q /games; then
  END=$(blockdev --getsz "$DISK"); START=$(cat /sys/class/block/${P3##*/}/start); SIZE=$(cat /sys/class/block/${P3##*/}/size)
  # only when the card has more than 64 MB past the drive, and the drive holds nothing but our note and the card's own demo movies
  # and music (Movies, Music: exactly the files .r36media lists, put there by patch-image.sh MEDIA=). Those move to the system drive
  # across the grow and back, when it has 300 MB to spare after them; else the grow wins and they go.
  OURS=$(cd /games 2>/dev/null && find Movies Music -type f ! -name CREDITS.txt ! -name .credits.json 2>/dev/null | sort)
  if [ $(( END - START - SIZE )) -gt 131072 ] && [ "$(ls /games 2>/dev/null | grep -vxc -e 'PUT YOUR GAMES HERE.txt' -e Movies -e Music)" = 0 ] \
     && [ "$OURS" = "$(sort /games/.r36media 2>/dev/null)" ]; then
    K=/var/lib/r36/media-keep; mkdir -p $K
    # (20 Dec 2026: about 45 s with nothing said. The loading screen puts the words up while this note is here, ultra-splash.c)
    grep -qs '"language": *"es' /boot/firmware/r36-settings.json /boot/firmware/r36-setup.json && echo es > /run/r36-first-note || echo en > /run/r36-first-note
    if [ -n "$OURS" ] && [ $(( $(df -Pm $K | awk 'NR==2{print $4}') - $(du -sm /games/Movies /games/Music | awk '{t+=$1}END{print t}') )) -gt 300 ]; then
      mv /games/Movies /games/Music /games/.r36media $K/ 2>/dev/null; fi
    umount /games 2>/dev/null
    echo ",+" | sfdisk -q --no-reread -N 3 "$DISK" && partx -u "$DISK" && mkfs.vfat -F 32 -n R36GAMES "$P3" >/dev/null
    mount /games && : > /games/.r36games && printf 'Put your own games here.\r\nEach game is a folder with an index.html, or a .zip of one.\r\n' > "/games/PUT YOUR GAMES HERE.txt"
    if mountpoint -q /games; then for f in Movies Music .r36media; do [ -e $K/$f ] && mv $K/$f /games/; done; rmdir $K 2>/dev/null; fi
  fi
fi
# the Media folders on the games drive (the library service indexes these and the same folders on External storage)
# (the drive is FAT: names are not case-sensitive, so a card made with the older lower-case folders keeps them)
mountpoint -q /games && mkdir -p /games/Movies /games/Music /games/Photos /games/Screenshots /games/Saves 2>/dev/null
# the language the R36 desktop app chose before the card went in (BOOT/r36-settings.json {"language": "es-419"}, docs/language.md):
# put into settings.json now, so the very first screen is in that language. ultra-run reads the same file at every start (lang/index.mjs
# fromCard) and takes it again only when the file is newer than access.langBoot, so a choice made later in Settings stays.
python3 - /boot/firmware/r36-settings.json "${R36_OS_ROOT:-}/opt/r36/state/settings.json" <<'LANG' || true
import json, os, sys
src, dst = sys.argv[1], sys.argv[2]
try: lang = str(json.load(open(src)).get('language', '')).strip().replace('_', '-').lower(); at = int(os.stat(src).st_mtime * 1000)
except Exception: sys.exit(0)
lang = {'en': 'en', 'es': 'es-419'}.get(lang[:2])
if not lang: sys.exit(0)
try: s = json.load(open(dst))
except Exception: s = {}
a = s.setdefault('access', {})
if at > int(a.get('langBoot') or 0):
  a['lang'], a['langBoot'] = lang, at
  os.makedirs(os.path.dirname(dst), exist_ok=True); open(dst + '.new', 'w').write(json.dumps(s, indent=1)); os.replace(dst + '.new', dst)
LANG
mkdir -p /var/lib/r36; mountpoint -q /games && touch $DONE; sync;   # (the drive was not there: looked at again at the next start)
 rm -f /run/r36-first-note; echo 2 > /run/r36-stage   # (loader: the card is ready)
