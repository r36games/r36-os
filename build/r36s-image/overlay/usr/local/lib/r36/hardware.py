#!/usr/bin/python3
# Which board THIS console is, and whether it has stick lights and a speaker amplifier, found on the console itself at the
# first start of each build (18 Dec 2026), in the spirit of rumble.py. Checked-against: every RK3326 tree on the 0.3.7 card
# (/dtb, read 18 Dec: root compatible and model, rockchip,rk817 PMIC on all, mmc@ff370000/ff380000/ff390000 with cd-gpios for a
# TF slot, an sdio host with a wifi@1 child for Wi-Fi, /audio-amplifier "simple-audio-amplifier" on the with-amplifier boards),
# boards.json (the sound route per model, ROCKNIX/JELOS and dArkOSen-R36S), the r36ultra-led driver (r36ultra,led makes
# /sys/class/leds/joyled), R36S-DTB and what-the-r36shell-is-this (MIT) for the clone names.
#   BOARD   the root compatible and model name a variant; the PMIC, the TF slot count and Wi-Fi must agree with what that
#           variant is known to have. A compatible we do not know, another PMIC, or a probe that disagrees: "unknown", the
#           reason said, and the safe defaults (route SPK, volume 60, no lights).
#   LIGHTS  an okay r36ultra,led node, the driver bound to joyled, and its pulse file there to write (the one the lights service uses).
#           (23 Dec 2026) NOT a brightness that reads back: the driver answers 255 or 0 whatever was written, and takes a brightness as a
#           COLOUR. 0.3.9 to 0.3.10-TEST asked for 1 and wanted 1 back, so every real Ultra was found to have no lights and lost them.
#   AMP     an okay simple-audio-amplifier node (the with-amplifier trees); the amplifier driver bound is recorded too.
# Out: STATE (/var/lib/r36/hardware.json, keyed by OS version, board and serial: an update or another console finds again),
# "detected" in /etc/r36/device.json, the sound defaults in /run/r36-board.json (r36-keys, r36-landing) and, with no lights,
# the runtime's lights switched off through "experience" in /opt/ultra-device.json (no Lights in Settings, FN goes home, and
# ultraLights has no service to talk to: ultra-lights.service is masked for this start by setup.sh).
#   hardware.py setup MODEL     (setup.sh, each start) prints "KHZ T1 T2 LIGHTS"
#   hardware.py detect [--force]  prints STATE
import glob, json, os, sys, time
SYS = os.environ.get('R36_SYSROOT', '')                      # tests: a fake /sys, /proc, /etc, /boot laid out under one folder
STATE = os.environ.get('R36_HW_STATE', '/var/lib/r36/hardware.json')
DT = '/proc/device-tree'
ULTRA = {'tf_slots': 1, 'wifi': True}; R36S = {'tf_slots': 2, 'wifi': False}
# root compatible -> (variant, expected facts); a model line picks between boards that share one compatible
BOARDS = {
 'gameconsole,r36u': ('r36ultra', ULTRA), 'gameconsole,r36ux': ('r36ultrax', ULTRA),
 'gameconsole,r36s': ('r36s', R36S), 'xifan,r36s': ('r36s-clone-type2-amp', R36S), 'g28,r36s': ('r36s-clone-type2-noamp', R36S),
 'v20,r36s': ('r36s-clone-type3', R36S), 'typec,r36s': ('r36s-clone-type4', R36S), 'sauce,r36s': ('r36s-sauce', R36S),
 'gameconsole,r36splus': ('r36splus', {}), 'gameconsole,r45h': ('r45h', {}), 'gameconsole,r50h': ('r50h', {}), 'gameconsole,r50s': ('r50s', {}),
 'gameconsole,xgb36': ('xgb36', {}), 'gameconsole,hg36': ('k36', {}), 'aislpc,k36s': ('k36s', {}), 'aislpc,r36t': ('r36t', {}),
 'aislpc,r36tmax': ('r36tmax', {}), 'xifan,r36max': ('xifan-r36max', {}), 'xifan,r36Max': ('xifan-r36max', {}), 'gameconsole,rg36': ('rg36', {}), 'xifan,r36max2': ('xifan-r36max2', {}), 'xifan,r36pro': ('xifan-r36pro', {})}
MODELS = {'Game Console R36Ultra V2': 'r36ultra-v2', 'Game Console R40XX': 'r40xx', 'Game Console R40XX ProMax': 'r40xx-promax', 'Game Console R46H': 'r46h'}
SAFE = {'speaker': 'SPK', 'headphones': 'HP', 'volume': 60}
VOL_AMP, VOL_CODEC = 50, 70        # a speaker amplifier is loud at the codec's level; a speaker on the codec alone needs more

