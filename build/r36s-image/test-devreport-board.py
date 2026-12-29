#!/usr/bin/env python3
"""Checked-against: overlay devreport.py (chosen, screen, pad, sound, wifi_chip, gauge, board_facts, log_story, minute, proof, facts, board_text, mark, full),
docs/device-reports.md ("The board", "The proof"), panel.py (what it leaves on BOOT), the desktop app's src/report.rs scrub (ported below, line for line), a real
R36S report of 25 Dec 2026 (its kernel lines, its menu log) and a real game log (its windows and its "done" line). 28 Dec 2026.
    python3 build/r36s-image/test-devreport-board.py
No console: a pretend /sys, /proc, /etc, /run, /opt and BOOT in a temp folder (R36_SYSROOT, as hardware.py's tests). Runs on Linux and on Windows.
What a new kind of board needs from a start report: the board file and who chose it, one word for each part and why, the proof (menu drew, a game at 30
for a minute), nothing personal, the size limits kept, and one line the website can read after the desktop app has scrubbed the text."""
import json, os, re, string, sys, tempfile, types
F = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'overlay/usr/local/lib/r36/devreport.py')
if not hasattr(os, 'uname'): os.uname = lambda: types.SimpleNamespace(release='6.12.79-test')   # (Windows has none; the report only reads .release)
d = types.ModuleType('d'); exec(compile(open(F, encoding='utf8').read().split("\nif __name__")[0], F, 'exec'), d.__dict__)
bad = 0
def ok(c, m):
    global bad; print(('ok   ' if c else 'FAIL ') + m); bad |= not c

DTB = 'rk3326-r36s-type2-with-amplifier.dtb'; MODEL = 'Clone R36s Type 2 With Amplifier'
# kernel lines of a real, working R36S (25 Dec 2026): two of them say "Failed"/"error" at every good start
DMESG = '''[    0.376523] panel-generic-dsi ff450000.dsi.0: Looking up vdd-supply property in node /dsi@ff450000/panel@0 failed
[    0.376581] panel-generic-dsi ff450000.dsi.0: supply vdd not found, using dummy regulator
[    0.377043] panel-generic-dsi ff450000.dsi.0: Failed to request panel display timing
[    0.378927] rockchip-drm display-subsystem: bound ff460000.vop (ops 0xffff800080ccf958)
[    0.381020] [drm] Initialized rockchip 1.0.0 for display-subsystem on minor 0
[    3.617360] rocknix-singleadc-joypad rocknix-singleadc-joypad: joypad rumble gpio error!
[    3.621375] rocknix-singleadc-joypad rocknix-singleadc-joypad: joypad_probe : probe success
'''
MIXER = """numid=1,iface=MIXER,name='Playback Mux'
  ; type=ENUMERATED,access=rw------,values=1,items=5
  ; Item #0 'OFF'
  ; Item #1 'RCV'
  ; Item #2 'SPK'
  ; Item #3 'HP'
  ; Item #4 'RING_SPK'
  : values=3
numid=2,iface=MIXER,name='Master Playback Volume'
  ; type=INTEGER,access=rw---R--,values=2,min=0,max=255,step=0
  : values=224,224
"""
# the 17 buttons of an R36S pad as the kernel lists them: 12 from BTN_SOUTH (0x130) on, the 4 of the cross (0x220), one extra (0x2c0); 64-bit words, the highest first
CODES = [0x130, 0x131, 0x133, 0x134, 0x136, 0x137, 0x138, 0x139, 0x13a, 0x13b, 0x13d, 0x13e, 0x220, 0x221, 0x222, 0x223, 0x2c0]; _k = sum(1 << c for c in CODES)
KEYS = ' '.join('%x' % (_k >> 64 * i & (1 << 64) - 1) for i in range(11, -1, -1))
PAD = '''I: Bus=0019 Vendor=0001 Product=0001 Version=0100
N: Name="rk805 pwrkey"
H: Handlers=kbd event0
B: EV=3
B: KEY=10000000000000 0

I: Bus=0019 Vendor=484b Product=1100 Version=0100
N: Name="retrogame_joypad"
H: Handlers=event3 js0
B: EV=20001b
B: KEY=%s
B: ABS=3003f
''' % KEYS
def window(fps, late=0, cap=30, playing=True, **more): return '[ultra-run] ' + json.dumps(dict({'fps': fps, 'jsms': 4.1, 'cap': cap, 'late': late, 'playing': playing}, **more))
MENU = ['[launcher] start _home', '[ultra-run] screen 640x480 59 Hz Mali-G31 MC1 (Panfrost) | OpenGL ES 3.1 Mesa 26.0.4', '[ultra-run] {"fps":0,"cap":59,"late":0,"playing":false,"cut":"play","frames":0,"ms":2174}',
        '[home] ready 4398 ms after the program started, 31 games, 692 ms of it for the list', '[ultra-run] on screen: first picture, 15.89 s since power-on', window(2.6, cap=60)]
DONE = '[ultra-run] done ' + json.dumps({'faults': 0, 'droveSeconds': 71.5, 'fps': 29.8, 'pacing': {'frames': 2130, 'p50': 33.9, 'p99': 34.6, 'max': 70.1, 'over50': 3}})
def game(gid, fps, n, late=0): return ['[launcher] start ' + gid, '[ultra-run] on screen: first picture, 44.10 s since power-on', window(11, playing=False), '[ultra-run] playing'] + [window(f, late) for f in (fps if isinstance(fps, list) else [fps] * n)] + [DONE, '[launcher] start _home']

