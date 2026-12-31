#!/usr/bin/python3
# DEVICE REPORTS (16 Dec 2026): what each start did, written to the card's BOOT drive so a console that fails can be read on any
# computer. Format and names: docs/device-reports.md (agreed with the desktop app, which reads them).
#   devreport.py mark    early, from r36-boot-mark.service: a boot-attempt marker (the kernel ran, userspace started) AND, in the
#                        same run, the early report (0.3.6.2): the battery, the chargers, the charger chip (what switched the console
#                        on, why it went off last time, the input floor and limit, charging on or paused) and the kernel's power lines,
#                        as BOOT/R36-REPORT.txt and the json, within 3 s of the marker. A start that dies a few seconds in (0.3.6 on
#                        a clone type 2 R36S stopped at 6.6 s, twice) still leaves its charger data.
#   (charging)           r36s-charge calls charging() every 5 minutes while it holds the start: battery samples in charge_log
#   devreport.py full    after the menu is up, from report.sh (r36-report.service): the whole report (the early power and
#                        charge_log are kept in it)
#   devreport.py final   when the console is switched off cleanly (r36-report-final.service): the whole report, clean_stop true
#   devreport.py games   copies the reports to GAMES/.r36/reports before the games drive goes to a computer (usb-drive.sh)
# BOOT/r36-report.json and BOOT/R36-REPORT.txt are this start; BOOT/r36-reports/1.* is this start, 2.* and 3.* the two before.
# No personal data: no Wi-Fi names or passwords, no IP or MAC addresses, no serials, no file names from the games drive.
# Every write: temp file, fsync, rename, fsync the folder. Under 1 MB in all (8 files of at most 120 KB / 40 KB).
import json, os, re, subprocess, sys, time, glob

BOOT = '/boot/firmware'; D = BOOT + '/r36-reports'; RAW = '/run/r36-report.raw'; FMT = 1
TXT_MAX = 120_000; JSON_MAX = 40_000; KEEP = 3


def rd(p, d=''):
    try:
        with open(p, 'rb') as f: return f.read().decode('utf-8', 'replace').replace('\0', ' ').strip()
    except OSError: return d


def sh(*a, t=15):
    try: return subprocess.run(a, capture_output=True, text=True, timeout=t, errors='replace').stdout
    except Exception: return ''


# (28 Dec 2026, the board and the proof, below) their reads go through one folder, empty on a console: a test lays a pretend /sys, /proc,
# /etc, /run, /opt and BOOT under it, as hardware.py's tests do
ROOT = os.environ.get('R36_SYSROOT', '')
def rr(p, d=''): return rd(ROOT + p, d)
def gg(pat): return sorted(p[len(ROOT):].replace('\\', '/') for p in glob.glob(ROOT + pat))
def ex(p): return os.path.exists(ROOT + p)


MAC = re.compile(r'\b(?:[0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}\b')
IP4 = re.compile(r'\b(?:\d{1,3}\.){3}\d{1,3}(?:/\d+)?\b')
IP6 = re.compile(r'(?<![\w:])(?:[0-9A-Fa-f]{0,4}:){2,7}[0-9A-Fa-f]{0,4}(?:%[\w.-]+)?(?![\w:])')
NET = re.compile(r'(?i)\b((?:e?ssid|bssid|psk|passphrase|password|serial(?:number)?|connected to|associated with|network)\s*[=:]?\s*)("[^"]*"|\'[^\']*\'|\S+)')
GAMESPATH = re.compile(r'(/games/|GAMES/)[^\s"\']+')


def scrub(s):
    s = NET.sub(lambda m: m.group(1) + '[removed]', s)
    s = MAC.sub('[mac]', s)
    # an IPv6-looking token is kept only when it is a time (digits and colons), never an address
    s = IP6.sub(lambda m: m.group(0) if re.fullmatch(r'[\d:]+', m.group(0)) else '[ip]', s)
    s = IP4.sub('[ip]', s)
    return GAMESPATH.sub(lambda m: m.group(1) + '[file]', s)


def write(path, data):
    # temp, fsync, rename, fsync the folder: power pulled at any point leaves the old file or the new one, never half of one
    tmp = path + '.tmp'
    with open(tmp, 'wb') as f:
        f.write(data.encode()); f.flush(); os.fsync(f.fileno())
    os.replace(tmp, path)
    # (19 Dec 2026) on FAT a rename leaves the new entry with size 0 (or the old file's freed clusters) until the kernel writes the file's
    # entry back, seconds later: a power cut in between left an empty or broken report. Flushing the renamed file writes its entry now
    fd = os.open(path, os.O_RDONLY)
    try: os.fsync(fd)
    finally: os.close(fd)
    fd = os.open(os.path.dirname(path), os.O_RDONLY)
    try: os.fsync(fd)
    finally: os.close(fd)


def uptime(): return float(rd('/proc/uptime', '0').split()[0])
def boot_id(): return rd('/proc/sys/kernel/random/boot_id')


def json_get(p, k):
    try: return json.load(open(p)).get(k, '')
    except Exception: return ''


def json_file(p):
    try: return json.load(open(p))
    except Exception: return None


def base():
    return {'format': FMT, 'boot_id': boot_id(), 'os': rd('/etc/r36/version'), 'build': json_get('/etc/r36/build.json', 'build'), 'runtime_commit': json_get('/etc/r36/build.json', 'runtime'), 'build_commit': json_get('/etc/r36/build.json', 'build_commit'), 'kernel': os.uname().release, 'bootloader': rd('/proc/device-tree/chosen/u-boot,version'),
            'console': json_get('/etc/r36/device.json', 'name'), 'board': rd('/proc/device-tree/model'),
            'compatible': rd('/proc/device-tree/compatible').split(), 'at': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
            # (the words of BOOT/r36-setup.json this system knows, setup-import.py. Here and not only in r36-setup-reads.json, which a new card gets once: this file is written at every start by the system that runs, after an update and after a way back too)
            'setup_reads': ['ask', 'pin'],
            'uptime_seconds': round(uptime(), 2)}


def rotate():
    # a new start: 2 -> 3, 1 -> 2 (the old 3 is replaced), unless 1 is already this start (mark ran, or the unit ran twice)
    os.makedirs(D, exist_ok=True)
    for p in glob.glob(D + '/*.tmp') + glob.glob(BOOT + '/*.tmp'): os.remove(p)
    try: cur = json.load(open(D + '/1.json')).get('boot_id')
    except Exception: cur = None
    if cur == boot_id(): return
    for n in range(KEEP - 1, 0, -1):
        for ext in ('json', 'txt'):
            if os.path.exists(f'{D}/{n}.{ext}'): os.replace(f'{D}/{n}.{ext}', f'{D}/{n + 1}.{ext}')
    if os.path.exists(D + '/1.txt'): os.remove(D + '/1.txt')


