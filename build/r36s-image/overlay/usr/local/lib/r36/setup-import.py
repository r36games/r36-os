#!/usr/bin/python3
# THE CARD'S OWN SETUP (0.3.2, 16 Dec 2026): the desktop app's Make a card writes BOOT/r36-setup.json (format agreed with the desktop
# card maker, version 1):
#   {"version": 1, "name": "My R36S", "console": "r36s"|"ultra", "profile": "everyone"|"kids", "kids": {"pin": "4821"}|null,
#    "language": "en"|"es-419", "wifi": {"ssid", "psk", "country", "timezone", "hidden"}|null, "made_by", "made_at",
#    "timezone": "Australia/Sydney", "utc_time": <epoch s or ms, or ISO 8601>}   (0.3.7: the time, set when the card is made)
#    "ask": true   (0.3.10: what is here is used, and the console still asks its first-start questions. Without it, it asks none. BOOT/r36-setup-reads.json says which of these words a card knows)
#    "kids": {"pin": "4821"} with no "profile"   (0.3.14, the word "pin": a new PIN and nothing else, Kids stays on or off as it is)
# Read once at start, before the menu: Wi-Fi goes through wifi-import.py (the same code as BOOT/r36-wifi.json: WPA key, country,
# time zone), the language into BOOT/r36-settings.json (read by the runtime's lang fromCard), "kids" turns Kids on with
# its PIN (state/profiles.json, the hash settings/profiles.mjs checks), the name into /etc/r36/name and the
# host name. Then /var/lib/r36/setup-from-card.json says it was applied (the home skips its first-start questions) and the file
# becomes BOOT/r36-setup.done without the password or the PIN. Unknown keys are ignored; a higher version is read for the keys known.
# Kids (25 Dec 2026) is one switch: on, with this PIN when it is 4 to 8 digits. Without a good one the PIN there is stays, and 0000 counts where none ever was. No player is made or changed.
import hashlib, json, os, re, secrets, subprocess, sys
BOOT = os.environ.get('R36_BOOT', '/boot/firmware'); SRC = BOOT + '/r36-setup.json'; DONE = BOOT + '/r36-setup.done'
STATE = os.environ.get('R36_STATE', '/opt/r36/state'); MARK = os.environ.get('R36_SETUP_MARK', '/var/lib/r36/setup-from-card.json')
ETC = os.environ.get('R36_ETC', '/etc'); LIB = os.path.dirname(os.path.abspath(__file__))

def wipe(p):
    try:
        n = os.path.getsize(p)
        with open(p, 'r+b') as f: f.write(b'\0' * n); f.flush(); os.fsync(f.fileno())
    except OSError: pass
    try: os.remove(p)
    except OSError: pass

def write(p, text, mode=0o644):
    os.makedirs(os.path.dirname(p), exist_ok=True); t = p + '.new'
    fd = os.open(t, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, mode)
    with os.fdopen(fd, 'w', encoding='utf-8') as f: f.write(text); f.flush(); os.fsync(f.fileno())
    os.replace(t, p)

