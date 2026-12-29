#!/bin/bash
# The USB-C port's role and its 5 V, with a safety interlock (0.3.6 usb-safety, 17 Dec 2026).
# Checked-against: the 0.3.5 Ultra and R36S board files (usb@ff300000 dwc2, dr_mode otg, usb-role-switch; vcc_host = a gpio switch
# (GPIO3_A4, active high) fed by the RK817 BOOST "usb_midu", which the trees keep always on; no Type-C chip, no CC lines read),
# lock-dtb.sh (port starts as a device, vbus-supply = vcc_host, so dwc2 switches the 5 V on exactly while the role is host),
# Linux 6.12.79 drivers/usb/dwc2/hcd.c (dwc2_vbus_supply_init/exit), drivers/power/supply/rk817_charger.c (online = the PMIC's
# PLUG_IN_STS: its own charge input; type USB, usb_type always DCP, voltage_avg) and phy-rockchip-inno-usb2.c (the otg-port's own
# extcon: USB=1 while it senses VBUS on the OTG port, bvalid).
# What happened (17 Dec): an Ultra on 0.3.5 with a computer on the OTG port and a second power cable in the charge port glitched, showed
# the charging screen, went black; the cable buzzed. Nothing here can see the cable's CC lines, so the only safe rule is:
#   THE CONSOLE NEVER PUTS ITS OWN 5 V ON THE PORT WHILE ANY OUTSIDE VBUS IS THERE, AND NEVER ON AN IDLE PORT.
#   - the port is a device (no 5 V from the console) unless the player chose Play over cable (/run/r36-cable-host);
#   - Play over cable is granted (role host, which turns vcc_host on) only when the charger reads offline AND the OTG port's own
#     VBUS sense (usb2phy extcon) reads 0 with vcc_host off; a board with no OTG VBUS sense, or no sense at all, is refused;
#   - while a host: the charger coming online, or nothing enumerating on the port for PEER_WAIT seconds (a computer, which is a host
#     too and never enumerates, may be on the other end), ends it at once: role device, request removed, the reason in
#     /run/r36-cable-refused and the journal. (While the console's own 5 V is on, the OTG sense reads that 5 V, so it is not used.)
# A role that is already right is never written again, and every change of role, refusal and of the power readings is one journal
# line, tag r36-usb-role. This is the only writer of the role on public cards: usb-drive.sh asks with --once, never writes it.
#   usb-role.sh            watch: udev events on power_supply and usb_role, and a look every second whatever comes
#   usb-role.sh --once     look once and set the role if it is wrong
#   usb-role.sh --state    print "role=<..> vbus=<present|absent|unknown> source=<..> charger=.. otg_vbus=.. vcc_host=.. cable=.."
# Proven offline only (build/r36s-image/test-usb-role.sh, fake sysfs); on hardware see docs/usb-role-hardware-test.md.
# R36_SYS, R36_RUN, R36_PEER_WAIT, R36_EVENTS (a command printing one line per event) and R36_LOG are for the offline test only.
SYS=${R36_SYS:-/sys}; RUN=${R36_RUN:-/run}; WAIT=${R36_PEER_WAIT:-10}; TAG=r36-usb-role
REQ=$RUN/r36-cable-host; REF=$RUN/r36-cable-refused; SINCE=$RUN/r36-usb-role.host-since; PWR=$RUN/r36-usb-role.power
log() { if [ -n "${R36_LOG:-}" ]; then echo "$TAG: $*" >> "$R36_LOG"; else logger -t $TAG -- "$*"; fi; }
# (0.3.11) NO NEW PROGRAM FOR A LOOK. Nearly every file was read with its own cat, dozens of new programs a second, all day: 60 s of
# processor time in the first 296 s on the R36S. bash reads them itself now (rd: the first line in RD; fails when there is none), the
# answers come back in variables, not through $( ), and the lock, which needs a program, is taken only when there is something to do.
rd() { RD=; { IFS= read -r RD < "$1"; } 2>/dev/null; [ -n "$RD" ]; }
role_path() { local r; RP=; for r in "$SYS"/class/usb_role/*-role-switch; do [ -f "$r/role" ] && { RP=$r/role; return; }; done; }
# --- what feeds the port: CHG (charger online 1/0, none = no charger supply), OTG (OTG VBUS sense 1/0/none), VH (vcc_host state) ---
# (0.3.7) OS: the PMIC's own switch from its 5 V boost to the port (rk817 OTG_SWITCH); otg_vbus is the port's VBUS SENSE (extcon
# USB=1), which reads a computer's 5 V too: it is not the console's boost. A clone R36S on 0.3.6.2: otg_vbus=1, OTG_SWITCH and vcc_host off.
CHG=none; CHGN=; CHGV=; OTG=none; OTGN=; VH=unknown; OS=unknown
# (0.3.10) ONE register, not all 256: every line of the file is 7 characters ("f0: 82"), so the kernel reads the chip only for the line asked for. Reading the whole file took the chip's bus for about 30 ms of every second, the same
# bus the processor's voltage is set over. A file that is not laid out like that (the tests' short ones) is searched as before.
one_reg() { local l; l=$(dd if="$1" bs=7 skip=$((16#$2)) count=1 2>/dev/null); case "$l" in "$2: "[0-9a-f][0-9a-f]) echo "${l#*: }";; *) sed -n "s/^$2: \\([0-9a-f][0-9a-f]\\).*/\\1/p" "$1" 2>/dev/null;; esac; }
measure() { local p o v e r L l; CHG=none; CHGN=; CHGV=; OTG=none; OTGN=; VH=unknown; OS=unknown
  for p in "$SYS"/class/power_supply/*; do [ -f "$p/online" ] || continue; rd "$p/type"; [ "$RD" = Battery ] && continue
    [ "$CHG" = none ] && CHG=0; rd "$p/online"; [ "$RD" = 1 ] && CHG=1; CHGN="${CHGN:+$CHGN,}${p##*/}"
    rd "$p/voltage_avg" || rd "$p/voltage_now"; v=$RD; [ -n "$v" ] && CHGV="${CHGV:+$CHGV,}$((v / 1000)) mV"; done
  for e in "$SYS"/class/extcon/*; do [ -f "$e/state" ] || continue; L=(); { mapfile -t L < "$e/state"; } 2>/dev/null; o=
    for l in "${L[@]}"; do case "$l" in USB=1*) o=1; break;; USB=*) o=0;; esac; done; [ -n "$o" ] || continue; [ "$OTG" = none ] && OTG=0; OTGN="${OTGN:+$OTGN,}extcon/${e##*/}"; [ "$o" = 1 ] && OTG=1; done
  for r in "$SYS"/class/regulator/*; do rd "$r/name"
    case "$RD" in vcc_host|vbus_host|vcc-host|vbus-host-regulator) rd "$r/state"; VH=${RD:-unknown};; OTG_SWITCH|otg_switch) rd "$r/state"; OS=${RD:-unknown};; esac; done
  # (0.3.7) the charge input as the rk817 itself sees it (SYS_STS 0xF0 bit 6, plug-in): the power_supply file can lag a plug-in, and
  # the port's VBUS sense reads the console's own 5 V while hosting; either one saying a charger is in counts as a charger
  for r in "$SYS"/kernel/debug/regmap/*-0020/registers; do v=$(one_reg "$r" f0); [ -n "$v" ] || continue
    [ "$CHG" = none ] && CHG=0; [ $((0x$v & 0x40)) -ne 0 ] && { CHG=1; CHGN="${CHGN:+$CHGN,}rk817 plug-in"; }; break; done; }
# outside VBUS: present / absent / unknown in VB, the reason in WHY. While the console's own 5 V may be on (vcc_host enabled, or unknown
# with the role host), the OTG sense reads that 5 V and only the charger counts.
WHY=; VB=
outside() { local own=0; WHY=
  { [ "$VH" = enabled ] || { [ "$VH" = unknown ] && [ "$1" = host ]; }; } && own=1
  [ "$CHG" = 1 ] && WHY="charger online"
  [ "$OTG" = 1 ] && [ $own = 0 ] && WHY="${WHY:+$WHY, }VBUS on the OTG port"
  [ -n "$WHY" ] && { VB=present; return; }
  if [ "$OTG" = none ] || [ $own = 1 ]; then [ "$CHG" = none ] && { WHY="no VBUS sense"; VB=unknown; return; }; fi
  VB=absent; }
# something enumerated on this controller's own bus (the other console's link); the controller is named by its role switch
peer() { local s c d; role_path; s=${RP%/role}; c=${s##*/}; c=${c%-role-switch}
  for d in "$SYS"/devices/platform/*"$c"/usb[0-9]*/[0-9]*-[0-9]*; do [ -e "$d" ] && return 0; done; return 1; }
