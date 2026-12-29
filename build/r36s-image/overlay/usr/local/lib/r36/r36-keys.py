#!/usr/bin/env python3
# Checked-against: the EmuELEC card's r36s-keys.py (the same buttons on the EmuELEC card), ultra-headphones.py (the headphone socket switch and the
# codec's Playback Mux), ultra_system.mjs (draws the /run/ultra-level bar), ultra_system.mjs (FN tap = home card, power key). Kernel 6.12 names:
# pad 'retrogame_joypad', volume 'adc-keys'. 14 Dec 2026.
# Volume keys (6 % steps, repeat while held, kept), FN + volume or FN + D-pad up/down = brightness, FN held 2 s in a game = back to the
# menu, headphones in = speaker off. The sound route comes from /run/r36-board.json ("speaker": "HP" when the speaker has its own
# amplifier, "SPK" when the sound chip drives it).
# Smart charging (Settings > Power, on unless the player turns it off): plugged in, charging stops at 80 % and goes on at 75 %.
# The kernel 6.12.79 rk817_charger has no writable property (no charge_control_end_threshold, no charge_behaviour, and
# constant_charge_current_max is read only), so this turns the PMIC's charger off and on itself: RK817 register 0xE6
# (PMIC_CHRG_TERM) bit 6, CHRG_EN in include/linux/mfd/rk808.h, written over /dev/i2c-N (the rk808 regmap has no cache,
# REGCACHE_NONE, and the driver writes 0xE6 only at probe, keeping bit 6). Whether it took is checked from the battery's
# own status; the state goes to /run/r36-charge.json for Settings. Unplugged, off, or on exit, the charger is on again.
# Heat on the charger (16 Dec): a game running while plugged in charges at 500 mA (0xE4 CHRG_CUR_SEL), menus at the boot current;
# the SoC or GPU at 75 C pauses charging until 68 C; with the USB-C port a host (OTG cable) the charge logic stands back. policy() is
# the whole rule and has no hardware in it; every change is one line in the system log.
# Power (0.3.6.2, pmic.py): every 10 s the input floor and limit are held at the board's numbers, and unplugged at the board's empty
# level (2 %, or its critical voltage) the console switches off cleanly (empty_policy: the backstop while the runtime, which owns
# that power off, is up). The charger is switched back on at every
# power off by r36-charge-on.service, so a pause here can never stop a switched-off console charging.
import os, glob, struct, select, subprocess, time, json, fcntl, signal, syslog, re
CONF = '/var/lib/r36/keys.json'; LEVEL = '/run/ultra-level'
try: BOARD = json.load(open('/run/r36-board.json'))
except Exception: BOARD = {}
cfg = {'volume': BOARD.get('volume', 60), 'brightness': 60}   # (the first volume by the speaker: hardware.py, 50 with an amplifier, 70 without)
try: cfg.update(json.load(open(CONF)))
except Exception: pass
ROUTE = BOARD.get('speaker', 'SPK'); HROUTE = BOARD.get('headphones', 'HP')   # (the genuine R36S has the two swapped: boards.json)
def amixer(*a): return subprocess.run(['amixer'] + ([] if a[0] == 'cget' else ['-q']) + ['-c', '0'] + list(a), capture_output=True, text=True)
def write(p, s):
    with open(p + '.tmp', 'w') as f: f.write(s)
    os.replace(p + '.tmp', p)
def level(k, v):
    try: write(LEVEL, '%s %d\n' % (k, v))
    except OSError: pass
def save():
    try: os.makedirs(os.path.dirname(CONF), exist_ok=True); write(CONF, json.dumps(cfg))
    except OSError: pass
BL = (glob.glob('/sys/class/backlight/*') or [None])[0]
blmax = int(open(BL + '/max_brightness').read()) if BL else 255
def bl(p, show=True):
    cfg['brightness'] = p = max(5, min(100, p))
    if BL:
        with open(BL + '/brightness', 'w') as f: f.write(str(max(1, round(blmax * p / 100))))
    if show: level('brightness', p)
def vol(v, show=True):
    cfg['volume'] = v = max(0, min(100, v)); amixer('sset', 'Master', '%d%%' % (0 if v == 0 else 40 + v * .6))
    if show: level('volume', v)
