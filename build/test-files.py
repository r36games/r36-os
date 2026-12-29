#!/usr/bin/env python3
# Checked-against: build/image-gate.sh (THE TEST KEY: a finished card image, read with debugfs), build/update-gate.sh (private titles and words in an update's folder), build/release-preflight.sh. 25 Dec 2026.
"""ANYTHING OF A TEST CARD IN A SYSTEM UPDATE? One rule, for the folder before it is packed and for the packed bundle itself. Reads only; nothing is unpacked to the disk.
   python3 -I build/test-files.py TREE [--test-ok]          before packing. --test-ok: a version that ends in -TEST may have them
   python3 -I build/test-files.py bundle.tar.zst            before the real key signs: none, whatever the version is called
Exit 0: nothing found (or a TEST version, with --test-ok). 1: found, each named with why. 2: could not be read, which is never a pass."""
import io, os, pathlib, re, subprocess, sys, tarfile

HERE = pathlib.Path(__file__).resolve().parent
NAMES = [(r'etc/r36/test[^/]*$', 'the test card\'s settings or key'), (r'etc/r36/sshd_test$', 'the test cable\'s door'), (r'etc/ultra-live\.conf$', 'measurements sent to our own network'),
         (r'etc/systemd/.*/test-env\.conf$', 'reads the test card\'s settings'), (r'etc/systemd/.*r36-cable\.service$', 'the test cable'), (r'usr/local/lib/r36/cable\.sh$', 'the test cable'),
         (r'etc/systemd/.*r36-trial[^/]*$', 'a hardware trial'), (r'usr/local/s?bin/(r36-trial|r36-kernel)$', 'a hardware trial or the measuring kernel')]
# a line that SETS another address or other keys, in a settings file, a unit or a shell script; the program's own reading of the word (process.env.X) is no hit
SETS = re.compile(rb'(?m)^[ \t]*(?:export[ \t]+|Environment=[ \t]*"?)?(?:[A-Z0-9_]+=\S*[ \t]+"?)*(ULTRA_TRUST_KEYS|ULTRA_OS_TRUST_KEYS|ULTRA_SITE_KEYS|ULTRA_STORE_URL|ULTRA_SITE_URL|R36_PACKAGE_TEST_KEYS|R36_TEST_KEY)=')
CODE = ('.mjs', '.js', '.cjs', '.py')


def files_of_tree(root):
    for d, _, names in os.walk(root):
        for n in names:
            p = pathlib.Path(d, n)
            yield p.relative_to(root).as_posix(), (None if p.is_symlink() else p.read_bytes)


def files_of_bundle(path):
    z = subprocess.Popen(['zstd', '-dcq', str(path)], stdout=subprocess.PIPE)
    with tarfile.open(fileobj=z.stdout, mode='r|') as t:
        for m in t:
            if not m.isdir():
                yield re.sub(r'^(\./)+', '', m.name), ((lambda b=t.extractfile(m).read(): b) if m.isreg() else None)
    z.stdout.close()
    if z.wait():
        raise OSError('the bundle does not unpack')


def main(a):
    test_ok = '--test-ok' in a
    a = [x for x in a if x != '--test-ok']
    if len(a) != 1:
        print(__doc__)
        return 2
    key = (HERE/'test-ed25519.pub').read_text().strip().encode()
    if not re.fullmatch(rb'[0-9a-f]{64}', key):
        print('test files: our test key is not known here')
        return 2
    src = pathlib.Path(a[0])
    hits, version, n = [], None, 0
    for name, read in (files_of_tree if src.is_dir() else files_of_bundle)(src):
        n += 1
        why = next((w for r, w in NAMES if re.match(r, name)), None)
        body = read() if read else b''
        if name == 'etc/r36/version':
            version = body.decode('utf-8', 'replace').strip()
        if not why and key in body:
            why = 'names our test key'
        if not why and not name.endswith(CODE):
            m = SETS.search(body)
            why = 'sets ' + m[1].decode() if m else None
        if why:
            hits.append(f'{name} ({why})')
    if not version or n < 100:
        print(f'test files: this is no whole system update ({n} files, version {version or "not said"})')
        return 2
    if not hits:
        print(f'{version}: {n} files read, nothing of a test card in them')
        return 0
    named = '; '.join(sorted(hits))
    if test_ok and re.search(r'-TEST[0-9]*$', version):
        print(f'{version}: a TEST version with test files, never for users: {named}')
        return 0
    print(f'{version}: NOT FOR USERS, it has {len(hits)} files of a test card: {named}')
    return 1


if __name__ == '__main__':
    try:
        sys.exit(main(sys.argv[1:]))
    except (OSError, tarfile.TarError) as e:
        print('test files: could not be read:', e)
        sys.exit(2)
