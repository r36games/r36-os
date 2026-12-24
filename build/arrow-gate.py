#!/usr/bin/env python3
"""Checked-against: the runtime's native/ultra_native.c w_open and splash_corner.test.mjs at 1237d2d9 (the source's order), the arm64 ELF and PLT layout GNU ld writes (adrp, ldr, add, br). 23 Dec 2026.
THE MOUSE ARROW IS PUT AWAY BEFORE THE WINDOW IS MADE, in the add-on that is really on the card. With no desktop, SDL puts its own white arrow on the screen's top left corner as it makes a window; seen on a real
Ultra over the loading picture. The source being right says nothing about a stored binary, so the calls are read out of the binary: every call that makes a window must have, before it and after SDL is
started, the call that puts the arrow away with 0 (SDL_DISABLE) as what it is given.
  python3 arrow-gate.py ultra_native.node      exit 1 when it is not so, or cannot be read"""
import struct, sys
def no(m): print('NOT SHIPPED: arrow:', m); sys.exit(1)
b = open(sys.argv[1], 'rb').read()
if b[:6] != b'\x7fELF\x02\x01' or struct.unpack_from('<H', b, 18)[0] != 183: no('not an arm64 program: %s' % sys.argv[1])
shoff, = struct.unpack_from('<Q', b, 40); shsz, shn, shstr = struct.unpack_from('<HHH', b, 58)
S = [struct.unpack_from('<IIQQQQIIQQ', b, shoff + i * shsz) for i in range(shn)]   # name type flags addr off size link info align entsize
cstr = lambda o: b[o:b.index(b'\0', o)].decode('latin1'); sec = {cstr(S[shstr][4] + s[0]): s for s in S}
sym, dst = sec['.dynsym'], S[sec['.dynsym'][6]]; got = {}
for n in ('.rela.plt', '.rela.dyn'):
    if n in sec:
        for o in range(sec[n][4], sec[n][4] + sec[n][5], 24):
            r, info, _ = struct.unpack_from('<QQq', b, o)
            if info & 0xffffffff in (1025, 1026): got[r] = cstr(dst[4] + struct.unpack_from('<I', b, sym[4] + (info >> 32) * 24)[0])   # GLOB_DAT, JUMP_SLOT
sx = lambda v, n: v - (1 << n) if v >> (n - 1) & 1 else v
def words(s): return [(s[3] + i * 4, w) for i, (w,) in enumerate(struct.iter_unpack('<I', b[s[4]:s[4] + (s[5] & ~3)]))]
stub = {}
for n in ('.plt', '.plt.sec', '.plt.got'):
    W = words(sec[n]) if n in sec else []
    for (a, w), (_, l) in zip(W, W[1:]):
        if w & 0x9f000000 == 0x90000000 and l & 0xffc00000 == 0xf9400000:   # adrp x16, page; ldr x17, [x16, #off]
            page = (a & ~0xfff) + (sx((w >> 5 & 0x7ffff) << 2 | w >> 29 & 3, 21) << 12); g = got.get(page + (l >> 10 & 0xfff) * 8)
            if g: stub[a] = g; stub.setdefault(a - 4, g)   # (a landing mark, bti, may stand in front)
T = words(sec['.text']); calls = []
for i, (a, w) in enumerate(T):
    if w & 0xfc000000 == 0x94000000:
        n = stub.get(a + sx(w & 0x3ffffff, 26) * 4)
        if n in ('SDL_Init', 'SDL_ShowCursor', 'SDL_CreateWindow'):
            off = None
            for _, p in reversed(T[max(0, i - 6):i]):   # what it is given: the last thing put in w0 before the call. Anything else that may change w0 leaves it unknown, and unknown is refused
                if p & 0x7f80001f == 0x52800000: off = p >> 5 & 0xffff; break                       # mov w0, #n
                if p in (0x2a1f03e0, 0xaa1f03e0): off = 0; break                                    # mov w0, wzr
                if p & 0x7f00001f == 0x35000000: off = 0; break                                     # cbnz w0, away: going on past it, w0 is 0 (SDL_Init just answered 0; gcc 14 does this)
                if p & 0x7c000000 == 0x14000000 or p & 31 == 0 or (p & 0x3a400000 == 0x28400000 and p >> 10 & 31 == 0): break
            calls.append((a, n, off))
if not any(n == 'SDL_CreateWindow' for _, n, _ in calls): no('no call that makes a window was found: teach this gate the new form')
for i, (a, n, _) in enumerate(calls):
    if n != 'SDL_CreateWindow': continue
    back = []
    for c in reversed(calls[:i]):
        if c[1] == 'SDL_Init': break
        back.append(c)
    else: no('the window at %x is made with no start of SDL before it' % a)
    if not any(c[1] == 'SDL_ShowCursor' and c[2] == 0 for c in back): no("the window at %x is made with SDL's mouse arrow still on: it shows in the top left corner of the loading picture" % a)
if any(n == 'SDL_ShowCursor' and v != 0 for _, n, v in calls): no('the arrow is put on again somewhere, or what it is given cannot be read')
print("arrow: SDL's mouse arrow is put away before the window is made (%s)" % ', '.join('%s %x' % (n, a) for a, n, _ in calls))