TOP = tempfile.mkdtemp(prefix='devreport-board-'); MADE = []   # (every pretend console lies in this one folder of the test's own; each file it writes is noted and taken away by name at the end)
def tree(**o):
    """a pretend console under one folder; the defaults are the working R36S, each word of o changes one thing"""
    T = tempfile.mkdtemp(dir=TOP)
    def w(p, s=''):
        os.makedirs(os.path.dirname(T + p), exist_ok=True)
        with open(T + p, 'w', encoding='utf8', newline='') as f: f.write(s)
        MADE.append(T + p)
    B = '/boot/firmware'
    w(B + '/extlinux/extlinux.conf', 'LABEL R36 Games OS\n  LINUX /Image\n  FDT /dtb/%s\n  APPEND root=PARTUUID=52365301-02\n' % o.get('dtb', DTB))
    if o.get('panel_ok', DTB + ' read') is not None: w(B + '/r36-panel-ok', o.get('panel_ok', DTB + ' read') + '\n')
    if 'tries' in o: w(B + '/r36-panel-try', str(o['tries']))
    if o.get('read_tried', True): w(B + '/r36-panel-read', 'read\n')
    for n in ('r36-board.json', 'r36-board-result.json', 'r36-board-log.txt'):
        if n in o: w(B + '/' + n, o[n] if isinstance(o[n], str) else json.dumps(o[n]))
    w('/proc/device-tree/model', o.get('model', MODEL) + '\0'); w('/proc/meminfo', 'MemTotal:        1006384 kB\nMemFree:          644512 kB\nMemAvailable:     868028 kB\n')
    w('/proc/mounts', '/dev/mmcblk1p2 / ext4 rw,noatime 0 0\n/dev/mmcblk1p1 /boot/firmware vfat rw 0 0\n')
    if o.get('drm', True):
        c = '/sys/class/drm/card0-DSI-1'; w(c + '/status', o.get('status', 'connected') + '\n'); w(c + '/enabled', 'enabled\n'); w(c + '/modes', o.get('modes', '640x480\n640x480\n'))
        w('/sys/class/drm/card0/device/uevent', 'DRIVER=rockchip-drm\nOF_NAME=display-subsystem\n'); w('/dev/dri/card0'); w('/dev/dri/card1'); w('/sys/class/graphics/fb0/virtual_size', '640,960\n')
    if o.get('panel', True) is not None: w('/sys/bus/mipi-dsi/devices/ff450000.dsi.0/uevent', ('DRIVER=panel-generic-dsi\n' if o.get('panel', True) else '') + 'OF_NAME=panel\nOF_COMPATIBLE_0=rocknix,generic-dsi\n')
    if o.get('backlight', 180) is not None: b = '/sys/class/backlight/backlight'; w(b + '/brightness', str(o.get('backlight', 180)) + '\n'); w(b + '/max_brightness', '255\n'); w(b + '/bl_power', '0\n')
    if 'deferred' in o: w('/sys/kernel/debug/devices_deferred', o['deferred'])
    w('/proc/bus/input/devices', o.get('input', PAD))
    for p in o.get('pad_drivers', ['rocknix-singleadc-joypad']): w('/sys/devices/platform/' + p + '/uevent', 'DRIVER=' + p + '\n')
    w('/proc/asound/cards', o.get('cards', ' 0 [rk817ext       ]: simple-card - rk817_ext\n                      rk817_ext\n'))
    w('/etc/r36/boards.json', json.dumps({'default': {'speaker': 'SPK', 'proven': False}, 'boards': {MODEL: {'speaker': 'HP'}}}))
    w('/etc/r36/device.json', json.dumps({'id': 'r36s', 'name': 'R36S', 'sound': {'controls': ['Playback Mux', 'Master Playback Volume']}}))
    for n, s in o.get('net', {}).items(): w('/sys/' + n, s)
    bat = o.get('battery', True)   # (True: it reads; None: it is there and gives nothing; False: there is none)
    if bat is not False: p = '/sys/class/power_supply/rk817-battery'; w(p + '/type', 'Battery\n'); w(p + '/capacity', '65\n' if bat else ''); w(p + '/voltage_now', '3809370\n' if bat else '')
    w('/sys/class/power_supply/rk817-charger/type', 'USB\n')
    w('/sys/bus/i2c/devices/0-0020/name', 'rk817\n'); w('/sys/bus/i2c/devices/0-0020/uevent', 'DRIVER=rk808\nOF_COMPATIBLE_0=rockchip,rk817\n'); w('/sys/bus/i2c/devices/1-0010/name', 'something\n')
    for n, kind, size in (('mmcblk0', 'MMC', 15269888), ('mmcblk1', 'SD', 122167296)): w('/sys/block/%s/device/type' % n, kind + '\n'); w('/sys/block/%s/ro' % n, '1\n' if kind == 'MMC' else '0\n'); w('/sys/block/%s/size' % n, '%d\n' % size)
    for g in o.get('on_card', ['_home', 'blackline']): w('/opt/r36/games/' + g + '/index.html', '<html>')
    if o.get('log') is not None: w('/opt/r36/log.txt', '\n'.join(o.get('log', MENU)) + '\n')
    if 'log1' in o: w('/opt/r36/log.txt.1', '\n'.join(o['log1']) + '\n')
    if 'play_proof' in o: w('/opt/r36/state/play-proof.json', json.dumps(o['play_proof']))
    d.ROOT = T; d.sh = lambda *a, t=15: o.get('mixer', MIXER) if a[0] == 'amixer' else o.get('dmesg', DMESG) if a[0] == 'dmesg' else ''
    return T