def master():
    """the sound chip's level as it stands (0..255), None when it cannot be read: the runtime's own Speaker setting writes it too"""
    m = re.search(r': values=(\d+)', amixer('cget', 'name=Master Playback Volume').stdout or ''); return int(m.group(1)) if m else None
def rtext(p):
    try: return open(p).read()
    except OSError: return ''
TWO_SIDES = '/etc/r36/headphones-two-sides'   # (a test switch, not on any card: with this file headphones get left and right. Without it they play one channel that holds everything, as they always did)
def tell(inside):
    # LEFT AND RIGHT (24 Dec 2026): the runtime reads this ten times a second. 1 = two sides, for headphones on the chip's headphone output; 0 = one channel that holds everything, for the speaker. A board whose
    # headphones hang on the chip's speaker path (the genuine R36S) stays at 0: that path plays one channel only (rk817_codec.c, "SPK DAC").
    try: write('/run/r36-headphones', '1' if inside and HROUTE == 'HP' and os.path.exists(TWO_SIDES) else '0')
    except OSError: pass
def hp_route(inside, start=False):
    tell(inside)
    # THE PATH IS NEVER SWITCHED WHILE IT IS LOUD (0.3.10): another R36 Ultra gave one loud crack at a first start and its speaker was nearly silent from then on. Level down, speaker (and its amplifier) off, path, speaker on,
    # level back as it was. At a start it stays down: the chip wakes at its loudest, and vol() sets the player's own level next.
    was = None if start else master()
    amixer('cset', 'name=Master Playback Volume', '0'); amixer('cset', 'name=Internal Speakers Switch', 'off')
    amixer('cset', 'name=Playback Mux', HROUTE if inside else ROUTE)
    if not inside: amixer('cset', 'name=Internal Speakers Switch', 'on')
    if not start: amixer('cset', 'name=Master Playback Volume', str(was)) if was is not None else vol(cfg['volume'], False)
# A LOOSE HEADPHONE SOCKET (25 Dec 2026): each change it reports turned the speaker off and on at once, which is a crackle, and nothing was written down. A change now counts only when it has stood for STEADY s, and how many there were
# is kept for the report: this start's in the first line, the start before in the second (/var/lib/r36/headphones.txt, on the card at most once in 10 s and only after a change)
STEADY = .25; HPLOG = '/var/lib/r36/headphones.txt'
class Socket:
    def __init__(self): self.inside = None; self.want = None; self.at = self.last = 0; self.seen = self.moved = 0; self.noted = 0; self.before = (rtext(HPLOG).splitlines() or [''])[0].split(': ', 1)[-1]
    def event(self, v, now): self.seen += 1; self.want = v; self.at = self.last = now
    def tick(self, now):
        if self.want is not None and now - self.at >= STEADY:
            v, self.want = self.want, None
            if v != self.inside: self.inside = v; self.moved += 1; hp_route(v); print('headphones', 'in' if v else 'out', flush=True)
        if self.seen > self.noted and now - self.last > 10:
            try: write(HPLOG, 'this start: %d changes, %d taken\nthe start before: %s\n' % (self.seen, self.moved, self.before or 'none')); self.noted = self.seen
            except OSError: self.last = now   # (asked again in 10 s)
SETS = ['/opt/ultra-run/state/settings.json', '/opt/r36/state/settings.json', '/opt/r36/pack/state/settings.json']
BAT = '/sys/class/power_supply/battery/'; RUN = '/run/r36-charge.json'; DEF = '/run/r36-charge-default'
CHG = {'next': 0, 'error': None, 'fd': None, 'st': {'full': False, 'hot': False}, 'last': None, 'since': 0, 'cur0': None}
# RK817 registers (include/linux/mfd/rk808.h, kernel 6.12.79): 0xE6 RK817_PMIC_CHRG_TERM bit 6 RK817_CHRG_EN (line 1181);
# 0xE4 RK817_PMIC_CHRG_OUT bits 2:0 RK817_CHRG_CUR_SEL (line 1171), value 7 = CHG_0_5A, 500 mA (rk817_charger.c enum rk817_chg_cur,
# "highest value ... is the lowest current"). The input limit 0xE5 RK817_PMIC_CHRG_IN is left alone: the driver sets 1.5 A there and
# rewrites it on every unplug (rk817_charger.c lines 625-642), and lowering it would starve the running game, not the battery.
CUR_REG, CUR_MASK, CUR_GENTLE = 0xE4, 0x07, 0x07
HOT, COOL = 75000, 68000    # millidegrees, SoC or GPU zone: pause charging at 75 C, charge again at 68 C
def rd(p):
    try: return open(p).read().strip()
    except OSError: return ''
