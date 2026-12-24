#!/usr/bin/env python3
# Checked-against: build-public-image.sh step 5 (sparse card image), ROCKNIX mkimage (bootloader at sector 64, first partition after it),
# MBR (a table entry's number need not follow the order on the card). 15 Dec 2026.
#   mkimg.py OUT BOOTLOADER P1 P2 P3 [P4] DISKID(hex)   MBR: p1 FAT32 bootable, p2 Linux (system A), p3 FAT32, p4 Linux (system B)
# On the card p4 sits between p2 and p3, so firstboot.sh can still grow p3 (R36GAMES) to the end of the card.
import os, struct, sys
out, ub, *parts, disk = sys.argv[1:]; at = 32768; plan = {}
assert os.path.getsize(ub) <= (32768 - 64) * 512, 'bootloader too big'
order = [0, 1, 3, 2] if len(parts) == 4 else list(range(len(parts)))
for i in order:
    n = os.path.getsize(parts[i]) // 512; plan[i] = (parts[i], at, n); at += (n + 2047) // 2048 * 2048
table = b''.join(struct.pack('<B3sB3sII', 0x80 if i == 0 else 0, b'\xfe\xff\xff', 0x83 if i in (1, 3) else 0x0c, b'\xfe\xff\xff', plan[i][1], plan[i][2]) for i in range(len(parts)))
with open(out, 'wb') as o:
    o.truncate(at * 512); o.seek(440); o.write(struct.pack('<IH', int(disk, 16), 0) + table.ljust(64, b'\0') + b'\x55\xaa')
    for p, s in [(ub, 64)] + [plan[i][:2] for i in order]:
        with open(p, 'rb') as f:
            pos = s * 512
            for b in iter(lambda: f.read(1 << 20), b''):
                if b.count(0) != len(b): o.seek(pos); o.write(b)
                pos += len(b)
print('image', at * 512, 'bytes')