def main():
    if not os.path.exists(SRC): return 0
    try: d = json.load(open(SRC, encoding='utf-8-sig'))
    except Exception: print('r36 setup: the setup file on the card could not be read; set up on the console instead'); wipe(SRC); return 0
    if not isinstance(d, dict): d = {}
    done = []; refused = None
    w = d.get('wifi')
    if isinstance(w, dict) and w.get('ssid'):
        tmp = os.environ.get('R36_RUN', '/run') + '/r36-setup-wifi.json'; write(tmp, json.dumps(w), 0o600)
        r = subprocess.run([sys.executable, LIB + '/wifi-import.py'], env=dict(os.environ, R36_WIFI_FILE=tmp), capture_output=True, text=True, timeout=60)
        if os.path.exists(tmp): wipe(tmp)
        print((r.stdout or '').strip()); done.append('wifi')
    # (0.3.7) THE TIME, set when the card is made: "timezone" (IANA) and "utc_time" at the top of the file (the desktop app 1.0.6), after
    # the Wi-Fi block so this time zone wins over the older wifi.timezone; timeset.py seeds the clock (forward only) and the RTC
    targs = []
    if d.get('timezone'): targs += ['--timezone', str(d.get('timezone'))]
    if d.get('utc_time') not in (None, ''): targs += ['--utc_time', str(d.get('utc_time'))]
    if targs:
        r = subprocess.run([sys.executable, LIB + '/timeset.py'] + targs, capture_output=True, text=True, timeout=30)
        print((r.stdout or '').strip()); done.append('time' if r.returncode == 0 else 'time (partly)')
    lang = str(d.get('language') or '')
    if re.fullmatch(r'[a-z]{2}(-[A-Za-z0-9]{2,3})?', lang): write(BOOT + '/r36-settings.json', json.dumps({'language': lang}) + '\n'); done.append('language')
    on = d.get('profile') == 'kids'; only = d.get('profile') is None and isinstance(d.get('kids'), dict) and d['kids'].get('pin') is not None   # (only: the PIN alone)
    if on or only:
        raw = (d.get('kids') or {}).get('pin') if isinstance(d.get('kids'), dict) else None; pin = '' if raw is None else str(raw).strip()
        if pin and not re.fullmatch(r'[0-9]{4,8}', pin): refused = 'pin'; pin = ''
        pf = STATE + '/profiles.json'; f = {}
        for p in (pf, pf + '.good'):   # (settings/profiles.mjs keeps two copies; a damaged one is passed over, so nobody's player is lost)
            try: f = json.load(open(p))
            except Exception: f = {}
            if isinstance(f, dict) and isinstance(f.get('list'), list) and f.get('list'): break
            f = {}
        if not f.get('list') and only and os.path.exists(pf + '.haskid'): f['kids'] = True   # (both copies gone on a console where Kids was on: it stays on)
        if not f.get('list'): f['list'] = [{'id': 'p1', 'name': 'PLAYER 1', 'colour': '#ffcf5a'}]   # (a new card, or both copies gone)
        if on: f['kids'] = True
        f.setdefault('active', f['list'][0].get('id')); f.setdefault('pin', None)
        if pin: salt = secrets.token_hex(8); f['pin'] = {'salt': salt, 'hash': hashlib.sha256((salt + ':' + pin).encode()).hexdigest()}
        if on or pin:
            for p in (pf, pf + '.good'): write(p, json.dumps(f, indent=1), 0o600)
        if pin:   # (a new PIN: the wait after wrong tries at the old one ends with it)
            try: os.remove(pf + '.tries')
            except OSError: pass
        if on: write(pf + '.haskid', '1'); done.append('kids' + (' with PIN' if pin else ''))
        elif pin: done.append('PIN')
    name = re.sub(r'[\x00-\x1f]', '', str(d.get('name') or '')).strip()[:32]
    if name:
        write(ETC + '/r36/name', name + '\n')
        host = re.sub(r'-+', '-', re.sub(r'[^a-z0-9-]', '-', name.lower())).strip('-')[:32] or 'r36games'
        write(ETC + '/hostname', host + '\n')
        try: subprocess.run(['hostname', host], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=5)
        except Exception: pass
        done.append('name')
    # A FILE WITH A NEW PIN AND NOTHING ELSE is no setup: the first start's questions, and what the card's own setup left behind (the mark, the done file), stay as they are. Only how the PIN went is added to the done file, for the app
    if only and not [k for k, v in d.items() if v is not None and k not in ('version', 'kids', 'new_pin', 'made_by', 'made_at')]:
        try: old = json.load(open(DONE, encoding='utf-8'))
        except Exception: old = {}
        if not isinstance(old, dict): old = {}
        a = [x for x in (old.get('applied') if isinstance(old.get('applied'), list) else []) if x != 'PIN']; old.pop('refused', None); old.pop('new_pin', None)
        if d.get('new_pin') is not None: old['new_pin'] = d['new_pin']
        if refused: old['refused'] = refused
        old['applied'] = a + done; write(DONE, json.dumps(old, indent=1) + '\n')
        print('r36 setup: applied from the card: ' + (', '.join(done) or 'nothing')); return 0
    write(MARK, json.dumps({'applied': done, 'profile': d.get('profile') or 'everyone', 'language': lang or None, 'name': name or None, 'made_by': d.get('made_by'), **({'ask': True} if d.get('ask') is True else {}), **({'refused': refused} if refused else {})}) + '\n')
    keep = {k: v for k, v in d.items() if k not in ('wifi', 'kids')}
    if isinstance(w, dict): keep['wifi'] = {k: v for k, v in w.items() if k != 'psk'}
    if refused: keep['refused'] = refused
    keep['applied'] = done; write(DONE, json.dumps(keep, indent=1) + '\n')
    print('r36 setup: applied from the card: ' + (', '.join(done) or 'nothing'))
    return 0

try: rc = main()
except Exception as e: print('r36 setup: could not apply the setup from the card (%s)' % type(e).__name__); rc = 0
finally:
    if os.path.exists(SRC): wipe(SRC)   # (the password and the PIN never stay on the card)
sys.exit(rc)
