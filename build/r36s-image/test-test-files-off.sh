#!/bin/bash
# Checked-against: overlay/usr/local/lib/r36/test-files-off.sh, build/test-files.py. 25 Dec 2026. bash test-test-files-off.sh EMPTY-FOLDER
set -u; H=$(cd "$(dirname "$0")" && pwd); T=${1:?FOLDER}; mkdir -p "$T"; [ -z "$(ls -A "$T")" ] || { echo 'not empty'; exit 2; }; bad=0; ok() { [ "$1" = "$2" ] && echo "ok   $3" || { echo "FAIL $3: $1 (wanted $2)"; bad=1; }; }
card() { local r=$T/$1 u=etc/systemd/system; mkdir -p $r/etc/r36 $r/$u/r36-store.service.d $r/$u/r36-home.service.d $r/$u/multi-user.target.wants $r/usr/local/lib/r36 $r/opt/r36/state; echo "R36 Games OS for r36-ultra $2" > $r/etc/r36/version; echo mine > $r/etc/r36/name; echo unit > $r/$u/r36-store.service; echo '{}' > $r/opt/r36/state/_ours.json; echo o > $r/$u/r36-store.service.d/other.conf
  [ "${3:-}" = plain ] || { for f in etc/r36/test.env etc/r36/test-only.sh etc/r36/test-wifi.sh etc/r36/test-key.pub etc/r36/test_key etc/r36/sshd_test etc/r36/sshd_wifi $u/r36-store.service.d/test-env.conf $u/r36-home.service.d/test-env.conf etc/ultra-live.conf $u/r36-cable.service usr/local/lib/r36/cable.sh; do echo x > $r/$f; done; ln -s /nowhere/r36-cable.service $r/$u/multi-user.target.wants/r36-cable.service; }; echo $r; }
all() { (cd "$1" && find . \( -type f -o -type l \) | sort | tr '\n' ' '); }
C=$(card clean 0.3.13 plain); want=$(all $C); ok "$(bash $H/overlay/usr/local/lib/r36/test-files-off.sh $C)" '' 'an ordinary console: nothing to say'; ok "$(all $C)" "$want" 'and nothing touched'
for v in 0.3.13 0.3.13.1; do A=$(card a$v $v); ok "$(bash $H/overlay/usr/local/lib/r36/test-files-off.sh $A)" 'test files off: 13' "a test card on $v: they go"; ok "$(all $A)" "$want" 'and exactly those, a link to nowhere too'; done
for v in 0.3.12-TEST3 0.3.12-TEST; do B=$(card b$v $v); w=$(all $B); bash $H/overlay/usr/local/lib/r36/test-files-off.sh $B; ok "$(all $B)" "$w" "$v keeps them"; done
N=$(card none x); : > $N/etc/r36/version; w=$(all $N); bash $H/overlay/usr/local/lib/r36/test-files-off.sh $N; ok "$(all $N)" "$w" 'a version that cannot be read: nothing touched'
python3 - "$H" <<'P' || bad=1
import re, sys; h = sys.argv[1]; off = open(h + '/overlay/usr/local/lib/r36/test-files-off.sh').read().replace('$U', 'etc/systemd/system'); src = open(h + '/../test-files.py').read() if __import__('os').path.exists(h + '/../test-files.py') else ''
names = [n for n in re.findall(r"\(r'([^']+)', ", src) if n[:3] in ('etc', 'usr')]; got = re.findall(r'(?:etc|usr)/[\w./*-]+', off.split('for f in')[1].split('; do')[0]); miss = [n for n in names if 'trial' not in n and not any(re.match(n, g) for g in got)]
print('ok   every name the gate knows is taken off' if src and not miss else 'NOT CHECKED: no gate here yet' if not src else 'FAIL the gate knows more: %s' % miss); sys.exit(bool(miss))
P
exit $bad