# (0.3.7, 17 Dec, a clone R36S on 0.3.6.2: 0xE6 read 0xf1 in the early report, before this program, and 0x24 after it, charging
# PAUSED while unplugged; 0xE4 0x2f became 0x27) every read and write of the charger chip goes through pmic.py: a read is ONE
# combined transaction (I2C_RDWR) or the driver's own regmap, never "write the register number, then read" as two transfers, which
# let the kernel driver move the chip's register pointer in between, so a read-modify-write wrote another register's bits here.
import pmic
def pmic_ok():
    return pmic.read(0xE6) is not None
def bits(r, mask, val):
    v = pmic.read(r)
    if v is None: return False
    w = (v & ~mask) | (val & mask)
    if w == v: return True
    if not pmic.write(r, w): return False
    back = pmic.read(r)
    if back != w: CHG['error'] = 'pmic 0x%02X: wrote 0x%02X, reads 0x%02X' % (r, w, -1 if back is None else back)
    return back is not None and (back & mask) == (val & mask)
def chg_en(on): return bits(0xE6, 0x40, 0x40 if on else 0)
def cur_default():
    # the boot value the driver wrote from the device tree; kept in /run so a restart in the middle of a game never takes 500 mA as normal
    if CHG['cur0'] is None:
        try: CHG['cur0'] = int(rd(DEF))
        except ValueError:
            v = pmic.read(CUR_REG)
            if v is None: return None
            CHG['cur0'] = v & CUR_MASK
            try: write(DEF, str(CHG['cur0']))
            except OSError: pass
    c = pmic.power_cfg().get('charge_ua')   # (the board's own charge current, never above it: the driver starts at 1.5 A whatever the board)
    if c: return pmic.chg_cur_sel(c)
    return CHG['cur0']
def cur_set(gentle):
    d = cur_default()
    return d is not None and bits(CUR_REG, CUR_MASK, CUR_GENTLE if gentle else d)
def restore():
    try: cur_set(False); chg_en(True)
    except OSError: pass
def smart():
    for p in SETS:
        try: return (json.load(open(p)).get('power') or {}).get('smartCharge', True) is not False
        except (OSError, ValueError): continue
    return True
def soc_temp():
    # the battery has no temperature on this board (no thermistor: rk817_charger.c line 770, and the Ultra's battery supply has no temp),
    # so heat is the SoC and GPU zones
    t = [int(v) for v in (rd('/sys/class/thermal/thermal_zone%d/temp' % i) for i in (0, 1)) if v.lstrip('-').isdigit()]
    return max(t) if t else None
def host_role():
    return os.path.exists('/run/r36-cable-host') or any(rd(p) == 'host' for p in glob.glob('/sys/class/usb_role/*/role'))
def policy(st, plugged, host, cap, smart_on, playing, temp):
    """The whole charge rule, no hardware: (charger on, gentle current, reason, new state)."""
    st = dict(st)
    if temp is not None:
        if temp >= HOT: st['hot'] = True
        elif temp <= COOL: st['hot'] = False
    if host or not plugged:
        # the one USB-C port is powering a cable (OTG) or nothing is in: hand the PMIC back as it was, hold nothing
        st['full'] = False
        return True, False, 'host' if host else 'unplugged', st
    if not smart_on or cap <= 75: st['full'] = False
    elif cap >= 80: st['full'] = True
    if st['hot']: return False, False, 'hot', st
    if st['full']: return False, False, 'full', st
    return True, playing, 'game' if playing else 'charging', st
