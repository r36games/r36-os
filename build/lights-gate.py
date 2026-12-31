#!/usr/bin/env python3
"""Checked-against: build/patch-image.sh (the stick lights node step), devices/r36-ultra ultra-lights.service and
/usr/local/bin/ultra-lights (the one lights service: /sys/class/leds/joyled/pulse and the status lights by name), the kernel's
leds-r36ultra driver (compatible "r36ultra,led", it registers "joyled"). 17 Dec 2026: 0.3.4's Ultra tree had no such node and its
lights never lit, while the service ran and every write failed in silence.
THE LIGHTS GATE on an R36 Ultra card, read in place (mtools on BOOT, debugfs on the system drive):
  every screen tree BOOT starts (extlinux FDT lines) and every one device.json lists has an enabled "r36ultra,led" node with its
  pulse and irq lines and a pinctrl that resolves; the kernel on BOOT carries that driver; ultra-lights.service is on the card and
  enabled, runs /usr/local/bin/ultra-lights, and the paths that program writes are the ones the trees and the driver make (joyled,
  and each status light it names is a gpio-leds child of the booted tree); the program that makes the sleep light breathe (29 Dec
  2026, ultra-lamp) is on the card where the service looks for it, may be started, is an ARM one and was built from today's ultra-lamp.c.
  python3 lights-gate.py P1_IMAGE P2_IMAGE      exit 1 naming each failure; a card that is not an R36 Ultra passes untouched"""
import hashlib, json, os, re, struct, subprocess, sys
P1, P2 = sys.argv[1], sys.argv[2]
env = dict(os.environ, MTOOLS_SKIP_CHECK='1')
def boot(f):
    r = subprocess.run(['mcopy', '-n', '-i', P1, '::' + f, '-'], capture_output=True, env=env); return r.stdout if r.returncode == 0 else None
def sysf(f):
    r = subprocess.run(['debugfs', '-R', 'cat ' + f, P2], capture_output=True); return r.stdout if r.stdout else None
def islink(f): return b'Type: symlink' in subprocess.run(['debugfs', '-R', 'stat ' + f, P2], capture_output=True).stdout
def fdt(b):
    """a flattened device tree as {path: {prop: bytes}}"""
    magic, _, ost, ostr = struct.unpack('>IIII', b[:16])
    if magic != 0xd00dfeed: raise ValueError('not a device tree')
    nodes, path, i = {}, [], ost
    while True:
        tok = struct.unpack('>I', b[i:i + 4])[0]; i += 4
        if tok == 1:
            e = b.index(b'\0', i); name = b[i:e].decode(); i = (e + 4) & ~3
            path.append(name); nodes['/' + '/'.join(p for p in path if p)] = {}
        elif tok == 2: path.pop()
        elif tok == 3:
            ln, no = struct.unpack('>II', b[i:i + 8]); i += 8; v = b[i:i + ln]; i = (i + ln + 3) & ~3
            n = b[ostr + no:b.index(b'\0', ostr + no)].decode(); nodes['/' + '/'.join(p for p in path if p)][n] = v
        elif tok == 4: continue
        elif tok == 9: return nodes
        else: raise ValueError('bad token %d' % tok)