power_key() { local c=none; case "$CHG" in 1) c=online;; 0) c=offline;; esac; PK="charger=$c${CHGV:+ ($CHGV)} otg_vbus=$OTG vcc_host=$VH role=$1 otg_switch=$OS"; }
power_line() { power_key "$1"; local n; bare "$PK"; n=$BARE; rd "$PWR"; bare "$RD"; [ "$BARE" = "$n" ] && return; echo "$PK" > "$PWR"; log "power: $PK"
  [ "$VH" = enabled ] && [ "$1" != host ] && log "WARNING: vcc_host is on while the port is not a host (something else holds the 5 V on)"
  [ "$OS" = enabled ] && [ "$OTG" = 1 ] && [ "$1" != host ] && log "WARNING: OTG_SWITCH is on with outside VBUS on the port (back-feed)"
  [ "$OTG" = 1 ] && [ "$CHG" = 0 ] && log "note: a computer's 5 V is on the OTG port but the charger sees no input: this board charges from its DC port only"; true; }
refuse() { rm -f "$REQ" "$SINCE"; echo "$1" > "$REF"; log "host refused: $1"; }
state() { local cur=none v src; role_path; [ -n "$RP" ] && rd "$RP" && cur=$RD; measure; outside "$cur"; v=$VB
  src="${CHGN:+power_supply/$CHGN}"; [ -n "$OTGN" ] && src="${src:+$src,}$OTGN"
  echo "role=$cur vbus=$v source=${src:-none} charger=$CHG otg_vbus=$OTG vcc_host=$VH cable=$([ -e "$REQ" ] && echo requested || { [ -e "$REF" ] && echo "refused: $(cat "$REF")" || echo off; }) otg_switch=$OS"; }