def power():
    """the battery, every power supply, the charger chip (pmic.py) and its settings for this board: the charging evidence"""
    try:
        sys.path.insert(0, os.path.dirname(os.path.realpath(__file__))); import pmic
        chip = pmic.snapshot(); mv, pct, st = pmic.battery(); cfg = pmic.power_cfg()
    except Exception as e: chip, mv, pct, st, cfg = {'error': '%s %s' % (type(e).__name__, e)}, None, None, '', {}
    psy = []
    for p in sorted(glob.glob('/sys/class/power_supply/*')):
        e = {'name': os.path.basename(p)}
        for k in ('type', 'online', 'present', 'status', 'capacity', 'voltage_avg', 'voltage_now', 'current_avg', 'current_now',
                  'charge_type', 'input_current_limit', 'constant_charge_current_max', 'usb_type'):
            v = rd(p + '/' + k)
            if v: e[k] = v
        psy.append(e)
    return {'battery_mv': mv, 'battery_percent': pct, 'battery_status': st, 'charger_in': any(x.get('online') == '1' for x in psy),
            'chip': chip, 'board': cfg, 'power_supply': psy, 'charge_hold': rd('/run/r36-charge-hold') or None, 'counted': json_file('/run/r36-battery.json')}


def mark():
    rotate(); r = base()
    r.update({'stage': 'started', 'reached_menu': False, 'clean_stop': False, 'kernel_to_marker_seconds': round(uptime(), 2)})
    # (28 Dec 2026, the 41 boards) which board file this start runs on and who chose it, from the first second: a start that dies with a dark screen still names the file that was tried
    try: r['board_facts'] = {'format': 1, 'dtb': os.path.basename(dtb()) or None, 'chosen': chosen()}
    except Exception as e: r['board_facts'] = {'format': 1, 'error': '%s %s' % (type(e).__name__, e)}
    j = json.dumps(r, indent=1)
    write(D + '/1.json', j); write(BOOT + '/r36-report.json', j)
    early(r)


def early(r):
    """the early report, straight after the marker (no waiting: the next start may be a brown-out away)"""
    pw = power(); dm = [scrub(l)[-240:] for l in sh('dmesg', t=3).splitlines() if re.search(CHG_DM + r'|rk808|rk817|pwrkey|under.?voltage|brown', l)][-40:]
    r.update({'stage': 'early', 'power': pw, 'dmesg_power': dm, 'early_written_seconds': round(uptime(), 2)}); r['facts_line'] = facts(r)
    c = pw['chip']; j = json.dumps(r, indent=1)
    txt = (f"R36 Games OS EARLY start report {r['at']} (written {r['early_written_seconds']} s after the kernel started; the full report "
           f"replaces it once the menu is up)\nos: {r['os']}  build: {r['build']}\nconsole: {r['console']}  board: {r['board']}\n"
           f"kernel: {r['kernel']}  boot id: {r['boot_id']}\n== power\nbattery: {pw['battery_mv']} mV, {pw['battery_percent']} %, {pw['battery_status']}\n"
           f"charger in: {'YES' if pw['charger_in'] else 'no'}  switched on by: {c.get('switched_on_by')}  last off (0xF6): {c.get('off_source')}\n"
           f"charger chip: charging {'on' if c.get('charging_enabled') else 'PAUSED' if c.get('charging_enabled') is False else '?'}, "
           f"{c.get('charge_ma')} mA, input {c.get('input')}\nregisters: " + ' '.join(f'{k}={v}' for k, v in c.items() if k.startswith(('sys', 'on_', 'off', 'chrg'))) + '\n'
           + ''.join(f"{x['name']}: " + ' '.join(f'{k}={v}' for k, v in x.items() if k != 'name') + '\n' for x in pw['power_supply'])
           + board_text(r) + '== kernel power lines\n' + '\n'.join(dm) + '\n')
    write(D + '/1.json', j); write(D + '/1.txt', txt); write(BOOT + '/r36-report.json', j); write(BOOT + '/R36-REPORT.txt', txt)


def this_start():
    try:
        r = json.load(open(D + '/1.json'))
        return r if r.get('boot_id') == boot_id() else None
    except Exception: return None


def charging(kind, why):
    """a battery sample while the charging screen holds the start (r36s-charge): this start's report only, never the one before"""
    r = this_start()
    if r is None: return
    pw = power(); log = r.get('charge_log', [])[-287:]   # (24 hours at one sample in 5 minutes)
    log.append({'s': round(uptime()), 'kind': kind, 'mv': pw['battery_mv'], 'pct': pw['battery_percent'], 'status': pw['battery_status'],
                'in': pw['charger_in'], 'ma': next((x.get('current_avg') for x in pw['power_supply'] if x.get('type') == 'Battery'), None),
                'chip_charging': pw['chip'].get('charging_enabled'), 'input': pw['chip'].get('input')})
    r.update({'stage': 'charging' if kind not in ('start', 'unplugged', 'empty') else 'charging-' + kind, 'charge_why': why, 'charge_log': log, 'power': pw})
    j = json.dumps(r, indent=1); write(D + '/1.json', j); write(BOOT + '/r36-report.json', j)
    t = rd(D + '/1.txt')
    if t and 'charging screen' not in t.splitlines()[-1]:
        t += '\n== charging screen (one line each 5 minutes)\n'
    t = (t or '') + f"{log[-1]['s']} s {kind}: {log[-1]['mv']} mV {log[-1]['pct']} % {log[-1]['status']} charger {'in' if log[-1]['in'] else 'OUT'} current {log[-1]['ma']} chip {'on' if log[-1]['chip_charging'] else 'PAUSED'} input {log[-1]['input']} (charging screen)\n"
    if len(t) <= TXT_MAX: write(D + '/1.txt', t); write(BOOT + '/R36-REPORT.txt', t)


def dtb():
    m = re.search(r'(?im)^\s*fdt\s+(\S+)', rr(BOOT + '/extlinux/extlinux.conf'))
    if m: return m.group(1)
    m = re.search(r'([\w./-]+\.dtb)', rd(BOOT + '/boot.scr'))
    return m.group(1) if m else ''


def panel():
    out = []
    for c in sorted(glob.glob('/sys/class/drm/card*-*')):
        if os.path.exists(c + '/status'):
            out.append({'connector': os.path.basename(c), 'status': rd(c + '/status'), 'modes': rd(c + '/modes').split()})
    return {'connectors': out, 'chosen': rd(BOOT + '/r36-panel-ok') or None,
            'dri': sorted(os.listdir('/dev/dri')) if os.path.isdir('/dev/dri') else []}


