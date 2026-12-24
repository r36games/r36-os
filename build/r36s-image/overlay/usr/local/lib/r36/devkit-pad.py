#!/usr/bin/env python3
# Checked-against: the runtime's host.pad (ultra-run.mjs: the pad is found by a south button and START, read as raw evdev events,
# R36S A/B swap and axis range applied after the read), ultra_pad.mjs mountExtraPads (players 2+), r36-keys.py (FN combos from any
# 'joypad' or 'gamepad' node), rumble.py (raw ioctl style). 18 Dec 2026.
# THE LINK PAD (devkit, OS 0.3.8): a uinput twin of this console's own pad, for input from a paired computer in developer mode.
# It copies the real pad's buttons, sticks and stick ranges, so the runtime reads the same events through the same evdev path it
# reads the pad on (host.pad merges this node in; it is never a second player). Started by devkit-link.mjs; one JSON line per event
# on stdin:  {"k": <evdev key code>, "v": 0|1}   {"a": <evdev abs code>, "v": -1..1 of the stick's own range}
# Every line ends with a SYN_REPORT unless "nosync" is set. On end of input every held button is let go and the node goes.
import os, sys, glob, json, struct, fcntl, time
NAME = os.environ.get('R36_LINK_PAD_NAME', 'r36-link-joypad')
SYSI = os.environ.get('R36_SYS_INPUT', '/sys/class/input')
UINPUT = os.environ.get('R36_UINPUT', '/dev/uinput')
EV_SYN, EV_KEY, EV_ABS = 0, 1, 3
UI_SET_EVBIT, UI_SET_KEYBIT, UI_SET_ABSBIT = 0x40045564, 0x40045565, 0x40045567
UI_DEV_SETUP, UI_ABS_SETUP, UI_DEV_CREATE, UI_DEV_DESTROY = 0x405c5503, 0x401c5504, 0x5501, 0x5502
EVIOCGABS = lambda c: 0x80184540 + c

def bits(path):
    try: words = open(path).read().split()
    except OSError: return 0
    return int(''.join(w.rjust(16, '0') for w in words) or '0', 16)

def real_pad():
    for d in sorted(glob.glob(SYSI + '/event*')):
        try: name = open(d + '/device/name').read().strip()
        except OSError: continue
        if name == NAME: continue
        k = bits(d + '/device/capabilities/key')
        if k >> 0x130 & 1 and k >> 0x13b & 1: return '/dev/input/' + os.path.basename(d), name, k, bits(d + '/device/capabilities/abs')
    return None

def main():
    found = real_pad()
    if not found: print('[link-pad] no pad on this console', flush=True); sys.exit(2)
    dev, rname, keys, absb = found
    absinfo = {}
    try:
        fd = os.open(dev, os.O_RDONLY | os.O_NONBLOCK)
        for c in range(0x40):
            if absb >> c & 1:
                b = bytearray(24); fcntl.ioctl(fd, EVIOCGABS(c), b); absinfo[c] = struct.unpack('6i', b)
        os.close(fd)
    except OSError: pass
    u = os.open(UINPUT, os.O_WRONLY | os.O_NONBLOCK)
    fcntl.ioctl(u, UI_SET_EVBIT, EV_KEY); fcntl.ioctl(u, UI_SET_EVBIT, EV_SYN)
    for c in range(0x300):
        if keys >> c & 1: fcntl.ioctl(u, UI_SET_KEYBIT, c)
    if absinfo:
        fcntl.ioctl(u, UI_SET_EVBIT, EV_ABS)
        for c, a in absinfo.items():
            fcntl.ioctl(u, UI_SET_ABSBIT, c); fcntl.ioctl(u, UI_ABS_SETUP, struct.pack('HH6i', c, 0, *a))
    fcntl.ioctl(u, UI_DEV_SETUP, struct.pack('4H80sI', 0x06, 0x1209, 0x3636, 1, NAME.encode()[:79], 0))
    fcntl.ioctl(u, UI_DEV_CREATE)
    print('[link-pad] up: twin of %s (%s), %d buttons, %d axes' % (rname, dev, bin(keys).count('1'), len(absinfo)), flush=True)
    held = set()
    def emit(t, c, v): os.write(u, struct.pack('qqHHi', 0, 0, t, c, v))
    try:
        for line in sys.stdin:
            try: m = json.loads(line)
            except ValueError: continue
            if 'k' in m:
                c, v = int(m['k']), 1 if m.get('v') else 0
                if not (keys >> c & 1): continue
                emit(EV_KEY, c, v); (held.add if v else held.discard)(c)
            elif 'a' in m:
                c = int(m['a'])
                if c not in absinfo: continue
                lo, hi = absinfo[c][1], absinfo[c][2]; f = max(-1.0, min(1.0, float(m.get('v', 0))))
                emit(EV_ABS, c, int(round((lo + hi) / 2 + f * (hi - lo) / 2)))
            else: continue
            if not m.get('nosync'): emit(EV_SYN, 0, 0)
    finally:
        for c in held: emit(EV_KEY, c, 0)
        emit(EV_SYN, 0, 0); time.sleep(0.05)
        try: fcntl.ioctl(u, UI_DEV_DESTROY)
        except OSError: pass

if __name__ == '__main__': main()
