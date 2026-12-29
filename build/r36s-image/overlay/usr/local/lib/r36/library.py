#!/usr/bin/python3
# One library of the card's media (/games/{Movies,Music,Photos,Screenshots}) and the same folders on External storage.
# GET /library?kind=music  GET /external  POST /eject   on 127.0.0.1:8738. The index is also kept in /run/r36-library/index.json.
# Rescans only when a folder's mtime, the external mount or the games drive's being here changes, checked at each question and every 5 s (a few stat calls; idle CPU ~0).
# POST /remove {path} -> {ok, token, freed}: the file (and a .srt/.ass/.vtt of the same name) moves to <drive>/.trash/<token>/ with
#   .orig.json; only a file inside a drive's Movies/Music/Photos/Screenshots. POST /restore {token} -> {ok, path} puts it back.
#   .trash is never indexed and is emptied when this service starts (the next boot). link.mjs DELETE /v1/media writes the same layout.
# (20 Dec 2026) STARTED WHEN SOMEBODY ASKS: systemd holds the door (r36-library.socket) and starts this at the first question; after IDLE seconds
# with none it ends, and the next question starts it again (a question that comes while it ends waits at the door). It was 10 MB always there for
# a page seldom open. The first answer waits for the first scan. The list is also kept on the card (KEEP), so Media shows the last one at once.
# (25 Dec 2026) WHILE A COMPUTER HAS THE GAMES DRIVE its folders are not looked into. /games is an empty folder then, and "no films" was written over the good list, the copy on the card too: a child read
# "No movies yet" with every film on the drive. What the drive held stays in the list until it is back, and every question looks first whether something changed, so the first answer after that is the whole list.
#   library.py tidy    empties the bins once for this start (r36-library-tidy.service, only when there is one)
import json, os, re, hashlib, shutil, secrets, socket, subprocess, sys, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

CARD = os.environ.get('R36_DRIVE', '/games'); EXT = os.environ.get('R36_EXTERNAL', '/media/external')
STATE = os.environ.get('R36_EXTERNAL_STATE', '/run/r36-external'); OUT = os.environ.get('R36_LIBRARY', '/run/r36-library')
PORT = int(os.environ.get('R36_LIBRARY_PORT', '8738')); KINDS = ('movies', 'music', 'photos', 'screenshots')
DIRS = {'movies': 'Movies', 'music': 'Music', 'photos': 'Photos', 'screenshots': 'Screenshots'}   # (the folder of each kind on a drive)
# (FAT and exFAT drives ignore case; a case-sensitive drive with the older lower-case folder is read too)
kdir = lambda root, k: os.path.join(root, DIRS[k]) if os.path.isdir(os.path.join(root, DIRS[k])) or not os.path.isdir(os.path.join(root, k)) else os.path.join(root, k)
EXTS = {'movies': ('.mp4', '.mkv', '.webm', '.avi', '.mov'), 'music': ('.mp3', '.ogg', '.flac', '.wav', '.m4a', '.opus'),
        'photos': ('.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp'), 'screenshots': ('.png', '.jpg', '.jpeg', '.mp4', '.webm')}
KEEP = os.environ.get('R36_LIBRARY_KEEP', '/var/cache/r36/library-index.json'); IDLE = float(os.environ.get('R36_LIBRARY_IDLE', '120'))
lock = threading.Lock(); index = []; asked = time.monotonic(); busy = 0; looking = threading.Lock(); last = None
AWAY = os.environ.get('R36_DRIVE_AWAY', '/run/r36-usb-drive'); FSTAB = os.environ.get('R36_FSTAB', '/etc/fstab')

def card_here():
    """False while a computer has the games drive (usb-drive.sh marks it), or while a drive that belongs on CARD is not mounted there"""
    if os.path.exists(AWAY): return False
    if os.path.ismount(CARD): return True
    try:
        with open(FSTAB) as fh: return not any(l.split()[1:2] == [CARD] for l in fh if not l.startswith('#'))
    except OSError: return True

def ext_mounted():  # R36_EXTERNAL_FAKE=1: a test tree stands in for the mounted card
    if os.environ.get('R36_EXTERNAL_FAKE') == '1': return os.path.exists(os.path.join(EXT, '.mounted'))
    return os.path.ismount(EXT)

def roots():
    return ([('card', CARD)] if card_here() else []) + ([('external', EXT)] if ext_mounted() else [])

