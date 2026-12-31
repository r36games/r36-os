#!/bin/sh
# Checked-against: r36-splash.service (this runs just before its film), ultra-splash.c (it takes /dev/fb0 once, for the whole film), the Pi's kernel 6.18 (vc4_drv.c takes the firmware's screen away, fbmem.c and fbcon.c clear the new one), a real Pi 4B's start read from its log. 29 Dec 2026.
# THE RASPBERRY PI'S OWN SCREEN DRIVER, BEFORE THE START FILM. A Pi starts on a plain screen its firmware made, and udev brings the real driver (vc4) three seconds later. The film had begun by then and went on in the old
# screen's memory, which nothing shows any more: seen from 4.3 s to 6.7 s, then black until the menu at 15.8 s, and the landing's sound began while the television was changing over (real Pi 4B, 29 Dec 2026).
# So the driver is asked for here and the film starts on its screen. The screen is ready when it is vc4's and the text console has taken it (that wipes it: a film begun before would have holes in it).
# Never waited for longer than 3 s, and whatever happens the film's program starts after this, as before. A start that dies in here leaves the note behind: the next one leaves the driver to udev, as every start did before.
D=${R36_ROOT:-}; N=$D/var/lib/r36/screen-first.on; G=$D/sys/bus/platform/devices/gpu
[ -e "$G" ] || exit 0   # (no such screen on this board, or its driver is not asked for in config.txt)
if [ -e "$N" ]; then rm -f "$N"; echo "screen: the last start ended while its driver was being loaded, so this one leaves it to the system"; exit 0; fi
ready() { read -r n < "$D/sys/class/graphics/fb0/name" && [ "$n" = vc4drmfb ] || return 1
  for v in "$D"/sys/class/vtconsole/vtcon*; do read -r n < "$v/name" && case $n in *'frame buffer'*) read -r n < "$v/bind" && [ "$n" = 1 ] && return 0;; esac; done; return 1; }
{ echo > "$N" && sync "$N"; } 2>/dev/null
${R36_MODPROBE:-/sbin/modprobe} -a -q i2c-brcmstb vc4 &
i=0; until ready 2>/dev/null; do i=$((i + 1)); [ $i -le 60 ] || break; sleep 0.05; done
rm -f "$N"; read -r t n < "$D/proc/uptime"; [ $i -le 60 ] && echo "screen: vc4's own at $t s since power-on" || echo "screen: not vc4's after 3 s, at $t s since power-on"
exit 0