EMPTY = {'n': 0}
def empty_policy(n, plugged, pct, mv, c, menu=False):
    """THE EMPTY-BATTERY STOP (0.3.6.2), no hardware: (readings in a row, switch off now, reason). ONE OWNER: the runtime. While the
    menu or a game runs (menu=True) the runtime owns the power off at the battery floor (ultra_system.mjs criticalBattery 2 %, 8
    readings 2 s apart, its "Battery empty" screen and the saves flushed), and this is only the backstop: 9 readings 10 s apart (90 s,
    long after the runtime's 16 s). With no runtime up (a crash, a stall before the menu) this is the owner: 3 readings (30 s). The
    floor is the same number (device.json empty_percent 2 %, with the voltage agreeing: under 3.6 V or unknown), or under the
    critical voltage whatever the gauge says; then a clean power off, before the chip's own cut-off pulls the power mid-write."""
    low_pct = pct is not None and pct <= c['empty_percent'] and (mv is None or mv < 3600)
    low_mv = mv is not None and mv < c['critical_mv']
    if plugged or not (low_pct or low_mv): return 0, False, ''
    n += 1; need = 9 if menu else 3
    return n, n >= need, 'battery %s %% %s mV, under %d %% or %d mV, %d readings (%s)' % (pct, mv, c['empty_percent'], c['critical_mv'], n, 'backstop: the runtime did not' if menu else 'no runtime up')
def is_runtime(a):
    """(24 Dec 2026) a command line, in words: is it the menu or a game? The program's name is looked for in every word: a game is started with node's own options before it (--max-semi-space-size=16), and with only the first
    word looked at no running game was ever seen, so an R36 Ultra was switched off in the middle of one after 30 seconds, with no "Battery empty" screen"""
    return len(a) > 1 and a[0].rsplit(b'/', 1)[-1].startswith(b'node') and any(x.rsplit(b'/', 1)[-1] == b'ultra-run.mjs' for x in a[1:])
def runtime_up(proc='/proc'):
    for p in os.listdir(proc):
        if p.isdigit():
            try: a = open('%s/%s/cmdline' % (proc, p), 'rb').read().split(b'\0')
            except OSError: continue
            if is_runtime(a): return True
    return False
def power_tick():
    """the input floor and limit held (pmic.py), and the empty-battery stop"""
    try:
        import pmic
        c = pmic.power_cfg(); pl = pmic.plugged()
        if not pmic.hold_limits(c) and pl: CHG['error'] = CHG['error'] or 'input limit not held'
        mv, pct, st = pmic.battery()
        try: import gauge; gauge.tick(time.clock_gettime(time.CLOCK_BOOTTIME), pmic, mv, pct, pmic.current(), st)   # (0.3.12: counted charge between two anchors; the clock goes on in sleep)
        except Exception as e: print('gauge: %s %s' % (type(e).__name__, e), flush=True)
        EMPTY['n'], off, why = empty_policy(EMPTY['n'], pl, pct, mv, c, runtime_up())
        if off:
            msg = 'power: battery empty, switching off cleanly (%s)' % why; print(msg, flush=True)
            try: syslog.syslog(msg)
            except Exception: pass
            restore(); subprocess.run(['systemctl', 'poweroff'])   # (the game ends and saves first: r36-home.service, test-switch-off.sh)
    except Exception as e: print('power: %s %s' % (type(e).__name__, e), flush=True)
def limits_tick(now):
    """(20 Dec 2026, DRAFT) THE INPUT LIMIT STANDS BEFORE THE CHARGER GOES IN. The driver writes 1.5 A again at every unplug and the chip starts drawing at the plug-in itself, long before the 10 s look below:
    an R36 Ultra squealed and restarted at a plug-in while on. Looked at once a second, plugged in or not: one read when it is right already"""
    if now < CHG.get('lim', 0): return
    CHG['lim'] = now + 1
    try: pmic.hold_limits()
    except Exception as e: print('limits: %s %s' % (type(e).__name__, e), flush=True)