TREES = []
def facts_of(**o):
    T = tree(**dict({'log': MENU}, **o)); TREES.append(T); bf = d.board_facts(o.get('dmesg', DMESG)); return bf, d.proof(bf)

# ---- 1. the working R36S: every part answers, the menu drew, nobody played
bf, pf = facts_of()
ok(bf['dtb'] == DTB and bf['chosen']['how'] == 'read' and bf['chosen']['read_tried'] and bf['chosen']['checker'] is None and bf['next_dtb'] is None, 'the board file in use and who chose it: read from the console\'s own system')
ok(bf['verdict'] == {'screen': 'ok', 'pad': 'ok', 'sound': 'ok', 'wifi': 'missing', 'battery': 'ok'} and list(bf['why']) == ['wifi'], 'one word for each part: ' + json.dumps(bf['verdict']))
s = bf['screen']; ok(s['connectors'] == [{'connector': 'DSI-1', 'status': 'connected', 'enabled': 'enabled', 'mode': '640x480'}] and s['panel'] == [{'at': 'ff450000.dsi.0', 'driver': 'panel-generic-dsi', 'is': 'rocknix,generic-dsi'}]
   and s['drm_driver'] == 'rockchip-drm' and s['dri'] == ['card0', 'card1'] and s['framebuffer'] is True and s['backlight'] == [{'name': 'backlight', 'level': 180, 'max': 255, 'off': False}], 'the screen: connector, mode, the driver that took it, a card to draw on, the backlight and its level')
ok(len(s['kernel']) == 1 and 'Failed to request panel display timing' in s['kernel'][0], 'a kernel complaint a working console makes at every start is evidence, not the verdict; "Looking up" and "dummy regulator" lines are left out')
p = bf['pad']['pads'][0]; ok(p == {'name': 'retrogame_joypad', 'buttons': 17, 'axes': 8, 'event': 'event3'} and len(bf['pad']['pads']) == 1 and bf['pad']['drivers'] == ['rocknix-singleadc-joypad'], 'the pad: its name, 17 buttons, its axes; the power key is no pad: ' + json.dumps(p))
so = bf['sound']; ok(so['route'] == 'HP' and so['board_known'] and so['route_found'] is True and so['now'] == 'HP' and so['controls'] == 2 and so['choices'] == ['OFF', 'RCV', 'SPK', 'HP', 'RING_SPK'] and len(so['cards']) == 1, "sound: the speaker's route for this model (boards.json) is a choice of the mixer")
ok(bf['pmic'] == {'name': 'rk817', 'at': '0-0020', 'driver': 'rk808'} and bf['memory_mb'] == 982, 'the power chip on i2c and the memory in MB')
ok(bf['mmc'] == [{'name': 'mmcblk0', 'type': 'MMC', 'read_only': True, 'mb': 7456, 'ours': False}, {'name': 'mmcblk1', 'type': 'SD', 'read_only': False, 'mb': 59652, 'ours': True}], 'which mmc devices exist, which one is our card; nothing on them is read')
ok(bf['battery'] == {'name': 'rk817-battery', 'percent': 65, 'mv': 3809}, 'the battery gauge is there and reads')
ok(pf['started'] is True and pf['menu'] == {'drew': True, 'ready': True, 'ready_ms': 4398, 'first_picture_s': 15.89, 'screen': '640x480 59 Hz Mali-G31 MC1 (Panfrost) | OpenGL ES 3.1 Mesa 26.0.4', 'seen_by_a_person': None} and pf['game'] is None,
   'proof: started, the menu drew (its own ready line and the first picture), no game played; nobody is said to have seen it')

# ---- 2. a dark screen: what the report says, part by part
bf, pf = facts_of(panel=False, panel_ok=None, tries=3, log=['[launcher] start _home'], deferred='ff450000.dsi.0\tpanel: waiting for supplier\n')
ok(bf['verdict']['screen'] == 'error' and bf['why']['screen'] == 'no driver took the screen at ff450000.dsi.0 (rocknix,generic-dsi)' and bf['screen']['waiting'] == ['ff450000.dsi.0\tpanel: waiting for supplier'], 'no driver took the screen: error, with the reason and what still waits')
ok(bf['chosen']['how'] == 'trying' and bf['chosen']['tries'] == 3 and bf['chosen']['panel_ok'] is None, 'nobody chose yet: the files are tried in turn, 3 switches so far')
ok(pf['menu']['drew'] is False and pf['menu']['ready'] is False and pf['game'] is None, 'the menu did not draw: no ready line, no first picture')
bf, _ = facts_of(status='disconnected', modes=''); ok(bf['verdict']['screen'] == 'error' and bf['why']['screen'] == 'connector DSI-1 is disconnected, with no mode', 'connector not connected: error')
bf, _ = facts_of(backlight=None); ok(bf['verdict']['screen'] == 'error' and 'no backlight' in bf['why']['screen'], 'no backlight device: error (the picture would be dark)')
bf, _ = facts_of(backlight=0); ok(bf['verdict']['screen'] == 'error' and bf['why']['screen'] == 'the backlight is off', 'backlight at 0: error')
bf, _ = facts_of(drm=False, panel=None, backlight=None); ok(bf['verdict']['screen'] == 'missing' and 'display driver did not start' in bf['why']['screen'], 'no screen device at all: missing')
bf, _ = facts_of(drm=False); ok(bf['verdict']['screen'] == 'error' and bf['why']['screen'].startswith('no connector'), 'a screen device but no connector: error')

