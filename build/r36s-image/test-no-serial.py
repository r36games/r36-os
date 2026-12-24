#!/usr/bin/python3
# Checked-against: hardware.py and rumble.py key(), devreport.py (reports hold no serials). 24 Dec 2026.   python3 build/r36s-image/test-no-serial.py
import importlib, os, sys
H = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, H + '/overlay/usr/local/lib/r36'); bad = 0; A, B = '0a1b2c3d4e5f6071', '0a1b2c3d4e5f6072'
for n in ('hardware', 'rumble'):
    m = importlib.import_module(n); out = []
    for s in (A, B, ''):
        m.rd = lambda p, s=s: s + '\0' if p.endswith('serial-number') else ''
        out.append(m.key())
    ok = A not in out[0] and B not in out[1] and out[0] != out[1] and out[2].endswith('|'); print('ok  ' if ok else 'FAIL', n + ': another console, another key, and the number itself is not in it'); bad += not ok
sys.exit(bool(bad))