def gpu():
    log = rd('/opt/r36/log.txt') + '\n' + rd('/opt/r36/log.txt.1')
    line = ([l for l in log.splitlines() if '] screen ' in l] or [''])[-1]
    dp = '/sys/class/drm/card0/device/driver'
    mapped = ''  # which Mesa a running process (the menu) has loaded
    for m in glob.glob('/proc/[0-9]*/maps'):
        try:
            with open(m) as f:
                for l in f:
                    if 'libgallium' in l: mapped = l.split()[-1]; break
        except OSError: continue
        if mapped: break
    if mapped: which = 'ultra-mesa' if '/ultra-mesa/' in mapped else 'stock'  # (test7 maps it from a staged copy under /opt)
    elif line: which = 'stock' if re.search(r'deb\d', line) else 'ultra-mesa'
    else: which = 'unknown'
    return {'gpu_driver': which, 'kernel_driver': os.path.basename(os.path.realpath(dp)) if os.path.exists(dp) else '',
            'devfreq': [os.path.basename(p) for p in glob.glob('/sys/class/devfreq/*gpu*')], 'mesa_lib': mapped,
            'menu_screen_line': scrub(line)[-200:], 'ultra_mesa_installed': os.path.isdir('/usr/lib/ultra-mesa/lib')}


def wifi(dmesg):
    w = '/sys/class/net/wlan0'; r = {'wlan0': os.path.exists(w)}
    if r['wlan0']:
        r['state'] = rd(w + '/operstate'); r['driver'] = os.path.basename(os.path.realpath(w + '/device/driver'))
        r['chip'] = rd(w + '/device/modalias')
    fw = [l for l in dmesg.splitlines() if re.search(r'(?i)firmware|rk915|wlan', l)]
    r['firmware_errors'] = [scrub(l)[-200:] for l in fw if re.search(r'(?i)fail|error|not found|timed out', l)][-10:]
    r['firmware_loaded'] = r['wlan0'] and not r['firmware_errors']
    return r


def battery():
    for p in glob.glob('/sys/class/power_supply/*'):
        if rd(p + '/type') == 'Battery' and rd(p + '/scope') != 'Device':   # (a pad's own battery is a device's)
            return {'capacity': rd(p + '/capacity'), 'status': rd(p + '/status'), 'voltage_uv': rd(p + '/voltage_now') or rd(p + '/voltage_avg')}
    return {}


USB_DM = r'(?i)dwc2|usb2phy|ff300000\.usb|role.?switch|configfs-gadget|udc|usb 1-|new (high|full)-speed|disconnect|reset (high|full)'
CHG_DM = r'(?i)rk817.*(charg|bat|current)|charger|input.current|current.limit|vbus'


OURS = []
def ours(*tags):
    """(20 Dec 2026) this start's journal lines of our own tags, in the order they came: (the whole line, its words). Read once for all three tags, not once for each use"""
    if not OURS:
        for l in sh('journalctl', '-b', '-t', 'r36-usb-role', '-t', 'r36-cpu', '-t', 'r36-report', '--no-pager', '-o', 'short-monotonic').splitlines():
            m = re.match(r'\[ *[\d.]+\] \S+ (r36-usb-role|r36-cpu|r36-report)(?:\[\d+\])?: ', l)
            if m: OURS.append((m.group(1), l, l[m.end():]))
    return [(l, w) for g, l, w in OURS if g in tags]


def usb(dmesg):
    """The USB-C port (0.3.6): its role and VBUS now, the r36-usb-role lines, the controller and phy lines, the charger lines."""
    psy = []
    for p in sorted(glob.glob('/sys/class/power_supply/*')):
        e = {'name': os.path.basename(p)}
        for k in ('type', 'online', 'present', 'status', 'input_current_limit', 'constant_charge_current', 'current_now',
                  'voltage_now', 'usb_type', 'charge_type'):
            v = rd(p + '/' + k)
            if v: e[k] = v
        psy.append(e)
    return {'now': sh('/bin/bash', '/usr/local/lib/r36/usb-role.sh', '--state').strip(),
            'udc_state': ' '.join(rd(u + '/state') for u in glob.glob('/sys/class/udc/*')),
            'role_log': [scrub(l)[-240:] for l, _ in ours('r36-usb-role')[-40:]],
            'dmesg_usb': [scrub(l)[-240:] for l in dmesg.splitlines() if re.search(USB_DM, l) and not re.search(r'Looking up', l)][-60:],
            'dmesg_charger': [scrub(l)[-240:] for l in dmesg.splitlines() if re.search(CHG_DM, l)][-20:],
            'power_supply': psy}


STAGE_UNITS = ('systemd-journald.service', 'systemd-udevd.service', 'r36-splash.service', 'r36-setup.service', 'r36-firstboot.service',
               'r36-setup-import.service', 'r36-home.service', 'r36-store.service', 'r36-ultra-wifi.service', 'r36-wifi@wlan0.service', 'r36-dhcp@wlan0.service',
               'r36-link.service', 'r36-library.service', 'r36-usb-drive.service', 'multi-user.target')


def stages():
    """BOOT STAGES (17 Dec 2026, boot speed): when each of our units started and was up, in seconds from the kernel start (systemd's
    monotonic clock), home.sh's own marks (/run/r36-stages: the menu program start), the menu, and whether this was a card's first
    start. systemctl show answers before the start has finished (systemd-analyze blame and critical-chain refuse until then, so the
    first report of a start had them empty)."""
    out = {}
    said = [dict(l.split('=', 1) for l in b.splitlines() if '=' in l) for b in   # (one question for all of them, 20 Dec 2026: a block each, an empty line between)
            sh('systemctl', 'show', *STAGE_UNITS, '-p', 'Id', '-p', 'InactiveExitTimestampMonotonic', '-p', 'ActiveEnterTimestampMonotonic').split('\n\n')]
    for u in STAGE_UNITS:
        v = next((b for b in said if b.get('Id') == u), {})
        a, b = int(v.get('InactiveExitTimestampMonotonic') or 0), int(v.get('ActiveEnterTimestampMonotonic') or 0)
        if a or b: out[u] = {'start': round(a / 1e6, 2) if a else None, 'up': round(b / 1e6, 2) if b else None}
    for l in rd('/run/r36-stages').splitlines():
        k = l.split()
        if len(k) == 2:
            try: out[k[0]] = float(k[1])
            except ValueError: pass
    out['menu_up'] = menu_up(); out['first_boot'] = bool((out.get('r36-firstboot.service') or {}).get('up'))
    return out


def failed():
    out = []
    for l in sh('systemctl', '--failed', '--no-legend', '--plain').splitlines():
        u = (l.split() or [''])[0]
        if u: out.append({'unit': u, 'log': scrub(sh('journalctl', '-b', '-u', u, '-n', '50', '--no-pager', '-o', 'short-monotonic')).splitlines()})
    return out


def menu_up():
    try: return round(os.stat('/run/r36-menu-up').st_mtime - (time.time() - uptime()), 2)
    except OSError: return None