# ---- 3. the other parts
bf, _ = facts_of(input=PAD.split('\n\n')[0] + '\n'); ok(bf['verdict']['pad'] == 'error' and bf['why']['pad'] == 'the pad driver rocknix-singleadc-joypad is there but made no pad', 'the pad driver is there but made no pad: error')
bf, _ = facts_of(input='', pad_drivers=[]); ok(bf['verdict']['pad'] == 'missing', 'no pad and no pad driver: missing')
bf, _ = facts_of(input='N: Name="odd pad"\nH: Handlers=event2 js0\nB: KEY=7 0 0 0 0\nB: ABS=3\n'); ok(bf['verdict']['pad'] == 'error' and bf['why']['pad'] == 'the pad reports only 3 buttons', 'a pad with 3 buttons: error')
bf, _ = facts_of(model='A Board Nobody Knows'); ok(bf['sound']['route'] == 'SPK' and bf['sound']['board_known'] is False and bf['verdict']['sound'] == 'ok', 'a model boards.json does not know: the default route SPK, said to be the default')
bf, _ = facts_of(mixer=MIXER.replace("  ; Item #3 'HP'\n", '')); ok(bf['verdict']['sound'] == 'error' and bf['why']['sound'] == "the mixer's Playback Mux has no HP (it has: OFF, RCV, SPK, RING_SPK)", "the speaker's route is not a choice of the mixer: error")
bf, _ = facts_of(mixer=''); ok(bf['verdict']['sound'] == 'ok' and bf['sound']['route_found'] is None, 'the mixer gave no answer: the card is there, the route is not judged')
bf, _ = facts_of(cards=''); ok(bf['verdict']['sound'] == 'missing', 'no sound card: missing')
bf, _ = facts_of(net={'class/net/wlan0/device/uevent': 'DRIVER=rtl8723ds\nSDIO_ID=024C:D723\n', 'bus/sdio/devices/mmc2-0001-1/uevent': 'DRIVER=rtl8723ds\nSDIO_ID=024C:D723\n'})
ok(bf['verdict']['wifi'] == 'ok' and bf['wifi']['chip'] == '024C:D723' and bf['wifi']['driver'] == 'rtl8723ds', 'Wi-Fi: wlan0, its chip and driver')
bf, _ = facts_of(net={'bus/sdio/devices/mmc2-0001-1/uevent': 'SDIO_ID=024C:D723\n'}); ok(bf['verdict']['wifi'] == 'error' and bf['why']['wifi'] == 'a chip answers on the Wi-Fi bus (024C:D723) but nothing made wlan0', 'a chip on the bus and no wlan0: error')
bf, _ = facts_of(battery=None); ok(bf['verdict']['battery'] == 'error' and 'gives no reading' in bf['why']['battery'], 'a gauge that gives no reading: error')
bf, _ = facts_of(battery=False); ok(bf['verdict']['battery'] == 'missing', 'no battery gauge: missing')

# ---- 4. who chose: the app's checker, a press, a list being tried; a broken file never costs the report
CK = {'format': 1, 'kind': 'r36s-clone-type2-amp', 'dtb': DTB, 'how': "exact: the old card's board file", 'sure': True, 'candidates': [DTB], 'app': '1.3.0'}
bf, pf = facts_of(**{'r36-board.json': CK, 'panel_ok': DTB + ' app'})
ok(bf['chosen']['how'] == 'checker' and bf['chosen']['checker'] == {'kind': 'r36s-clone-type2-amp', 'dtb': DTB, 'how': "exact: the old card's board file", 'sure': True, 'app': '1.3.0', 'candidates': [DTB]}, "the app's checker named the board: kind, file, how, sure")
bf, pf = facts_of(panel_ok=DTB + ' pressed'); ok(bf['chosen']['how'] == 'press' and pf['menu']['seen_by_a_person'] is True, 'a button pressed on a picture: chosen by press, and the menu was seen by a person')
bf, pf = facts_of(panel_ok=DTB); ok(bf['chosen']['how'] == 'press', 'the bare file name of a card nobody named is a press too')
bf, pf = facts_of(panel_ok='single'); ok(bf['chosen']['how'] == 'single' and pf['menu']['seen_by_a_person'] is None, 'a card with one board file: single, and that says nothing about a person seeing it')
LIST = ['rk3326-r36s-type3-panel1.dtb', 'rk3326-r36s-type3-panel2.dtb']
bf, _ = facts_of(**{'r36-board.json': {'kind': 'r36s-clone-type3', 'dtb': LIST[0], 'sure': False, 'candidates': LIST}, 'panel_ok': None, 'dtb': LIST[1],
                    'r36-board-result.json': {'format': 1, 'result': 'trying', 'dtb': LIST[1], 'candidates': LIST, 'tried': [LIST[0]], 'starts': 1},
                    'r36-board-log.txt': '70.2 | %s | list 1 of 2, start 1 of 4 | no press | starts again by itself with %s\n' % tuple(LIST)})