def signature():
    sig = [ext_mounted(), card_here()]
    for _, root in roots():
        for k in KINDS:
            for d, _, _ in os.walk(kdir(root, k)):
                try: sig.append((d, os.stat(d).st_mtime_ns))
                except OSError: pass
    return sig

def credits(d):  # a folder's .credits.json {"<file name>": "<who made it, licence>"}: the credit line the Media list shows under the item
    try:
        with open(os.path.join(d, '.credits.json'), encoding='utf-8') as fh: c = json.load(fh)
        return c if isinstance(c, dict) else {}
    except (OSError, ValueError): return {}

def known():  # what the card's drive held when it was last here
    for l in (index, *(OUT + '/index.json', KEEP)):
        try:
            if isinstance(l, str):
                with open(l, encoding='utf-8') as fh: l = json.load(fh)
            l = [i for i in l if i.get('source') == 'card']
            if l: return l
        except (OSError, ValueError, AttributeError, TypeError): pass
    return []

def scan():
    items = []; here = roots()
    for src, root in here:
        for k in KINDS:
            for d, ds, files in os.walk(kdir(root, k)):
                ds[:] = [x for x in ds if not x.startswith('.')]   # (never .trash or other hidden folders)
                cr = credits(d)
                for f in files:
                    if f.startswith('.') or not f.lower().endswith(EXTS[k]): continue
                    p = os.path.join(d, f)
                    try: st = os.stat(p)
                    except OSError: continue
                    items.append({'id': hashlib.sha1(p.encode()).hexdigest()[:12], 'title': os.path.splitext(f)[0], 'path': p,
                                  'kind': k, 'size': st.st_size, 'mtime': int(st.st_mtime), 'source': src, 'credit': str(cr.get(f, ''))})
    if ('card', CARD) not in here or not card_here(): items = [i for i in items if i['source'] != 'card'] + known()   # (away, or it left while it was read)
    items.sort(key=lambda i: (i['kind'], i['title'].lower()))
    os.makedirs(OUT, exist_ok=True)
    with open(OUT + '/index.json.tmp', 'w') as fh: json.dump(items, fh)
    os.replace(OUT + '/index.json.tmp', OUT + '/index.json')
    try:   # (the copy on the card: written only when it says something new)
        with open(KEEP, encoding='utf-8') as fh: same = json.load(fh) == items
    except (OSError, ValueError): same = False
    if not same:
        try:
            os.makedirs(os.path.dirname(KEEP), exist_ok=True)
            with open(KEEP + '.tmp', 'w', encoding='utf-8') as fh: json.dump(items, fh)
            os.replace(KEEP + '.tmp', KEEP)
        except OSError: pass
    return items

TRASH = '.trash'; SUBS = ('.srt', '.ass', '.vtt')

def refresh():
    global index
    with looking:
        items = scan()
        with lock: index = items

def media_root(p, must_exist=True):
    """the drive root when p is a file inside one of its media folders (real paths, no links out), else None"""
    if not isinstance(p, str) or not p or '\x00' in p: return None
    rp = os.path.realpath(p)
    if must_exist and not os.path.isfile(rp): return None
    for _, root in roots():
        for k in KINDS:
            d = os.path.realpath(kdir(root, k))
            if rp.startswith(d + os.sep) and not any(x.startswith('.') for x in os.path.relpath(rp, d).split(os.sep)): return os.path.realpath(root)
    return None

def soft_remove(p):
    root = media_root(p)
    if not root: return 400, {'ok': False, 'error': 'not a media file'}
    rp = os.path.realpath(p); stem = os.path.splitext(rp)[0]
    files = [rp] + [stem + e for e in SUBS if os.path.isfile(stem + e)]
    token = secrets.token_hex(8); td = os.path.join(root, TRASH, token); os.makedirs(td)
    size = os.path.getsize(rp); moved = []
    try:
        for f in files: os.rename(f, os.path.join(td, os.path.basename(f))); moved.append([os.path.basename(f), f])
    except OSError as e:
        for n, f in moved: os.rename(os.path.join(td, n), f)
        shutil.rmtree(td, ignore_errors=True); return 409, {'ok': False, 'error': str(e)}
    with open(os.path.join(td, '.orig.json'), 'w') as fh: json.dump({'files': moved, 'size': size, 'at': int(time.time() * 1000)}, fh)
    refresh(); return 200, {'ok': True, 'token': token, 'freed': size}

