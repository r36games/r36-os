#!/bin/sh
# Checked-against: ultra_system.mjs X.power.off (systemctl poweroff) and ultra_settings.mjs (systemctl show r36-wifi@: it reads an empty answer as "not known"). 24 Dec 2026.
# What a fenced game's program finds in place of systemctl (game-fence.sh): switching the console off is asked of the launcher, which does it outside the fence. Nothing else is done.
case "$1" in poweroff) exec curl -s -m 3 "http://127.0.0.1:${ULTRA_LAUNCHER_PORT:-8082}/poweroff" > /dev/null;; show) exit 0;; *) echo "not from inside a game's fence" >&2; exit 1;; esac