ok(bf['chosen']['how'] == 'trying' and bf['chosen']['trial'] == {'result': 'trying', 'dtb': LIST[1], 'starts': 1, 'tried': [LIST[0]]} and len(bf['chosen']['trial_log']) == 1 and bf['dtb'] == LIST[1], 'a named list being tried: which file now, which were tried, the last lines of its log')
for junk in ('{"kind": 7, "dtb": ["x"], "candidates": "no", "sure": "yes", "how": {"a": 1}}', 'half a fi', '[1, 2]', '{}'):
    bf, _ = facts_of(**{'r36-board.json': junk, 'r36-board-result.json': junk}); ok(bf['verdict']['screen'] == 'ok' and (bf['chosen']['checker'] is None or bf['chosen']['checker']['candidates'] == []), "the app's file with odd fields, half written or empty: the report is whole (%s)" % junk[:18])
bf, _ = facts_of(**{'r36-board.json': {'kind': '../../Etc/Passwd Kind', 'dtb': '/dtb/../../x y.dtb', 'candidates': ['a/b/c.dtb', 5, 'ok.dtb'] + ['n%d.dtb' % i for i in range(40)]}})
ok(bf['chosen']['checker']['kind'] == 'etcpasswdkind' and bf['chosen']['checker']['dtb'] == 'xy.dtb' and bf['chosen']['checker']['candidates'][:2] == ['c.dtb', 'ok.dtb'] and len(bf['chosen']['checker']['candidates']) <= 16, 'names from the app are cut to plain file names, 16 at most')

# ---- 5. the proof: a game at 30 for a minute, under 30, under a minute, from the games drive, from the start before
bf, pf = facts_of(log=MENU + game('blackline', [30.1, 29.9, 30.0, 29.8, 30.0, 30.0, 29.9, 30.1, 30.0, 30.0, 29.7, 30.0, 30.0, 18.2], 0)); g = pf['game']
ok(g['id'] == 'blackline' and g['from'] == 'the card' and g['start'] == 'this' and g['result'] == 'at 30' and g['windows'] == 14 and g['windows_at_rate'] == 13, 'a game that came with the card is named; at 30: ' + json.dumps({k: g[k] for k in ('id', 'result', 'windows', 'windows_at_rate')}))
ok(g['minute'] == {'windows': 12, 'seconds': 60, 'fps': 30.0, 'fps_low': 29.7, 'cap': 30, 'late_percent': 0.0, 'late_percent_worst': 0, 'played_share': None}, 'its best minute: 12 windows in a row, the average, the slowest window, the late share: ' + json.dumps(g['minute']))
ok(g['whole'] == {'seconds': 71.5, 'fps': 29.8, 'pictures': 2130, 'over_50_ms': 3, 'gap_ms_99_of_100': 34.6} and g['source'] == 'the runtime log, 5 s windows', "the whole session from the runtime's own last line, and where the figures are from")
_, pf = facts_of(log=MENU + game('blackline', 24.3, 20)); ok(pf['game']['result'] == 'under 30' and pf['game']['minute']['fps'] == 24.3, 'a minute at 24 a second: under 30')
_, pf = facts_of(log=MENU + game('blackline', 30, 20, late=6)); ok(pf['game']['result'] == 'under 30' and pf['game']['minute']['late_percent'] == 6, '30 a second with 6 in 100 late: under 30 (the line is 1 in 100)')
_, pf = facts_of(log=MENU + game('blackline', 30, 7)); ok(pf['game']['result'] == 'under a minute' and pf['game']['minute'] is None and pf['game']['windows'] == 7, '35 s of play: under a minute, no figure claimed')
_, pf = facts_of(log=MENU + game('toms-secret-game-1a2b', 30, 13)); ok(pf['game']['id'] is None and pf['game']['from'] == 'the games drive' and pf['game']['result'] == 'at 30' and 'toms' not in json.dumps(pf), 'a game from the games drive counts, and its name is never written')
_, pf = facts_of(log=MENU, log1=MENU + game('blackline', 30, 12)); ok(pf['game']['start'] == 'the one before' and pf['game']['result'] == 'at 30' and pf['menu']['drew'], "power pulled after the game: the next start's report still carries it, marked as the start before")
_, pf = facts_of(log=MENU + game('blackline', 30, 12) + game('duskwing', 22, 14), on_card=['_home', 'blackline', 'duskwing']); ok(pf['game']['id'] == 'blackline' and pf['game']['result'] == 'at 30', 'two games played: the one at 30 is the proof')
_, pf = facts_of(log=MENU + ['[launcher] start store'] + [window(30)] * 14 + ['[launcher] start ultra-settings'] + [window(30)] * 14); ok(pf['game'] is None, 'the Store and Settings are not games')
_, pf = facts_of(log=None); ok(pf['menu']['drew'] is False and pf['game'] is None and pf['started'] is True, 'no log at all: started, nothing else claimed')
_, pf = facts_of(log=MENU + ['[launcher] start blackline', '[ultra-run] {"fps":30,"cap":30,"la', '[ultra-run] {"fps":"x","playing":true}', '[ultra-run] done {half'] + [window(30)] * 12); ok(pf['game']['result'] == 'at 30' and pf['game']['whole'] is None, 'cut and odd log lines are passed over')
X = {'format': 1, 'game': 'blackline', 'boot_id': 'not-this-one', 'minute': {'seconds': 60, 'pictures': 1794, 'on_time_percent': 99.6, 'fps': 29.9, 'played_share': 1}}
_, pf = facts_of(log=MENU + game('blackline', 24, 20), play_proof=X); g = pf['game']
ok(g['result'] == 'at 30' and g['on_time_percent'] == 99.6 and g['source'] == 'the runtime, every picture of one minute' and g['start'] == 'an earlier one' and g['log']['result'] == 'under 30', "the runtime's own counted minute, when it writes one, leads; the log's stands beside it")
_, pf = facts_of(log=MENU + game('blackline', 30, 12), play_proof=dict(X, minute=dict(X['minute'], on_time_percent=91.0))); ok(pf['game']['result'] == 'at 30' and pf['game']['exact']['result'] == 'under 30', 'a counted minute under 99 in 100 on time is shown beside the log, and says under 30')

