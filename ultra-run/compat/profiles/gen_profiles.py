#!/usr/bin/env python3
# Checked-against: PortMaster's device_info.txt (detects screen, sticks and driver on the running device, and is the
# model for the runtime's own detection) and ROCKNIX's importpanel.py (turns one vendor DTB into a panel overlay):
# neither writes a per-device settings file from a firmware's device tree sources, which is what a runtime needs to
# know a device it has never been started on. Nothing in ultra-run reads device trees.
"""Device profiles for ultra-run, generated from a ROCKNIX-style tree of RK3326 device tree sources.

  python gen_profiles.py <dts folder> [--out <folder>] [--tree "<name and commit of the source tree>"]

Writes one <id>.json per .dts into the output folder (default: the folder this script is in), plus index.json
(every device on one line each) and devices-table.md (the same as a table, pasted into ../DEVICES.md).
measured-on-device.json beside this script holds hand-entered facts measured on a real device; they are merged in last and
marked "measured" so nothing measured is ever lost by a re-run.

How it reads a tree (a text reading, not a device tree compiler):
  - local #include "file" lines are pasted in place, so a .dts that includes another .dts inherits it;
  - for single-valued properties the last one in the pasted text wins, which is how overrides work in these files;
  - the pad is every node whose compatible names a joypad plus every "&joypad { }" block, merged;
  - /delete-node/ &label; removes that labelled node before anything is read.
Every field carries where it came from: "device-tree" (read here), "panel-driver" (the tree names a kernel panel
driver and the size is that driver's, from the kernel source, not from this tree), or "unknown".
"""
import json, os, re, sys

PANEL_DRIVERS = {  # kernel panel drivers named by compatible: native width, height, refresh (from the kernel's drivers/gpu/drm/panel)
    'elida,kd35t133': (320, 480, 60), 'elida,kd50t048a': (480, 854, 60), 'anbernic,rg351v-panel': (640, 480, 60),
    'powkiddy,rk2023-panel': (640, 480, 60), 'gameconsole,r36s-panel': (640, 480, 60), 'magicx,xu10-panel': (640, 480, 60),
    'gameforce,chi-panel': (640, 480, 60)}
BTN = dict(BTN_SOUTH=0x130, BTN_EAST=0x131, BTN_C=0x132, BTN_NORTH=0x133, BTN_WEST=0x134, BTN_Z=0x135, BTN_TL=0x136, BTN_TR=0x137,
           BTN_TL2=0x138, BTN_TR2=0x139, BTN_SELECT=0x13a, BTN_START=0x13b, BTN_MODE=0x13c, BTN_THUMBL=0x13d, BTN_THUMBR=0x13e,
           BTN_DPAD_UP=0x220, BTN_DPAD_DOWN=0x221, BTN_DPAD_LEFT=0x222, BTN_DPAD_RIGHT=0x223,
           **{'BTN_TRIGGER_HAPPY%d' % i: 0x2bf + i for i in range(1, 9)})


def paste(path, seen=None):
    """The file with its local includes pasted in place."""
    seen = seen if seen is not None else []
    here = os.path.dirname(path)
    out = []
    for line in open(path, encoding='utf-8', errors='replace'):
        m = re.match(r'\s*#include\s+"([^"]+)"', line)
        if m and os.path.exists(os.path.join(here, m.group(1))):
            seen.append(m.group(1)); out.append(paste(os.path.join(here, m.group(1)), seen)[0])
        else:
            out.append(line)
    return ''.join(out), seen


def strip_comments(t):
    t = re.sub(r'/\*.*?\*/', '', t, flags=re.S)
    return re.sub(r'(?m)^\s*//.*$', '', t)


def blocks(t, head):
    """Bodies of every node whose opening line matches the regex `head` (brace matched)."""
    found = []
    for m in re.finditer(head + r'\s*\{', t):
        depth, i = 1, m.end()
        while i < len(t) and depth:
            depth += {'{': 1, '}': -1}.get(t[i], 0); i += 1
        found.append((m.start(), t[m.end():i - 1]))
    return found


def delete_nodes(t):
    for label in re.findall(r'/delete-node/\s*&(\w+)\s*;', t):
        for start, body in blocks(t, r'\b' + label + r':\s*[\w,@-]+'):
            end = t.index(body, start) + len(body) + 1
            t = t[:start] + t[end:]
    return t