def rumble(dm):
    # the console's vibration motor, end to end (0.3.7): the pad that reports FF_RUMBLE, the driver's switch, the GPIO line
    # and its state now, the driver's probe lines, and what the runtime did (/run/ultra-rumble.json, ultra_rumble.mjs)
    ev = None
    for d in sorted(glob.glob('/sys/class/input/event*')):
        try: ff = int(''.join(w.zfill(16) for w in rd(d + '/device/capabilities/ff').split()) or '0', 16)
        except ValueError: ff = 0
        if ff >> 0x50 & 1: ev = {'event': os.path.basename(d), 'name': rd(d + '/device/name').strip()}; break
    sw = [rd(p).strip() for p in glob.glob('/sys/devices/platform/*joypad*/rumble_enable')]
    line = [l.strip() for l in rd('/sys/kernel/debug/gpio').splitlines() if 'rumble' in l]
    try: rt = json.loads(rd('/run/ultra-rumble.json') or 'null')
    except ValueError: rt = None
    try: det = json.loads(rd('/var/lib/r36/rumble.json') or 'null')   # rumble.py detect: the measured motor and every step
    except ValueError: det = None
    return {'ff_pad': ev, 'rumble_enable': sw[0] if sw else None, 'gpio': line[:2],
            'dmesg': [scrub(l)[-200:] for l in dm.splitlines() if re.search(r'rumble|vibra', l, re.I)][-6:], 'runtime': rt, 'detected': det}

def hardware():
    # (18 Dec) hardware.py: the board variant ("unknown" with its reason on a clone we do not know), stick lights, speaker amplifier,
    # TF slots, Wi-Fi, and the route and volume they set
    try: h = json.loads(rd('/var/lib/r36/hardware.json') or 'null')
    except ValueError: return None
    if not h: return None
    return {k: h.get(k) for k in ('board', 'lights', 'amp', 'defaults', 'at')}

def update_check():
    """(27 Dec 2026) why the last new version was not kept (trial-good.sh leaves it on BOOT) and what the play check of this start said. The version stands apart: its four numbers look like an address"""
    v, _, why = rd(BOOT + '/r36-check.txt').partition(' ')
    return {'not_kept': {'version': v[:20], 'why': [scrub(l)[-240:] for l in why.splitlines()[:24]]} if v else None, 'this_start': [scrub(l)[-240:] for l in rd('/run/r36-trial-good.txt').splitlines()[-8:]]}


# ---------- THE BOARD AND THE PROOF (28 Dec 2026, the 41 boards; docs/device-reports.md "The board" and "The proof") ----------
# A card that meets a new kind of board says, with no log to read: which board file ran and who chose it, what each part answered
# (screen, pad, sound, wifi, battery: one word each, ok | missing | error, and why), and the proof of a good start: the menu drew,
# and a game held 30 pictures a second for a minute. In the json: board_facts and proof. In the text: a few lines and ONE line
# "r36-facts: {...}", the part the website can read today (the desktop app sends the text of a card, not its json).
# "screen: ok" is the kernel's side only: no screen of this family can be asked whether it shows a picture. Whether somebody SAW one
# is chosen.how "press" (a button pressed on a picture, panel.py) and proof.menu.
WORDS = re.compile(r'(?i)ssid|psk|serial|wpa')   # (the desktop app drops every line that holds one of these, report.rs scrub: never in our lines)
def clean(s, n=200): return WORDS.sub('[-]', scrub(str(s if s is not None else ''))).strip()[:n]
def num(s, d=None):
    try: return int(str(s).strip())
    except ValueError: return d
def uev(p, k):
    """one line of a device's uevent file: DRIVER (the driver that took it, none: nothing did), OF_COMPATIBLE_0, MODALIAS, SDIO_ID"""
    m = re.search(r'(?m)^%s=(.*)$' % k, rr(p + '/uevent')); return m.group(1).strip() or None if m else None
def loads(t):
    try: v = json.loads(t)
    except ValueError: return {}
    return v if isinstance(v, dict) else {}
def bitmap(words):
    try: return int(''.join(w.zfill(16) for w in words.split()) or '0', 16)
    except ValueError: return 0
def kernel_lines(dm, about, n=8):
    """the kernel's own complaints about one part: evidence for a reader, never the verdict (a working R36S says "Failed to request panel display timing" at every start)"""
    return [clean(l, 200) for l in dm.splitlines() if re.search(about, l) and re.search(r'(?i)fail|error|timed? ?out|unable|cannot|not found|invalid|defer', l)
            and not re.search(r'Looking up|dummy regulator', l)][-n:]


def chosen():
    """who chose the board file, from what panel.py leaves on BOOT: the desktop app's checker (r36-board.json; a board it is sure of is locked as r36-panel-ok
    "<file> app"), the console's own old system read by panel_match.py ("<file> read"), a button pressed on a picture that could be seen ("<file> pressed", or the
    bare "<file>" of a card nobody named), a card with one file ("single"), or nobody yet: the files are being tried in turn (r36-panel-try counts the switches of a
    card nobody named; r36-board-result.json and the last lines of r36-board-log.txt tell a named list's tries). Every file and every field may be missing"""
    ok = rr(BOOT + '/r36-panel-ok'); w = ok.split(); c = loads(rr(BOOT + '/r36-board.json')[:20000]); res = loads(rr(BOOT + '/r36-board-result.json')[:20000])
    how = 'trying' if not ok else 'single' if ok == 'single' else {'read': 'read', 'app': 'checker'}.get(w[-1] if len(w) > 1 else '', 'press')
    name = lambda v: re.sub(r'[^\w.+-]', '', os.path.basename(v))[:80] or None if isinstance(v, str) else None
    names = lambda v: [x for x in (name(x) for x in (v if isinstance(v, list) else [])[:16]) if x]; ck = None
    if c: ck = {'kind': re.sub(r'[^a-z0-9-]', '', str(c.get('kind') or '').lower())[:60] or None, 'dtb': name(c.get('dtb')), 'how': clean(c.get('how'), 120) or None,
                'sure': c.get('sure') if isinstance(c.get('sure'), bool) else None, 'app': clean(c.get('app'), 20) or None,
                'candidates': names(c.get('candidates'))}
    trial = {'result': clean(res.get('result'), 40) or None, 'dtb': name(res.get('dtb')), 'starts': res.get('starts') if isinstance(res.get('starts'), int) else None, 'tried': names(res.get('tried'))} if res else None
    return {'how': how, 'panel_ok': clean(ok, 100) or None, 'tries': num(rr(BOOT + '/r36-panel-try'), 0), 'read_tried': ex(BOOT + '/r36-panel-read'), 'checker': ck, 'trial': trial,
            'trial_log': [clean(l, 160) for l in rr(BOOT + '/r36-board-log.txt').splitlines() if l.strip()][-12:]}