# ---- 6. nothing personal, and the one line survives the desktop app
def app_scrub(t):
    """src/report.rs scrub, line for line: a line with ssid, psk, serial or wpa is dropped whole; four numbers with dots and six hex pairs with colons are masked"""
    def re4(x):
        o = ''; i = 0
        while i < len(x):
            st = i; dots = 0; j = i
            while j < len(x) and (x[j].isdigit() and x[j] in string.digits or x[j] == '.'): dots += x[j] == '.'; j += 1
            if j > st and dots == 3 and x[st] in string.digits: o += 'x.x.x.x'; i = j
            else: o += x[i]; i += 1
        return o
    out = ''
    for line in t.splitlines():
        if any(k in line.lower() for k in ('ssid', 'psk', 'serial', 'wpa')): out += '[removed]\n'; continue
        s = re4(line) if line.isascii() else line
        out += ' '.join('xx:xx:xx:xx:xx:xx' if len(p.split(':')) == 6 and all(len(h) == 2 and all(c in string.hexdigits for c in h) for h in p.split(':')) else p for p in s.split(' ')) + '\n'
    return out
SECRET = ['HomeNet5G', '02:00:00:1f:7e:ef', '192.168.50.53', 'SN12345678', 'hunter2pass']
DM2 = DMESG + '[    4.1] panel-generic-dsi ff450000.dsi.0: failed, ssid="HomeNet5G" psk=hunter2pass told 192.168.50.53 from 02:00:00:1f:7e:ef\n[    4.2] joypad error serial SN12345678\n'
T = tree(dmesg=DM2, input=PAD.replace('retrogame_joypad', 'pad of 02:00:00:1f:7e:ef serial SN12345678'), model='Clone R36s ssid=HomeNet5G',
         log=MENU + game('toms-secret-game-1a2b', 30, 12), **{'r36-board.json': dict(CK, how='exact, on network HomeNet5G at 192.168.50.53', app='1.3.0.1'), 'r36-board-log.txt': '3 | x | password hunter2pass | - | -\n'}); TREES.append(T)
bf = d.board_facts(DM2); pf = d.proof(bf); r = {'stage': 'menu', 'boot_id': 'b0b79aad-2dfe-41ba-b4fb-29fc8a1182db', 'board': d.rr('/proc/device-tree/model'), 'compatible': ['xifan,r36s', 'rockchip,rk3326'], 'board_facts': bf, 'proof': pf}
txt = d.board_text(r); both = json.dumps(bf) + json.dumps(pf) + txt
ok(not [x for x in SECRET + ['toms-secret'] if x in both], 'no Wi-Fi name, password, address, serial number or games drive name in the json or the text: ' + str([x for x in SECRET + ['toms-secret'] if x in both]))
ok(not [l for l in txt.splitlines() if re.search(r'(?i)ssid|psk|serial|wpa', l)], 'none of our lines holds a word the desktop app drops a line for')
line = next(l for l in txt.splitlines() if l.startswith('r36-facts: ')); after = next((l for l in app_scrub(txt).splitlines() if l.startswith('r36-facts: ')), '')
ok(after == line and json.loads(after[11:])['verdict'] == bf['verdict'], "the one line reaches the website as it was written, after the desktop app's own scrub")

# ---- 7. the one line and the lines for a person
bf, pf = facts_of(log=MENU + game('blackline', 30, 12), **{'r36-board.json': CK, 'panel_ok': DTB + ' app'})
r = {'stage': 'menu', 'boot_id': 'b0b79aad-2dfe-41ba-b4fb-29fc8a1182db', 'board': MODEL, 'compatible': ['xifan,r36s', 'rockchip,rk3326'], 'board_facts': bf, 'proof': pf}; txt = d.board_text(r).splitlines(); f = json.loads(txt[-1][11:])
ok(f == {'format': 1, 'stage': 'menu', 'start': 'b0b79aad', 'kind': 'r36s-clone-type2-amp', 'dtb': DTB, 'how': 'checker', 'candidates': [DTB], 'model': MODEL, 'compatible': 'xifan,r36s', 'memory_mb': 982,
         'verdict': {'screen': 'ok', 'pad': 'ok', 'sound': 'ok', 'wifi': 'missing', 'battery': 'ok'}, 'why': {'wifi': 'no Wi-Fi chip answers'}, 'pmic': 'rk817', 'menu': {'drew': True, 'ready_ms': 4398, 'first_picture_s': 15.89},
         'game': {'id': 'blackline', 'from': 'the card', 'start': 'this', 'result': 'at 30', 'fps': 30.0, 'fps_low': 30, 'late_percent': 0.0, 'seconds': 60, 'source': 'the runtime log, 5 s windows'}}, 'the one line holds the kind, the file, who chose, the verdicts, the menu and the game: ' + txt[-1][:90])
