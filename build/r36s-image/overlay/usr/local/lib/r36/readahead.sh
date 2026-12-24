#!/bin/sh
# Checked-against: readahead.py (writes the list once the menu is up), r36-readahead.service (runs this at power-on, waited for by
# nothing). 18 Dec 2026, boot speed. Reads the parts of the menu's files the last start read ("path first-page pages" lines), in list
# order, so node, skia, Mesa and the runtime are in memory when the menu's node asks for them. A missing or changed file is skipped.
#   readahead.sh [LIST]
L=${1:-/var/cache/r36/readahead.list}; [ -s "$L" ] || exit 0
while read -r f s n; do [ -f "$f" ] && dd if="$f" of=/dev/null bs=4096 skip="$s" count="$n" status=none 2>/dev/null; done < "$L"
exit 0
