#!/usr/bin/env python3
# The site's device support table, made from devices/*/device.json.
import json, glob, os
rows = [json.load(open(f)) for f in sorted(glob.glob(os.path.join(os.path.dirname(__file__), '..', 'devices', '*', 'device.json')))]
print(json.dumps([{k: r.get(k) for k in ('id', 'name', 'status', 'screen', 'slots')} for r in rows], indent=1))
