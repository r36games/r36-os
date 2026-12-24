// Checked-against: kit/shell/brand/splash.mjs (drawPills, pillsAt), games/_home/home.mjs (drawBoot: the menu's boot picture),
// os r36s-image/ultra-splash.c loader() (the same pills at power-on). 18 Dec 2026.
// ONE LOADER LOOK FROM POWER-ON TO THE MENU, NEVER GOLD (after the coloured-pill splash the menu's
// boot picture showed a thin gold bar). Renders the boot picture at both console sizes and checks the pill row: the five pills in their
// colours where the splash draws them, and no run of gold wider than one pill anywhere in the row.
import test from 'node:test'; import assert from 'node:assert'; import {createRequire} from 'node:module'; import {readFileSync} from 'node:fs'; import path from 'node:path'; import {fileURLToPath} from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)), NC = createRequire(path.join(here, 'ultra-run.mjs'))('@napi-rs/canvas'); globalThis.Path2D = NC.Path2D;
const S = await import('./kit/shell/brand/splash.mjs');
const hex = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
export function goldRuns(d, w, y0, y1, maxRun) { const bad = []; for (let y = y0; y < y1; y++) { let run = 0; for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, r = d[i], g = d[i + 1], b = d[i + 2];
  if (r > 200 && g > 170 && g < 225 && b < 110) { if (++run > maxRun) { bad.push([x, y]); break; } } else run = 0; } } return bad; }
test('the menu boot picture draws the pill loader, never a gold bar', () => {
  for (const [w, h] of [[720, 720], [640, 480]]) { const c = NC.createCanvas(w, h), x = c.getContext('2d'); x.fillStyle = '#0b0b18'; x.fillRect(0, 0, w, h); S.backdrop(x, w, h); S.drawPills(x, w, h, 5);
    const P = S.pillsAt(w, h), d = x.getImageData(0, 0, w, h).data;
    S.PILLS.forEach((col, k) => { const cx = P.x0 + k * (P.bw + P.gap) + (P.bw >> 1), cy = P.y0 + (P.bh >> 1), i = (cy * w + cx) * 4, want = hex(col);
      assert.ok(want.every((v, j) => Math.abs(v - d[i + j]) <= 6), `${w}x${h} pill ${k + 1} is ${[d[i], d[i + 1], d[i + 2]]}, not ${want}`); });
    assert.deepStrictEqual(goldRuns(d, w, P.y0 - 2 * P.bh, P.y0 + 3 * P.bh, P.bw + 2), [], `${w}x${h}: a gold bar in the pill row`); }
});
test('the old gold bar would fail the check', () => { const w = 720, h = 720, c = NC.createCanvas(w, h), x = c.getContext('2d'), P = S.pillsAt(w, h); x.fillStyle = '#0b0b18'; x.fillRect(0, 0, w, h);
  x.fillStyle = '#ffce41'; x.fillRect(w / 2 - 90, P.y0, 180, 4); assert.ok(goldRuns(x.getImageData(0, 0, w, h).data, w, P.y0 - 2 * P.bh, P.y0 + 3 * P.bh, P.bw + 2).length); });
test('home.mjs boot picture uses drawPills and has no gold bar', () => { const s = readFileSync(path.join(here, 'games/_home/home.mjs'), 'utf8');
  assert.match(s, /drawPills\(B\.px, cv\.width, cv\.height, B\.p/); assert.doesNotMatch(s, /\[1, \.808, \.255\]/);
  for (const f of ['kit/shell/brand/splash.mjs', 'games/_home/shell/brand/splash.mjs']) assert.doesNotMatch(readFileSync(path.join(here, f), 'utf8'), /fillStyle = BRAND\.gold; const lw/, f); });