def charge_tick(now):
    limits_tick(now)
    if now < CHG['next']: return
    CHG['next'] = now + 10; power_tick()
    cap = int(rd(BAT + 'capacity') or 0); plugged = any(rd(p) == '1' and rd(p[:-6] + 'scope') != 'Device' for p in glob.glob('/sys/class/power_supply/*/online'))   # (27 Dec 2026) a pad's own battery is a device's, not the console's
    host = host_role(); on = smart(); playing = os.path.exists('/run/ultra-playing') or game(); temp = soc_temp()
    en, gentle, why, CHG['st'] = policy(CHG['st'], plugged, host, cap, on, playing, temp)
    if CHG['error'] and not en: en, why = True, why + ', but the charger cannot be stopped'
    was = CHG['last']
    try:
        if not cur_set(gentle): raise OSError('no pmic found')
        if not chg_en(en): raise OSError('no pmic found')
        if not en and (was is None or was[0]):
            time.sleep(1.5)
            if rd(BAT + 'status') == 'Charging': chg_en(True); en = True; CHG['error'] = 'charger did not stop (status still Charging)'
    except OSError as e: CHG['error'] = 'pmic: %s' % e; restore(); en, gentle = True, False
    key = (en, gentle, why, CHG['error'])
    if key != was:
        CHG['last'] = key; CHG['since'] = int(now)
        msg = 'charge: %s, %s current, because %s (battery %d%%, chip %s C%s)' % (
            'on' if en else 'paused', 'gentle 500 mA' if gentle else 'normal', why, cap,
            '?' if temp is None else '%.1f' % (temp / 1000), ', error: ' + CHG['error'] if CHG['error'] else '')
        print(msg, flush=True)
        try: syslog.syslog(msg)
        except Exception: pass
    try: write(RUN, json.dumps({'on': on, 'held': not en, 'charging': en, 'gentle': gentle, 'reason': why, 'hot': CHG['st']['hot'],
        'capacity': cap, 'plugged': plugged, 'host': host, 'playing': playing, 'chipTemp': temp, 'currentAvg': rd(BAT + 'current_avg'),
        'since': CHG['since'], 'error': CHG['error'], 'knob': 'rk817 0xE6 bit 6, 0xE4 bits 2:0'}))
    except OSError: pass
def charge_off_exit(*_):
    restore()
    raise SystemExit(0)
def devs():
    out = {}
    for p in sorted(glob.glob('/sys/class/input/event*/device')):
        dev = '/dev/input/' + p.split('/')[4]
        try: name = open(p + '/name').read().strip(); sw = open(p + '/capabilities/sw').read().split(); k = int(''.join(w.rjust(16, '0') for w in open(p + '/capabilities/key').read().split()) or '0', 16)
        except (OSError, ValueError): continue
        if name == 'adc-keys' or 'joypad' in name.lower() or 'gamepad' in name.lower(): out[dev] = 'keys'
        elif k >> 116 & 1 and not k >> 0x130 & 1: out[dev] = 'keys'   # (the power button)
        elif sw and int(sw[-1], 16) & 4: out[dev] = 'headphone'
    return out
SKIP = (b'--warmshaders', b'--offscreen')   # (the background's own runs are no game)
def game_pid(proc='/proc'):
    """(24 Dec 2026) the open game's process, 0 when there is none. The program's name is looked for in every word and the game's id is the word after it: with node's own options in front (--max-semi-space-size=16, every game
    since 18 Dec) no game was ever seen here, and the button held for 2 seconds did nothing in a game that had stopped answering"""
    for p in os.listdir(proc):
        if not p.isdigit(): continue
        try: a = open('%s/%s/cmdline' % (proc, p), 'rb').read().split(b'\0')
        except OSError: continue
        if not is_runtime(a) or any(x.split(b'=')[0] in SKIP for x in a): continue
        i = next(n for n, x in enumerate(a) if n and x.rsplit(b'/', 1)[-1] == b'ultra-run.mjs'); g = a[i + 1] if len(a) > i + 1 else b''
        if g and g[:1] not in (b'_', b'-'): return int(p)
    return 0
