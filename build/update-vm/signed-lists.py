# Checked-against: build/sign-update.sh (the manifest names the bundle's sum), build/bundle-parts.py (the bundle is one tar in pieces), update-vm-written.py. 25 Dec 2026.
#   python3 -I signed-lists.py OUT NAME=FOLDER...      FOLDER: manifest.json and bundle.tar.zst as signed. OUT/VERSION@NAME.json: every file, folder and link of it with its sum, mode and target, read from the bundle after the bundle's own sum was found right
import hashlib, io, json, pathlib, subprocess, sys, tarfile
out = pathlib.Path(sys.argv[1]); out.mkdir()
for a in sys.argv[2:]:
    n, d = a.split('=', 1); d = pathlib.Path(d); m = json.loads((d / 'manifest.json').read_text(encoding='utf-8')); raw = (d / 'bundle.tar.zst').read_bytes()
    assert hashlib.sha256(raw).hexdigest() == m['sha256'], 'not as signed: ' + a
    tar = subprocess.run(['zstd', '-dcq'], input=raw, stdout=subprocess.PIPE, check=True).stdout; o = []; texts = {}
    with tarfile.open(fileobj=io.BytesIO(tar), mode='r:') as t:
        for x in t:
            p = x.name[2:] if x.name.startswith('./') else x.name
            if p in ('', '.'): continue
            if p in ('etc/r36/device.json', 'opt/ultra-device.json'): texts[p] = t.extractfile(x).read().decode()   # (the two the console adds a word to at a start: compared by what they say)
            o.append([p, 'f' if x.isreg() else 'l' if x.issym() else 'd', x.mode & 0o7777, hashlib.sha256(t.extractfile(x).read()).hexdigest() if x.isreg() else x.linkname if x.issym() else ''])
    (out / (m['version'] + '@' + n + '.json')).write_text(json.dumps({'entries': o, 'texts': texts})); print(m['version'], n, len(o), 'entries')
