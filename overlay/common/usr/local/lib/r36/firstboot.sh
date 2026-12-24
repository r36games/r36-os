#!/bin/bash
# First start on a new card: grow the R36GAMES drive to fill the card, once.
set -u
DONE=/var/lib/r36/resized
P3=$(findfs PARTUUID=52365301-03 2>/dev/null); DISK=/dev/$(lsblk -no PKNAME "$P3" 2>/dev/null)
if [ -b "$DISK" ] && [ -b "$P3" ]; then
  END=$(blockdev --getsz "$DISK"); START=$(cat /sys/class/block/${P3##*/}/start); SIZE=$(cat /sys/class/block/${P3##*/}/size)
  # only when the card has more than 64 MB past the drive, and the drive holds nothing but our note
  if [ $(( END - START - SIZE )) -gt 131072 ] && [ "$(ls /games 2>/dev/null | grep -vc 'PUT YOUR GAMES HERE.txt')" = 0 ]; then
    umount /games 2>/dev/null
    echo ",+" | sfdisk -q --no-reread -N 3 "$DISK" && partx -u "$DISK" && mkfs.vfat -F 32 -n R36GAMES "$P3" >/dev/null
    mount /games && : > /games/.r36games && printf 'Put your own games here.\r\nEach game is a folder with an index.html, or a .zip of one.\r\n' > "/games/PUT YOUR GAMES HERE.txt"
  fi
fi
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
mkdir -p /var/lib/r36; touch $DONE; sync