def game(): return bool(game_pid())
def born(pid):
    """(parent, start time) of a process: the start time says it is still the same one; None when it has gone, or ended and is only waiting to be collected"""
    try: f = open('/proc/%d/stat' % pid).read().rsplit(')', 1)[1].split()
    except (OSError, IndexError): return None
    return None if f[0] in 'ZX' else (int(f[1]), f[19])
def family(pid):
    """a process and everything it started, itself first"""
    up = {}
    for p in os.listdir('/proc'):
        if p.isdigit():
            q = born(int(p))
            if q: up.setdefault(q[0], []).append(int(p))
    out = [pid]
    for p in out: out += up.get(p, [])
    return out
MENU = 'http://127.0.0.1:%s/start?game=_home' % os.environ.get('ULTRA_LAUNCHER_PORT', '8082'); CLOSE_S = 3
def leave(pid):
    """the button was held in a game: it is asked to close, which saves (the launcher asks it, and brings the menu when it has gone). Returns what end_game needs if it does not"""
    b = born(pid); subprocess.Popen(['curl', '-s', '-m', '2', MENU], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); print('held in a game: asked to close', pid, flush=True); return (pid, b, time.time() + CLOSE_S) if b else None
def end_game(w):
    """CLOSE_S later: a game that is still there does not answer. It is ended with everything it started, and the launcher brings the menu back"""
    pid, b, _ = w; now = born(pid)
    if not now or now[1] != b[1]: return False
    for p in family(pid):
        try: os.kill(p, signal.SIGKILL)
        except OSError: pass
    print('it did not close in %d s: ended' % CLOSE_S, pid, flush=True); return True
# A PROGRAM THAT HANGS HEARS NO BUTTON (26 Dec 2026): not START, and not the power button, which the system leaves to it. ultra-run.mjs leaves a sign of life every second; when the last one is HUNG_S old, the buttons do from here
# what they do in a game that is well: START held leaves for the menu, power tapped turns the screen off and any button on again, power held one second switches off
ALIVE = '/run/ultra-alive'; HUNG_S = 5; OFFMARK = '/run/ultra-screen-off'; RAW = None   # (RAW: the light there was before the screen was turned off from here)
def hung():
    """the program on the screen, when it has given no sign of life for HUNG_S; 0: it is well, it has ended, or it is a runtime that gives none"""
    try: pid, at = open(ALIVE).read().split(); pid = int(pid); at = float(at)
    except (OSError, ValueError): return 0
    return pid if time.monotonic() - at > HUNG_S and born(pid) else 0
def light(on):
    global RAW
    if not BL: return
    try:
        if on: raw, RAW = RAW, None; os.path.exists(OFFMARK) and os.remove(OFFMARK)
        else: RAW = int(open(BL + '/brightness').read()) or round(blmax * cfg['brightness'] / 100); write(OFFMARK, str(RAW)); raw = 0
        with open(BL + '/brightness', 'w') as f: f.write(str(raw))
    except (OSError, ValueError) as e: print('light: %s' % e, flush=True)
def power_off(pid):
    """what hangs is ended first: the system would wait for it"""
    print('power held, and the program on the screen does not answer:', pid, flush=True)
    for p in family(pid):
        try: os.kill(p, signal.SIGKILL)
        except OSError: pass
    restore(); subprocess.run(['systemctl', 'poweroff'])
