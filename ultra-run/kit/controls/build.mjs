// Checked-against: layouts.json (the one table; factory/uf_standard.py reads it too), 14 Dec 2026. Games cannot import JSON, so
// layouts.mjs is written from it:  node kit/controls/build.mjs
import {readFileSync, writeFileSync} from 'node:fs';
const at = f => new URL(f, import.meta.url);
writeFileSync(at('./layouts.mjs'), '// written by build.mjs from layouts.json: change that file, not this one\nexport default ' + JSON.stringify(JSON.parse(readFileSync(at('./layouts.json'), 'utf8')), null, 1) + ';\n');
