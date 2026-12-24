// Checked-against: one-look.test.mjs (compares the numbers only); no test opened one-look.mjs beside an older console's logo.mjs. 23 Dec 2026
// The console puts its own brand/logo.mjs into every game: one-look.mjs must start beside a logo.mjs that has no drawAppLogo.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import {spawnSync} from 'node:child_process'; import {fileURLToPath, pathToFileURL} from 'node:url';
const find = d => fs.existsSync(path.join(d, 'ultra-run/kit/shell/one-look.mjs')) ? path.join(d, 'ultra-run/kit/shell') : find(path.dirname(d));
const SHELL = find(path.dirname(fileURLToPath(import.meta.url)));
test('one-look.mjs starts beside a logo.mjs without drawAppLogo', () => {
  const hook = `export async function load(u, c, n) { const r = await n(u, c); return u.endsWith('/brand/logo.mjs') ? {...r, source: String(r.source).replace('export function drawAppLogo', 'function drawAppLogo')} : r; }`;
  const code = `import {register} from 'node:module'; register('data:text/javascript,' + encodeURIComponent(${JSON.stringify(hook)})); const l = await import(${JSON.stringify(pathToFileURL(path.join(SHELL, 'brand/logo.mjs')).href)}); if (l.drawAppLogo) throw new Error('the old logo was not used'); const m = await import(${JSON.stringify(pathToFileURL(path.join(SHELL, 'one-look.mjs')).href)}); console.log(typeof m.createLook);`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {encoding: 'utf8'});
  assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /function/);
});
