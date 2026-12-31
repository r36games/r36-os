// Checked-against: build/*.sh, build/r36s-image/*.sh, devices/, ultra-run/pack, ultra-run/native (how they name each other). 23 Dec 2026.
// Every script this repo's scripts and docs name is in the repo.   node tools/check-refs.mjs [folder]     exit 1 when one is missing
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import path from 'node:path';
const ROOT = process.argv[2] || '.', files = execFileSync('git', ['-C', ROOT, 'ls-files', '-co', '--exclude-standard', '-z'], {maxBuffer: 1e8}).toString().split('\0').filter(Boolean), have = new Set(files), base = new Set(files.map(f => path.posix.basename(f)));
const dirs = new Set(files.flatMap(f => f.split('/').slice(0, -1).map((_, i, a) => a.slice(0, i + 1).join('/'))));
// made during a build or part of Rockchip's rkbin, or run only when present; made-up names inside a test, and a stand-in for a version's name
const MADE = /(^|\/)(ultra_native\.node|rk915\.ko|rk915_(fw|patch)\.bin|ultra-splash|r36-landing|r36-memguard|r36-bt-pair|private-gate\.json)$|^(dist|work)\/|^build\/ddr5?\.txt$|^ultra-run\/(a\.mjs|a\.test\.mjs|net\/x\.sh)$|^docs\/release-notes\/VERSION\.json$|^devices\/(one|two)\/programs\.txt$|^tools\/(ddrbin_tool\.py|visual_check\.mjs|i18n_check\.mjs)$/;
let bad = 0, seen = 0; const miss = (f, i, r) => { bad++; console.log(`${f}:${i + 1}: names ${r}, which is not here`); };
for (const f of files) { const sh = /\.(sh|py)$/.test(f) && /^(build|devices|tools|ultra-run\/(pack|native|tools|kit\/shell))\//.test(f) || f === 'Makefile' || f.startsWith('.github/workflows/'), md = f.endsWith('.md') && !/(^|\/)(CHANGELOG|THIRD)/.test(f); if (!sh && !md) continue;
  readFileSync(path.join(ROOT, f), 'utf8').split('\n').forEach((l, i) => {
    if (md) { for (const m of l.matchAll(/\]\((?!https?:|#|mailto:)([^)#\s]+)(#[^)]*)?\)/g)) { seen++; const r = path.posix.normalize(path.posix.join(path.posix.dirname(f), m[1])); if (!have.has(r) && !dirs.has(r.replace(/\/$/, ''))) miss(f, i, r); } }
    if (sh && /^\s*(#|""")/.test(l)) return;
    // a repo path written out: build/x.sh, "$O/build/r36s-image/x.sh", $R/devices/...
    for (const m of l.matchAll(/(?:^|[\s"'`(=]|\$\{?[A-Z]+\}?\/|\/repo\/|\$\(CURDIR\)\/)((?:build|devices|tools|ultra-run|docs)\/[A-Za-z0-9_./-]+\.(?:sh|mjs|py|json|txt|c|service|png|patch|lock))\b/g)) { if (sh && f.startsWith('ultra-run/') && m[1].startsWith('tools/')) continue; seen++; if (!have.has(m[1]) && !MADE.test(m[1])) miss(f, i, m[1]); }
    // a neighbour: "$(dirname "$0")/x.sh", $D/x.c, /c/tools/x.sh, /r/x.sh
    if (sh) for (const m of l.matchAll(/(?:\$\(dirname "\$0"\)|\/c\/tools|\/r|\$\{?(?:D|H|T|SL|HERE)\}?)"?\/([A-Za-z0-9_-]+\.(?:sh|py|mjs|c))\b/g)) { const T = /test-|\/test\./.test(f); if (T) continue; seen++; if (!base.has(m[1])) miss(f, i, m[1]); } }); }
console.log(`check-refs: ${seen} names looked up, ${bad} missing`); process.exit(bad ? 1 : 0);
