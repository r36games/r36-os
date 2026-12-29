# Checked-against: update-vm-start.sh (the test's own unit in the card's own system), firstboot.sh. 26 Dec 2026. ONLY in the emulator, nothing of it is on the card
say() { echo "R36 $*" > /dev/ttyAMA0; }; S=$(sed -n 's/.*r36step=\([^ ]*\).*/\1/p' /proc/cmdline); . /run/t/grow-list.sh; gone_() { echo R36CUT > /dev/ttyAMA0; sleep 100; }; D=/sys/class/block/vda3; A=$(cat $D/start)
case $S in
 cut-films) while :; do [ -d /var/lib/r36/media-keep ] && gone_; sleep .02; done;;
 cut-new) while :; do [ -e /var/lib/r36/games-new ] && gone_; sleep .02; done;;
 cut-size) z=$(cat $D/size); while :; do n=$(cat $D/size 2>/dev/null); [ -n "$n" ] && [ "$n" != "$z" ] && gone_; sleep .005; done;;
 cut-back) while :; do [ -e /var/lib/r36/games-new ] && ! grep -q ' /games ' /proc/mounts && break; sleep .01; done; while :; do grep -q ' /games ' /proc/mounts && gone_; sleep .01; done;;
 cj-made) while :; do grep -q ' /run/r36-grow ' /proc/mounts && gone_; sleep .01; done;;
 cj-copy) while :; do [ -d /run/r36-grow/Movies ] && gone_; sleep .01; done;;
 cj-compare) while :; do grep -q ' /run/r36-grow vfat ro' /proc/mounts && gone_; sleep .01; done;;
 cj-compared) while :; do grep -q ' /run/r36-grow vfat ro' /proc/mounts && break; sleep .01; done; while :; do grep -q ' /run/r36-grow ' /proc/mounts || gone_; sleep .005; done;;
 cut-copy) while :; do [ -d "/run/r36-grow/My Game/data" ] && gone_; sleep .02; done;;
 cut-table|cj-table) while :; do n=$(cat $D/start 2>/dev/null); [ -n "$n" ] && [ "$n" != "$A" ] && gone_; sleep .005; done;; esac
for i in $(seq 600); do c=$(systemctl show r36-firstboot -p ConditionTimestampMonotonic --value); case $(systemctl show r36-firstboot -p ActiveState --value) in *activating*) ;; *) [ "$c" != 0 ] && break;; esac; sleep .5; done
say "at $(cut -d' ' -f1 /proc/uptime) s: the start is over, $(systemctl show r36-firstboot -p ActiveState,SubState,ConditionResult,Result --value | tr '\n' ' ')"
# (nothing may write to the drive while it is looked at. Never waited for: here, with no screen, a stop can take minutes)
timeout 20 systemctl --no-block mask --runtime --now r36-home r36-library r36-link r36-usb-drive r36-store > /dev/null 2>&1; sleep 2; for u in r36-home r36-library r36-link r36-store; do timeout 10 systemctl kill -s KILL $u 2>/dev/null; done; say "at $(cut -d' ' -f1 /proc/uptime) s: quiet"
journalctl -b -u r36-firstboot --no-pager -o cat | tail -12 | while IFS= read -r l; do say "said: ${l:0:200}"; done
say "took: $(( ($(systemctl show r36-firstboot -p ExecMainExitTimestampMonotonic --value) - $(systemctl show r36-firstboot -p ExecMainStartTimestampMonotonic --value)) / 1000 )) ms"
say "drive: $(df -Pm /games | awk 'NR==2{print $2, "MB,", $4, "free, on", $1}'), starts at $(cat $D/start), $(cat $D/size) sectors, done $([ -e /var/lib/r36/resized ] && echo yes || echo no), left over: $(ls -d /var/lib/r36/media-keep /var/lib/r36/games-new 2>/dev/null | tr '\n' ' ')"
say "table: $(sfdisk -d /dev/vda | sed 's/vda/vdb/' | sha256sum | cut -c1-16)"; say "own: $(cat /var/lib/r36/wpa.conf /opt/r36/state/profiles.json 2>/dev/null | sha256sum | cut -c1-16)"; say "kept: $(kept /games)"; umount /games 2>/dev/null || { fuser -vm /games > /dev/ttyAMA0 2>&1; umount -l /games; }; F=$(fsck.vfat -n /dev/vda3 2>&1); [ $? = 0 ] && say 'fsck: clean' || say "fsck: $(echo "$F" | tr '\n' ' ' | cut -c1-200)"
sync; echo o > /proc/sysrq-trigger; sleep 60