cells = lambda v: list(struct.unpack('>%dI' % (len(v) // 4), v))
strs = lambda v: [s.decode() for s in v.split(b'\0') if s]
bad = 0
def no(m):
    global bad; print('NOT SHIPPED: lights:', m); bad = 1
dj = sysf('/etc/r36/device.json')
try: dev = json.loads(dj)
except Exception: dev = {}
if dev.get('id') != 'r36-ultra': print('lights gate: not an R36 Ultra card (not checked)'); sys.exit(0)
conf = (boot('/extlinux/extlinux.conf') or b'').decode('latin1')
booted = sorted(set(re.findall(r'^\s*FDT\s+(\S+)', conf, re.M)))
trees = sorted(set(booted + ['/dtb/' + n for n in dev.get('panels', [])]))
if not booted: no('extlinux.conf names no screen tree')
LED_COLOR = {0: 'white', 1: 'red', 2: 'green', 3: 'blue', 4: 'amber', 5: 'violet', 6: 'yellow', 7: 'ir'}
status_names = {}
for t in trees:
    b = boot(t)
    if not b: no('no %s on BOOT' % t); continue
    try: N = fdt(b)
    except Exception as e: no('%s: %s' % (t, e)); continue
    ph = {cells(p['phandle'])[0]: k for k, p in N.items() if 'phandle' in p}
    names = set()
    for k, q in N.items():
        if 'gpio-leds' in strs(q.get('compatible', b'')):
            for c, cq in N.items():
                if c.startswith(k + '/') and c.count('/') == k.count('/') + 1:
                    if 'label' in cq: names.add(strs(cq['label'])[0])
                    elif 'color' in cq and 'function' in cq: names.add('%s:%s' % (LED_COLOR.get(cells(cq['color'])[0], '?'), strs(cq['function'])[0]))
    status_names[t] = names
    led = [k for k, p in N.items() if 'r36ultra,led' in strs(p.get('compatible', b''))]
    if not led: no('%s has no r36ultra,led node: /sys/class/leds/joyled would never exist' % t); continue
    # (23 Dec 2026) the middle button's own signal: a key that gives BTN_MODE (0x13c), with its line, in a part that is switched on
    mode = [k for k, q in N.items() if len(q.get('linux,code', b'')) == 4 and cells(q['linux,code'])[0] == 0x13c and ('gpios' in q or 'gpio' in q)
            and all(strs(N['/'.join(k.split('/')[:i])].get('status', b'okay'))[0] in ('okay', 'ok') for i in range(2, k.count('/') + 2) if '/'.join(k.split('/')[:i]) in N)]
    if not mode: no('%s: no button gives BTN_MODE (0x13c): the middle button would say nothing' % t)
    else: print('lights: %s the middle button is %s' % (t, mode[0]))
    p = N[led[0]]; st = strs(p.get('status', b'okay'))[0]
    if st not in ('okay', 'ok'): no('%s %s is %s' % (t, led[0], st))
    for g in ('pulse-gpios', 'irq-gpios'):
        if g not in p or len(cells(p[g])) != 3 or cells(p[g])[0] not in ph: no('%s %s: %s missing or not a gpio line' % (t, led[0], g))
    pc = cells(p.get('pinctrl-0', b'')) if 'pinctrl-0' in p else []
    if not pc or pc[0] not in ph or 'rockchip,pins' not in N[ph[pc[0]]]: no('%s %s: its pinctrl does not resolve' % (t, led[0]))
    elif 'pulse-gpios' in p and 'irq-gpios' in p: print('lights: %s %s okay, pulse %s irq %s' % (t, led[0], cells(p['pulse-gpios'])[1], cells(p['irq-gpios'])[1]))
img = boot('/Image') or b''
if b'r36ultra,led' not in img or b'joyled' not in img: no('the kernel on BOOT has no r36ultra-led driver (compatible r36ultra,led, led joyled)')
else: print('lights: the kernel carries the r36ultra-led driver (joyled)')
unit = (sysf('/etc/systemd/system/ultra-lights.service') or b'').decode('latin1')
if not unit: no('ultra-lights.service is not on the card')
else:
    m = re.search(r'^ExecStart=(\S+)', unit, re.M); exe = m.group(1) if m else ''
    wants = [t for t in ('multi-user', 'sysinit') if re.search(r'^WantedBy=%s\.target' % t, unit, re.M) and islink('/etc/systemd/system/%s.target.wants/ultra-lights.service' % t)]
    if not wants: no('ultra-lights.service is not enabled (no link in the target its WantedBy names)')
    else: print('lights: ultra-lights.service enabled (%s.target), runs %s' % (wants[0], exe))
    if any(islink('/%s/systemd/system/ultra-lights.service' % d) for d in ('etc', 'run')): no('ultra-lights.service is masked on the card')
    src = (sysf(exe) or b'').decode('latin1') if exe else ''
    if not src: no('ultra-lights.service runs %s, which is not on the card' % (exe or 'nothing'))
    else:
        root = re.search(r"ULTRA_LEDS_ROOT',\s*'([^']+)'", src); dv = re.search(r"LEDS \+ '(/[^']+/pulse)'", src)
        if not root or root.group(1) != '/sys/class/leds' or not dv or dv.group(1) != '/joyled/pulse':
            no('%s does not write /sys/class/leds/joyled/pulse, the file the r36ultra-led driver makes' % exe)
        else: print('lights: %s writes /sys/class/leds/joyled/pulse' % exe)
        want = set(re.findall(r"\('[rgb]', '([a-z]+:[a-z]+)'\)", src))
        for t in booted:
            miss = sorted(want - status_names.get(t, set()))
            if miss: no('%s names status lights %s that %s does not make (it makes %s)' % (exe, ', '.join(miss), t, ', '.join(sorted(status_names.get(t, ()))) or 'none'))
            elif want: print('lights: status lights %s all in %s' % (', '.join(sorted(want)), t))
        lamp = re.search(r"ULTRA_LAMP', '([^']+)'", src); lamp = lamp.group(1) if lamp else ''; b = sysf(lamp) if lamp else None
        made = 'ultra-lamp built from ' + hashlib.sha256(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../devices/r36-ultra/ultra-lamp.c'), 'rb').read()).hexdigest()
        if not lamp: no('%s names no program for the breath of the sleep light (ULTRA_LAMP)' % exe)
        elif not b: no('the sleep light would not breathe: %s is not on the card' % lamp)
        elif b[:4] != b'\x7fELF' or b[18:20] != b'\xb7\x00': no('%s is no ARM program' % lamp)
        elif made.encode() not in b: no('%s is older than ultra-lamp.c: run devices/r36-ultra/build-lamp.sh' % lamp)
        elif not re.search(rb'Mode:\s+0?755\b', subprocess.run(['debugfs', '-R', 'stat ' + lamp, P2], capture_output=True).stdout): no('%s may not be started: its mode is not 755' % lamp)
        else: print('lights: the sleep light breathes by %s, built from ultra-lamp.c' % lamp)
# (23 Dec 2026) THE MIDDLE BUTTON STEPS THE LIGHTS: the card's device file sent it Home from the first Ultra card on, over the runtime's own profile (fn 'lights'); the start-up check wanted a brightness that
# reads back, which this driver never gives, so every real Ultra from 0.3.9 lost its lights. The whole chain is run from the finished card by parse-gate.sh (test-middle-button.py); here, what can be read
try: x = json.loads(sysf('/opt/ultra-device.json') or b'{}'); e = x.get('experience') or {}
except ValueError: x, e = {}, {}
prof = re.search(r"r36ultra: \{[^\n]*fn: '(\w+)', lights: \{port: (\d+), file: '([^']+)'\}", (sysf('/opt/r36/ultra_system.mjs') or b'').decode('utf8', 'replace'))
if x.get('id') != 'r36ultra' or not prof: no('the runtime has no r36ultra profile with lights for this card (id %s)' % x.get('id'))
elif e.get('fn', prof.group(1)) != 'lights' or e.get('lights', 1) is None: no('the middle button does not step the lights: /opt/ultra-device.json says %s' % json.dumps(e))
elif prof.group(2) != '8083' or prof.group(3) != '/var/lib/ultra-lights-mode': no('the runtime and the lights service do not share a port and a mode file: %s %s' % prof.groups()[1:])
else: print('lights: the middle button steps them; the mode is kept in %s' % prof.group(3))
if re.search(r'^\s*tmpfs\s+/var(/lib)?\s', (sysf('/etc/fstab') or b'').decode('latin1'), re.M): no('/var/lib is in memory only: the lights mode would be forgotten')
print('LIGHTS GATE', 'FAILED' if bad else 'PASSED'); sys.exit(bad)
