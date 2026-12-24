#!/bin/bash
# Checked-against: build/arrow-gate.py, the runtime's native/ultra_native.c w_open. 23 Dec 2026. The gate on real add-ons from the component store: the right one passes; the older ones are refused; so is the right one with
# its call changed by hand (the arrow switched on instead, the call taken out, a value that cannot be read), and a file that is no add-on.
#   bash build/test-arrow-gate.sh STORE      STORE: the component store ($HOME/r36os-build/artifacts); exit 1 on any failure
set -u; H=$(cd "$(dirname "$0")" && pwd); ST=${1:?the component store}/ultra-native; T=$(mktemp -d); bad=0
right=$(awk '$1=="ultra-native"{print $3}' "$H/../devices/r36-ultra/components.lock" | cut -c1-8); R=$ST/$right/trixie-arm64/ultra_native.node
python3 -B "$H/arrow-gate.py" "$R" && echo "ok   the locked add-on $right passes" || { echo "FAIL the locked add-on $right"; bad=1; }
other=$(awk '$1=="ultra-native"{print $3}' "$H/../devices/r36s/components.lock" | cut -c1-8); [ "$other" = "$right" ] && echo "ok   the R36S carries the same add-on" || { echo "FAIL the R36S names $other, the Ultra $right"; bad=1; }
for v in 8d78134b 1174e7fd; do python3 -B "$H/arrow-gate.py" "$ST/$v/trixie-arm64/ultra_native.node" >/dev/null 2>&1 && { echo "FAIL $v passes with the arrow on"; bad=1; } || echo "ok   $v, before the fix, is refused"; done
python3 - "$R" "$T" <<'P'
import struct, sys
b = open(sys.argv[1], 'rb').read(); at = b.find(struct.pack('<I', 0x52880400)); c = [i for i in range(at, at + 64, 4) if struct.unpack_from('<I', b, i)[0] >> 26 == 0x25]   # mov w0, #0x4020, then the calls: SDL_Init, SDL_ShowCursor
assert at > 0 and len(c) >= 2
for n, off, w in (('on', c[1] - 4, 0x52800020), ('gone', c[1], 0xd503201f), ('unread', c[1] - 4, 0xb94003e0)):   # mov w0, #1; nop; ldr w0, [sp]
    x = bytearray(b); struct.pack_into('<I', x, off, w); open('%s/%s.node' % (sys.argv[2], n), 'wb').write(x)
P
echo "not an add-on" > "$T/text.node"
for n in on gone unread text; do [ -s "$T/$n.node" ] || { echo "FAIL $n was not made"; bad=1; continue; }; python3 -B "$H/arrow-gate.py" "$T/$n.node" > "$T/out" 2>&1 && { echo "FAIL $n passes"; bad=1; } || echo "ok   $n is refused: $(tail -1 "$T/out" | cut -c1-110)"; done
rm -f "$T"/*.node "$T/out"; rmdir "$T"; [ $bad = 0 ] && echo "arrow gate: passed" || echo "arrow gate: FAILED"; exit $bad