ok(len(txt[-1]) < 1200 and txt[0].startswith('board file: %s  chosen by: checker' % DTB) and "app's checker: r36s-clone-type2-amp" in txt[0] and txt[1].startswith('parts: screen ok, pad ok, sound ok, wifi missing, battery ok  memory: 982 MB  power chip: rk817')
   and txt[2] == 'not ok: wifi: no Wi-Fi chip answers' and txt[3] == 'proof: started YES  menu drew: YES (ready 4398 ms, first picture 15.89 s)  game: blackline at 30 (30.0 a second, lowest 30, late 0.0 %, 60 s, start: this)', 'the same for a person, four lines: ' + txt[3])

# ---- 8. at switch-off: what this start found stands, and the file the next start uses is said
bf, _ = facts_of(); T = TREES[-1]
with open(T + '/boot/firmware/extlinux/extlinux.conf', 'w') as fh: fh.write('  FDT /dtb/rk3326-gameconsole-r36s.dtb\n')
[os.remove(T + '/sys/class/backlight/backlight/' + n) for n in ('brightness', 'max_brightness', 'bl_power')]; os.rmdir(T + '/sys/class/backlight/backlight'); off = d.board_facts(DMESG, {'board_facts': bf}, 'stopped')
ok(off['verdict'] == bf['verdict'] and off['dtb'] == DTB and off['next_dtb'] == 'rk3326-gameconsole-r36s.dtb', 'switched off with the screen already dark: the verdicts of the running start stand; the next start uses another file, and that is said')
on = d.board_facts(DMESG, {'board_facts': bf}, 'menu'); ok(on['verdict']['screen'] == 'error' and on['dtb'] == DTB, 'a second look while it runs judges again, and still names the file this start began with')

# ---- 9. the whole report: mark, then full, with the limits kept
T = tree(log=MENU + game('blackline', 30, 12), tries=1, panel_ok=None); TREES.append(T); wrote = {}; d.D = T + '/slots'
def write(path, data):
    wrote[path] = data
    if path.startswith(d.D):
        with open(path, 'w', encoding='utf8', newline='') as fh: fh.write(data)
        MADE.append(path)
d.write = write; d.OURS.clear(); d.mark()
e = json.loads(wrote['/boot/firmware/r36-report.json']); et = wrote['/boot/firmware/R36-REPORT.txt']
ok(e['stage'] == 'early' and e['board_facts'] == {'format': 1, 'dtb': DTB, 'chosen': {'how': 'trying', 'panel_ok': None, 'tries': 1, 'read_tried': True, 'checker': None, 'trial': None, 'trial_log': []}}, 'the early report, seconds into a start, already names the board file and who chose it')
ef = json.loads(next(l for l in et.splitlines() if l.startswith('r36-facts: '))[11:]); ok(ef['stage'] == 'early' and ef['dtb'] == DTB and ef['how'] == 'trying' and ef['tries'] == 1 and 'verdict' not in ef and ('board file: %s  chosen by: trying  switches so far: 1' % DTB) in et, 'and so does its text, with the one line')
d.full('menu'); j = wrote['/boot/firmware/r36-report.json']; r = json.loads(j); t = wrote['/boot/firmware/R36-REPORT.txt']
ok(r['format'] == 1 and r['board'] == d.rd('/proc/device-tree/model') and isinstance(r['compatible'], list) and r['board_facts']['verdict']['screen'] == 'ok' and r['proof']['game']['result'] == 'at 30', 'the full report: still format 1, the old fields as they were (board is the model line), board_facts and proof added')
ok(len(j) <= d.JSON_MAX and len(t) <= d.TXT_MAX and wrote[d.D + '/1.json'] == j and wrote[d.D + '/1.txt'] == t, 'under the size limits (%d of %d, %d of %d), and slot 1 is the same' % (len(j), d.JSON_MAX, len(t), d.TXT_MAX))
SER = dict(r, last_error='[   4.2] usb 1-1: New USB device strings: Mfr=1, Product=2, SerialNumber=3'); pretty = app_scrub(json.dumps(SER, indent=2))   # (over the link the app sends the json, pretty, as its text)
got = re.search(r'r36-facts: (\{.*\})', pretty); broke = False
try: json.loads(pretty)
except ValueError: broke = True
ok(broke and r['facts_line'].startswith('r36-facts: {') and got and json.loads(json.loads('"' + got.group(1) + '"')) == json.loads(r['facts_line'][11:]), "the one line is in the json too, and is read out of it even when the app's scrub has broken the json around it")
head = t.split('\n\n')[0].splitlines(); ok(head[-1].startswith('r36-facts: {') and any(l.startswith('proof: started YES  menu drew: YES') for l in head) and len(head) < 20, 'the lines stand in the report\'s first block, which is never cut')
big = DMESG + ''.join('[  9.%04d] panel-generic-dsi ff450000.dsi.0: failed to do thing number %d %s\n' % (i, i, 'x' * 150) for i in range(400))
d.sh = lambda *a, t=15: MIXER if a[0] == 'amixer' else big if a[0] == 'dmesg' else ''; d.OURS.clear(); wrote.clear(); d.full('menu'); j = wrote['/boot/firmware/r36-report.json']; r = json.loads(j)
ok(len(j) <= d.JSON_MAX and r['board_facts']['verdict']['screen'] == 'ok' and r['proof']['game']['result'] == 'at 30', 'a kernel that complains 400 times: still under the limit (%d), the verdicts and the proof whole' % len(j))
whole = d.board_facts; d.board_facts = lambda *a: 1 / 0; d.OURS.clear(); wrote.clear(); d.full('menu'); r = json.loads(wrote['/boot/firmware/r36-report.json']); d.board_facts = whole
ok(r['reached_menu'] is not None and r['board_facts']['error'].startswith('ZeroDivisionError') and r['proof']['menu']['drew'] is True, 'a fault in the board part never costs the report: the rest is written, the fault is named')