def last(t, prop, kind='cell'):
    pat = {'cell': r'<\s*([^>]+?)\s*>', 'str': r'"([^"]*)"'}[kind]
    m = re.findall(r'(?m)^\s*' + re.escape(prop) + r'\s*=\s*' + pat, t)
    return m[-1] if m else None


def num(s):
    try: return int(s, 0)
    except (TypeError, ValueError): return None


def panel(t):
    """Screen: from the last panel_description if there is one, else from the named kernel panel driver."""
    src = 'unknown'; native = None; modes = []; default = None; size_mm = None
    descs = re.findall(r'panel_description\s*=\s*((?:"(?:[^"\\]|\\.)*"\s*,?\s*)+);', t)
    comp = None
    for _, body in blocks(t, r'(?:\w+:\s*)?panel@0') + blocks(t, r'&internal_display'):
        c = re.findall(r'compatible\s*=\s*"([^"]+)"', body)
        if c: comp = c[-1]
    if descs:
        parts = []
        for s in re.findall(r'"((?:[^"\\]|\\.)*)"', descs[-1]): parts += s.split('\\0')
        for p in parts:
            p = p.strip()
            if p.startswith('G'):
                m = re.search(r'size=(\d+),(\d+)', p)
                if m: size_mm = [int(m.group(1)), int(m.group(2))]
            elif p.startswith('M'):
                c = re.search(r'clock=(\d+)', p); h = re.search(r'horizontal=(\d+),(\d+),(\d+),(\d+)', p); v = re.search(r'vertical=(\d+),(\d+),(\d+),(\d+)', p)
                if not (c and h and v): continue
                hs, vs = [int(x) for x in h.groups()], [int(x) for x in v.groups()]
                hz = round(int(c.group(1)) * 1000 / (sum(hs) * sum(vs)), 2)
                modes.append(hz); native = [hs[0], vs[0]]
                if 'default=1' in p: default = hz
        if modes: src = 'device-tree'
    if not modes and comp in PANEL_DRIVERS:
        w, h, hz = PANEL_DRIVERS[comp]; native, modes, default, src = [w, h], [float(hz)], float(hz), 'panel-driver'
    return dict(native=native, modes_hz=sorted(set(modes)), default_hz=default if default is not None else (modes[0] if modes else None),
                size_mm=size_mm, panel=comp, source=src)


def pad(t):
    bodies = [b for _, b in blocks(t, r'(?:\w+:\s*)?[\w-]*joypad[\w-]*')] + [b for _, b in blocks(t, r'&joypad')]
    bodies = [b for b in bodies if b.strip()]
    if not bodies: return dict(source='unknown')
    allt = '\n'.join(bodies)
    comp = [c for c in re.findall(r'(?m)^\s*compatible\s*=\s*"([^"]+)"', allt)]
    amux = num(last(allt, 'amux-count'))
    chans = re.findall(r'(?m)^\s*io-channels\s*=\s*([^;]+);', allt)
    axes = amux if amux else (len(re.findall(r'&saradc', chans[-1])) if chans else 0)
    kids = {}
    for body in bodies:
        for m in re.finditer(r'([\w-]+)\s*\{([^{}]*)\}', body):
            kids.setdefault(m.group(1), {})
            for k, pat in (('gpios', r'gpios\s*=\s*<([^>]+)>'), ('code', r'linux,code\s*=\s*<\s*([\w]+)\s*>'), ('label', r'label\s*=\s*"([^"]+)"')):
                mm = re.search(pat, m.group(2))
                if mm: kids[m.group(1)][k] = mm.group(1).strip()
    codes = sorted({k['code'] for k in kids.values() if 'gpios' in k and 'code' in k}, key=lambda c: BTN.get(c, 0xfff))
    rumble = 'pwm' if re.search(r'pwm-vibrator|^\s*pwms\s*=', t, flags=re.M) and 'vibrat' in t else None
    if re.search(r'(?m)^\s*rumble-gpio', allt): rumble = 'gpio'
    return dict(driver=comp[-1] if comp else None, name=last(allt, 'joypad-name', 'str'), axes=axes, sticks=axes // 2,
                buttons=codes, button_codes={c: BTN[c] for c in codes if c in BTN},
                l2r2='BTN_TL2' in codes and 'BTN_TR2' in codes, stick_clicks=sum(c in codes for c in ('BTN_THUMBL', 'BTN_THUMBR')),
                fn_buttons=sum(c == 'BTN_MODE' or c.startswith('BTN_TRIGGER_HAPPY') for c in codes),
                invert=[a for a in ('absx', 'absy', 'absrx', 'absry') if re.search(r'(?m)^\s*invert-' + a + r'\s*;', allt)],
                rumble=rumble, source='device-tree')


