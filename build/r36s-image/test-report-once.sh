#!/bin/bash
# Checked-against: overlay report.sh (its second look) and r36-report.service. 20 Dec 2026. bash build/r36s-image/test-report-once.sh [report.sh]
# The start's second look writes the whole report again only when something changed. systemctl, dmesg and the programs that gather are stand-ins.
H=$(cd "$(dirname "$0")" && pwd); S=${1:-$H/overlay/usr/local/lib/r36/report.sh}; D=$(mktemp -d); mkdir "$D/bin" "$D/run"; bad=0; SYS=starting FAILED= ERRS=1; export R36_RUN=$D/run D SYS FAILED ERRS
cat > "$D/bin/systemctl" <<'X'
#!/bin/bash
case "$*" in is-system-running) echo "$SYS";; --failed*) [ -n "$FAILED" ] && echo "$FAILED loaded failed failed x";; esac; true
X
cat > "$D/bin/dmesg" <<'X'
#!/bin/bash
for ((i = 0; i < ERRS; i++)); do echo "err $i"; done
X
for p in journalctl amixer systemd-analyze logger sleep; do printf '#!/bin/bash\ntrue\n' > "$D/bin/$p"; done; chmod +x "$D"/bin/*
sed "s#/usr/bin/python3 -I /usr/local/lib/r36/devreport.py full#echo full >> $D/wrote#" "$S" > "$D/report.sh"; grep -q "echo full" "$D/report.sh" || { echo "the report is written another way now: look at this test"; exit 1; }
look() { : > "$D/wrote"; PATH="$D/bin:$PATH" bash "$D/report.sh" 0 "$@" > /dev/null 2>&1; n=$(wc -l < "$D/wrote"); }
is() { if [ "$n" = "$1" ]; then echo "ok   $2"; else echo "FAIL $2 (written $n times)"; bad=1; fi; }
look changed; is 1 "no first look before it: written"
touch "$D/run/r36-menu-up"; SYS=running; look; is 1 "the first look is always written"; look changed; is 0 "nothing changed: not written again"
FAILED=r36-store.service; look changed; is 1 "a service failed: written"; look changed; is 0 "and once only"; ERRS=2; look changed; is 1 "a new kernel error: written"
SYS=degraded; look changed; is 1 "the start finished another way: written"; rm "$D/run/r36-menu-up"; look changed; is 1 "the menu is gone: written"; look; is 1 "a first look again: written"
grep -q 'report.sh 12; /bin/bash /usr/local/lib/r36/report.sh 40 changed;' "$H/overlay/etc/systemd/system/r36-report.service" && echo "ok   the service asks for it" || { echo "FAIL the service does not ask for it"; bad=1; }
[ $bad = 0 ] && echo "report once: all passed"; exit $bad