def rd(p, d=''):
    try:
        with open(SYS + p, 'rb') as f: return f.read().decode('utf-8', 'replace')
    except OSError: return d
def strs(p): return [s for s in rd(p).split('\0') if s.strip()]
def ex(p): return os.path.exists(SYS + p)
def okay(node): return rd(node + '/status', 'okay').strip('\0\n ').startswith('ok')
def nodes(pat): return sorted(n[len(SYS):] for n in glob.glob(SYS + DT + '/' + pat) if os.path.isdir(n))
def compat(node): return strs(node + '/compatible')

def pmic():
    for f in sorted(glob.glob(SYS + '/sys/bus/i2c/devices/*/name')):
        n = open(f).read().strip()
        if n.startswith(('rk8', 'axp', 'tps')): return n
    for n in nodes('i2c@*/*'):
        for c in compat(n):
            if c.startswith(('rockchip,rk8', 'x-powers,', 'ti,tps')) and okay(n): return c.split(',')[1]
    return None
def tf_slots(): return sum(1 for n in nodes('mmc@*') if okay(n) and ex(n + '/cd-gpios'))
def wifi():
    dt = any(okay(n) and (ex(n + '/supports-sdio') or glob.glob(SYS + n + '/wifi@*')) for n in nodes('mmc@*'))
    return dt or bool(glob.glob(SYS + '/sys/class/net/wlan*'))

def lights():
    dt = any(okay(n) and 'r36ultra,led' in compat(n) for n in nodes('*'))
    led = '/sys/class/leds/joyled'; bound = ex(led + '/device/driver'); probe = None
    if bound:
        probe = ex(led + '/pulse') and os.access(SYS + led + '/pulse', os.W_OK)   # (looked at only: a write would change the colour)
    return {'present': bool(bound and probe), 'dt': dt, 'bound': bound, 'probe': probe}
def amp():
    dt = [n for n in nodes('*amplifier*') if okay(n) and any('amplifier' in c for c in compat(n))]
    bound = bool(glob.glob(SYS + '/sys/bus/platform/drivers/simple-amplifier/*amplifier*'))
    return {'present': bool(dt), 'dt': dt[0].rsplit('/', 1)[-1] if dt else None, 'bound': bound}

def board(dtb, panel):
    c = strs(DT + '/compatible'); model = rd(DT + '/model').strip('\0\n '); pm = pmic(); probes = {'tf_slots': tf_slots(), 'wifi': wifi()}
    k = next((x for x in c if x in BOARDS), c[0] if c else ''); v, want = BOARDS.get(k, (None, {}))   # (the genuine R36S names r35s first)
    v = MODELS.get(model, v) if v else None
    why = None
    if not c or 'rockchip,rk3326' not in c: why = 'not an RK3326 tree (compatible %s)' % (c or 'missing')
    elif not v: why = 'a board we do not know (compatible %s, model %r)' % (k, model)
    elif pm != 'rk817': why = 'PMIC %s, every known board has an rk817' % (pm or 'not found')
    else:
        off = ['%s %s, %s has %s' % (k, probes[k], v, x) for k, x in want.items() if probes[k] != x]
        if off: why = 'the probes disagree with %s: %s' % (v, '; '.join(off))
    return {'variant': v if not why else 'unknown', 'known': not why, 'closest': v if why else None, 'reason': why,
            'compatible': k or None, 'model': model, 'dtb': dtb, 'panel': panel, 'pmic': pm, **probes}

def defaults(b, li, am):
    try: bj = json.load(open(SYS + '/etc/r36/boards.json'))
    except (OSError, ValueError): bj = {'default': {}, 'boards': {}}
    e = bj.get('boards', {}).get(b['model'])
    if not b['known']: return dict(SAFE, lights=False, why='unknown board: the safe defaults')
    if e: sp = dict(SAFE, **e); why = 'boards.json: ' + b['model']
    elif am['present'] and ',r36s' in (b['compatible'] or ''): sp = dict(SAFE, speaker='HP'); why = 'an R36S-family amplifier board: the amplifier sits on HP'
    else: sp = dict(SAFE); why = 'the codec route'
    return {'speaker': sp['speaker'], 'headphones': sp.get('headphones', 'HP'), 'volume': VOL_AMP if am['present'] else VOL_CODEC,
            'lights': li['present'], 'why': why}

def key():
    ver = rd('/etc/r36/version').strip(); dtb = rd(DT + '/compatible').replace('\0', ',').strip(',')
    serial = rd(DT + '/serial-number').strip('\0\n') or next((l.split(':')[1].strip() for l in rd('/proc/cpuinfo').splitlines() if l.startswith('Serial')), '')
    # (24 Dec 2026: this key is in the device report and the log, which hold no serials: a sum of the number, never the number)
    return '|'.join([ver, dtb, __import__('hashlib').sha256(b'r36-key|' + serial.encode()).hexdigest()[:12] if serial else ''])
