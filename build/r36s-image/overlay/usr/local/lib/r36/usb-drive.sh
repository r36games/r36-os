#!/bin/bash
# The USB-C port, one script for both of its jobs (public cards and test cards). Checked-against: lock-dtb.sh (dr_mode otg,
# vbus-supply = vcc_host, starts as a device), ultra_net.mjs (cable play: 10.77.0.1 runs the room server) and settings/transfer.mjs
# (Settings > Wi-Fi and transfer > Play over cable writes /run/r36-cable-host). 15 Dec 2026.
# 1. The games drive as a USB drive: plug the console into a computer and R36GAMES opens there as a normal drive ("Connected to
#    computer" on the console). While the computer has it: /games is unmounted and /run/r36-usb-drive says "on" (Studio stops drawing
#    and leaves GAMES/library alone). Eject or unplug: the drive is checked, mounted again, the file goes and Studio re-reads the library.
# 2. Cable play: two consoles joined by a USB-C cable are one small network. The console where the player chose "Play over cable"
#    (/run/r36-cable-host) turns its port into a host and powers the cable; the other stays a device and offers a network link (NCM)
#    beside the drive. The host is the one that sees that link appear: it takes 10.77.0.1, the other 10.77.0.2. A device whose far end
#    answers at 10.77.0.1 is on a console, not a computer, so it keeps its games drive. /run/r36-cable says "host" or "device" while up.
#    No ssh, no login of any kind on this link: it carries game traffic only.
# One USB gadget: a test card's cable link (cable.sh, gadget r36) gets the drive and the play link added beside its network.
F=/run/r36-usb-drive; C=/run/r36-cable; H=/run/r36-cable-host; mountpoint -q /sys/kernel/config || mount -t configfs none /sys/kernel/config
P=$(findmnt -no SOURCE /games 2>/dev/null); [ -n "$P" ] || P=$(blkid -L R36GAMES); [ -b "$P" ] || P=
RS=$(ls -d /sys/class/usb_role/*usb-role-switch 2>/dev/null | head -1)
G=/sys/kernel/config/usb_gadget/r36; sleep 2
# THE LAYOUT (20 Dec 2026), from /etc/r36/usb-layout: two = two configurations, RNDIS + drive and NCM + drive (every card so far); rndis = one, RNDIS + drive; ncm = one, NCM + drive. Windows splits a device into its
# parts only when it has ONE configuration; with two it shows a network adapter and never the drive. It also remembers what a device is by its numbers, so each layout has a product number of its own
# One R36S test card's Windows trial (0.3.10-TEST3). Keep the default in this system slot so a later update
# or a return to the other slot cannot inherit the trial through a saved setting.
usb_layout() {
  local cfg=$1
  LAY=two
  if [ -e "$cfg/usb-layout" ]; then
    LAY=$(cat "$cfg/usb-layout" 2>/dev/null)
  elif [ -s "$cfg/test-key.pub" ] && [ ! -e "$cfg/sshd_test" ] &&
       [ "$(cat "$cfg/version" 2>/dev/null)" = "R36 Games OS for r36s 0.3.10-TEST3" ] &&
       python3 -c 'import json,sys; sys.exit(json.load(sys.stdin).get("id") != "r36s")' 2>/dev/null < "$cfg/device.json"; then
    LAY=rndis
  fi
  case "$LAY" in rndis) PID=0x0105;; ncm) PID=0x0106;; *) LAY=two; PID=0x0104;; esac
}
usb_layout /etc/r36
if [ ! -d $G ]; then mkdir -p $G/strings/0x409 $G/configs/c.1/strings/0x409; cd $G || exit 1
  echo 0x1d6b > idVendor; echo $PID > idProduct; echo 0x0310 > bcdDevice; echo "R36 Games" > strings/0x409/manufacturer; N=$(python3 -c "import json;print(json.load(open('/etc/r36/device.json')).get('name','R36 console'))" 2>/dev/null || echo "R36 console"); echo "$N" > strings/0x409/product   # (the console's own name from device.json: R36 Ultra, R36S; 16 Dec)
  echo "$(cat /etc/machine-id 2>/dev/null | cut -c1-12)" > strings/0x409/serialnumber; echo drive > configs/c.1/strings/0x409/configuration; fi
cd $G || exit 1; M=functions/mass_storage.games; N=functions/ncm.play; R=functions/rndis.link; C2=configs/c.2
# 3. THE APP LINK (16 Dec 2026, link.mjs): the R36 Games app on any computer finds the console on the cable by itself. The console is
#    10.55.0.2/30, the computer gets 10.55.0.1 from dnsmasq (r36-link-dhcp, /etc/r36/link-dnsmasq.conf), fixed MACs: console
#    02:55:4c:54:52:02, computer 02:55:4c:54:52:01. Two configurations, the standard way for every computer with no driver to install:
#    c.1 RNDIS (with the Microsoft OS descriptor, Windows) + the drive, c.2 NCM + the drive (Linux passes over an RNDIS configuration
#    when there is another; macOS takes NCM). Cable play between two consoles runs on the NCM link (10.77.0.x) as before.
LINK_DEV=02:55:4c:54:52:02; LINK_HOST=02:55:4c:54:52:01; LINK_IP=10.55.0.2
TESTCARD=0; [ -f /etc/r36/sshd_test ] && TESTCARD=1   # (a test card keeps its own cable link, cable.sh: one configuration as before)
U0=$(cat UDC); { { [ -n "$P" ] && [ ! -d $M ]; } || { [ ! -d $N ] && [ ! -d $R ]; } || { [ $TESTCARD = 0 ] && [ $LAY = two ] && [ ! -d $R ]; }; } && [ -n "$U0" ] && echo "" > UDC
if [ -n "$P" ] && [ ! -d $M ]; then mkdir -p $M; echo 1 > $M/lun.0/removable; echo 0 > $M/lun.0/cdrom
  echo "R36GAMES" > $M/lun.0/inquiry_string 2>/dev/null; fi
if [ $TESTCARD = 1 ]; then
  [ -d $M ] && [ ! -L configs/c.1/mass_storage.games ] && ln -s $M configs/c.1/
  if [ ! -d $N ]; then mkdir -p $N; m=$(cat /etc/machine-id 2>/dev/null | cut -c1-8 | sed 's/../&:/g; s/:$//'); [ -n "$m" ] || m=00:00:00:01
    echo 02:36:$m > $N/dev_addr; echo 06:36:$m > $N/host_addr; ln -s $N configs/c.1/; fi
elif [ $LAY != two ]; then   # (one configuration: the one link is the computer's, and another console's too)
  K=$R; W1=rndis; W2=RNDIS; [ $LAY = ncm ] && { K=$N; W1=ncm; W2=WINNCM; }
  if [ ! -d $K ]; then mkdir -p $K; echo $LINK_DEV > $K/dev_addr; echo $LINK_HOST > $K/host_addr; echo 0xEF > bDeviceClass; echo 0x02 > bDeviceSubClass; echo 0x01 > bDeviceProtocol
    echo 1 > os_desc/use; echo 0xcd > os_desc/b_vendor_code; echo MSFT100 > os_desc/qw_sign; echo $W2 > $K/os_desc/interface.$W1/compatible_id; [ $LAY = ncm ] || echo 5162001 > $K/os_desc/interface.$W1/sub_compatible_id
    ln -s $K configs/c.1/; [ -d $M ] && ln -s $M configs/c.1/; ln -s configs/c.1 os_desc/; fi
else
  if [ ! -d $R ]; then mkdir -p $R $N; echo $LINK_DEV > $R/dev_addr; echo $LINK_HOST > $R/host_addr; echo $LINK_DEV > $N/dev_addr; echo $LINK_HOST > $N/host_addr
    echo 0xEF > bDeviceClass; echo 0x02 > bDeviceSubClass; echo 0x01 > bDeviceProtocol
    echo 1 > os_desc/use; echo 0xcd > os_desc/b_vendor_code; echo MSFT100 > os_desc/qw_sign
    echo RNDIS > $R/os_desc/interface.rndis/compatible_id; echo 5162001 > $R/os_desc/interface.rndis/sub_compatible_id
    ln -s $R configs/c.1/; [ -d $M ] && ln -s $M configs/c.1/; ln -s configs/c.1 os_desc/
    mkdir -p $C2/strings/0x409; echo "drive and link" > $C2/strings/0x409/configuration; ln -s $N $C2/; [ -d $M ] && ln -s $M $C2/; fi
fi
# the app link's address on whichever of the two links the computer took (the other has no carrier), never on both
# (0.3.5, 17 Dec: a carrier gap shorter than GAP seconds, or a link the computer has suspended to save power, keeps the address:
#  Windows re-plumbs its adapter on every address change, so a transient must never remove it)
GAP=3; declare -A LOST SEEN
# (seconds since power-on: a round of the loop takes from 1 to 4 of them, so counting rounds made GAP anything from 3 to 12 seconds)
secs() { local a; read -r a _ < ${R36_UPTIME:-/proc/uptime}; echo ${a%%.*}; }
link30() { for i in "$@"; do [ -n "$i" ] || continue; rd /sys/class/net/$i/carrier; if [ "$RD" = 1 ] || [ "$S" = suspended ]; then
    # (looked at when the link comes up, and every half minute after that)
    [ "${LOST[$i]:-}" = 0 ] && [ $((NOW - ${SEEN[$i]:-0})) -lt 30 ] && continue; LOST[$i]=0; SEEN[$i]=$NOW; ip link set "$i" up 2>/dev/null
    ip -4 addr show "$i" 2>/dev/null | grep -q "$LINK_IP/30" || ip addr add $LINK_IP/30 dev "$i" 2>/dev/null
  else [ "${LOST[$i]:-0}" != 0 ] || LOST[$i]=$NOW; [ $((NOW - LOST[$i])) -ge $GAP ] && ip -4 addr show "$i" 2>/dev/null | grep -q "$LINK_IP/" && ip addr del $LINK_IP/30 dev "$i" 2>/dev/null; ip link set "$i" up 2>/dev/null; fi; done; }
# (0.3.7) THE DRIVE NEVER LEAVES UNDER A GAME. A computer plugged in while a game ran got the drive 4 s later: /games unmounted (lazily
# when busy) under the game, whose saves live there (/games/Saves), and the drive exported read-write to the computer while the console
# could still write through its open files: the game died, and the FAT drive could be damaged. Now it is offered only while no game is
# running (the menu is fine), and only with a clean unmount: busy, it stays with the console and is offered again a second later.
# The network link and the play link come up on plug-in as before.
# a file's first line, read by this shell itself: no program is started for a look (the loop looks at a dozen files every second, and cost an R36S a sixth of one core)
rd() { RD=; { IFS= read -r RD < "$1"; } 2>/dev/null; }
# IS ANYBODY THERE? With the cable pulled, dwc2 says only that the bus went quiet; the port's state stays "configured" for good unless the board signals the cable itself, and the R36S's signal never does (20 Dec 2026: the games
# drive stayed with a computer that was gone). A bus quiet for 10 s in a row is a cable that is out, or a computer asleep: either way the drive comes back. The driver says it in debugfs; without that file, as before
BUS=; for i in /sys/kernel/debug/usb/*.usb/state; do [ -r "$i" ] && { BUS=$i; break; }; done
quiet() { [ -n "$BUS" ] || return 1; rd "$BUS"; case "$RD" in *DSTS=0x*) RD=${RD##*DSTS=}; [ $((RD & 1)) = 1 ];; *) return 1;; esac; }
gamebusy() { [ -e "${R36_RUN_DIR:-/run}/ultra-playing" ] || ${R36_PGREP:-pgrep} -f "ultra-run.mjs [a-z0-9]" >/dev/null 2>&1; }
give() { gamebusy && return 1; /usr/bin/python3 -I /usr/local/lib/r36/devreport.py games 2>/dev/null; sync
  ${R36_UMOUNT:-umount} /games 2>/dev/null || { logger -t r36-usb-drive "games drive busy: it stays with the console" 2>/dev/null; return 1; }
  echo on > $F; echo "$P" > $M/lun.0/file; }
say() { logger -t r36-usb-drive "$*" 2>/dev/null; }
mounted() { local m; while read -r _ m _; do [ "$m" = /games ] && return 0; done < /proc/mounts; return 1; }
# THE DRIVE COMES BACK, ALWAYS (20 Dec 2026, an R36S after a game: "Games drive missing", until it was started again). take() mounted once and looked away: one mount that failed, with the computer dropping the console every few
# seconds, and nothing ever tried again. Now the drive counts as back only when it is mounted; until then it is tried every round, and the main loop does the same whenever the drive is missing and no computer has it
back() { local e; echo 1 > $M/lun.0/forced_eject 2>/dev/null; echo "" > $M/lun.0/file 2>/dev/null; mounted && { rm -f $F; BACK=0; return 0; }
  BACK=$((${BACK:-0} + 1)); case $BACK in 1|5|20|60) fsck.vfat -a "$P" >/dev/null 2>&1;; esac
  e=$(mount /games 2>&1); mounted || { case $BACK in 1|5|20|60|200) say "games drive not back yet, try $BACK: $e";; esac; return 1; }
  [ $BACK -gt 1 ] && say "games drive back after $BACK tries"; BACK=0; rm -f $F
  gamebusy || timeout 20 bash /usr/local/lib/r36/saves-join.sh here >/dev/null 2>&1   # (what was saved meanwhile, in the folder underneath, joins the rest now and not at the next start)
  wifi; return 0; }
# A DRIVE THE KERNEL HAS LOCKED (25 Dec 2026). A broken chain of files, and Linux makes the drive read-only: no save, no game added or removed, no word on the screen. 2 h 37 min like that on an Ultra on 25 Dec. Now, as soon as no game
# is open: off, looked over and mended as at a start (fat-check.sh: the saves are copied first), and on again. Three tries, a minute apart. If it stays locked it stays readable, the saves live on the system drive meanwhile
# (saves-locked: settings/profiles.mjs savesTop, ultra_saveplace.mjs), and the menu says so (/run/r36-drive-locked). What was saved there comes back to the drive once it is well, here or at the next start (saves-join.sh locked)
ASIDE=${R36_SAVES_ASIDE:-/var/lib/r36/saves-locked}; LK=${R36_RUN_DIR:-/run}/r36-drive-locked
locked() { local m o; while read -r _ m _ o _; do [ "$m" = /games ] && case ",$o," in *,ro,*) return 0;; esac; done < "${R36_MOUNTS:-/proc/mounts}"; return 1; }
aside() { local kb; [ -d "$ASIDE" ] || { kb=$(timeout 20 du -sk --exclude=.compile-cache /games/Saves 2>/dev/null | cut -f1); [ "${kb:-0}" -le 200000 ] && mkdir -p "$ASIDE.new" && { [ ! -d /games/Saves ] || tar -C /games/Saves --exclude=.compile-cache --exclude=./.found -cf - . 2>/dev/null | tar -C "$ASIDE.new" -xf -; } && sync -f "$ASIDE.new" && mv "$ASIDE.new" "$ASIDE"; }
  [ -d "$ASIDE" ] && { echo "$ASIDE" > "$LK"; say "games drive: it stays locked. Saves go to the system drive meanwhile"; systemctl try-restart --no-block r36-home 2>/dev/null; }; }
mend() { gamebusy && return 0; [ -e "$LK" ] && return 0; [ ${LKN:-0} -lt 3 ] || { [ $NOW -lt ${LKT:-0} ] || { LKT=$((NOW + 60)); aside; }; return 0; }; [ $NOW -ge ${LKT:-0} ] || return 0; LKN=$((${LKN:-0} + 1)); LKT=$((NOW + 60)); say "games drive locked by the kernel, mending it, try $LKN"
  if umount /games 2>/dev/null; then bash /usr/local/lib/r36/fat-check.sh games "$P" 2>&1 | while IFS= read -r l; do say "$l"; done; mount /games 2>/dev/null
    if mounted && ! locked; then rm -f "$LK"; say "games drive: it can be written again"; timeout 60 bash /usr/local/lib/r36/saves-join.sh locked >/dev/null 2>&1; return 0; fi
  else say "games drive: in use, not mended yet"; fi; return 0; }   # (locked again after the third try: its next round puts the saves aside)
# A LINK THAT DROPS IS NOT GIVEN THE DRIVE AGAIN AND AGAIN: each time is an unmount, a check and a mount of the drive people's saves are on. It must hold for NEED rounds first: 4, and four times as long after every
# time the computer lost it within two minutes, up to about 5 minutes. A cable that stays out for 20 s starts afresh
# AN UPDATE IS READY AND A COMPUTER HOLDS THE GAMES DRIVE (29 Dec 2026: an R36S on a computer's cable never went into its new system). The menu asks for the drive (the runtime's ultra_restart_count.mjs askDrive leaves the note ASKED). It comes back
# only when the computer has neither read nor written on it for REST seconds, by the drive's own counters: longer than a computer keeps written things to itself (Linux 30 s), so nothing is cut off and nothing is lost. After that it stays here until the
# cable has been out. A note that is older than a minute is over: the menu writes it again as long as it wants the drive
ASKED=${R36_RUN_DIR:-/run}/r36-usb-drive-asked; REST=40
still() { local a w; rd "${R36_SYS:-/sys}/class/block/$(basename "$(readlink -f "$P")")/stat"; read -r _ _ a _ _ _ w _ <<< "$RD"; [ -n "${w:-}" ] || return 1; [ "$a $w" = "${IO:-}" ] || { IO="$a $w"; IOAT=$NOW; }; [ $((NOW - ${IOAT:-$NOW})) -ge $REST ]; }
wanted() { [ -e "$ASKED" ] || { IO=; return 1; }; [ -n "$(find "$ASKED" -mmin -1 2>/dev/null)" ] || { rm -f "$ASKED"; IO=; return 1; }; still || return 1; rm -f "$ASKED"; IO=; SINCE=; say "an update waits and the computer has left the games drive alone for $REST s: it comes back"; return 0; }
take() { [ -n "${SINCE:-}" ] && [ $((NOW - SINCE)) -lt 120 ] && { NEED=$((${NEED:-4} * 4)); [ $NEED -le 300 ] || NEED=300; say "the computer let go after $((NOW - SINCE)) s: the drive waits for a link that holds $NEED s"; }; SINCE=; back; }
# Wi-Fi from the desktop app (docs/wifi-over-usb.md): a request left on the drive is read, wiped, joined and answered in
# GAMES/.r36/wifi-status.json before the drive can go back to the computer (up to about 45 s, only when there is a request)
wifi() { mountpoint -q /games && { [ -e /games/.r36/wifi-request.json ] || [ -e /games/r36-wifi.json ]; } && /usr/bin/python3 /usr/local/lib/r36/wifi-import.py --live; true; }
addr() { ip link set "$1" up 2>/dev/null; ip -4 addr show "$1" 2>/dev/null | grep -q "$2/" || ip addr add "$2/24" dev "$1" 2>/dev/null; }
# (18 Dec) THE ULTRA AS THE R36S'S INTERNET over the cable play link: the console with a Wi-Fi default route forwards and masquerades
# the 10.77.0.0/24 link (nftables, its own table r36share, made once); the other, with no default route of its own, routes through
# its peer and uses public DNS through it, and says so in /run/r36-internet-via ("Connected through Ultra" in the top bar).
inet() { local me=$1 peer=$2 dev=$3
  if ip -4 route show default 2>/dev/null | grep -qv " dev $dev"; then
    [ "$(cat /proc/sys/net/ipv4/ip_forward 2>/dev/null)" = 1 ] || echo 1 > /proc/sys/net/ipv4/ip_forward
    nft list table ip r36share >/dev/null 2>&1 || nft -f - <<NFT 2>/dev/null
table ip r36share { chain post { type nat hook postrouting priority 100; ip saddr 10.77.0.0/24 oifname != "$dev" masquerade; } }
NFT
    rm -f /run/r36-internet-via
  elif ping -c1 -W1 -I $dev $peer >/dev/null 2>&1; then
    ip route replace default via $peer dev $dev metric 900 2>/dev/null
    grep -q "^nameserver 1.1.1.1" /etc/resolv.conf 2>/dev/null || printf 'nameserver 1.1.1.1\nnameserver 8.8.8.8\n' > /etc/resolv.conf 2>/dev/null
    echo "${PEERNAME:-Ultra}" > /run/r36-internet-via
  fi; }
# the network link a host sees when a console is plugged in: an interface whose driver is cdc_ncm
peer() { for i in /sys/class/net/*; do case "$(basename "$(readlink -f $i/device/driver 2>/dev/null)")" in cdc_ncm|rndis_host) basename $i; return;; esac; done; }
# (23 Dec 2026) A PORT THAT NEVER WOKE. On two R36 Ultras started with no cable in, the controller's reset timed out as the gadget was bound ("dwc2_core_reset: HANG!"), and a computer plugged in later was felt
# (the port's own 5 V sense read 1) but never saw a console; started with the cable in, it worked. So: a computer's 5 V is there, the gadget is bound, and the port still says "not attached" after 3 s: let go
# and bind again, now that the port has power. Three times at most for one plug-in (a plain charger on this port never attaches). No 5 V sense on the board, or the port attached: nothing is touched.
otg5v() { local e l; VB=none; for e in "${R36_SYS:-/sys}"/class/extcon/*; do [ -f "$e/state" ] || continue
  while read -r l; do case "$l" in USB=1*) VB=1; return;; USB=0*) VB=0;; esac; done < "$e/state"; done; }
# (25 Dec 2026) WITH UDEV'S HAND HELD MEANWHILE. Taking the gadget off moves its network card in the kernel, udev asks that card for its name at once, and kernels 6.12.78 to 6.12.80 (ours is 6.12.79) crash there while no gadget is
# behind it (eth_get_drvinfo, CVE-2026-31727). udev's worker dies holding the network lock: no link comes up any more and nothing that asks for the network cards gets an answer until the next start. So udev waits until the gadget is
# back. The cure itself is in the kernel (kernel-patches/linux/0011); this stays, harmless beside it, for an update that meets an older kernel: an update never brings the kernel.
rewake() { local state=$1 now=$2 udc=$3   # (in the gadget's folder)
  otg5v; [ "$VB" = 1 ] || { STUCK=; WAKES=0; return 1; }
  [ "$state" = "not attached" ] && [ -n "$udc" ] || { STUCK=; return 1; }
  STUCK=${STUCK:-$now}; [ $((now - STUCK)) -ge 3 ] && [ ${WAKES:-0} -lt 3 ] || return 1
  WAKES=$((${WAKES:-0} + 1)); STUCK=; udevadm settle -t 5 2>/dev/null; udevadm control --stop-exec-queue 2>/dev/null
  echo "" > UDC; sleep ${R36_WAKE_REST:-1}; echo $udc > UDC
  udevadm control --start-exec-queue 2>/dev/null
  logger -t r36-usb-drive -- "a computer's 5 V is on the port but it never attached: bound again (try $WAKES)" 2>/dev/null; return 0; }
rm -f $F $C; wifi
while :; do
  if [ -e $H ]; then
    # ---- host: power the cable and look for the other console's link ----
    # (usb-safety, 17 Dec) this script never writes the role: usb-role.sh grants host only with no outside VBUS (charger offline,
    # nothing on the OTG port) and ends it on a charger or a far end that never answers; a refusal removes $H (/run/r36-cable-refused)
    [ -e $F ] && take; [ "${HOSTED:-0}" = 1 ] || /bin/bash /usr/local/lib/r36/usb-role.sh --once; HOSTED=1
    I=$(peer); if [ -n "$I" ]; then addr $I 10.77.0.1; echo host > $C; inet 10.77.0.1 10.77.0.2 $I; else rm -f $C /run/r36-internet-via; fi; sleep 1; continue; fi
  # ---- device (the normal state): the drive for a computer, the play link for a console ----
  # (0.3.6, 17 Dec) the role belongs to usb-role.sh (r36-usb-role.service): device while VBUS is there, host when it is gone. This
  # script never writes it here; it binds the gadget only once the role has read "device" on two passes in a row (1 s for the
  # controller to finish its mode change: binding on a host-mode port is the 0.3.5 "Couldn't set device mode"). No role switch: as before.
  [ -n "$RS" ] || RS=$(ls -d /sys/class/usb_role/*usb-role-switch 2>/dev/null | head -1)
  [ "${HOSTED:-0}" = 1 ] && { HOSTED=0; /bin/bash /usr/local/lib/r36/usb-role.sh --once; }
  rd "$RS/role"; if [ -z "$RS" ] || [ "$RD" = device ]; then DEV=$((${DEV:-0} + 1)); else DEV=0; fi
  U=; for i in /sys/class/udc/*; do [ -e "$i" ] && { U=${i##*/}; break; }; done; rd UDC; [ -n "$U" ] && [ -z "$RD" ] && [ $DEV -ge 2 ] && echo $U > UDC
  rd /sys/class/udc/$U/state; S=$RD; rd $R/ifname; IR=$RD; rd $N/ifname; I=$RD; [ $LAY = rndis ] && I=$IR; NOW=$(secs)
  [ $DEV -ge 2 ] && rewake "$S" $NOW "$U" && continue
  if [ "$S" = configured ] && quiet; then [ -n "${QUIET:-}" ] || QUIET=$NOW; [ $((NOW - QUIET)) -ge 10 ] && S=quiet; else QUIET=; fi
  if [ "$S" = configured ] || [ "$S" = suspended ]; then OFF=0; GONE=; else GONE=${GONE:-$NOW}; OFF=$((NOW - GONE)); fi
  # (20 Dec 2026, THE WINDOWS DROP LOOP, again) Windows takes the first configuration, RNDIS: the NCM link then has nobody behind it. It was still given an address and pinged for another console, every round, for as long as the
  # drive was not given away, and Windows let go of the console every 2, 3 or 4 rounds. Until 0.3.6.2 the drive always went after 4 rounds and that ended it; since 0c701a5 a game or a busy drive kept it going for good.
  # A computer on the RNDIS link is a computer: nothing is looked for, set or sent on the other one
  PC=0; [ $TESTCARD = 0 ] && [ $LAY = two ] && [ "$S" != quiet ] && { rd "/sys/class/net/${IR:-none}/carrier"; [ "$RD" = 1 ]; } && PC=1; [ $PC = 1 ] && PCAT=$NOW; [ $((NOW - ${PCAT:--99})) -lt 10 ] && PC=1   # (a reset of the bus is still that computer)
  if [ $TESTCARD = 0 ] && [ "$S" = configured ]; then if [ $PC = 1 ]; then link30 "$IR"; elif [ $LAY != two ]; then link30 "$I"; else link30 "$IR" "$I"; fi; fi
  if [ $PC = 1 ]; then rm -f $C /run/r36-internet-via
  elif [ "$S" = configured ] && [ -n "$I" ]; then addr $I 10.77.0.2
    # (a console at the far end answers at 10.77.0.1 within a few seconds of the cable going in; a computer never does)
    # (asked at most six times for one plug-in: nobody there by then is a computer, and it is left in peace)
    if [ ! -e $C ] && [ ! -e $F ] && [ ${TRY:-0} -lt 6 ]; then TRY=$((${TRY:-0} + 1)); ping -c1 -W1 -I $I 10.77.0.1 >/dev/null 2>&1 && echo device > $C; fi
    [ -e $C ] && inet 10.77.0.2 10.77.0.1 $I
  else [ -e $C ] && rm -f $C; [ -e /run/r36-internet-via ] && rm -f /run/r36-internet-via
    # A single interface carries both addresses. Keep them through a reset or suspend.
    # After a real unplug, check the address on the first pass back, even inside link30's cache window.
    if [ "$OFF" -ge "$GAP" ] && [ -n "$I" ] && [ "${CLEAN:-}" != "$I" ]; then
      ip addr flush dev "$I" 2>/dev/null; CLEAN=$I; unset 'LOST[$I]' 'SEEN[$I]'
    fi
  fi; [ "$S" = configured ] && CLEAN=
  # (0.3.5, 17 Dec, problem book: the Windows drop loop) one plug-in is one session: it ends only when the port has been off
  # "configured" (and not "suspended") for GAP seconds in a row. A shorter gap is the computer resetting the bus, not an unplug: the
  # drive stays where it is (no forced eject, fsck and remount), and the drive is offered at most once per session, so a computer that
  # resets on the media change can never be driven round give, reset, take, give again (each round a beep and a lost adapter).
  [ ${OFF:-0} -ge $GAP ] && { GAVE=0; ASK=0; }; [ ${OFF:-0} -ge $GAP ] && TRY=0
  [ ${OFF:-0} -ge 20 ] && NEED=4
  if [ -n "$P" ]; then [ -e $F ] || { if mounted; then if locked; then mend; NOW=$(secs); fi; else back; NOW=$(secs); fi; }; rd $M/lun.0/file; L=$RD
    # a test card is always plugged into the test computer: it hands the drive over only while /run/r36-usb-drive-try exists
    T=1; [ -f /etc/r36/sshd_test ] && [ ! -e /run/r36-usb-drive-try ] && T=0; [ -e $C ] && T=0
    # (29 Dec 2026) NEVER TO A COMPUTER THAT CANNOT SEE IT. With two configurations Windows shows the network and no drive: it was let go all the same, nobody had it, nothing there could eject it, and every game sent by the app
    # only waited until the cable came out. A computer on the RNDIS link of this layout is such a computer: the drive stays here (and comes back, should the link be known only after it was given)
    [ $PC = 1 ] && [ $LAY = two ] && T=0
    # (wait 4 s after the cable goes in before giving the drive away: long enough to learn it is a console)
    if [ ! -e $F ] && [ "$S" = configured ] && [ $T = 1 ] && [ "${GAVE:-0}" = 0 ]; then W=${W:-0}; W=$((W + 1)); [ $W = 1 ] && HELD=$NOW; [ $W -ge 4 ] && [ $((NOW - HELD)) -ge $((${NEED:-4} - 4)) ] && [ $NOW -ge ${ASK:-0} ] && { ASK=$((NOW + 30)); give && { W=0; GAVE=1; ASK=0; SINCE=$NOW; }; }   # (busy: asked again in half a minute, not every round)
    
    # a suspended link (the computer's USB autosuspend) or a bus reset shorter than GAP is still plugged in: the drive stays there
    elif [ -e $F ] && { [ ${OFF:-0} -ge $GAP ] || [ -z "$L" ] || [ $T = 0 ] || wanted; }; then take; W=0
      # GAVE keeps an ejected drive here until unplug. Keep polling to retry a failed mount and service the app.
      if [ $T = 1 ] && [ ! -f /etc/r36/sshd_test ] && [ "$OFF" -lt "$GAP" ]; then GAVE=1; fi
    else [ "$S" = configured ] || W=0; fi; fi
  sleep 1; done
