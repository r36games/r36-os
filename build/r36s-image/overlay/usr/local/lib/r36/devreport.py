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
    return {'format': FMT, 'boot_id': boot_id(), 'os': rd('/etc/r36/version'), 'build': json_get('/etc/r36/build.json', 'build'), 'runtime_commit': json_get('/etc/r36/build.json', 'runtime'), 'build_commit': json_get('/etc/r36/build.json', 'build_commit'), 'kernel': os.uname().release,
            'console': json_get('/etc/r36/device.json', 'name'), 'board': rd('/proc/device-tree/model'),
            'compatible': rd('/proc/device-tree/compatible').split(), 'at': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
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
    j = json.dumps(r, indent=1)
    write(D + '/1.json', j); write(BOOT + '/r36-report.json', j)
    early(r)


def early(r):
    """the early report, straight after the marker (no waiting: the next start may be a brown-out away)"""
    pw = power(); dm = [scrub(l)[-240:] for l in sh('dmesg', t=3).splitlines() if re.search(CHG_DM + r'|rk808|rk817|pwrkey|under.?voltage|brown', l)][-40:]
    r.update({'stage': 'early', 'power': pw, 'dmesg_power': dm, 'early_written_seconds': round(uptime(), 2)})
    c = pw['chip']; j = json.dumps(r, indent=1)
    txt = (f"R36 Games OS EARLY start report {r['at']} (written {r['early_written_seconds']} s after the kernel started; the full report "
           f"replaces it once the menu is up)\nos: {r['os']}  build: {r['build']}\nconsole: {r['console']}  board: {r['board']}\n"
           f"kernel: {r['kernel']}  boot id: {r['boot_id']}\n== power\nbattery: {pw['battery_mv']} mV, {pw['battery_percent']} %, {pw['battery_status']}\n"
           f"charger in: {'YES' if pw['charger_in'] else 'no'}  switched on by: {c.get('switched_on_by')}  last off (0xF6): {c.get('off_source')}\n"
           f"charger chip: charging {'on' if c.get('charging_enabled') else 'PAUSED' if c.get('charging_enabled') is False else '?'}, "
           f"{c.get('charge_ma')} mA, input {c.get('input')}\nregisters: " + ' '.join(f'{k}={v}' for k, v in c.items() if k.startswith(('sys', 'on_', 'off', 'chrg'))) + '\n'
           + ''.join(f"{x['name']}: " + ' '.join(f'{k}={v}' for k, v in x.items() if k != 'name') + '\n' for x in pw['power_supply'])
           + '== kernel power lines\n' + '\n'.join(dm) + '\n')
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
    m = re.search(r'(?im)^\s*fdt\s+(\S+)', rd(BOOT + '/extlinux/extlinux.conf'))
    if m: return m.group(1)
    m = re.search(r'([\w./-]+\.dtb)', sh('strings', BOOT + '/boot.scr'))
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
        if rd(p + '/type') == 'Battery':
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
               'r36-setup-import.service', 'r36-home.service', 'r36-store.service', 'r36-ultra-wifi.service', 'r36-wifi@wlan0.service',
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
              'warnings': warn, 'boot_seconds': (int(tot.group(1) or 0) * 60 + float(tot.group(2))) if tot else None,
              'menu_up_seconds': menu_up(), 'stages': stages(), 'boot_time': an.strip().splitlines(),
              'blame': [x.strip() for x in sh('systemd-analyze', 'blame', '--no-pager').splitlines()[:15]]})
    j = json.dumps(r, indent=1)
    while len(j) > JSON_MAX and len(r['usb']['dmesg_usb']) > 10: r['usb']['dmesg_usb'] = r['usb']['dmesg_usb'][10:]; j = json.dumps(r, indent=1)
    while len(j) > JSON_MAX and r['dmesg_errors']: r['dmesg_errors'] = r['dmesg_errors'][5:]; j = json.dumps(r, indent=1)
    while len(j) > JSON_MAX and any(x['log'] for x in r['failed']):
        for x in r['failed']: x['log'] = x['log'][len(x['log']) // 2:]
        j = json.dumps(r, indent=1)
    head = (f"R36 Games OS start report {r['at']}\nos: {r['os']}\nconsole: {r['console']}  board: {r['board']}  dtb: {r['dtb']}\n"
            f"kernel: {r['kernel']}  boot id: {r['boot_id']}\nreached menu: {'YES' if r['reached_menu'] else 'NO'}"
            f"  menu up at: {r['menu_up_seconds']} s{' (first start of this card)' if r['stages'].get('first_boot') else ''}  start took: {r['boot_seconds']} s  switched off cleanly: {'YES' if r['clean_stop'] else 'no'}\n"
            f"graphics: {r['gpu_driver']}  wifi: {('wlan0 ' + r['wifi'].get('state', '')) if r['wifi']['wlan0'] else 'no wlan0'}"
            f"  failed: {', '.join(x['unit'] for x in f) or 'none'}\nusb port: {r['usb']['now']}  gadget: {r['usb']['udc_state'] or 'not bound'}\n"
            f"power: battery {r['power']['battery_mv']} mV {r['power']['battery_percent']} % {r['power']['battery_status']}, charger {'in' if r['power']['charger_in'] else 'out'}, "
            f"switched on by {r['power']['chip'].get('switched_on_by')}, last off 0xF6 {r['power']['chip'].get('off_source')}, charging "
            f"{'on' if r['power']['chip'].get('charging_enabled') else 'PAUSED' if r['power']['chip'].get('charging_enabled') is False else '?'} "
            f"{r['power']['chip'].get('charge_ma')} mA, input {r['power']['chip'].get('input')}; early report at {r['early_written_seconds']} s; "
            f"{len(r['charge_log'])} charging samples\n" + ''.join(f'WARNING {w}\n' for w in warn) + '\n')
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