# ---- made-up reports for the website's tests (tools/boards in the site repository): written by the real writer, so both ends are tested on the same words
#      python3 build/r36s-image/test-devreport-board.py --fixtures <folder>     five starts: <name>.txt (R36-REPORT.txt), <name>.json, and <name>.2.txt for a start before it
if '--fixtures' in sys.argv:
    OUT = sys.argv[sys.argv.index('--fixtures') + 1]; os.makedirs(OUT, exist_ok=True); real_rd, real_get = d.rd, d.json_get; T3 = 'rk3326-r36s-type3-panel1.dtb'; T3B = 'rk3326-r36s-type3-panel2.dtb'
    DARK = dict(panel=False, panel_ok=None, read_tried=True, model='Clone R36s Type 3', log=['[launcher] start _home'], **{'r36-board.json': {'format': 1, 'kind': 'r36s-clone-type3', 'dtb': T3, 'how': 'the owner said: R36S shape, old system showed a logo', 'sure': False, 'candidates': [T3, T3B], 'app': '1.3.0'}})
    def start(name, boot, stages, **o):
        T = tree(**o); d.rd = lambda p, dflt='': real_rd(p if p.startswith(T) else T + p, dflt); d.json_get = lambda p, k: real_get(p if p.startswith(T) else T + p, k); d.boot_id = lambda: boot
        with open(T + '/etc/r36/version', 'w') as fh: fh.write('R36 Games OS for r36s 0.3.16\n')
        with open(T + '/proc/device-tree/compatible', 'w') as fh: fh.write(o.get('compatible', 'xifan,r36s') + '\0rockchip,rk3326\0')
        MADE.extend([T + '/etc/r36/version', T + '/proc/device-tree/compatible']); d.D = T + '/slots'; d.OURS.clear(); wrote.clear()
        for st in stages: d.mark() if st == 'mark' else d.full(st)
        for ext, key in (('txt', '/boot/firmware/R36-REPORT.txt'), ('json', '/boot/firmware/r36-report.json')):
            with open(os.path.join(OUT, name + '.' + ext), 'w', encoding='utf8', newline='') as fh: fh.write(wrote[key])
    start('only-started', '11111111-aaaa-4aaa-8aaa-111111111111', ['mark'], dtb='rk3326-gameconsole-r36s.dtb', model='Game Console R36S', compatible='gameconsole,r36s', panel_ok=None, read_tried=False)
    start('menu', '22222222-bbbb-4bbb-8bbb-222222222222', ['mark', 'menu'], panel_ok=DTB + ' pressed', log=MENU)
    start('game-at-30', '33333333-cccc-4ccc-8ccc-333333333333', ['mark', 'menu', 'stopped'], panel_ok=DTB + ' app', log=MENU + game('blackline', [30.1, 29.9, 30.0, 29.8, 30.0, 30.0, 29.9, 30.1, 30.0, 30.0, 29.7, 30.0, 30.0], 0), **{'r36-board.json': CK})
    start('black-screen.2', '44444444-dddd-4ddd-8ddd-444444444444', ['mark', 'menu'], dtb=T3, **DARK)
    os.replace(os.path.join(OUT, 'black-screen.2.json'), os.path.join(OUT, 'black-screen.2.json.tmp')); os.remove(os.path.join(OUT, 'black-screen.2.json.tmp'))   # (only the text of a start before is on what the app sends)
    start('black-screen', '55555555-eeee-4eee-8eee-555555555555', ['mark', 'menu'], dtb=T3B, **dict(DARK, **{'r36-board-result.json': {'format': 1, 'result': 'trying', 'dtb': T3B, 'candidates': [T3, T3B], 'tried': [T3], 'starts': 1},
          'r36-board-log.txt': '70.2 | %s | list 1 of 2, start 1 of 4 | no press | starts again by itself with %s\n' % (T3, T3B)}))
    start('unknown-board', '66666666-ffff-4fff-8fff-666666666666', ['mark', 'menu'], dtb='rk3326-some-new-board.dtb', model='Some New Board V9', compatible='newmaker,v9', panel_ok='single', backlight=None)
    d.rd, d.json_get = real_rd, real_get; print('made-up reports written to', OUT)
for f in set(MADE):
    if os.path.isfile(f): os.remove(f)
for dp, _, _ in sorted(os.walk(TOP), key=lambda x: -len(x[0])): os.rmdir(dp)   # (the folders, now empty, deepest first; one that is not empty stays and says so)
print('devreport board: ' + ('FAILED' if bad else 'all passed')); sys.exit(bad)
