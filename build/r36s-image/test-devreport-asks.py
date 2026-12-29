#!/usr/bin/env python3
"""Checked-against: overlay devreport.py (ours, stages, usb, full's warnings). 20 Dec 2026.   python3 build/r36s-image/test-devreport-asks.py
The start report asks the journal and systemctl once, not once for each line of it, and says the same: our lines in the order they came, 40 of the port's at most, every unit its own times."""
import os, sys, types
F = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'overlay/usr/local/lib/r36/devreport.py'); d = types.ModuleType('d'); exec(compile(open(F, encoding='utf8').read().split("\nif __name__")[0], F, 'exec'), d.__dict__)
asked = []; bad = 0
J = ["[    5.100000] h r36-report[7]: STOCK MESA: x", "[   88.000000] h r36-cpu[9]: CPU CAPPED 10.0.0.5", "-- a line of nobody's --", "[   90.000000] h r36-report: STOCK MESA: again"] + [f"[  {100 + i}.000000] h r36-usb-role[{i}]: line {i}" for i in range(55)]
def sh(*a, t=15):
    asked.append(a[0])
    if a[0] == 'journalctl': return '\n'.join(J) + '\n'
    if a[0] == 'systemctl': return 'Id=r36-store.service\nInactiveExitTimestampMonotonic=7700000\nActiveEnterTimestampMonotonic=14880000\n\nId=r36-home.service\nInactiveExitTimestampMonotonic=5150000\nActiveEnterTimestampMonotonic=0\n\nId=r36-link.service\nInactiveExitTimestampMonotonic=0\nActiveEnterTimestampMonotonic=0\n'
    return ''
d.sh = sh
def ok(c, m):
    global bad; print(('ok   ' if c else 'FAIL ') + m); bad |= not c
ok([w for _, w in d.ours('r36-cpu', 'r36-report')] == ['STOCK MESA: x', 'CPU CAPPED 10.0.0.5', 'STOCK MESA: again'], 'two kinds of our lines, in the order they came')
r = d.usb('')['role_log']; ok(len(r) == 40 and r[0].endswith('line 15') and r[-1].endswith('line 54'), "the port's last 40 lines"); ok(asked.count('journalctl') == 1, 'the journal read once for all of them')
s = d.stages(); ok(s.get('r36-store.service') == {'start': 7.7, 'up': 14.88} and s.get('r36-home.service') == {'start': 5.15, 'up': None} and 'r36-link.service' not in s, 'each unit its own times, one that never started left out'); ok(asked.count('systemctl') == 1, 'systemctl asked once for all units')
ok('bootloader' in d.base() if not isinstance(d.base(), str) else False, 'the bootloader is in the report')
# (27 Dec 2026) why the last new version was not kept, and the play check of this start: in the report, the version whole, addresses taken out
F_ = {'/boot/firmware/r36-check.txt': '0.3.14.1 Error: kmsdrm not available\nat 2026-12-27 17:36:08, 551000 kB of memory left\ntold 10.0.0.5', '/run/r36-trial-good.txt': 'try 1: Error: kmsdrm not available'}; d.rd = lambda p, d='': F_.get(p, d); u = d.update_check()
ok(u == {'not_kept': {'version': '0.3.14.1', 'why': ['Error: kmsdrm not available', 'at 2026-12-27 17:36:08, 551000 kB of memory left', 'told [ip]']}, 'this_start': ['try 1: Error: kmsdrm not available']}, 'why the last new version was not kept: ' + str(u)); F_.clear(); ok(d.update_check() == {'not_kept': None, 'this_start': []}, 'nothing to say, nothing said')
print('devreport asks: ' + ('FAILED' if bad else 'all passed')); sys.exit(bad)
