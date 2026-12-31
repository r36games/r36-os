#!/usr/bin/env python3
# Checked-against: build/boot-trace.sh (times the menu loader by hand on a console: no budget, no start report) and build/image-gate.sh
# (checks the card's files, never the start order or its time). Neither keeps a boot from getting slower, so this one does.
"""THE BOOT-TIME BUDGET (17 Dec 2026, boot speed). Two checks, PASS/FAIL lines, exit 1 on any FAIL.

  boot-budget.py tree <overlay dir>     the image gate: the start order that made the menu quicker is still there (the film does not
                                        wait for udev, the store client and the own-games copy wait for the menu, Wi-Fi waits for the
                                        menu, nothing waits for network-online)
  boot-budget.py report <r36-report.json> [console]
                                        the hardware check: the start report records the stages, and a normal start is inside the
                                        budget (a card's first start has its own, larger one)

Budgets are seconds from the kernel start (systemd's monotonic clock). A BOOT THAT IS SLOWER THAN ITS BUDGET FAILS: lower a budget
when a measured change makes the start quicker (median of 3 starts plus 0.5 s), never raise one to make a slower build pass.
"""
import json, os, re, sys

# measured on the R36 Ultra 0.3.5 card on 17 Dec 2026, normal starts: menu up 17.63 and 18.7 s, film unit started about 4.4 s;
# first start 19.89 s. Lower these once the boot-speed branch is measured on hardware (median of 3 plus 0.5 s).
BUDGET = {
    'r36-ultra': {'menu_up': 19.2, 'menu_up_first': 22.0, 'splash_start': 5.0},
    'r36s': {'menu_up': 19.2, 'menu_up_first': 22.0, 'splash_start': 5.0},
}
# THE 3 S MENU BAR (16 Dec 10:29 and 17 Dec 03:07: the menu within 3 s of the loading screen): on a normal start the menu is up
# at most MENU_BAR seconds after the loading screen is (r36-splash.service active: the film and its pill loader on the panel). A card's
# first start (setup, first-boot) is outside it and says so.
MENU_BAR = 3.0
STAGES = ('r36-splash.service', 'r36-setup.service', 'r36-home.service', 'menu_program', 'menu_up')
fails = 0


def say(ok, msg):
    global fails
    print(('PASS ' if ok else 'FAIL ') + msg)
    if not ok: fails += 1


def unit(tree, name):
    try: return open(os.path.join(tree, 'etc/systemd/system', name)).read()
    except OSError: return ''


def after(text):
    return ' '.join(re.findall(r'(?m)^After=(.*)$', text)).split()


def tree(t):
    s = unit(t, 'r36-splash.service')
    say(bool(s) and 'systemd-udevd.service' not in after(s) and 'systemd-remount-fs.service' not in after(s),
        'the power-on film does not wait for udev or the remount (After=%s)' % ' '.join(after(s)))
    wait = re.compile(r'(?m)^ExecStartPre=.*until \[ -e /run/r36-menu-up \]')
    for u in ('r36-store.service', 'r36-wifi@.service', 'r36-usb-drive.service', 'r36-link.service'):
        say(bool(wait.search(unit(t, u))), u + ' waits for the menu (/run/r36-menu-up)')
    # (30 Dec 2026: the address and the listener for "joined" and "lost" are units of their own now. They start and stop with the Wi-Fi unit and behind it, so they wait for the menu with it)
    for u in ('r36-dhcp@.service', 'r36-wifi-events@.service'):
        x = unit(t, u)
        if x: say('r36-wifi@%i.service' in after(x) and 'PartOf=r36-wifi@%i.service' in x, u + ' starts behind the Wi-Fi unit and stops with it')
    lib = unit(t, 'r36-library.service')   # (20 Dec 2026: it starts when somebody asks at its door, so no start waits for it; on by its own, it would have to wait for the menu as it did)
    say(bool(wait.search(lib)) or ('Requires=r36-library.socket' in lib and '[Install]' not in lib), 'r36-library.service starts only when asked, or waits for the menu')
    hp = os.path.join(t, 'usr/local/lib/r36/home.sh'); h = open(hp).read() if os.path.exists(hp) else ''
    i = h.find('import-games.mjs'); imp = h[max(0, i - 400):i] if i >= 0 else ''
    say('[ -e /run/r36-menu-up ] && break' in imp, 'home.sh starts the own-games copy once the menu is up')
    say('/run/r36-stages' in h, 'home.sh marks the menu program start for the start report')
    # (18 Dec 2026) a unit Before=r36-home.service with the default dependencies is also After=basic.target, so the menu waits for
    # basic.target and r36-setup on every start, even when the unit's condition skips it (r36-firstboot, r36-setup-import: 4 s in qemu)
    held = [n for n in sorted(os.listdir(os.path.join(t, 'etc/systemd/system'))) if n.endswith('.service') and 'r36-home.service' in
            ' '.join(re.findall(r'(?m)^Before=(.*)$', unit(t, n))).split() and not re.search(r'(?m)^DefaultDependencies=no\s*$', unit(t, n))]
    say(not held, 'no unit the menu waits for (Before=r36-home) waits for basic.target' + (': ' + ', '.join(held) if held else ''))
    # (18 Dec 2026) the menu's files are read ahead at power-on by a unit that waits for nothing and is waited for by nothing
    ra = unit(t, 'r36-readahead.service')
    say(bool(ra) and re.search(r'(?m)^DefaultDependencies=no\s*$', ra) is not None and not after(ra) and 'readahead.sh' in ra,
        "the menu's files are read ahead at power-on (r36-readahead.service, no default dependencies, After= nothing)")
    say('readahead.py learn' in h, 'home.sh learns the read-ahead list once the menu is up')
    bad = [n for n in sorted(os.listdir(os.path.join(t, 'etc/systemd/system')))
           if 'network-online.target' in ' '.join(re.findall(r'(?m)^(?:After|Wants|Requires)=(.*)$', unit(t, n)))]
    say(not bad, 'no unit of ours waits for network-online' + (': ' + ', '.join(bad) if bad else ''))


def report(f, console):
    r = json.load(open(f)); st = r.get('stages') or {}
    for k in STAGES:
        v = st.get(k)
        say(v is not None and (not isinstance(v, dict) or v.get('start') is not None), 'the report records the stage ' + k)
    b = BUDGET.get(console) or BUDGET['r36-ultra']; first = bool(st.get('first_boot')); mu = r.get('menu_up_seconds')
    lim = b['menu_up_first'] if first else b['menu_up']
    say(mu is not None and mu <= lim, 'menu up %s s within the %s budget %s s' % (mu, 'first start' if first else 'normal start', lim))
    ls = (st.get('r36-splash.service') or {}).get('up')
    if first: say(True, 'first start of this card: the 3 s menu bar is for normal starts')
    else: say(mu is not None and ls is not None and mu - ls <= MENU_BAR, 'the menu up %s s after the loading screen (the 3 s bar)' % (None if mu is None or ls is None else round(mu - ls, 2)))
    sp = (st.get('r36-splash.service') or {}).get('start')
    say(sp is not None and sp <= b['splash_start'], 'the film started at %s s, budget %s s' % (sp, b['splash_start']))


if __name__ == '__main__':
    if len(sys.argv) >= 3 and sys.argv[1] == 'tree': tree(sys.argv[2])
    elif len(sys.argv) >= 3 and sys.argv[1] == 'report': report(sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else 'r36-ultra')
    else: print(__doc__); sys.exit(2)
    sys.exit(1 if fails else 0)
