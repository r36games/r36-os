#!/usr/bin/env python3
# Checked-against: ultra-power.sh sample (battery = first power_supply with capacity, temp = hottest thermal zone, gpu = devfreq
# *gpu*), ultra-run.mjs 5 s report (now also written to /run/ultra-live.json), ultra_play.mjs devMode (state/developer.json). 25 Dec 2026.
"""R36 Games OS measuring agent, for a console in developer mode only (Settings > About). Every 10 s one sample: heat, CPU/GPU clocks
and load, memory, battery % and current, charger, foreground game with its fps and frame time (from the runtime's RAM file), top
processes, wakeups, crash events. It sends nothing to anybody and writes nothing to the SD card: the samples of the last hour lie in
memory (/run/ultra-live/ring.jsonl), where a paired computer reads them over the link. Developer mode off: no samples, no file."""
import json, os, re, time

S = os.environ.get('ULTRA_SYS', '/sys'); RUN = '/run/ultra-live'; RING = RUN + '/ring.jsonl'; EVERY, KEEP = 10, 360
LIVE = '/run/ultra-live.json'
# developer mode (Settings > About), the one key ultra_play.mjs keeps in the runtime's state folder. /opt/r36 on the R36 Games OS card, /opt/ultra-run on the Ultra.
DEV = [os.environ.get('ULTRA_STATE_ROOT', '') + '/developer.json', '/opt/r36/state/developer.json', '/opt/ultra-run/state/developer.json']


def rd(p, d=None):
    try:
        with open(p) as f: return f.read().strip()
    except OSError: return d


def num(p, d=None):
    v = rd(p)
    try: return int(v)
    except (TypeError, ValueError): return d


def developer():
    for f in DEV:
        try: return json.load(open(f)).get('on') is True
        except Exception: continue
    return False


