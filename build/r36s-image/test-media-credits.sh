#!/bin/bash
# The demo media's credit lines: library.py gives each item the line its folder's .credits.json names (empty when none), and the
# credits file itself is not a library item.   bash test-media-credits.sh
set -u; H=$(cd "$(dirname "$0")" && pwd); T=$(mktemp -d); F=0
ok() { if eval "$2"; then echo "ok   $1"; else echo "FAIL $1"; F=1; fi; }
mkdir -p $T/g/Movies $T/g/Music
: > "$T/g/Movies/Sintel.mp4"; : > "$T/g/Movies/Mine.mp4"; : > "$T/g/Music/Apple Cider.m4a"; printf 'x' > $T/g/Movies/CREDITS.txt
printf '{"Sintel.mp4": "(c) copyright Blender Foundation | durian.blender.org. CC BY 3.0."}' > $T/g/Movies/.credits.json
printf '{"Apple Cider.m4a": "\\"Apple Cider\\" by Zane Little Music, CC0 1.0"}' > $T/g/Music/.credits.json
R36_DRIVE=$T/g R36_EXTERNAL=$T/none R36_LIBRARY=$T/run python3 -I -B -c "import sys,runpy; sys.path.insert(0, '$H/overlay/usr/local/lib/r36'); runpy.run_path('$H/overlay/usr/local/lib/r36/library.py', run_name='lib')['scan']()"
J=$T/run/index.json; q() { python3 -I -c "import json,sys;i={x['title']:x for x in json.load(open('$J'))};print(i.get(sys.argv[1],{}).get('credit','MISSING'))" "$1"; }
ok "a movie gets its folder's credit line" '[ "$(q Sintel)" = "(c) copyright Blender Foundation | durian.blender.org. CC BY 3.0." ]'
ok "a song gets its credit line" '[ "$(q "Apple Cider")" = "\"Apple Cider\" by Zane Little Music, CC0 1.0" ]'
ok "a file with no line has an empty credit" '[ -z "$(q Mine)" ]'
ok "CREDITS.txt and .credits.json are not items" '[ "$(q CREDITS)" = MISSING ] && [ "$(python3 -I -c "import json;print(len(json.load(open(\"$J\"))))")" = 3 ]'
printf 'not json' > $T/g/Movies/.credits.json
R36_DRIVE=$T/g R36_EXTERNAL=$T/none R36_LIBRARY=$T/run python3 -I -B -c "import runpy; runpy.run_path('$H/overlay/usr/local/lib/r36/library.py', run_name='lib')['scan']()"
ok "a broken .credits.json gives empty lines, the list still comes" '[ -z "$(q Sintel)" ]'
exit $F
