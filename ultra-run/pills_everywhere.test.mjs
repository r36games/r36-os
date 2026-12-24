// Checked-against: kit/shell/brand/splash.mjs (drawPillRow, drawPillBar, drawPills: the one loader), kit/shell/load-card.mjs (the game
// loading card), kit/shell/connect.mjs (installs, Wi-Fi joins, the cable link, the Settings update), games/store/store-app.mjs (Store
// installs), games/connect, settings/transfer.mjs, kit/shell/ultra-shell.mjs (the shell's own loading screen). 18 Dec 2026.
// THE PILLS ARE EVERY LOADER (18 Dec). A code scan of the runtime
// and its kit: no progress bar drawn by hand, no spinner, no <progress>, outside the pill component; and renders of the game card and the
// connecting picture: the five pill colours in a row, no gold bar.
import test from 'node:test'; import assert from 'node:assert'; import {readFileSync, readdirSync, statSync} from 'node:fs'; import path from 'node:path'; import {fileURLToPath} from 'node:url'; import {createRequire} from 'node:module';
const here = path.dirname(fileURLToPath(import.meta.url));
const SKIP = /(^|\/)(node_modules|vendor|out|state|compat|proof|tools|design|factory)(\/|$)|\.test\.mjs$|^kit\/shell\/brand\/splash\.mjs$|^games\/_home\/shell\/brand\/splash\.mjs$/;
const GAMES = /^games\/(_home|store|connect|ultra-settings|together)\//;   // (the runtime's own screens; a game's play code is its own)
const walk = (d, out = []) => { for (const n of readdirSync(path.join(here, d))) { const r = d ? d + '/' + n : n; if (SKIP.test(r)) continue; if (statSync(path.join(here, r)).isDirectory()) walk(r, out); else if (/\.mjs$/.test(n)) out.push(r); } return out; };
export const RULES = [
  [/(?<!Math\.)\b(rr|round|fillRect)\([^;]*\*\s*(Math\.min\(1,\s*)?\(?(m\.|s\.|S\.|B\.)?(pct|progress|shown|loaded|frac)\b/, 'a progress bar drawn by hand'],
  [/arc\([^;]*,\s*a,\s*a\s*\+\s*\d/, 'a spinner'],
  [/<progress\b|\bspinner\b(?![^\n]*\/\/ ?pills-ok)/i, 'a spinner or <progress>'],
  [/\.bar i\{[^}]*linear-gradient\(90deg,#ff7a1a/, 'the old transfer bar'],
];
export function scan(files = walk('').filter(f => !f.startsWith('games/') || GAMES.test(f))) { const bad = [];
  for (const f of files) readFileSync(path.join(here, f), 'utf8').split('\n').forEach((l, i) => { if (/^\s*\/\//.test(l)) return; for (const [re, what] of RULES) if (re.test(l)) bad.push(`${f}:${i + 1}: ${what}`); });
  return bad; }
test('code scan: no loader or progress outside the pill component', () => { assert.deepStrictEqual(scan(), []); });
test('the scan catches the old bars', () => {
  assert.strictEqual(RULES.filter(([re]) => re.test("x.fillStyle = T.accent; sh.round(x, bx, by, Math.max(10 * u, bw * Math.min(1, m.progress || 0)), 10 * u, 5 * u); x.fill();")).length, 1);
  assert.strictEqual(RULES.filter(([re]) => re.test("x.fillStyle = VIOLET; rr(50, Y + 40, Math.max(10, 620 * pct / 100), 10, 5); x.fill(); }")).length, 1);
  assert.ok(RULES.some(([re]) => re.test("x.beginPath(); x.arc(bx, y, 12 * u, a, a + 4); x.stroke();"))); });
const NC = createRequire(path.join(here, 'ultra-run.mjs'))('@napi-rs/canvas'); globalThis.Path2D = NC.Path2D;
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
function pillRow(d, W, H, cols) { for (let y = 0; y < H; y++) { let k = 0, run = 0; for (let x = 0; x < W; x++) { const i = (y * W + x) * 4, c = hex(cols[k]);
  if (c.every((v, j) => Math.abs(v - d[i + j]) <= 10)) { if (++run > 3) { k++; run = 0; while (x < W - 1) { const i2 = (y * W + x + 1) * 4; if (!c.every((v, j) => Math.abs(v - d[i2 + j]) <= 30)) break; x++; } if (k === cols.length) return y; } } else run = 0; } } return -1; }
test('renders: the game card and an install show the pills, no gold bar', async () => {
  const {PILLS} = await import('./kit/shell/brand/splash.mjs'), {drawCard} = await import('./kit/shell/load-card.mjs'), {connectState, drawConnect} = await import('./kit/shell/connect.mjs');
  for (const [W, H] of [[720, 720], [640, 480]]) {
    const c = NC.createCanvas(W, H), x = c.getContext('2d'); drawCard(x, W, H, {title: 'GAME', shown: 1}); assert.ok(pillRow(x.getImageData(0, 0, W, H).data, W, H, PILLS) > 0, `${W}x${H} game card: five lit pills`);
    const c2 = NC.createCanvas(W, H), x2 = c2.getContext('2d'), s = connectState('install'); s.name = 'GAME'; s.p = s.shown = 1; s.state = 'done'; drawConnect(x2, W, H, s, 0, id => id);
    assert.ok(pillRow(x2.getImageData(0, 0, W, H).data, W, H, PILLS) > 0, `${W}x${H} install: five lit pills`); }
});
