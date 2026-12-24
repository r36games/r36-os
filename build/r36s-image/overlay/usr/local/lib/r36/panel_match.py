#!/usr/bin/python3
# Which of the card's device trees drives THIS console's screen, read from the console itself (15 Dec 2026).
# Checked-against: ROCKNIX RK3326 (b_boot.ini picks by the board's ADC value, which every R36S clone shares, so R36S screens are
# chosen by hand there: dtb_selector.py, mipi-panel.dtbo), the rocknix generic-dsi panel's panel_description ("I seq=<hex>"
# commands), Rockchip's vendor panel-init-sequence (type, delay, length, bytes), a type 2 R36S read 14 Dec (24 of 24 commands).
# The console's own system (on its built-in storage, or on a card it came with) holds the screen's start-up commands. They are
# read, never written, and compared with every candidate's; the candidate that sends the same commands is this console's.
#   panel_match.py [dtb folder]   prints "<file> <matched>/<total>" for the best, or nothing when there is nothing to read
import glob, os, struct, sys
STEP, MOST = 4 << 20, 128 << 20
DTB = sys.argv[1] if len(sys.argv) > 1 else '/boot/firmware/dtb'
def props(blob):
    """every (name, value) in one flattened device tree"""
    if blob[:4] != b'\xd0\x0d\xfe\xed': return
    tot, so, st = struct.unpack('>III', blob[4:16]); ss = struct.unpack('>I', blob[32:36])[0] if len(blob) > 36 else 0
    strs = blob[st:st + ss] if ss else blob[st:tot]; p = so
    while p + 4 <= tot:
        tag = struct.unpack('>I', blob[p:p + 4])[0]; p += 4
        if tag == 1: e = blob.index(b'\0', p); p = (e + 4) & ~3
        elif tag == 3:
            ln, no = struct.unpack('>II', blob[p:p + 8]); p += 8; nm = strs[no:strs.index(b'\0', no)].decode('latin1')
            yield nm, blob[p:p + ln]; p = (p + ln + 3) & ~3
        elif tag in (2, 4): continue
        else: return
def commands(blob):
    """the screen's start-up commands, each as hex, from either kind of tree"""
    out = []
    for nm, v in props(blob):
        if nm == 'panel_description':
            for part in v.split(b'\0'):
                s = part.decode('latin1')
                if s.startswith('I seq='): out.append(s[6:].split()[0].lower())
        elif nm == 'panel-init-sequence':
            i = 0
            while i + 3 <= len(v):
                n = v[i + 2]; out.append(v[i + 3:i + 3 + n].hex()); i += 3 + n
    return [c for c in out if c not in ('11', '29')]   # (sleep-out and display-on: every panel sends them)
def sources():
    """trees on the console's own storage: built-in (type MMC) and any second card; read only, first 128 MB of each part"""
    me = os.path.realpath('/dev/disk/by-partuuid/52365301-02')
    for b in sorted(glob.glob('/sys/block/mmcblk[0-9]')):
        for part in sorted(glob.glob(b + '/mmcblk*p*')) or [b]:
            dev = '/dev/' + os.path.basename(part)
            if os.path.realpath(dev).rstrip('0123456789').rstrip('p') == me.rstrip('0123456789').rstrip('p'): continue   # (not our own card)
            try:
                fd = os.open(dev, os.O_RDONLY)
            except OSError: continue
            # (19 Dec: 4 MB at a time, each with the 2 MB a tree can run on; it read 128 MB at once and held 392 MB a minute after a first
            # start. The answer is the old one to the byte: the same 128 MB, the same trees in the same order, and a block that cannot be
            # read drops the whole part, as the one big read did)
            def get(at, n):
                out = b''
                while len(out) < n:
                    d = os.pread(fd, n - len(out), at + len(out))
                    if not d: break
                    out += d
                return out
            found = []
            try:
                for at in range(0, MOST, STEP):
                    data = get(at, min(STEP + (2 << 20), MOST - at)); i = data.find(b'\xd0\x0d\xfe\xed', 0, STEP + 3)
                    while i >= 0:
                        tot = struct.unpack('>I', data[i + 4:i + 8])[0]
                        if 4096 < tot < 2 << 20: found.append(data[i:i + tot])
                        i = data.find(b'\xd0\x0d\xfe\xed', i + 4, STEP + 3)
                    os.posix_fadvise(fd, 0, at + STEP, os.POSIX_FADV_DONTNEED)
                    if len(data) < STEP: break
            except OSError: continue
            finally: os.close(fd)
            yield from found
def match(names, dtb=DTB):
    """the first of names (the device folder's list, best guess first) that sends this console's screen commands, or None"""
    want = []
    for blob in sources():
        c = commands(blob)
        if len(c) > len(want): want = c
    if not want: return None
    best = None
    for n in names:
        try: c = set(commands(open(os.path.join(dtb, n), 'rb').read()))
        except OSError: continue
        if not c: continue
        hit = sum(1 for x in want if x in c)
        if hit >= 0.9 * len(want) and (not best or hit > best[1]): best = (n, hit)
    return best and (best[0], best[1], len(want))
def main():
    want = []
    for blob in sources():
        c = commands(blob)
        if len(c) > len(want): want = c
    if not want: return
    best = None
    for f in sorted(glob.glob(os.path.join(DTB, 'rk3326-*.dtb'))):
        c = set(commands(open(f, 'rb').read()))
        if not c: continue
        hit = sum(1 for x in want if x in c); score = hit / len(want) - len(c - set(want)) / (10 * len(c))
        if not best or score > best[0]: best = (score, os.path.basename(f), hit)
    if best and best[2] >= 0.9 * len(want): print(best[1], '%d/%d' % (best[2], len(want)))
if __name__ == '__main__': main()