def screen(dm):
    con = [{'connector': os.path.basename(c).split('-', 1)[-1], 'status': rr(c + '/status') or None, 'enabled': rr(c + '/enabled') or None, 'mode': (rr(c + '/modes').split() or [None])[0]}
           for c in gg('/sys/class/drm/card*-*') if ex(c + '/status')]
    pan = [{'at': os.path.basename(p), 'driver': uev(p, 'DRIVER'), 'is': uev(p, 'OF_COMPATIBLE_0')} for p in gg('/sys/bus/mipi-dsi/devices/*')]
    bl = [{'name': os.path.basename(b), 'level': num(rr(b + '/brightness')), 'max': num(rr(b + '/max_brightness')), 'off': rr(b + '/bl_power') not in ('', '0')} for b in gg('/sys/class/backlight/*')]
    dri = [os.path.basename(p) for p in gg('/dev/dri/card*')]; fb = ex('/sys/class/graphics/fb0') or ex('/dev/fb0'); live = [c for c in con if c['status'] == 'connected' and c['mode']]
    d = {'connectors': con[:4], 'panel': pan[:4], 'drm_driver': uev('/sys/class/drm/card0/device', 'DRIVER'), 'dri': dri, 'framebuffer': fb, 'backlight': bl[:2],
         'waiting': [clean(l, 160) for l in rr('/sys/kernel/debug/devices_deferred').splitlines() if l.strip()][:8],   # (devices whose driver still waits for another part)
         'kernel': kernel_lines(dm, r'(?i)\bdsi\b|dsi@|\.dsi|mipi|panel|\bdrm\b|rockchip-drm|\bvop\b|backlight', 10)}
    if not (con or pan or dri or fb): return 'missing', 'no screen device at all: the display driver did not start', d
    if not con: return 'error', 'no connector: the screen driver did not join the display driver', d
    if not live: return 'error', 'connector %s is %s, with no mode' % (con[0]['connector'], con[0]['status'] or 'unknown'), d
    if pan and not any(p['driver'] for p in pan): return 'error', 'no driver took the screen at %s (%s)' % (pan[0]['at'], pan[0]['is'] or 'no name'), d
    if not dri: return 'error', 'no card in /dev/dri: nothing can draw', d
    if not bl: return 'error', 'no backlight device: the picture would be dark', d
    if all(b['off'] or not b['level'] for b in bl): return 'error', 'the backlight is off', d
    return 'ok', None, d


def pad(dm):
    """the pad the kernel made: its buttons (keys from 0x100 up) and sticks' axes, as /proc/bus/input/devices says; no event is read"""
    found = []
    for blk in rr('/proc/bus/input/devices').replace('\r', '').split('\n\n'):
        g = lambda t: next((l.split('=', 1)[1].strip() for l in blk.splitlines() if l.startswith(t)), '')
        key, ab, h = bitmap(g('B: KEY')), bitmap(g('B: ABS')), g('H: Handlers').split()
        if any(x.startswith('js') for x in h) or (key >> 0x130 & 0xffff and ab) or key >> 0x220 & 0xf:
            found.append({'name': clean(g('N: Name').strip('"'), 60), 'buttons': bin(key >> 0x100).count('1'), 'axes': bin(ab).count('1'), 'event': next((x for x in h if x.startswith('event')), None)})
    found.sort(key=lambda p: -p['buttons'])
    drv = [os.path.basename(p) for pat in ('*joypad*', '*adc-joystick*', '*gpio-keys*') for p in gg('/sys/devices/platform/' + pat)]
    d = {'pads': found[:3], 'drivers': drv[:4], 'kernel': kernel_lines(dm, r'(?i)joypad|adc-joystick|gpio-keys|adc-keys|saradc', 6)}
    if not found: return ('error', 'the pad driver %s is there but made no pad' % drv[0], d) if drv else ('missing', 'no pad', d)
    if found[0]['buttons'] < 8: return 'error', 'the pad reports only %d buttons' % found[0]['buttons'], d
    return 'ok', None, d


def sound(model):
    """the sound cards, and whether the speaker's route for this board (boards.json by the device tree's model, as hardware.py took it) is a choice of the mixer"""
    cards = [l.strip() for l in rr('/proc/asound/cards').splitlines() if re.match(r'\s*\d+ \[', l)]
    bj = loads(rr('/etc/r36/boards.json')); e = (bj.get('boards') or {}).get(model); route = loads(rr('/run/r36-board.json')).get('speaker') or (e or bj.get('default') or {}).get('speaker') or 'SPK'
    ctl = ((loads(rr('/etc/r36/device.json')).get('sound') or {}).get('controls') or ['Playback Mux'])[0]
    mix = sh('amixer', '-c', '0', 'contents', t=5) if cards else ''; m = re.search(r"name='%s'\n(.*?)(?=\nnumid=|\Z)" % re.escape(ctl), mix, re.S)
    items = re.findall(r"Item #\d+ '([^']+)'", m.group(1)) if m else []; now = re.search(r'(?m)^\s*: values=(\d+)', m.group(1)) if m else None
    d = {'cards': cards[:3], 'route': clean(route, 20), 'board_known': bool(e), 'control': ctl, 'choices': [clean(x, 20) for x in items[:12]], 'route_found': (route in items) if mix.strip() else None,
         'now': items[int(now.group(1))] if now and int(now.group(1)) < len(items) else None, 'controls': len(re.findall(r"(?m)^numid=", mix))}
    if not cards: return 'missing', 'no sound card', d
    if d['route_found'] is False: return 'error', "the mixer's %s has no %s (it has: %s)" % (ctl, route, ', '.join(items[:8]) or 'no such control'), d
    return 'ok', None, d


def wifi_chip():
    w = '/sys/class/net/wlan0'; sd = [{'at': os.path.basename(p), 'id': uev(p, 'SDIO_ID') or uev(p, 'MODALIAS'), 'driver': uev(p, 'DRIVER')} for p in gg('/sys/bus/sdio/devices/*')][:3]
    if ex(w): return 'ok', None, {'wlan0': True, 'driver': uev(w + '/device', 'DRIVER'), 'chip': clean(uev(w + '/device', 'SDIO_ID') or uev(w + '/device', 'PRODUCT') or uev(w + '/device', 'MODALIAS'), 60) or None, 'sdio': sd}
    if sd: return 'error', 'a chip answers on the Wi-Fi bus (%s) but nothing made wlan0' % (sd[0]['id'] or sd[0]['at']), {'wlan0': False, 'sdio': sd}
    return 'missing', 'no Wi-Fi chip answers', {'wlan0': False, 'sdio': []}