def battery():
    try: ds = [d for d in sorted(os.listdir(S + '/class/power_supply')) if rd(S + '/class/power_supply/%s/scope' % d) != 'Device']   # (a pad's own battery is a device's)
    except OSError: ds = []
    b = next((S + '/class/power_supply/' + d for d in ds if os.path.exists(S + '/class/power_supply/%s/capacity' % d)), None)
    ac = any(rd(S + '/class/power_supply/%s/online' % d) == '1' for d in ds if rd(S + '/class/power_supply/%s/type' % d) in ('Mains', 'USB'))
    if not b: return {}
    cur = num(b + '/current_now', num(b + '/current_avg')); volt = num(b + '/voltage_now', num(b + '/voltage_avg'))
    return {'batt': num(b + '/capacity'), 'bstat': rd(b + '/status'), 'ac': ac, 'mA': cur // 1000 if cur is not None else None,
            'mW': abs(cur // 1000 * volt // 1000) // 1000 if cur is not None and volt else None}


def temps():
    out = {}
    for z in sorted(os.listdir(S + '/class/thermal')) if os.path.isdir(S + '/class/thermal') else []:
        if not z.startswith('thermal_zone'): continue
        t = num('%s/class/thermal/%s/temp' % (S, z))
        if t is not None: out[(rd('%s/class/thermal/%s/type' % (S, z)) or z).replace('-thermal', '')] = round(t / 1000, 1)
    return out


def gpu():
    try: g = next(S + '/class/devfreq/' + d for d in os.listdir(S + '/class/devfreq') if 'gpu' in d)
    except (OSError, StopIteration): return {}
    load = rd(g + '/load') or rd(g + '/device/utilisation') or ''   # devfreq "busy@freq" or panfrost utilisation
    m = re.match(r'(\d+)', load)
    return {'gpuMHz': (num(g + '/cur_freq') or 0) // 1000000, 'gpuLoad': int(m.group(1)) if m else None}


class Sampler:
    def __init__(self): self.cpu = self.procs = self.irq = self.ctxt = None; self.t = time.time(); self.kmsg = None; self.faults = {}

    def cpu_load(self):
        f = rd('/proc/stat', '').splitlines(); v = [int(x) for x in f[0].split()[1:8]]
        ctxt = next((int(l.split()[1]) for l in f if l.startswith('ctxt ')), 0)
        busy, tot = sum(v) - v[3] - v[4], sum(v)
        r = None
        if self.cpu: r = round(100 * (busy - self.cpu[0]) / max(1, tot - self.cpu[1]), 1)
        self.cpu = (busy, tot); return r, ctxt

    def wakeups(self):
        irq = sum(int(x) for l in (rd('/proc/interrupts', '') or '').splitlines()[1:] for x in l.split()[1:5] if x.isdigit())
        r = None if self.irq is None else irq - self.irq; self.irq = irq; return r

    def top(self, dt):
        now = {}
        for p in os.listdir('/proc'):
            if not p.isdigit(): continue
            try:
                st = open('/proc/%s/stat' % p).read(); name = st[st.index('(') + 1:st.rindex(')')]; f = st[st.rindex(')') + 2:].split()
                now[p] = (name, int(f[11]) + int(f[12]), int(f[21]) * 4096)
            except (OSError, ValueError, IndexError): pass
        hz = os.sysconf('SC_CLK_TCK'); out = []
        if self.procs:
            for p, (n, t, rss) in now.items():
                if p in self.procs: out.append((round(100 * (t - self.procs[p][1]) / hz / max(dt, .1), 1), n, rss // 1048576))
        self.procs = now; out.sort(reverse=True)
        return [{'name': n, 'cpu': c, 'mb': m} for c, n, m in out[:5] if c > 0]

    def crashes(self):
        """kernel faults (segfault, oops, OOM, thermal) since the last sample, from /dev/kmsg read without blocking."""
        ev = []
        try:
            if self.kmsg is None: self.kmsg = os.open('/dev/kmsg', os.O_RDONLY | os.O_NONBLOCK); os.lseek(self.kmsg, 0, os.SEEK_END)
            while True:
                try: line = os.read(self.kmsg, 8192).decode('utf-8', 'replace')
                except BlockingIOError: break
                except OSError: continue   # EPIPE: the ring wrapped, keep reading
                if not line: break
                msg = line.split(';', 1)[-1].strip()
                if re.search(r'segfault|Oops|Out of memory|Killed process|thermal.*critical|panfrost.*(fault|timeout)|general protection', msg, re.I):
                    ev.append({'kind': 'kernel', 'text': msg[:240]})
        except OSError: pass
        return ev

    def sample(self):
        now = time.time(); dt = now - self.t; self.t = now
        load, ctxt = self.cpu_load(); cs = None if self.ctxt is None else round((ctxt - self.ctxt) / max(dt, .1)); self.ctxt = ctxt
        w = self.wakeups(); mi = dict(l.split(':', 1) for l in (rd('/proc/meminfo', '') or '').splitlines() if ':' in l)
        kb = lambda k: int(re.sub(r'\D', '', mi.get(k, '0')) or 0) // 1024
        t = temps(); s = {'t': int(now), 'tempMax': max(t.values()) if t else None, 'temps': t, 'cpuMHz': (num(S + '/devices/system/cpu/cpu0/cpufreq/scaling_cur_freq') or 0) // 1000,
                          'cpuLoad': load, 'loadavg': float((rd('/proc/loadavg', '0') or '0').split()[0]), 'memUsedMB': kb('MemTotal') - kb('MemAvailable'),
                          'memTotalMB': kb('MemTotal'), 'wakeups': round(w / max(dt, .1)) if w is not None else None, 'ctxtps': cs}
        s.update(gpu()); s.update(battery())
        g = None
        try:
            L = json.load(open(LIVE))
            if now * 1000 - L.get('at', 0) < 15000: g = L
        except (OSError, ValueError): pass
        if g:
            s.update(app=g.get('game'), fps=g.get('fps'), worst=g.get('worst'), jsms=g.get('jsms'), work=g.get('work'), cap=g.get('cap'), playing=g.get('playing'))
            f0 = self.faults.get(g.get('game'))
            if f0 is not None and (g.get('faults') or 0) > f0: s.setdefault('events', []).append({'kind': 'game-fault', 'game': g.get('game'), 'n': g['faults'] - f0, 'text': (g.get('lastFault') or '')[:300]})
            self.faults[g.get('game')] = g.get('faults') or 0
        else: s['app'] = 'menu' if rd('/run/ultra-home-shown') is not None or os.path.exists('/run/ultra-home-shown') else 'system'
        s['top'] = self.top(dt)
        ev = self.crashes()
        if ev: s.setdefault('events', []).extend(ev)
        return s


def main():
    sm = None; hist = []
    while True:
        if not developer():
            if sm:
                sm = None; hist = []
                try: os.remove(RING)
                except OSError: pass
            time.sleep(30); continue
        if not sm: os.makedirs(RUN, exist_ok=True); sm = Sampler()
        hist.append(sm.sample()); hist[:] = hist[-KEEP:]
        try:   # in memory (tmpfs), the whole last hour
            open(RING + '.tmp', 'w').write(''.join(json.dumps(x) + '\n' for x in hist)); os.replace(RING + '.tmp', RING)
        except OSError: pass
        time.sleep(EVERY)


if __name__ == '__main__': main()
