// Checked-against: home.sh (OS: builds /var/cache/r36/ultra-run.blob from this file once the menu is up, checks
// globalThis.__r36linkedom, then starts node with --snapshot-blob), ultra-run.mjs (takes linkedom from globalThis.__r36linkedom when
// there), vendor/linkedom.cjs (tools/bundle-linkedom.sh). 18 Dec 2026, boot speed.
// THE NODE STARTUP SNAPSHOT: linkedom already evaluated in the heap node starts from (node --snapshot-blob B --build-snapshot this).
// The snapshot builder's require gives built-ins only, so the bundle is evaluated over its own text as a CommonJS function (its one
// optional require, "canvas", fails as in a browser and it takes its shim). Its single Intl.NumberFormat holds an ICU handle that a
// snapshot cannot keep, so while it loads Intl.NumberFormat makes the real one at first use instead.
// an arm64 computer (Cortex-A76): linkedom ready in 41 ms from the blob against 101 ms by require.
const fs = require('node:fs'), path = require('node:path');
const file = [path.join(__dirname, 'linkedom.cjs'), '/opt/r36/vendor/linkedom.cjs'].find(f => fs.existsSync(f));
const src = fs.readFileSync(file, 'utf8'), NF = Intl.NumberFormat;
Intl.NumberFormat = class { constructor(l, o) { this.l = l; this.o = o; } get f() { return this._f || (this._f = new NF(this.l, this.o)); }
  format(v) { return this.f.format(v); } formatToParts(v) { return this.f.formatToParts(v); } resolvedOptions() { return this.f.resolvedOptions(); } };
const m = {exports: {}};
try { new Function('exports', 'require', 'module', '__filename', '__dirname', src)(m.exports, require, m, file, path.dirname(file)); } finally { Intl.NumberFormat = NF; }
globalThis.__r36linkedom = m.exports;
