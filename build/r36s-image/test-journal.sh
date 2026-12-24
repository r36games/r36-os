#!/bin/bash
# Checked-against: overlay/etc/systemd/journald.conf.d/r36-persistent.conf, journald.conf(5) (the main file, then every *.conf drop-in
# of /usr/lib, /run and /etc journald.conf.d sorted by file name, a name in /etc hiding the same name below; the last setting wins),
# the card's /etc/fstab (a tmpfs on /var/log would put the journal back in memory), overlay friend-card.sh. 18 Dec 2026.
# THE PERSISTENT JOURNAL TEST (devkit item 7, 0.3.7: the 0.3.6.2 Ultra's crash left no log): the journal the card would run with is
# Storage=persistent, at most 32M, on the ext4 system drive; a later drop-in or a tmpfs that undoes it fails. Fake roots, no journald.
#   bash test-journal.sh      exit 1 on any failure
set -u; D=$(cd "$(dirname "$0")" && pwd); O=$D/overlay; T=$(mktemp -d); bad=0
ok() { if eval "$2"; then echo "ok   $1"; else echo "FAIL $1"; bad=1; fi; }
eff() { python3 -I - "$1" <<'PY'
import os, sys, glob, re
r = sys.argv[1]; conf = {}
def read(f):
    sec = None
    for l in open(f):
        l = l.strip()
        if not l or l[0] in '#;': continue
        if l.startswith('['): sec = l; continue
        if sec == '[Journal]' and '=' in l: k, v = l.split('=', 1); conf[k.strip()] = v.strip()
m = os.path.join(r, 'etc/systemd/journald.conf')
if os.path.exists(m): read(m)
drop = {}
for d in ('usr/lib/systemd/journald.conf.d', 'run/systemd/journald.conf.d', 'etc/systemd/journald.conf.d'):
    for f in glob.glob(os.path.join(r, d, '*.conf')): drop[os.path.basename(f)] = f
for n in sorted(drop): read(drop[n])
tmp = []
if os.path.exists(os.path.join(r, 'etc/fstab')):
    for l in open(os.path.join(r, 'etc/fstab')):
        p = l.split()
        if len(p) >= 3 and not p[0].startswith('#') and p[2] == 'tmpfs' and (p[1] == '/var/log' or p[1].startswith('/var/log/journal') or p[1] == '/var'): tmp.append(p[1])
print('%s %s %s' % (conf.get('Storage', 'auto'), conf.get('SystemMaxUse', '-'), ','.join(tmp) or 'disk'))
PY
}
# the card's own layout: Debian's journald.conf with nothing set, our drop-in from the overlay, the card's fstab
mk() { local r=$T/$1; mkdir -p $r/etc/systemd/journald.conf.d $r/usr/lib/systemd/journald.conf.d; printf '[Journal]\n#Storage=auto\n#SystemMaxUse=\n' > $r/etc/systemd/journald.conf
  cp $O/etc/systemd/journald.conf.d/*.conf $r/etc/systemd/journald.conf.d/; printf 'PARTUUID=52365301-02 / ext4 defaults,noatime 0 1\n' > $r/etc/fstab; echo $r; }
r=$(mk card); o=$(eff $r); ok "the card's journal: Storage=persistent, SystemMaxUse=32M, on the system drive ($o)" '[ "$o" = "persistent 32M disk" ]'
ok "the drop-in keeps each file to 8M too" 'grep -qx "SystemMaxFileSize=8M" $O/etc/systemd/journald.conf.d/r36-persistent.conf'
r=$(mk later); printf '[Journal]\nStorage=volatile\n' > $r/etc/systemd/journald.conf.d/zz-volatile.conf; o=$(eff $r)
ok "a later drop-in that puts it back in memory is seen ($o)" '[ "${o%% *}" = volatile ]'
r=$(mk lib); printf '[Journal]\nStorage=volatile\nSystemMaxUse=200M\n' > $r/usr/lib/systemd/journald.conf.d/00-pkg.conf; o=$(eff $r)
ok "a package drop-in that sorts before ours does not win ($o)" '[ "$o" = "persistent 32M disk" ]'
r=$(mk tmpfs); echo "tmpfs /var/log tmpfs defaults,size=16M 0 0" >> $r/etc/fstab; o=$(eff $r)
ok "a tmpfs on /var/log is seen: the journal would not survive a crash ($o)" '[ "${o##* }" = /var/log ]'
ok "the image gate checks the same two lines on the built card" 'grep -qF "grep -qx \"Storage=persistent\"" $D/../image-gate.sh && grep -qF "grep -qx \"SystemMaxUse=32M\"" $D/../image-gate.sh'
ok "a card made for a friend starts with an empty journal (friend-card.sh leaves /var/log/journal out)" 'grep -qF -- "--exclude='"'"'./var/log/journal/*'"'"'" $O/usr/local/lib/r36/friend-card.sh'
[ $bad = 0 ] && echo "journal: all passed" || { echo "journal: FAILED"; exit 1; }