def restore(token):
    if not isinstance(token, str) or not re.fullmatch(r'[0-9a-f]{16}', token): return 400, {'ok': False, 'error': 'bad token'}
    for _, root in roots():
        td = os.path.join(root, TRASH, token)
        if not os.path.isdir(td): continue
        try:
            with open(os.path.join(td, '.orig.json')) as fh: files = json.load(fh)['files']
        except (OSError, ValueError, KeyError): return 409, {'ok': False, 'error': 'no record'}
        for n, f in files:   # each back to where it was, only inside the media folders and never over a file
            if '/' in n or n.startswith('.') or not media_root(os.path.join(os.path.dirname(f), 'x'), must_exist=False) or os.path.exists(f):
                return 409, {'ok': False, 'error': 'cannot put back'}
        for n, f in files: os.makedirs(os.path.dirname(f), exist_ok=True); os.rename(os.path.join(td, n), f)
        shutil.rmtree(td, ignore_errors=True); refresh(); return 200, {'ok': True, 'path': files[0][1]}
    return 404, {'ok': False, 'error': 'gone'}

def gone(token):   # (26 Dec 2026) Undo is over: what that one Remove took off goes out of the bin now, so that its room is free at once and not at the next start
    if not isinstance(token, str) or not re.fullmatch(r'[0-9a-f]{16}', token): return 400, {'ok': False, 'error': 'bad token'}
    for _, root in roots(): shutil.rmtree(os.path.join(root, TRASH, token), ignore_errors=True)
    return 200, {'ok': True}

def purge():   # the next boot: what was removed is gone for good. Once for each start of the console (the mark is in /run), never when this program comes back: Undo must still work
    os.makedirs(OUT, exist_ok=True)
    try: os.close(os.open(OUT + '/tidied', os.O_CREAT | os.O_EXCL))
    except FileExistsError: return
    for _, root in roots(): shutil.rmtree(os.path.join(root, TRASH), ignore_errors=True)

def external():
    try:
        with open(STATE) as fh: return json.load(fh)
    except (OSError, ValueError): return {'mounted': ext_mounted(), 'label': '', 'free': 0}

def look():  # read again only when something changed (a few stat calls)
    global index, last
    with looking:
        s = signature()
        if s == last: return
        items = scan()
        with lock: index = items
        last = s

def watch():
    while True:
        try: look()
        except OSError: pass
        time.sleep(5)

class H(BaseHTTPRequestHandler):
    def handle(self):   # (an answer still being given is not idle)
        global busy, asked
        with lock: busy += 1
        try: super().handle()
        finally:
            with lock: busy -= 1; asked = time.monotonic()
    def send(self, code, body):
        b = json.dumps(body).encode(); self.send_response(code)
        self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_GET(self):
        u = urlparse(self.path); k = parse_qs(u.query).get('kind', [None])[0]
        if u.path == '/library':
            look()
            with lock: items = list(index)
            self.send(200, [i for i in items if not k or i['kind'] == k])
        elif u.path == '/external': self.send(200, external())
        else: self.send(404, {'error': 'not found'})
    def do_POST(self):
        u = urlparse(self.path).path
        if u in ('/remove', '/restore', '/gone'):
            try: n = int(self.headers.get('Content-Length') or 0); j = json.loads(self.rfile.read(n) if 0 < n <= 65536 else b'{}')
            except ValueError: j = {}
            if not isinstance(j, dict): j = {}
            return self.send(*(soft_remove(j.get('path')) if u == '/remove' else (gone if u == '/gone' else restore)(j.get('token'))))
        if u != '/eject': return self.send(404, {'error': 'not found'})
        r = subprocess.run([os.environ.get('R36_EJECT', '/usr/local/bin/r36-eject')], capture_output=True, text=True)
        self.send(200 if r.returncode == 0 else 409, {'ok': r.returncode == 0, 'message': r.stdout.strip(), **external()})
    def log_message(self, *a): pass

def serve():
    global asked
    given = os.environ.get('LISTEN_FDS') == '1' and os.environ.get('LISTEN_PID') in (None, str(os.getpid())); s = ThreadingHTTPServer(('127.0.0.1', PORT), H, bind_and_activate=not given); s.daemon_threads = True
    if given: s.socket.close(); s.socket = socket.socket(fileno=3); s.server_address = s.socket.getsockname(); s.timeout = min(1, IDLE)   # (3: the door systemd holds open)
    asked = time.monotonic(); threading.Thread(target=watch, daemon=True).start()
    if not given: s.serve_forever()
    while True:
        s.handle_request()
        with lock: idle = busy == 0 and time.monotonic() - asked > IDLE
        if idle: return

if __name__ == '__main__':
    purge()
    if sys.argv[1:] != ['tidy']: serve()