def boot_facts():
    conf = rd('/boot/firmware/extlinux/extlinux.conf'); dtb = next((l.split()[1].rsplit('/', 1)[-1] for l in conf.splitlines() if l.strip().upper().startswith('FDT ')), None)
    return dtb, rd('/boot/firmware/r36-panel-ok').strip() or None
def detect():
    dtb, panel = boot_facts(); b = board(dtb, panel); li = lights(); am = amp()
    return {'board': b, 'lights': li, 'amp': am, 'defaults': defaults(b, li, am)}

def wjson(p, d, indent=None):
    os.makedirs(os.path.dirname(SYS + p), exist_ok=True); t = SYS + p + '.new'
    with open(t, 'w') as f: json.dump(d, f, indent=indent); f.flush(); os.fsync(f.fileno())
    os.replace(t, SYS + p)
def summary(r):
    b = r['board']; return {'board': b['variant'], 'known': b['known'], 'reason': b['reason'], 'tf_slots': b['tf_slots'], 'wifi': b['wifi'],
                            'lights': r['lights']['present'], 'amp': r['amp']['present'], 'speaker': r['defaults']['speaker'], 'volume': r['defaults']['volume']}
def record(r):
    """device.json "detected"; the runtime's lights in /opt/ultra-device.json"""
    try: d = json.load(open(SYS + '/etc/r36/device.json'))
    except (OSError, ValueError): d = None
    if d is not None and d.get('detected') != summary(r): d['detected'] = summary(r); wjson('/etc/r36/device.json', d, 1)
    try: u = json.load(open(SYS + '/opt/ultra-device.json'))
    except (OSError, ValueError): return
    new = 'experience_base' not in u
    if new: u['experience_base'] = dict(u.get('experience') or {})            # the card's own, kept so a later find can undo ours
    x = dict(u['experience_base'])
    if not r['lights']['present']: x['lights'] = None; x['fn'] = 'home' if x.get('fn', 'lights') == 'lights' else x['fn']
    if new or u.get('experience') != x: u['experience'] = x; wjson('/opt/ultra-device.json', u)

FORMAT = 2   # (what is found, or how, changed: a console found by an older one is looked at again. 2: the lights' probe, 23 Dec 2026)
def run(force=False):
    k = key()
    try: old = json.load(open(STATE))
    except (OSError, ValueError): old = {}
    if not force and old.get('key') == k and old.get('format') == FORMAT: return old
    r = detect(); r.update({'key': k, 'at': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), 'format': FORMAT})
    os.makedirs(os.path.dirname(STATE), exist_ok=True); t = STATE + '.new'; json.dump(r, open(t, 'w')); os.replace(t, STATE)
    record(r); return r
def setup(model):
    """setup.sh, each start: /run/r36-board.json (boards.json entry, then the found route and volume), the clock and heat points"""
    try: sys.path.insert(0, os.path.dirname(os.path.realpath(__file__))); import pmic; pmic.board_limits()   # (first of all: a charger may go in at any moment)
    except Exception: pass
    try: r = run()
    except Exception as e: r = {'board': {'variant': 'unknown', 'known': False, 'reason': 'hardware.py: %s' % e}, 'lights': {'present': False}, 'amp': {'present': False}, 'defaults': dict(SAFE, lights=False)}
    try: bj = json.load(open(SYS + '/etc/r36/boards.json'))
    except (OSError, ValueError): bj = {'default': {}, 'boards': {}}
    e = dict(bj.get('default', {}), **bj.get('boards', {}).get(model, {})); e['model'] = model; dfl = r['defaults']
    e.update({'speaker': dfl['speaker'], 'headphones': dfl.get('headphones', 'HP'), 'volume': dfl['volume'], 'board': r['board']['variant'],
              'lights': bool(r['lights']['present']), 'amp': bool(r['amp']['present'])})
    wjson('/run/r36-board.json', e)
    try: d = json.load(open(SYS + '/etc/r36/device.json'))
    except (OSError, ValueError): d = {}
    t = (d.get('thermal_c') or [70, 85]) + [85]
    print(d.get('clock_max_khz', 1008000), t[0], t[1], 1 if r['lights']['present'] else 0)
def main(a):
    if a[:1] == ['setup']: setup(a[1] if len(a) > 1 else rd(DT + '/model').strip('\0\n ')); return 0
    print(json.dumps(run('--force' in a))); return 0
if __name__ == '__main__': sys.exit(main(sys.argv[1:]))
