#!/usr/bin/python3
# Checked-against: Documentation/admin-guide/ramoops.rst and pstore's file names (dmesg-ramoops-N, console-ramoops-0), devreport.py (scrub, BOOT, the r36-reports folder), systemd's own pstore service (told to leave the files: pstore.conf.d). 20 Dec 2026, 0.3.10
"""What the kernel kept through a restart (crash-dtb.sh), put on the BOOT drive where any computer can read it: r36-reports/crash-1.txt is the newest, three are kept.
Only a panic, a crash in the kernel or a stopped processor counts: a start after an ordinary restart finds the end of the last log only, and writes nothing. No names, networks or addresses: devreport.py's own scrub.
A kept file is let go only once its words are safely on the card. Off: a file named r36-crash-off on the BOOT drive (the unit's condition).   Tests: R36_CRASH_ROOT=<folder>"""
import glob, importlib.util, os, re, sys, time
R = os.environ.get('R36_CRASH_ROOT', ''); P = R + '/sys/fs/pstore/'; BOOT = R + '/boot/firmware'; OUT = BOOT + '/r36-reports'; KEEP, MOST, ROOM = 3, 200 * 1024, 2 * 1024 * 1024
BAD = re.compile(r'Kernel panic|Oops|Unable to handle|BUG:|Internal error|soft lockup|hard LOCKUP|SError')


def rd(p):
    with open(p, 'rb') as f: return f.read().decode('utf-8', 'replace')


def reports():
    """devreport.py: its scrub, and its way of writing (whole or not at all, and a FAT entry written out at once). Without it nothing is written: a report never carries a network's name"""
    s = importlib.util.spec_from_file_location('devreport', os.path.join(os.path.dirname(os.path.realpath(__file__)), 'devreport.py')); m = importlib.util.module_from_spec(s); s.loader.exec_module(m); return m


def lines(t):
    """what can be read: damaged memory can come back as one endless line, which is cut short, not searched through"""
    return [l[:400] for l in t.splitlines()]


def reason(texts):
    """the plainest line, by the order of these words"""
    for w in ('Unable to handle', 'Internal error', 'soft lockup', 'hard LOCKUP', 'Kernel panic'):
        for t in texts:
            for l in lines(t):
                if w in l: return l[l.index(w):] if w[0] in 'UIK' else l
    return 'no plain reason in it'


def main():
    files = sorted(glob.glob(P + 'dmesg-ramoops-*')) + sorted(glob.glob(P + 'console-ramoops*'))
    if not files: print('crash record: nothing kept'); return 0
    kept = {os.path.basename(f): rd(f) for f in files}; hit = {n: t for n, t in kept.items() if n.startswith('dmesg-') or BAD.search(t)}
    if hit:
        D = reports(); scrub = D.scrub; why = reason(hit.values())
        text = 'R36 Games OS: the start before this one ended in a crash of the kernel. Found %s UTC.\nkernel: %s\nreason: %s\n' % (time.strftime('%Y-%m-%d %H:%M:%S', time.gmtime()), os.uname().release, scrub(why.strip())[:300])
        for n, t in hit.items(): text += '\n== %s (%d characters)\n%s\n' % (n, len(t), '\n'.join(scrub(l) for l in lines(t[-MOST // len(hit):])))
        s = os.statvfs(BOOT)
        if s.f_bavail * s.f_frsize < ROOM + len(text): print('crash record: no room on BOOT, kept in memory'); return 1
        os.makedirs(OUT, exist_ok=True)
        for n in range(KEEP - 1, 0, -1):
            if os.path.exists(OUT + '/crash-%d.txt' % n): os.replace(OUT + '/crash-%d.txt' % n, OUT + '/crash-%d.txt' % (n + 1))
        D.write(OUT + '/crash-1.txt', text); print('crash record: on BOOT as r36-reports/crash-1.txt: ' + scrub(why.strip())[:200])
    else: print('crash record: the last start ended without a crash')
    for f in files:
        try: os.unlink(f)
        except OSError as e: print('crash record: %s not let go (%s)' % (os.path.basename(f), e.strerror))
    return 0


if __name__ == '__main__': sys.exit(main())
