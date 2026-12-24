#!/usr/bin/env python3
# Checked-against: U-Boot include/image.h (legacy header: 64 bytes; script type 6, arch arm 2, os linux 5). mkimage -T script without mkimage.
import struct, sys, zlib
body = open(sys.argv[1], 'rb').read(); data = struct.pack('>II', len(body), 0) + body
h = lambda c: struct.pack('>7I4B32s', 0x27051956, c, 1797177600, len(data), 0, 0, zlib.crc32(data), 5, 2, 6, 0, b'R36 Games OS')
open(sys.argv[2], 'wb').write(h(zlib.crc32(h(0))) + data)