def gauge():
    for p in gg('/sys/class/power_supply/*'):
        if rr(p + '/type') == 'Battery' and rr(p + '/scope') != 'Device':   # (a pad's own battery is a device's)
            pct, uv = num(rr(p + '/capacity')), num(rr(p + '/voltage_now') or rr(p + '/voltage_avg')); d = {'name': os.path.basename(p), 'percent': pct, 'mv': uv // 1000 if uv else None}
            return ('ok', None, d) if pct is not None and uv else ('error', 'the battery gauge %s gives no reading' % d['name'], d)
    return 'missing', 'no battery gauge', {}


def board_facts(dm, prev=None, stage='menu'):
    old = (prev or {}).get('board_facts') or {}; now = os.path.basename(dtb()) or None; ran = old.get('dtb') or now; ch = chosen()
    nxt = now if now != ran else None   # (panel.py has put the next file to try into the start files: the next power-on uses it)
    if stage == 'stopped' and old.get('verdict'):   # (at switch-off the screen is dark and the parts are going: what this start found while it ran stands)
        return dict(old, dtb=ran, next_dtb=nxt, chosen=ch)
    model = rr('/proc/device-tree/model'); verdict, why, parts = {}, {}, {}
    for k, f in (('screen', lambda: screen(dm)), ('pad', lambda: pad(dm)), ('sound', lambda: sound(model)), ('wifi', wifi_chip), ('battery', gauge)):
        try: v, w, d = f()
        except Exception as e: v, w, d = 'error', 'devreport: %s %s' % (type(e).__name__, e), {}
        verdict[k] = v; parts[k] = d
        if w: why[k] = clean(w, 160)
    pm = next(({'name': rr(p + '/name')[:20], 'at': os.path.basename(p), 'driver': uev(p, 'DRIVER')} for p in gg('/sys/bus/i2c/devices/*') if rr(p + '/name').startswith(('rk8', 'axp', 'tps'))), None)
    root = re.search(r'(?m)^/dev/(mmcblk\d+)p\d+ / ', rr('/proc/mounts'))
    mmc = [{'name': os.path.basename(b), 'type': rr(b + '/device/type') or None, 'read_only': rr(b + '/ro') == '1', 'mb': num(rr(b + '/size'), 0) // 2048,   # (what the kernel says of each; nothing on them is read)
            'ours': os.path.basename(b) == root.group(1) if root else None} for b in gg('/sys/block/mmcblk[0-9]')]
    mem = re.search(r'(?m)^MemTotal:\s*(\d+)', rr('/proc/meminfo'))
    return {'format': 1, 'dtb': ran, 'next_dtb': nxt, 'chosen': ch, 'memory_mb': int(mem.group(1)) // 1024 if mem else None, 'verdict': verdict, 'why': why, **parts, 'pmic': pm, 'mmc': mmc[:4]}


LOG_TAIL = 1 << 20; NOT_GAMES = ('_home', 'store', 'ultra-settings', 'together', 'art', 'connect', 'studio'); RATE = 29; LATE = 1; MINUTE = 12
def log_story(p):
    """one runtime log (/opt/r36/log.txt, its last megabyte): the menu's own lines, and every game it ran with the 5 s windows the runtime logs once play has begun
    ("[launcher] start <id>", then "[ultra-run] {"fps":..,"cap":..,"late":..,"playing":true}", and "[ultra-run] done {...}" at its end)"""
    try:
        with open(ROOT + p, 'rb') as f: f.seek(0, 2); z = f.tell(); f.seek(max(0, z - LOG_TAIL)); text = f.read().decode('utf-8', 'replace')
    except OSError: return None
    menu = {'ready': False, 'ready_ms': None, 'first_picture': False, 'first_picture_s': None, 'screen': None}; games = []; cur = None; home = True
    for l in text.splitlines():
        if '[launcher] start ' in l:
            g = (l.split('[launcher] start ', 1)[1].split() or [''])[0]; home = g == '_home'
            cur = None if g in NOT_GAMES else {'id': g, 'w': [], 'done': None}
            if cur: games.append(cur)
        elif l.startswith('[home] ready'): m = re.match(r'\[home\] ready (\d+) ms', l); menu['ready'] = True; menu['ready_ms'] = int(m.group(1)) if m else menu['ready_ms']
        elif not l.startswith('[ultra-run] '): continue
        elif l.startswith('[ultra-run] screen ') and not menu['screen']: menu['screen'] = clean(l[19:], 100)
        elif l.startswith('[ultra-run] on screen: first picture') and home and not menu['first_picture']:
            m = re.search(r'([\d.]+) s since power-on', l); menu['first_picture'] = True; menu['first_picture_s'] = float(m.group(1)) if m else None
        elif cur and l.startswith('[ultra-run] {"fps"'):
            w = loads(l[12:])
            if w.get('playing') and 'cut' not in w and isinstance(w.get('fps'), (int, float)): cur['w'].append((w['fps'], w.get('cap') or 0, w.get('late') or 0, w.get('play')))
        elif cur and l.startswith('[ultra-run] done {'): cur['done'] = loads(l[17:])
    return {'menu': menu, 'games': games}


def minute(ws):
    """the best minute of one game: MINUTE windows in a row (each is 5 s or a little more), the run whose slowest window is the fastest. fps is pictures really
    shown; late is the pacer's share of late pictures among the last 60 it judged when the window closed, so it is a sample, not a count of every picture"""
    best = None
    for i in range(len(ws) - MINUTE + 1):
        run = ws[i:i + MINUTE]; k = (min(w[0] for w in run), -sum(w[2] for w in run))
        if not best or k > best[0]: best = (k, run)
    if not best: return None
    run = best[1]; pl = [w[3] for w in run if isinstance(w[3], (int, float))]
    return {'windows': MINUTE, 'seconds': MINUTE * 5, 'fps': round(sum(w[0] for w in run) / MINUTE, 1), 'fps_low': min(w[0] for w in run), 'cap': min(w[1] for w in run),
            'late_percent': round(sum(w[2] for w in run) / MINUTE, 2), 'late_percent_worst': max(w[2] for w in run), 'played_share': min(pl) if pl else None}


def game_name(g):
    """a game's name goes into a report only when it came with the card (/opt/r36/games, not a link into the games drive): no name from the games drive is ever written"""
    g = re.sub(r'[^a-z0-9_-]', '', str(g or '').lower())[:40]; p = ROOT + '/opt/r36/games/' + g; drive = os.path.realpath(ROOT + '/games').replace('\\', '/') + '/'
    return g if g and os.path.isdir(p) and not os.path.realpath(p).replace('\\', '/').startswith(drive) else None


def proof(bf):
    """the proof of a good start, for the final check of a kind: started (this report), the menu drew (its own "ready" line and the runtime's first picture, not the
    90 s flag), and one game at 30 pictures a second for a minute. The game may be this start's or, after power was pulled, the start's before (log.txt.1)"""
    now = log_story('/opt/r36/log.txt') or {'menu': {'ready': False, 'ready_ms': None, 'first_picture': False, 'first_picture_s': None, 'screen': None}, 'games': []}
    before = log_story('/opt/r36/log.txt.1') or {'games': []}; m = now['menu']; best = None
    for which, story in (('this', now), ('the one before', before)):
        for g in reversed(story['games']):
            mn = minute(g['w']); rank = 2 if mn and mn['fps_low'] >= RATE and mn['late_percent'] <= LATE else 1 if mn else 0
            if not best or rank > best[0]: best = (rank, which, g, mn)
    game = None
    if best:
        rank, which, g, mn = best; dn = g['done'] or {}; pc = dn.get('pacing') if isinstance(dn.get('pacing'), dict) else {}; nm = game_name(g['id'])
        game = {'id': nm, 'from': 'the card' if nm else 'the games drive', 'start': which, 'result': ('at 30', 'under 30', 'under a minute')[2 - rank], 'windows': len(g['w']),
                'windows_at_rate': sum(1 for w in g['w'] if w[0] >= RATE), 'minute': mn, 'source': 'the runtime log, 5 s windows',
                'whole': {'seconds': dn.get('droveSeconds'), 'fps': dn.get('fps'), 'pictures': pc.get('frames'), 'over_50_ms': pc.get('over50'), 'gap_ms_99_of_100': pc.get('p99')} if dn else None}
    x = loads(rr('/opt/r36/state/play-proof.json')[:4000]); xm = x.get('minute') if isinstance(x.get('minute'), dict) else None   # (the runtime's own count of one minute, when it writes one: loop-design.md "needs the runtime")
    if xm:
        fl = lambda k: xm.get(k) if isinstance(xm.get(k), (int, float)) and not isinstance(xm.get(k), bool) else None; nm = game_name(x.get('game'))
        exact = {'id': nm, 'from': 'the card' if nm else 'the games drive', 'start': 'this' if x.get('boot_id') == boot_id() else 'an earlier one', 'seconds': fl('seconds'), 'pictures': fl('pictures'),
                 'on_time_percent': fl('on_time_percent'), 'fps': fl('fps'), 'played_share': fl('played_share'), 'source': 'the runtime, every picture of one minute'}
        exact['result'] = 'at 30' if (exact['seconds'] or 0) >= 60 and (exact['fps'] or 0) >= RATE and (exact['on_time_percent'] or 0) >= 99 else 'under 30' if (exact['seconds'] or 0) >= 60 else 'under a minute'
        game = dict(game or {}, exact=exact) if game and exact['result'] != 'at 30' else dict(exact, log=game)   # (a counted minute at 30 leads; else it stands beside the log's)
    return {'format': 1, 'started': True, 'menu': {'drew': bool(m['ready'] and m['first_picture']), 'ready': m['ready'], 'ready_ms': m['ready_ms'], 'first_picture_s': m['first_picture_s'], 'screen': m['screen'],
                                                   'seen_by_a_person': True if (bf.get('chosen') or {}).get('how') == 'press' else None}, 'game': game}


def facts(r):
    """the one line for the website: small, every value scrubbed, none of the words the desktop app removes a line for"""
    bf = r.get('board_facts') or {}; pf = r.get('proof') or {}; ch = bf.get('chosen') or {}; ck = ch.get('checker') or {}; g = pf.get('game'); mn = (g or {}).get('minute') or {}; pm = pf.get('menu'); tr = ch.get('trial') or {}
    f = {'format': 1, 'stage': r.get('stage'), 'start': str(r.get('boot_id') or '')[:8], 'kind': ck.get('kind'), 'dtb': bf.get('dtb'), 'next_dtb': bf.get('next_dtb'), 'how': ch.get('how'), 'tries': ch.get('tries') or None,
         'candidates': ck.get('candidates') or None, 'trial': tr.get('result'), 'tried': tr.get('tried') or None, 'model': r.get('board'), 'compatible': (r.get('compatible') or [None])[0], 'memory_mb': bf.get('memory_mb'), 'verdict': bf.get('verdict'), 'why': bf.get('why') or None,
         'pmic': (bf.get('pmic') or {}).get('name'), 'menu': {k: pm.get(k) for k in ('drew', 'ready_ms', 'first_picture_s', 'seen_by_a_person') if pm.get(k) is not None} if pm else None,
         'game': {k: v for k, v in {'id': g.get('id'), 'from': g.get('from'), 'start': g.get('start'), 'result': g.get('result'), 'fps': mn.get('fps', g.get('fps')), 'fps_low': mn.get('fps_low'), 'late_percent': mn.get('late_percent'),
                                    'on_time_percent': g.get('on_time_percent'), 'seconds': mn.get('seconds', g.get('seconds')), 'source': g.get('source')}.items() if v is not None} if g else None}
    deep = lambda v: {k: deep(x) for k, x in v.items() if x is not None} if isinstance(v, dict) else [deep(x) for x in v] if isinstance(v, list) else clean(v, 160) if isinstance(v, str) else v
    return 'r36-facts: ' + json.dumps(deep(f), separators=(',', ':'))


def board_text(r):
    """the same for a person, in the report's first lines (they are never cut); then the one line"""
    bf = r.get('board_facts') or {}; pf = r.get('proof'); ch = bf.get('chosen') or {}; ck = ch.get('checker') or {}; v = bf.get('verdict'); tr = ch.get('trial') or {}; out = []
    out.append(f"board file: {bf.get('dtb')}  chosen by: {ch.get('how')}{'  switches so far: %d' % ch['tries'] if ch.get('tries') else ''}"
               + (f"  next start: {bf['next_dtb']}" if bf.get('next_dtb') else '') + (f"  app's checker: {ck.get('kind') or 'no kind'} ({ck.get('how') or 'no reason given'})" if ck else '')
               + (f"  list: {tr.get('result')}, tried {', '.join(tr.get('tried') or []) or 'none yet'}" if tr else ''))
    if v: out.append('parts: ' + ', '.join(f'{k} {v[k]}' for k in v) + f"  memory: {bf.get('memory_mb')} MB  power chip: {(bf.get('pmic') or {}).get('name') or 'none found'}")
    if bf.get('why'): out.append('not ok: ' + ' | '.join(f'{k}: {w}' for k, w in bf['why'].items()))
    if pf:
        m, g = pf['menu'], pf.get('game'); mn = (g or {}).get('minute') or {}
        out.append(f"proof: started YES  menu drew: {'YES' if m['drew'] else 'NO'}" + (f" (ready {m['ready_ms']} ms, first picture {m['first_picture_s']} s)" if m['drew'] else '') + '  game: '
                   + ('none played' if not g else f"{g.get('id') or 'one from the games drive'} {g.get('result')}" + (f" ({mn['fps']} a second, lowest {mn['fps_low']}, late {mn['late_percent']} %, {mn['seconds']} s, start: {g.get('start')})" if mn else
                      f" ({g['on_time_percent']} % on time, {g.get('fps')} a second, counted by the runtime)" if g.get('on_time_percent') is not None else '')))
    return ''.join(clean(l, 600) + '\n' for l in out) + (r.get('facts_line') or facts(r)) + '\n'


def full(stage):
    rotate(); prev = this_start() or {}; dm = sh('dmesg'); r = base(); an = sh('systemd-analyze')
    r.update({'power': power(), 'power_at_start': prev.get('power'), 'early_written_seconds': prev.get('early_written_seconds'),
              'kernel_to_marker_seconds': prev.get('kernel_to_marker_seconds'), 'charge_log': prev.get('charge_log', [])[-48:]})
    tot = re.search(r'=\s*(?:(\d+)min\s*)?([\d.]+)s', an)
    warn = [scrub(w)[-240:] for _, w in ours('r36-cpu', 'r36-report') if re.search(r'CAPPED|STOCK MESA', w)]
    g = gpu()
    if g['gpu_driver'] == 'stock' and not any('STOCK MESA' in w for w in warn): warn.append("STOCK MESA: the menu runs on Debian's Mesa")
    f = failed(); errs = [scrub(l)[-240:] for l in sh('dmesg', '--level=err,crit,alert,emerg').splitlines()][-40:]
    mem = {}
    for l in rd('/proc/meminfo').splitlines()[:3]:
        k, v = l.split(':', 1); mem[k] = int(v.split()[0])
    r.update({'stage': stage, 'reached_menu': os.path.exists('/run/r36-menu-up'), 'clean_stop': stage == 'stopped',
              'dtb': dtb(), 'hardware': hardware(), 'rumble': rumble(dm), 'panel': panel(), 'gpu_driver': g['gpu_driver'], 'gpu': g,
              'inputs': [scrub(l.split('=', 1)[1].strip('"')) for l in rd('/proc/bus/input/devices').splitlines() if l.startswith('N: Name=')],
              'audio': [l.strip() for l in rd('/proc/asound/cards').splitlines() if re.match(r'\s*\d+ \[', l)],
              'wifi': wifi(dm), 'usb': usb(dm), 'battery': battery(), 'memory_kb': mem,
              'failed': f, 'last_error': (errs[-1] if errs else (f[0]['unit'] + ' failed' if f else '')), 'dmesg_errors': errs,
              'warnings': warn, 'update_check': update_check(), 'boot_seconds': (int(tot.group(1) or 0) * 60 + float(tot.group(2))) if tot else None,
              'menu_up_seconds': menu_up(), 'stages': stages(), 'boot_time': an.strip().splitlines(),
              'blame': [x.strip() for x in sh('systemd-analyze', 'blame', '--no-pager').splitlines()[:15]]})
    # (28 Dec 2026, the 41 boards) what the board answered and the proof of a good start; a fault in either never costs the report
    try: r['board_facts'] = board_facts(dm, prev, stage)
    except Exception as e: r['board_facts'] = {'format': 1, 'error': '%s %s' % (type(e).__name__, e)}
    try: r['proof'] = proof(r['board_facts'])
    except Exception as e: r['proof'] = None; r['board_facts']['proof_error'] = '%s %s' % (type(e).__name__, e)
    r['facts_line'] = facts(r)   # (the one line, in the json as well: over the link the desktop app sends this json as its text, and its scrub may break the json around the line)
    j = json.dumps(r, indent=1)
    while len(j) > JSON_MAX and len(r['usb']['dmesg_usb']) > 10: r['usb']['dmesg_usb'] = r['usb']['dmesg_usb'][10:]; j = json.dumps(r, indent=1)
    while len(j) > JSON_MAX and r['dmesg_errors']: r['dmesg_errors'] = r['dmesg_errors'][5:]; j = json.dumps(r, indent=1)
    while len(j) > JSON_MAX and any(x['log'] for x in r['failed']):
        for x in r['failed']: x['log'] = x['log'][len(x['log']) // 2:]
        j = json.dumps(r, indent=1)
    for part in ('screen', 'pad'):   # (the board's kernel lines go last: the verdicts and the proof are never cut)
        if len(j) > JSON_MAX and (r['board_facts'].get(part) or {}).get('kernel'): r['board_facts'][part]['kernel'] = []; j = json.dumps(r, indent=1)
    head = (f"R36 Games OS start report {r['at']}\nos: {r['os']}\nconsole: {r['console']}  board: {r['board']}  dtb: {r['dtb']}\n"
            f"kernel: {r['kernel']}  boot id: {r['boot_id']}\nreached menu: {'YES' if r['reached_menu'] else 'NO'}"
            f"  menu up at: {r['menu_up_seconds']} s{' (first start of this card)' if r['stages'].get('first_boot') else ''}  start took: {r['boot_seconds']} s  switched off cleanly: {'YES' if r['clean_stop'] else 'no'}\n"
            f"graphics: {r['gpu_driver']}  wifi: {('wlan0 ' + r['wifi'].get('state', '')) if r['wifi']['wlan0'] else 'no wlan0'}"
            f"  failed: {', '.join(x['unit'] for x in f) or 'none'}\nusb port: {r['usb']['now']}  gadget: {r['usb']['udc_state'] or 'not bound'}\n"
            f"power: battery {r['power']['battery_mv']} mV {r['power']['battery_percent']} % {r['power']['battery_status']}, charger {'in' if r['power']['charger_in'] else 'out'}, "
            f"switched on by {r['power']['chip'].get('switched_on_by')}, last off 0xF6 {r['power']['chip'].get('off_source')}, charging "
            f"{'on' if r['power']['chip'].get('charging_enabled') else 'PAUSED' if r['power']['chip'].get('charging_enabled') is False else '?'} "
            f"{r['power']['chip'].get('charge_ma')} mA, input {r['power']['chip'].get('input')}; early report at {r['early_written_seconds']} s; "
            f"{len(r['charge_log'])} charging samples\n" + ''.join(f'WARNING {w}\n' for w in warn)
            + (f"the update to {r['update_check']['not_kept']['version']} was not kept: {(r['update_check']['not_kept']['why'] or ['?'])[0]}\n" if r['update_check']['not_kept'] else '') + board_text(r) + '\n')
    txt = head + scrub(rd(RAW))
    if len(txt) > TXT_MAX: txt = txt[:TXT_MAX - 4000] + '\n[... cut to keep the report small ...]\n' + txt[-3800:]
    write(D + '/1.json', j); write(D + '/1.txt', txt)
    write(BOOT + '/r36-report.json', j); write(BOOT + '/R36-REPORT.txt', txt)


def games():
    # the computer sees only the games drive over USB: live copies go there just before it is handed over
    if not os.path.ismount('/games'): return
    g = '/games/.r36/reports'; os.makedirs(g, exist_ok=True)
    for n in [BOOT + '/r36-report.json', BOOT + '/R36-REPORT.txt'] + sorted(glob.glob(D + '/[0-9].json') + glob.glob(D + '/[0-9].txt')):
        if os.path.isfile(n): write(g + '/' + os.path.basename(n), rd(n) + '\n')


if __name__ == '__main__':
    m = sys.argv[1] if len(sys.argv) > 1 else 'full'
    try: {'mark': mark, 'full': lambda: full('menu'), 'final': lambda: full('stopped'), 'games': games}[m]()
    except Exception as e: print('devreport:', m, type(e).__name__, e, file=sys.stderr); sys.exit(1)
