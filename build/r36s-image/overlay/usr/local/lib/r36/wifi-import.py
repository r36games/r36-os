#!/usr/bin/python3
# WI-FI FROM THE CARD (like Raspberry Pi Imager): the desktop app's Make a card can write BOOT/r36-wifi.json
#   {"ssid": "...", "psk": "...", "country": "AU", "timezone": "Australia/Sydney", "hidden": false}
# At start this adds the network to the saved Wi-Fi (/var/lib/r36/wpa.conf, the file r36-wifi@ and r36-ultra-wifi use),
# sets the regulatory country and the time zone, then overwrites the file and removes it. The password is stored only as
# its WPA key (PBKDF2), never in plain text, and is never printed or logged. Language stays in BOOT/r36-settings.json.
import hashlib, json, os, re, subprocess, sys, time
SRC = os.environ.get('R36_WIFI_FILE', '/boot/firmware/r36-wifi.json')
CONF = os.environ.get('R36_WPA_CONF', '/var/lib/r36/wpa.conf')
TEMPLATE = '/etc/wpa_supplicant/wpa_supplicant-r36.conf'
ROOT = os.environ.get('R36_ROOT', '')            # (tests: a fake root for /etc/localtime)

def wipe(p):
    try:
        n = os.path.getsize(p)
        with open(p, 'r+b') as f: f.write(b'\0' * n); f.flush(); os.fsync(f.fileno())
    except OSError: pass
    try: os.remove(p)
    except OSError: pass
    try: os.sync()
    except Exception: pass

def main():
    if not os.path.exists(SRC): return 0
    try: d = json.load(open(SRC, encoding='utf-8-sig'))
    except Exception: print('r36 wifi: the Wi-Fi file on the card could not be read; removed'); wipe(SRC); return 0
    wipe(SRC)
    try: ssid, country, tz = save(d)
    except ValueError as e: print('r36 wifi: %s; removed' % e); return 0
    # (16 Dec: the first start reads this and waits for the network instead of listing networks; the name only, never the password,
    # and only until the console is switched off: /run is memory)
    try: open(os.environ.get('R36_WIFI_MARK', '/run/r36-wifi-from-card'), 'w').write(ssid + '\n')
    except OSError: pass
    print('r36 wifi: network added from the card%s%s' % (', country ' + country if country else '', ', time zone ' + tz if tz else ''))
    return 0

def read_conf():
    return open(CONF).read() if os.path.exists(CONF) else (open(TEMPLATE).read() if os.path.exists(TEMPLATE) else 'ctrl_interface=DIR=/run/wpa_supplicant GROUP=root\nupdate_config=1\n')

def write_conf(new):
    os.makedirs(os.path.dirname(CONF), exist_ok=True); tmp = CONF + '.new'
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, 'w') as f: f.write(new); f.flush(); os.fsync(f.fileno())
    os.replace(tmp, CONF)

def others(conf, ssid):
    # every saved network except this one, and the text before the first network
    hx = ssid.encode().hex(); blocks = re.split(r'(?ms)^network=\{.*?^\}\n?', conf)
    kept = [m for m in re.findall(r'(?ms)^network=\{.*?^\}\n?', conf) if ('ssid=%s\n' % hx) not in m and ('ssid="%s"\n' % ssid) not in m]
    return (blocks[0] if blocks else conf), kept

def forget(ssid):
    if not 1 <= len(ssid.encode()) <= 32: raise ValueError('network name has the wrong length')
    head, kept = others(read_conf(), ssid); write_conf(head.rstrip('\n') + '\n' + ''.join(kept))