SAID=
apply() { local r cur v want now s
  role_path; r=$RP; [ -n "$r" ] || { [ "$SAID" = norole ] || log "no usb_role switch, nothing to set"; SAID=norole; return 0; }; SAID=
  rd "$r"; cur=$RD; measure; power_line "$cur"; want=device; now=$EPOCHSECONDS; WHY=
  if [ -e "$REQ" ]; then
    outside "$cur"; v=$VB
    if [ "$OTG" = none ]; then refuse "this board has no VBUS sense on the OTG port, so a computer there cannot be seen"
    elif [ "$v" != absent ]; then refuse "${WHY:-VBUS unknown}"
    elif [ "$cur" = host ]; then rd "$SINCE"; s=${RD:-$now}
      if peer; then echo "$now" > "$SINCE"; want=host
      elif [ $((now - s)) -ge "$WAIT" ]; then refuse "nothing answered on the cable in $WAIT s (the far end may be a computer)"
      else want=host; fi
    else want=host; rm -f "$REF"; fi
  fi
  [ "$want" = host ] || { [ -e "$SINCE" ] && rm -f "$SINCE"; }
  [ "$cur" = "$want" ] && return 0
  [ "$want" = host ] && echo "$now" > "$SINCE"
  if echo "$want" > "$r" 2>/dev/null; then log "role $cur -> $want ($([ "$want" = host ] && echo "Play over cable, no outside VBUS" || echo "${WHY:-not asked to be a host}"))"
  else log "could not set role $want (still $(cat "$r" 2>/dev/null))"; fi
  return 0; }
