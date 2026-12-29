#!/usr/bin/env python3
# Checked-against: ultra_video.mjs (its only caller), include/uapi/drm/drm.h and drm_mode.h (the numbers below), SDL 2.32.4 kmsdrm (one open file of /dev/dri/cardN, kept for the whole run), mpv 0.40 vo_drm. 25 Dec 2026
# THE MENU LENDS THE SCREEN TO A FILM. Without a compositor one program at a time may show pictures (the kernel's "master"), and the menu goes on running under a film. It kept the screen, so the player had
# sound and no picture. This takes hold of the menu's own open screen (pidfd_getfd: the very same one, so no second opener), puts it down, says "free", and waits. On "back", or when the menu closes the pipe,
# it takes it up again and puts the picture back that was there, whatever the player left behind, and says "back".
#   film_screen.py PID     words on its output: free | back | no <why>
import ctypes, fcntl, os, struct, sys

SET, DROP = 0x641E, 0x641F
def io(nr, n): return 0xC0000000 | n << 16 | 0x64 << 8 | nr
RES, GETCRTC, SETCRTC, ENC, CONN = io(0xA0, 64), io(0xA1, 104), io(0xA2, 104), io(0xA6, 20), io(0xA7, 80)
def say(s): sys.stdout.write(s + '\n'); sys.stdout.flush()

def ids(fd):
    """the screen parts of this card: (crtcs, connectors)"""
    r = bytearray(64); fcntl.ioctl(fd, RES, r); nc, nn = struct.unpack_from('<II', r, 36)
    c, n = (ctypes.c_uint32 * max(1, nc))(), (ctypes.c_uint32 * max(1, nn))(); r = bytearray(64)
    struct.pack_into('<QQ', r, 8, ctypes.addressof(c), ctypes.addressof(n)); struct.pack_into('<II', r, 36, nc, nn); fcntl.ioctl(fd, RES, r)
    return list(c)[:nc], list(n)[:nn]

def shown(fd):
    """every picture on this card now: [(what to give SETCRTC, its connectors)]"""
    crtcs, conns = ids(fd); of = {}
    for n in conns:
        # (room for one mode is offered, so the kernel answers from what it knows and does not go and look at the cable again)
        m = ctypes.create_string_buffer(68); b = bytearray(80); struct.pack_into('<Q', b, 8, ctypes.addressof(m)); struct.pack_into('<III', b, 32, 1, 0, 0); struct.pack_into('<I', b, 48, n)
        try: fcntl.ioctl(fd, CONN, b)
        except OSError: continue
        e = struct.unpack_from('<I', b, 44)[0]
        if not e: continue
        x = bytearray(struct.pack('<5I', e, 0, 0, 0, 0)); fcntl.ioctl(fd, ENC, x); of.setdefault(struct.unpack_from('<I', x, 8)[0], []).append(n)
    out = []
    for c in crtcs:
        b = bytearray(104); struct.pack_into('<I', b, 12, c); fcntl.ioctl(fd, GETCRTC, b); fb, valid = struct.unpack_from('<I', b, 16)[0], struct.unpack_from('<I', b, 32)[0]
        if fb and valid and of.get(c): out.append((bytes(b), of[c]))
    return out

def put(fd, was):
    for b, conns in was:
        a = (ctypes.c_uint32 * len(conns))(*conns); b = bytearray(b); struct.pack_into('<QI', b, 0, ctypes.addressof(a), len(conns)); fcntl.ioctl(fd, SETCRTC, b)

def main(pid):
    libc = ctypes.CDLL(None, use_errno=True); p = libc.syscall(434, pid, 0)   # pidfd_open; 438 is pidfd_getfd
    if p < 0: return say('no program ' + os.strerror(ctypes.get_errno())) or 1
    why = 'the menu has no screen open'
    for n in sorted(os.listdir('/proc/%d/fd' % pid), key=int):
        try:
            if not os.readlink('/proc/%d/fd/%s' % (pid, n)).startswith('/dev/dri/card'): continue
        except OSError: continue
        fd = libc.syscall(438, p, int(n), 0)
        if fd < 0: why = os.strerror(ctypes.get_errno()); continue
        try:
            was = shown(fd)
            if not was: raise OSError('no picture on it')
            fcntl.ioctl(fd, DROP)
        except OSError as e: why = str(e); os.close(fd); continue
        say('free'); sys.stdin.readline()
        try: fcntl.ioctl(fd, SET)
        except OSError as e: return say('no ' + str(e)) or 1
        try: put(fd, was)
        except OSError as e: return say('no picture back: ' + str(e)) or 1
        say('back'); return 0
    say('no ' + why); return 1

if __name__ == '__main__': sys.exit(main(int(sys.argv[1])))
