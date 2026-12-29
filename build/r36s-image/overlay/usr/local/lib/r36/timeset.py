#!/usr/bin/python3
# Checked-against: wifi-import.py (the time zone from its Wi-Fi block: the same /etc/localtime and /etc/timezone rule, kept for old
# cards), setup.sh (the saved clock at start), clock.sh (the saved clock every minute), systemd-timesyncd (NTP on Wi-Fi, enabled on
# every card), the rk817 RTC (/dev/rtc0 where the board has it). 17 Dec 2026, 0.3.7.
# THE TIME, set when the card is made (decided). The desktop app writes "timezone" (IANA, e.g. Australia/Sydney) and
# "utc_time" into BOOT/r36-setup.json; setup-import.py calls this at the first start, and the app link's POST /v1/time (a trusted
# computer) calls it later. 0.3.6.2 had no top-level time zone: a card made without one in its Wi-Fi block stayed on Etc/UTC
# (10.5 h off) while NTP kept UTC itself right.
#   timeset.py [--timezone NAME] [--utc_time VALUE]      VALUE: epoch seconds or milliseconds, or ISO 8601 (2026-12-17T09:30:00Z)
# The time zone is set when the name is in zoneinfo. The clock only ever moves forward (never back past what NTP or the saved clock
# said), within 2026..2100, and the RTC is written after it when there is one. Prints one line of words; exit 2 on a bad value.
#   timeset.py --rtc_write                              the RTC from the system clock (clock.sh, once NTP has synced)
# The card has no hwclock (no util-linux-extra), so the RTC is written here with the kernel's RTC_SET_TIME on /dev/rtc0, in UTC.
# Test roots: R36_ROOT (a fake root), R36_DATE (a stand-in command), R36_RTC_OUT (the RTC write goes to this file), R36_NOW (now).
import datetime, fcntl, os, re, struct, subprocess, sys, time
ROOT = os.environ.get('R36_ROOT', '')
def parse_utc(v):
    s = str(v).strip()
    if re.fullmatch(r'\d{9,13}(\.\d+)?', s): t = float(s); return int(t / 1000 if t > 1e11 else t)
    try: d = datetime.datetime.fromisoformat(s.replace('Z', '+00:00'))
    except ValueError: return None
    if d.tzinfo is None: d = d.replace(tzinfo=datetime.timezone.utc)
    return int(d.timestamp())
def set_timezone(tz):
    tz = str(tz or '').strip()
    if not re.fullmatch(r'[A-Za-z0-9_+\-]+(/[A-Za-z0-9_+\-]+)*', tz) or not os.path.isfile(ROOT + '/usr/share/zoneinfo/' + tz): return None
    lt = ROOT + '/etc/localtime'
    # (28 Dec 2026) one rename, never a moment without it: it was taken away and made again, and a console switched off in between stood on UTC. A copy lies with the console's own notes, and setup.sh puts it right from there
    try: os.remove(lt + '.new')
    except OSError: pass
    os.symlink('/usr/share/zoneinfo/' + tz, lt + '.new'); os.replace(lt + '.new', lt)
    for p in (ROOT + '/etc/timezone', ROOT + '/var/lib/r36/zone'):
        try:
            os.makedirs(os.path.dirname(p), exist_ok=True)
            with open(p + '.new', 'w') as f: f.write(tz + '\n'); f.flush(); os.fsync(f.fileno())
            os.replace(p + '.new', p)
        except OSError: pass
    return tz
def set_clock(t):
    now = float(os.environ.get('R36_NOW') or time.time())
    if t is None or not (1767225600 <= t < 4102444800): return 'bad'
    if t <= now + 2: return 'kept'
    subprocess.run([os.environ.get('R36_DATE', 'date'), '-u', '-s', '@%d' % t], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=10)
    rtc_write(t); return 'set'
RTC_SET_TIME = 0x4024700a   # _IOW('p', 0x0a, struct rtc_time): nine ints
def rtc_write(t=None):
    t = int(t if t is not None else float(os.environ.get('R36_NOW') or time.time())); g = time.gmtime(t)
    tm = struct.pack('9i', g.tm_sec, g.tm_min, g.tm_hour, g.tm_mday, g.tm_mon - 1, g.tm_year - 1900, (g.tm_wday + 1) % 7, g.tm_yday - 1, 0)
    if os.environ.get('R36_RTC_OUT'): open(os.environ['R36_RTC_OUT'], 'w').write('%d\n' % t); return True
    if not os.path.exists(ROOT + '/dev/rtc0'): return False
    try:
        fd = os.open(ROOT + '/dev/rtc0', os.O_RDONLY)
        try: fcntl.ioctl(fd, RTC_SET_TIME, tm)
        finally: os.close(fd)
        return True
    except OSError: return False
def main(a):
    tz = utc = None; i = 0
    while i < len(a):
        if a[i] == '--rtc_write': print('timeset: RTC ' + ('written' if rtc_write() else 'not written (no RTC)')); return 0
        if a[i] == '--timezone' and i + 1 < len(a): tz = a[i + 1]; i += 2
        elif a[i] == '--utc_time' and i + 1 < len(a): utc = a[i + 1]; i += 2
        else: print('timeset: unknown word %s' % a[i]); return 2
    out, bad = [], False
    if tz is not None:
        z = set_timezone(tz); out.append('time zone ' + z if z else 'time zone %s not known, kept' % tz); bad |= not z
    if utc is not None:
        r = set_clock(parse_utc(utc)); out.append({'set': 'clock set from %s' % utc, 'kept': 'clock already at or past %s, kept' % utc, 'bad': 'time %s not usable, kept' % utc}[r]); bad |= r == 'bad'
    print('timeset: ' + ('; '.join(out) or 'nothing asked')); return 2 if bad else 0
if __name__ == '__main__': sys.exit(main(sys.argv[1:]))