def main():
    try: import gauge; gauge.first(pmic, float(rtext('/proc/uptime').split()[0]))   # (24 Dec: before anything that waits: the menu shows no battery number until this has looked)
    except Exception as e: print('gauge: %s %s' % (type(e).__name__, e), flush=True)
    for _ in range(40):
        if os.path.exists('/proc/asound/card0'): break
        time.sleep(.25)
    # (0.3.10: the power-on sound, r36-landing, has set the route, the speaker and the level before this program is up, and may be playing: the same setting again would cut it. Its marker says what it set: the route, then "headphones" and 0 or 1, then the level. The word before the 0 or 1 is read by its place, so a marker from an older player is understood too)
    m = re.search(r'landing route (\w+) \w+ ([01]) volume (\d+)', rtext('/run/r36-audio-ready')); now_in = None
    if m and m.group(1) == (HROUTE if m.group(2) == '1' else ROUTE):
        now_in = m.group(2) == '1'; tell(now_in)
        if int(m.group(3)) != cfg['volume']: vol(cfg['volume'], False)
    else: hp_route(False, start=True); vol(cfg['volume'], False); now_in = False
    try: write('/var/lib/r36/audio.json', json.dumps({'speaker': ROUTE, 'headphones': HROUTE, 'volume': cfg['volume']}))   # (for the next start's landing, before any board file is written)
    except OSError: pass
    bl(cfg['brightness'], False)
    signal.signal(signal.SIGTERM, charge_off_exit)
    restore()   # (a restart never leaves the charger off, or at 500 mA, from before)
    sock = Socket(); fds = {}; start = power = 0; fn = 0; alone = False; going = None; held = 0; rep = 0; dirty = 0; scan = 0
    while True:
        now = time.time()
        if now > scan:
            scan = now + 3
            for d, k in devs().items():
                if d in [x[0] for x in fds.values()]: continue
                try: f = os.open(d, os.O_RDONLY | os.O_NONBLOCK)
                except OSError: continue
                fds[f] = (d, k); print('reading', d, k, flush=True)
                if k == 'headphone':
                    inside = bool(struct.unpack('Q', fcntl.ioctl(f, 0x8008451b, bytes(8)))[0] & 4)
                    if inside != now_in: hp_route(inside)
                    now_in = None; sock.inside = inside   # (known once: from here the events say)
            # (0.3.6: the route, speaker switch and volume are set, the headphones' state included: the power-on landing sound,
            # which waited for this marker until 0.3.10, now writes it itself when it has set them: this is for a start with no such sound)
            if not os.path.exists('/run/r36-audio-ready'):
                try: write('/run/r36-audio-ready', '%.2f s since power-on\n' % float(open('/proc/uptime').read().split()[0]))
                except (OSError, ValueError): pass
        r, _, _ = select.select(list(fds), [], [], .05 if held or dirty or fn or going or start or power or sock.want is not None else 1)
        for f in r:
            try: data = os.read(f, 24 * 64)
            except BlockingIOError: continue
            except OSError: os.close(f); fds.pop(f); continue
            for i in range(0, len(data) - 23, 24):
                _, _, t, c, v = struct.unpack('qqHHi', data[i:i + 24])
                if t == 5 and c == 2: sock.event(bool(v), time.time()); continue
                if t != 1 or v == 2: continue
                if RAW is not None:   # (dark from here: this press only brings the picture back)
                    if v: light(True)
                    start = power = 0; continue
                if c == 315: start = time.time() if v else 0
                if c == 116:
                    if v: power = time.time()
                    elif power: power = 0; hung() and light(False)
                    continue
                if c == 316:
                    if v: fn, alone = time.time(), True
                    else: fn = 0
                    continue
                if fn: alone = False
                if c in (114, 115) or (fn and c in (544, 545)):
                    up = c in (115, 544)
                    if not v: held = 0; continue
                    if os.path.exists('/run/ultra-screen-off'):   # (25 Dec 2026: the screen is off: this press only brings it back, ultra_settings.mjs looks for this file)
                        try: write('/run/ultra-wake', '1')
                        except OSError: pass
                        continue
                    if fn: bl(cfg['brightness'] + (10 if up else -10)); dirty = time.time()
                    else: held = 1 if up else -1; vol(cfg['volume'] + 6 * held); rep = time.time() + .35; dirty = time.time()
        now = time.time(); sock.tick(now); charge_tick(now)
        if fn and alone and now - fn > 2 and not going:
            g = game_pid()
            if g: alone = False; going = leave(g)
        if start and now - start > 1.5 and not going:
            g = game_pid()
            if g and g == hung(): start = 0; going = leave(g)
        if power and now - power > 1:
            g = hung()
            if g: power = 0; power_off(g)
        if going and now > going[2]: end_game(going); going = None
        if held and now > rep: vol(cfg['volume'] + 6 * held); rep = now + .12; dirty = now
        if dirty and now - dirty > 1.5: dirty = 0; save()
if __name__ == '__main__':
    try: main()
    finally: restore()   # a crash too: the charger is never left off or slowed