def save(d):
    # The one way a network from the desktop app is saved, at first start (BOOT/r36-wifi.json) and live (GAMES/.r36/wifi-request.json).
    # Returns (ssid, country or '', time zone or ''); ValueError with plain words when the request is wrong.
    ssid = str(d.get('ssid') or ''); psk = str(d.get('psk') or ''); country = str(d.get('country') or '').upper()
    tz = str(d.get('timezone') or ''); hidden = bool(d.get('hidden'))
    ok = 1 <= len(ssid.encode()) <= 32 and (psk == '' or 8 <= len(psk) <= 63 or re.fullmatch(r'[0-9a-fA-F]{64}', psk))
    if not ok: raise ValueError('network name or password has the wrong length')
    conf = read_conf()
    if re.fullmatch(r'[A-Z]{2}', country):
        conf = re.sub(r'(?m)^country=.*\n?', '', conf); conf = conf.rstrip('\n') + '\n'
        conf = conf.replace('update_config=1\n', 'update_config=1\ncountry=%s\n' % country, 1) if 'update_config=1\n' in conf else 'country=%s\n' % country + conf
        try: subprocess.run(['iw', 'reg', 'set', country], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=10)
        except Exception: pass
    head, kept = others(conf, ssid); hx = ssid.encode().hex()
    key = psk.lower() if len(psk) == 64 else (hashlib.pbkdf2_hmac('sha1', psk.encode(), ssid.encode(), 4096, 32).hex() if psk else '')
    # WPA3 and protected management frames (ROCKNIX connman 0004-0006, GPL-2.0, the idea only: a WPA3/SAE router must be joinable,
    # and PMF on when the router offers it). SAE needs the password itself, so a password goes in as written (the file is root only,
    # 0600, as Settings > Wi-Fi saves it); a 64-hex key can only do WPA2, with PMF.
    sec = ('\tpsk="%s"\n\tkey_mgmt=WPA-PSK WPA-PSK-SHA256 SAE\n\tieee80211w=1\n' % psk if psk and len(psk) < 64 and '\n' not in psk and '"' not in psk
           else '\tpsk=%s\n\tkey_mgmt=WPA-PSK WPA-PSK-SHA256\n\tieee80211w=1\n' % key if key else '\tkey_mgmt=NONE\n')
    net = 'network={\n\tssid=%s\n' % hx + sec + ('\tscan_ssid=1\n' if hidden else '') + '\tpriority=10\n}\n'
    write_conf(head.rstrip('\n') + '\n' + ''.join(kept) + net)
    if tz and re.fullmatch(r'[A-Za-z0-9_+\-]+(/[A-Za-z0-9_+\-]+)*', tz) and os.path.exists(ROOT + '/usr/share/zoneinfo/' + tz):
        lt = ROOT + '/etc/localtime'
        try: os.remove(lt)
        except OSError: pass
        os.symlink('/usr/share/zoneinfo/' + tz, lt); open(ROOT + '/etc/timezone', 'w').write(tz + '\n')
    else: tz = ''
    return ssid, (country if re.fullmatch(r'[A-Z]{2}', country) else ''), tz

# ---- LIVE (docs/wifi-over-usb.md): the desktop app writes GAMES/.r36/wifi-request.json while the computer has the drive; when the
# computer lets go (eject or unplug) usb-drive.sh takes the drive back and runs this with --live before it can hand the drive out again,
# and once at its own start. The request is read, wiped, saved or forgotten as above, joined the way Settings > Wi-Fi joins (wpa_cli),
# and GAMES/.r36/wifi-status.json says what happened. The password is never in the status, a log or a message. ----
GAMES = os.environ.get('R36_GAMES', '/games')
REQS = [GAMES + '/.r36/wifi-request.json', GAMES + '/r36-wifi.json']
STATUS = GAMES + '/.r36/wifi-status.json'

def wpa(i, *a):
    try: return subprocess.run(['wpa_cli', '-i', i] + list(a), capture_output=True, text=True, timeout=10).stdout
    except Exception: return ''

def radio():
    if os.environ.get("R36_WLAN"): return os.environ["R36_WLAN"]   # (tests)
    for n in sorted(os.listdir('/sys/class/net')) if os.path.isdir('/sys/class/net') else []:
        if os.path.isdir('/sys/class/net/%s/wireless' % n): return n
    return ''

def field(st, k):
    m = re.search(r'(?m)^%s=(.*)$' % k, st); return m.group(1) if m else ''