def lights(t):
    out = dict(stick_rgb=None, leds=[], source='device-tree')
    if re.search(r'compatible\s*=\s*"r36ultra,led"', t): out['stick_rgb'] = 'r36ultra,led'
    for head, kind in ((r'(?:\w+:\s*)?[\w-]+', 'x'),):
        for _, body in blocks(t, head):
            c = re.search(r'compatible\s*=\s*"(gpio-leds|pwm-leds|leds-group-multicolor)"', body)
            if not c or '{' not in body: continue
            for m in re.finditer(r'([\w-]+)\s*\{([^{}]*)\}', body):
                lab = re.search(r'label\s*=\s*"([^"]+)"', m.group(2)); col = re.search(r'color\s*=\s*<\s*(\w+)\s*>', m.group(2)); fn = re.search(r'function\s*=\s*(?:<\s*(\w+)\s*>|"([^"]+)")', m.group(2))
                entry = dict(kind=c.group(1), node=m.group(1))
                if lab: entry['label'] = lab.group(1)
                if col: entry['color'] = col.group(1).replace('LED_COLOR_ID_', '').lower()
                if fn: entry['function'] = (fn.group(1) or fn.group(2)).replace('LED_FUNCTION_', '').lower()
                if entry not in out['leds']: out['leds'].append(entry)
    return out


def sound(t):
    name = last(t, 'simple-audio-card,name', 'str')
    return dict(card=name, codec='rk817' if 'rockchip,rk817' in t else None,
                headphone_detect=bool(re.search(r'simple-audio-card,hp-det-gpio', t)),
                speaker_amp=bool(re.search(r'compatible\s*=\s*"simple-audio-amplifier"', t)), source='device-tree' if name else 'unknown')


def wifi(t):
    """Wi-Fi fitted on the board, and whether the second controller is a second card slot instead.
    On these boards the SDIO controller is either a soldered Wi-Fi chip (non-removable, SDIO only) or a second
    card slot (it has a card-detect pin); a tree that enables it does not by itself mean Wi-Fi is fitted."""
    out = dict(on_board=None, second_card_slot=False, source='device-tree')
    for _, body in blocks(t, r'&sdio'):
        if not re.search(r'status\s*=\s*"okay"', body): continue
        if re.search(r'(?m)^\s*cd-gpios', body) and not re.search(r'(?m)^\s*(non-removable|supports-sdio|cap-sdio-irq)\s*;', body):
            out['second_card_slot'] = True
        elif re.search(r'(?m)^\s*(non-removable|supports-sdio|cap-sdio-irq|mmc-pwrseq)', body):
            chip = re.search(r'compatible\s*=\s*"([^"]+)"', body)
            out['on_board'] = 'sdio'; out['chip'] = chip.group(1) if chip else None
    if not out['on_board']: out['note'] = 'no soldered Wi-Fi in the tree; a USB dongle may still be used'
    return out


def profile(path, tree):
    raw, incs = paste(path)
    own = strip_comments(open(path, encoding='utf-8', errors='replace').read())
    t = delete_nodes(strip_comments(raw))
    model = re.findall(r'(?m)^\s*model\s*=\s*"([^"]+)"', t)
    comp = re.search(r'model\s*=\s*"[^"]+"\s*;\s*compatible\s*=\s*([^;]+);', own) or re.search(r'model\s*=\s*"[^"]+"\s*;\s*compatible\s*=\s*([^;]+);', t)
    scr = panel(t)
    rot = num(last(t, 'rotation')) or 0
    if scr['native']:
        w, h = scr['native']; scr['rotation'] = rot; scr['landscape'] = [h, w] if rot in (90, 270) else [w, h]
    else:
        scr['rotation'] = rot; scr['landscape'] = None
    scr['max_hz'] = max(scr['modes_hz']) if scr['modes_hz'] else None
    bat = num(last(t, 'charge-full-design-microamp-hours'))
    return dict(profile=1, id=os.path.basename(path)[len('rk3326-'):-len('.dts')] if os.path.basename(path).startswith('rk3326-') else os.path.basename(path)[:-4],
                match=dict(model=model[-1] if model else None, compatible=re.findall(r'"([^"]+)"', comp.group(1)) if comp else []),
                soc='rk3326', cores=4, cpu='cortex-a35', gpu='mali-g31',
                screen=scr, pad=pad(t), lights=lights(t), sound=sound(t), wifi=wifi(t),
                battery_mah=bat // 1000 if bat else None,
                memory_mb=None, memory_note='not in the device tree (the boot loader fills it in); read /proc/meminfo at run time',
                source=dict(tree=tree, file=os.path.basename(path), includes=incs), verified_on_device=False)


