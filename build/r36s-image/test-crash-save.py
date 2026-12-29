#!/usr/bin/env python3
# Checked-against: crash-save.py, devreport.py (its scrub). A pretend pstore and BOOT. 20 Dec 2026.   python3 test-crash-save.py <folder with crash-save.py and devreport.py>
import os, subprocess, sys, tempfile, time
src = os.path.abspath(sys.argv[1]); fails = 0
def ok(c, m):
    global fails; print(('ok   ' if c else 'FAIL ') + m); fails += not c
def card(**kept):
    T = tempfile.mkdtemp(); os.makedirs(T + '/sys/fs/pstore'); os.makedirs(T + '/boot/firmware')
    for n, t in kept.items(): open(T + '/sys/fs/pstore/' + n.replace('_', '-'), 'w').write(t)
    return T
def run(T): r = subprocess.run([sys.executable, '-I', '-B', src + '/crash-save.py'], env={**os.environ, 'R36_CRASH_ROOT': T}, capture_output=True, text=True, timeout=60); return r.returncode, r.stdout + r.stderr
left = lambda T: len(os.listdir(T + '/sys/fs/pstore'))
def rep(T, n=1): p = T + '/boot/firmware/r36-reports/crash-%d.txt' % n; return open(p).read() if os.path.exists(p) else None
PANIC = 'Panic#1 Part1\n<6>[  95.1] wlan0: connected to 192.0.2.169 02:00:00:11:22:33\n<1>[  95.2] Unable to handle kernel NULL pointer dereference at virtual address 0000000000000018\n<0>[  95.3] Kernel panic - not syncing: Oops: Fatal exception in interrupt\n'
T = card(); c, s = run(T); ok(c == 0 and rep(T) is None, 'nothing kept: nothing written')
T = card(console_ramoops_0='<6>[ 5.0] ordinary\n<6>[ 9.0] Restarting system\n'); c, s = run(T); ok(c == 0 and rep(T) is None and left(T) == 0, 'an ordinary restart writes no crash report and lets the old log go')
T = card(dmesg_ramoops_0=PANIC, console_ramoops_0='<6>[ 94.0] before it\n'); c, s = run(T); t = rep(T) or ''; ok(c == 0 and 'Fatal exception in interrupt' in t and 'NULL pointer' in t.split('reason: ')[-1].split('\n')[0], 'a panic: on BOOT, with its reason at the top' + ('' if t else ': ' + s[-300:])); ok(t and '192.0.2.169' not in t and 'a4:2b:b0' not in t, 'no address in it'); ok(left(T) == 0, 'and the memory is free for the next one')
for i in range(4): open(T + '/sys/fs/pstore/dmesg-ramoops-0', 'w').write(PANIC.replace('0018', 'c%03d' % i)); run(T)
ok('c003' in (rep(T, 1) or '') and 'c002' in (rep(T, 2) or '') and 'c001' in (rep(T, 3) or '') and rep(T, 4) is None, 'four more: the newest three are kept, newest first')
T = card(console_ramoops_0='[ 50.0] watchdog: BUG: soft lockup - CPU#2 stuck for 26s!\n'); run(T); ok('soft lockup' in (rep(T) or ''), 'a stopped processor in the kept log alone counts')
T = card(dmesg_ramoops_0='<6>[ 1.0] a line of the log\n' * 40000 + 'Kernel panic - not syncing: last words\n'); run(T); t = rep(T) or ''; ok('last words' in t and 100000 < len(t) < 260000, 'a huge record is cut at its start, never its end (%d characters)' % len(t))
T = card(dmesg_ramoops_0='x:' * 450000 + '\nKernel panic - not syncing: last words\n'); t0 = time.time(); run(T); t = rep(T) or ''; ok('last words' in t and time.time() - t0 < 5, 'damaged memory, one endless line: done in %.1f s' % (time.time() - t0))
T = card(dmesg_ramoops_0=PANIC); os.rmdir(T + '/boot/firmware'); open(T + '/boot/firmware', 'w').close(); c, s = run(T); ok(c != 0 and left(T) == 1, 'it could not be written: the record stays in memory')
print('CRASH SAVE TEST', 'FAILED (%d)' % fails if fails else 'PASSED'); sys.exit(bool(fails))
