# Checked-against: build/bundle-parts.py (the list of pieces: gzip JSON {parts: [{at, size, sha256, has}]}, named in the signed manifest), ultra_update.mjs partsPlan and partsLay, update-vm-runs.sh badsig. 25 Dec 2026.
#   python3 -I bad-feeds.py D GOOD OTHER      D: the runs' folder; GOOD: the feed that is right (feed-2); OTHER: the one signed with another key. Makes D/feed-bad-other, -text, -pieces, -list, -one and says what is wrong with each
import gzip, hashlib, json, pathlib, shutil, sys
D, good, other = pathlib.Path(sys.argv[1]), sys.argv[2], sys.argv[3]; shutil.copytree(D / other, D / 'feed-bad-other', copy_function=shutil.copy)
def make(n):
    shutil.copytree(D / good, D / ('feed-bad-' + n), copy_function=shutil.copy); r = D / ('feed-bad-' + n) / 'r36-ultra'; v = r / (r / 'LATEST').read_text().split()[0]; return v / 'manifest.json', v / 'bundle.tar.zst'
m, b = make('text'); s = m.read_text(encoding='utf-8'); t = s.replace('"min_from":"0.3.6.2"', '"min_from":"0.3.6.3"'); assert s != t; m.write_bytes(t.encode()); (D / 'feed-bad-text' / 'lies').write_text('')
m, b = make('pieces'); man = json.loads(m.read_text(encoding='utf-8')); w = man['parts']; raw = bytearray(b.read_bytes()); z = bytes(raw[w['at']:w['at'] + w['size']]); assert hashlib.sha256(z).hexdigest() == w['sha256']; ps = json.loads(gzip.decompress(z))['parts']; n = 0
for p in ps: assert hashlib.sha256(raw[p['at']:p['at'] + p['size']]).hexdigest() == p['sha256']; raw[p['at'] + p['size'] // 2] ^= 255; n += 1
b.write_bytes(raw); print('pieces: a byte changed in each of', n, 'pieces, the list as signed')
m, b = make('list'); w = json.loads(m.read_text(encoding='utf-8'))['parts']; raw = bytearray(b.read_bytes()); raw[w['at'] + w['size'] // 2] ^= 255; b.write_bytes(raw); print('list: a byte changed in the list of pieces only')
# one byte, in a piece that has something the version before does not have: that one is loaded
def lst(man, raw): w = man['parts']; return json.loads(gzip.decompress(raw[w['at']:w['at'] + w['size']]))['parts']
o = D / 'feed-1' / 'r36-ultra'; o = o / (o / 'LATEST').read_text().split()[0]; had = {tuple(x[i] for i in (0, 1, 5)) for q in lst(json.loads((o / 'manifest.json').read_text(encoding='utf-8')), (o / 'bundle.tar.zst').read_bytes()) for x in q['has']}
m, b = make('one'); raw = bytearray(b.read_bytes()); need = [q for q in lst(json.loads(m.read_text(encoding='utf-8')), bytes(raw)) if any(tuple(x[i] for i in (0, 1, 5)) not in had for x in q['has'])]; assert need; q = need[0]; raw[q['at'] + q['size'] // 2] ^= 255; b.write_bytes(raw)
print('one: a single byte, in one of the', len(need), 'pieces that have to be loaded:', ', '.join(x[0] for x in q['has'] if tuple(x[i] for i in (0, 1, 5)) not in had)[:200])
# a byte in every piece this console has already, none in those it loads: that one is right to come on (bentown)
shutil.copytree(D / good, D / 'feed-bent', copy_function=shutil.copy); r = D / 'feed-bent' / 'r36-ultra'; v = r / (r / 'LATEST').read_text().split()[0]; b = v / 'bundle.tar.zst'; raw = bytearray(b.read_bytes()); SELF = {'etc/r36/device.json', 'opt/ultra-device.json', 'opt/r36/log.txt', 'opt/r36/log.txt.1'}   # (a console in use has changed these four itself, so it loads their pieces again; and always the last piece, which has the end of the archive in it)
al = lst(json.loads((v / 'manifest.json').read_text(encoding='utf-8')), bytes(raw)); k = [q for q in al[:-1] if q['at'] not in {x['at'] for x in need} and not SELF & {x[0] for x in q['has']}]
for q in k: raw[q['at'] + q['size'] // 2] ^= 255
b.write_bytes(raw); print('bent: a byte changed in each of the', len(k), 'pieces that are not loaded')
g = D / good / 'r36-ultra'; v = (g / 'LATEST').read_text().split()[0]; sums = lambda f: hashlib.sha256((D / f / 'r36-ultra' / v / 'bundle.tar.zst').read_bytes()).hexdigest(); assert sums(good) == json.loads((g / v / 'manifest.json').read_text(encoding='utf-8'))['sha256'], 'the good one is not good'; assert len({sums(good), sums('feed-bad-pieces'), sums('feed-bad-list'), sums('feed-bad-one')}) == 4; print('the good one is as signed; the others are not')