def merge(a, b):
    for k, v in b.items():
        if isinstance(v, dict) and isinstance(a.get(k), dict): merge(a[k], v)
        else: a[k] = v
    return a


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    if not args: print(__doc__); return 2
    opt = {}
    av = sys.argv[1:]
    for i, a in enumerate(av):
        if a in ('--out', '--tree') and i + 1 < len(av): opt[a] = av[i + 1]
    args = [a for a in args if a not in opt.values()]
    here = os.path.dirname(os.path.abspath(__file__)); out = opt.get('--out', here); tree = opt.get('--tree', 'unnamed tree')
    over = {}
    if os.path.exists(os.path.join(here, 'measured-on-device.json')): over = json.load(open(os.path.join(here, 'measured-on-device.json'), encoding='utf-8'))
    rows = []
    for f in sorted(os.listdir(args[0])):
        if not f.endswith('.dts'): continue
        p = profile(os.path.join(args[0], f), tree)
        if p['id'] in over: merge(p, over[p['id']])
        json.dump(p, open(os.path.join(out, p['id'] + '.json'), 'w', encoding='utf-8', newline='\n'), indent=1); rows.append(p)
    json.dump([dict(id=p['id'], model=p['match']['model'], compatible=p['match']['compatible'], landscape=p['screen']['landscape'],
                    rotation=p['screen']['rotation'], max_hz=p['screen']['max_hz'], sticks=p['pad'].get('sticks'), verified=p['verified_on_device']) for p in rows],
              open(os.path.join(out, 'index.json'), 'w', encoding='utf-8', newline='\n'), indent=0)
    tag = {'device-tree': 'DT', 'panel-driver': 'PD', 'unknown': '?', 'measured': 'M'}
    with open(os.path.join(out, 'devices-table.md'), 'w', encoding='utf-8', newline='\n') as md:
        md.write('| Device (model string) | Profile | Screen as held | Turned | Refresh modes (Hz) | Sticks | L2/R2 | Stick clicks | Rumble | Lights | Sound card | Amp | Wi-Fi on board | Second card slot | Battery mAh |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|\n')
        for p in rows:
            s, d, l = p['screen'], p['pad'], p['lights']
            scr = ('%dx%d' % tuple(s['landscape']) if s['landscape'] else '?') + ' [' + tag[s['source']] + ']'
            hz = ', '.join('%g' % h for h in sorted({round(h) for h in s['modes_hz']})) if s['modes_hz'] else '?'
            li = ('stick RGB' if l['stick_rgb'] else '') + (' + ' if l['stick_rgb'] and l['leds'] else '') + (str(len(l['leds'])) + ' LED' if l['leds'] else '') or 'none in tree'
            md.write('| %s | `%s` | %s | %s | %s | %s | %s | %s | %s | %s | %s | %s | %s | %s | %s |\n' % (
                p['match']['model'], p['id'], scr, s['rotation'] or 0, hz, d.get('sticks', '?') if d['source'] != 'unknown' else '?',
                'yes' if d.get('l2r2') else 'no' if d['source'] != 'unknown' else '?', d.get('stick_clicks', '?'), d.get('rumble') or 'no',
                li, p['sound']['card'] or '?', 'yes' if p['sound']['speaker_amp'] else 'no', p['wifi']['on_board'] or 'no', 'yes' if p['wifi']['second_card_slot'] else 'no', p['battery_mah'] or '?'))
    print('wrote', len(rows), 'profiles to', out)
    return 0


if __name__ == '__main__':
    sys.exit(main())
