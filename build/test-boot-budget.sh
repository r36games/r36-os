#!/bin/bash
# Checked-against: build/boot-budget.py (report: the stages, the budgets and the 3 s menu bar) and overlay devreport.py stages()
# (the start report's shape: stages.<unit>.{start,up}, menu_up, first_boot; menu_up_seconds). 18 Dec 2026.
# THE 3 S MENU BAR TEST, no console: fake start reports in the device report's own shape, one per case.
#   bash build/test-boot-budget.sh      exit 1 on any failure
set -u; D=$(cd "$(dirname "$0")" && pwd); T=$(mktemp -d); bad=0
ok() { if eval "$2"; then echo "ok   $1"; else echo "FAIL $1"; bad=1; fi; }
rep() { # rep NAME SPLASH_START SPLASH_UP MENU_UP FIRST
  printf '{"menu_up_seconds": %s, "stages": {"r36-splash.service": {"start": %s, "up": %s}, "r36-setup.service": {"start": 4.6, "up": 5.0},
 "r36-home.service": {"start": 5.1, "up": 5.2}, "menu_program": 5.4, "menu_up": %s, "first_boot": %s}}\n' "$4" "$2" "$3" "$4" "$5" > $T/$1.json; }
run() { python3 -B $D/boot-budget.py report $T/$1.json ${2:-r36-ultra}; }
rep quick 2.1 2.3 4.9 false; o=$(run quick); r=$?
ok "menu 2.6 s after the loading screen: passes the 3 s bar ($(grep "3 s bar" <<< "$o"))" '[ $r = 0 ] && grep -q "^PASS the menu up 2.6 s after the loading screen" <<< "$o"'
rep edge 2.1 2.3 5.3 false; o=$(run edge r36s); r=$?; ok "exactly 3.0 s passes, on the R36S too" '[ $r = 0 ] && grep -q "^PASS the menu up 3.0 s" <<< "$o"'
rep slow 2.1 2.3 5.6 false; o=$(run slow); r=$?; ok "3.3 s after the loading screen fails the bar (exit 1)" '[ $r = 1 ] && grep -q "^FAIL the menu up 3.3 s after the loading screen" <<< "$o"'
rep old 4.4 4.6 17.6 false; o=$(run old); r=$?; ok "the 0.3.5 start (menu 13 s after the film) fails the bar but stays in the 19.2 s budget" '[ $r = 1 ] && grep -q "^FAIL the menu up 13.0 s" <<< "$o" && grep -q "^PASS menu up 17.6 s within the normal start budget" <<< "$o"'
rep first 2.1 2.3 9.0 true; o=$(run first); r=$?; ok "a card's first start is outside the bar and says so" '[ $r = 0 ] && grep -q "^PASS first start of this card: the 3 s menu bar is for normal starts" <<< "$o"'
printf '{"menu_up_seconds": null, "stages": {"r36-splash.service": {"start": 2.1, "up": null}, "first_boot": false}}\n' > $T/none.json
o=$(run none); r=$?; ok "no menu (or no loading screen) in the report fails, never passes by default" '[ $r = 1 ] && grep -q "^FAIL the menu up None s" <<< "$o"'
# the image gate (tree): a unit the menu waits for (Before=r36-home) with the default dependencies holds the menu until basic.target (18 Dec)
O=$T/ov; mkdir -p $O/etc/systemd/system; printf '[Unit]\nBefore=r36-home.service\n[Service]\nType=oneshot\nExecStart=/bin/true\n' > $O/etc/systemd/system/r36-x.service
o=$(python3 -B $D/boot-budget.py tree $O); ok "a unit Before=r36-home with the default dependencies fails the tree check" 'grep -q "^FAIL no unit the menu waits for (Before=r36-home) waits for basic.target: r36-x.service" <<< "$o"'
printf '[Unit]\nDefaultDependencies=no\nBefore=r36-home.service\n[Service]\nType=oneshot\nExecStart=/bin/true\n' > $O/etc/systemd/system/r36-x.service
o=$(python3 -B $D/boot-budget.py tree $O); ok "the same unit with DefaultDependencies=no passes it" 'grep -q "^PASS no unit the menu waits for (Before=r36-home) waits for basic.target" <<< "$o"'
o=$(python3 -B $D/boot-budget.py tree $D/r36s-image/overlay); ok "the card's own units pass it" 'grep -q "^PASS no unit the menu waits for (Before=r36-home)" <<< "$o"'
ok "the card reads the menu's files ahead and learns the list" 'grep -q "^PASS the menu.s files are read ahead at power-on" <<< "$o" && grep -q "^PASS home.sh learns the read-ahead list" <<< "$o"'
ok "a tree with no read-ahead unit fails that line" 'python3 -B $D/boot-budget.py tree $O | grep -q "^FAIL the menu.s files are read ahead"'
rm -f $O/etc/systemd/system/r36-x.service; rmdir $O/etc/systemd/system $O/etc/systemd $O/etc $O
rm -f $T/*.json; rmdir $T; [ $bad = 0 ] && echo "boot budget: all passed" || { echo "boot budget: FAILED"; exit 1; }