# a look with nothing to do: the port is a device, nobody asked for a host, nothing is left from one, and the power reads as last said (a charger's millivolts move all the time and are no change)
# (26 Dec 2026) A LIGHT LOOK IN BETWEEN. The whole look asks every regulator for its name and the charger chip for its plug-in bit, 40 ms of a core every second on an Ultra, day and night. While the port is a device nobody asked anything
# of, four small files say whether anything moved: the role, the charger, the port's own 5 V sense, vcc_host. All of them are read every second as before; the whole look follows at once when one is another, at an event, and every
# fifth second. A host, or a request for one, always gets the whole look
bare() { local v=${1#* (} ; BARE=$1; case "$1" in *" mV)"*) BARE="${1%% (*}${v#* mV)}";; esac; }
quiet() { [ ! -e "$REQ" ] && [ ! -e "$SINCE" ] || return 1; role_path; [ -n "$RP" ] && rd "$RP" && [ "$RD" = device ] || return 1
  if [ "${1:-}" = light ] && [ $LIGHT -lt 4 ]; then LIGHT=$((LIGHT + 1)); few; [ "$FEW" = "$WAS" ] && return 0; fi
  LIGHT=0; few; WAS=$FEW; measure; power_key device; bare "$PK"; v=$BARE; rd "$PWR"; bare "$RD"; [ "$BARE" = "$v" ]; }
# the few files of a light look; which of the regulators is vcc_host is asked once
LIGHT=9; WAS=; VHF=; FEW=
few() { local f r; FEW=; [ -n "$VHF" ] || for r in "$SYS"/class/regulator/*; do rd "$r/name"; case "$RD" in vcc_host|vbus_host|vcc-host|vbus-host-regulator) VHF=$r/state;; esac; done; VHF=${VHF:--}
  for f in "$SYS"/class/power_supply/*/online "$SYS"/class/extcon/*/state "$VHF"; do rd "$f"; FEW=$FEW$RD,; done; }
mkdir -p "$RUN"; exec 9>"$RUN/r36-usb-role.lock"
case "${1:-}" in
  --state) state; exit 0;;
  --once) flock 9; apply; exit 0;;
esac
# (26 Dec 2026) THE GUARD WAS BLIND WHILE A PIN FLIPPED. On an R36 Ultra on battery the port's ID pin (which end of a cable is in: nothing here uses it) flipped 28 times a second, an extcon event each time. The look waited for 0.3 s with
# no event, which never came: a charger that went in while the console powered the cable was never seen (test-usb-role.sh, the flipping pin). Now a burst has an end whatever comes, 0.3 s, and 0.8 s when events go on and on; the first
# event is looked at at once, as before; and extcon is not listened to: the port's own 5 V sense in it is read by the look every second, and no answer here ever waited for its event
EV=${R36_EVENTS:-udevadm monitor --udev --subsystem-match=power_supply --subsystem-match=usb_role}
coproc E { exec $EV; }
exec {EF}<&"${E[0]}"   # (kept open here: bash closes its own end when the source ends)
flock 9; apply; flock -u 9; log "watching: $(state)"; BURST=0.3
while :; do T=1   # (1 s: a host the far end never answers is dropped within PEER_WAIT + 1 s; idle it is a few reads a second)
  HOW=light; if read -r -t $T line <&$EF; then HOW=
    # (0.3.7) while the port is a host (its own 5 V on), the first event is looked at AT ONCE, before the settle: a charger plugged in
    # then must not meet the console's boost for longer than one look (0.3.6.2: a buzz and a black screen on a plug-in while on)
    role_path; if [ -n "$RP" ] && rd "$RP" && [ "$RD" = host ]; then flock 9; apply; flock -u 9; fi
    # a burst (a cable bounce) is one look, at the state it settles in. One read with one end (-t is for the whole of it, and nothing here sends a 0 byte): it needs no clock, which can be set back
    IFS= read -r -t $BURST -d '' -n 1000000 line <&$EF; BURST=0.8
  elif [ $? -le 128 ]; then log "event source ended"; exit 1; else BURST=0.3; fi
  quiet $HOW || { flock 9; apply; flock -u 9; }
done