def join(ssid, had_psk):
    # (the same steps and the same verdicts as Settings > Wi-Fi, ultra_settings.mjs WPA_JOIN: select, 25 s for COMPLETED,
    # a handshake seen or TEMP-DISABLED with a password means the password is wrong)
    i = radio(); n = 0
    while i and n < 15 and 'wpa_state=' not in wpa(i, 'status'): time.sleep(1); n += 1; i = radio()
    if not i or 'wpa_state=' not in wpa(i, 'status'): return 'failed', '', 'Saved. Wi-Fi is off on the console; it joins when Wi-Fi is on'
    wpa(i, 'reconfigure'); time.sleep(1)
    nid = next((l.split('\t')[0] for l in wpa(i, 'list_networks').splitlines()[1:] if l.split('\t')[1:2] == [ssid]), '')
    if not nid: return 'failed', '', 'Could not join'
    wpa(i, 'select_network', nid); hs = False
    for _ in range(25):
        time.sleep(1); st = wpa(i, 'status')
        if re.search(r'(?m)^wpa_state=(4WAY|GROUP)_HANDSHAKE', st): hs = True
        if 'wpa_state=COMPLETED' in st and field(st, 'ssid') == ssid:
            wpa(i, 'enable_network', 'all'); ip = ''
            for _ in range(15):
                ip = field(wpa(i, 'status'), 'ip_address')
                if ip: break
                time.sleep(1)
            return 'connected', ip, '' if ip else 'Joined, but the network gave no address'
    fl = next((l.split('\t')[3] for l in wpa(i, 'list_networks').splitlines()[1:] if l.split('\t')[0] == nid and len(l.split('\t')) > 3), '')
    seen = any(l.split('\t')[4:5] == [ssid] for l in wpa(i, 'scan_results').splitlines()[1:])
    wpa(i, 'enable_network', 'all')
    if had_psk and (hs or 'TEMP-DISABLED' in fl): return 'failed', '', 'Wrong password'
    if not seen: return 'failed', '', 'Network not found (this console uses 2.4 GHz only)'
    return 'failed', '', 'Could not join'

def status(d):
    # only onto the console's own mount of the drive, never while the computer has it
    if os.path.exists('/run/r36-usb-drive') or ('R36_GAMES' not in os.environ and subprocess.run(['mountpoint', '-q', GAMES]).returncode != 0): return
    os.makedirs(os.path.dirname(STATUS), exist_ok=True); tmp = STATUS + '.new'
    with open(tmp, 'w') as f: json.dump(d, f); f.flush(); os.fsync(f.fileno())
    os.replace(tmp, STATUS); os.sync()

def live():
    src = next((p for p in REQS if os.path.exists(p)), '')
    if not src: return 0
    try: d = json.load(open(src, encoding='utf-8-sig'))
    except Exception: d = None
    for p in REQS: wipe(p)
    if not isinstance(d, dict): status({'id': '', 'state': 'failed', 'ssid': '', 'ip': '', 'error': 'The Wi-Fi request could not be read', 'at': int(time.time())}); return 0
    rid = str(d.get('id') or '')[:64]; ssid = str(d.get('ssid') or ''); out = {'id': rid, 'ssid': ssid, 'ip': '', 'error': ''}
    try:
        if d.get('action') == 'forget':
            forget(ssid); i = radio(); i and wpa(i, 'reconfigure'); out['state'] = 'forgotten'
        else:
            before = read_conf() if os.path.exists(CONF) else None
            save(d); state, ip, err = join(ssid, bool(d.get('psk')))
            if state == 'failed' and err in ('Wrong password', 'Network not found (this console uses 2.4 GHz only)', 'Could not join'):
                # a network that did not join is not kept, as in Settings; the networks known before stay
                if before is not None: write_conf(before)
                else: forget(ssid)
                i = radio(); i and (wpa(i, 'reconfigure'), wpa(i, 'enable_network', 'all'))
            out.update(state=state, ip=ip, error=err)
    except ValueError as e: out.update(state='failed', error=str(e)[0].upper() + str(e)[1:])
    out['at'] = int(time.time()); status(out)
    print('r36 wifi: request from the desktop app: %s' % out['state'])
    return 0

try: rc = live() if '--live' in sys.argv[1:] else main()
except Exception as e:
    print('r36 wifi: could not add the network from the desktop app (%s); file removed' % type(e).__name__); rc = 0
finally:
    for p in (REQS if '--live' in sys.argv[1:] else [SRC]):
        if os.path.exists(p): wipe(p)   # (never leave the password on the drive or the card, whatever happened)
sys.exit(rc)
