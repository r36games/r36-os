// Checked-against: kit/shell/load-card.mjs (drawShellCard: the r36sgames.com logo card with the coloured road dashes, the bar, the
// percent), look/shell-card-720.png and look/shell-card-640x480.png, 17 Dec 2026.
// THE LOOK IS LOCKED: approved by. The loader card must draw pixel for pixel the
// baseline pictures. Only what drives the bar may change, and the stage words beside the percent, which change nothing else.
// Looked at again on 29 Dec 2026: the number stays, no words in its place. The card stays as it is; a number that stands is cured in how the game builds.
// To make the baselines again (only on purpose): node kit/shell/load-card-look.test.mjs --write
import test from "node:test";
import assert from "node:assert";
import {createRequire} from "node:module";
import {readFileSync, writeFileSync} from "node:fs";
import path from "node:path"; import {fileURLToPath, pathToFileURL} from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url)), rt = path.resolve(here, "../..");
const NC = createRequire(path.join(rt, "ultra-run.mjs"))("@napi-rs/canvas"); globalThis.Path2D = NC.Path2D;
const {drawShellCard} = await import(pathToFileURL(path.join(here, process.env.LOOK_CARD || "load-card.mjs")).href);
// The approved pictures hold their words in DejaVu Sans, as on the build box. A machine without it (Windows) draws them in the next letters
// of the list, so there every dot but the words is held to the approved picture, and the test says so.
const WORDS = NC.GlobalFonts.has("DejaVu Sans"), barAt = (W, H) => Math.round(H * .64) + Math.max(21, Math.round(34 * Math.min(W, H) / 720)) * 1.05;
const inWords = (W, H, i) => { const y = Math.floor(i / 4 / W), b = barAt(W, H), k = Math.min(W, H) / 720; return y >= H * .6 && (y < b - 3 * k || y > b + 15 * k); };
const SIZES = [[720, 720], [640, 480]], O = {title: "BLACKLINE", tip: "Hold the e-brake to slide", news: null, text: 1, shown: .62, sec: 1.2};
const draw = (W, H, o) => { const c = NC.createCanvas(W, H), x = c.getContext("2d"); drawShellCard(x, W, H, o); return {c, d: x.getImageData(0, 0, W, H).data}; };
const base = (W, H) => path.join(here, "look", `shell-card-${W === H ? W : W + "x" + H}.png`);
if (process.argv.includes("--write")) { for (const [W, H] of SIZES) writeFileSync(base(W, H), draw(W, H, O).c.toBuffer("image/png")); console.log("baselines written"); }
else for (const [W, H] of SIZES) {
  const ref = async () => { const im = await NC.loadImage(readFileSync(base(W, H))), c = NC.createCanvas(W, H), x = c.getContext("2d"); x.drawImage(im, 0, 0); return x.getImageData(0, 0, W, H).data; };
  test(`loader card ${W}x${H} is the approved look, pixel for pixel`, async t => {
    const a = draw(W, H, O).d, b = await ref(); let diff = 0; if (!WORDS) t.diagnostic("no DejaVu Sans here: all but the words compared");
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i] && (WORDS || !inWords(W, H, i))) diff++;
    assert.equal(diff, 0, diff + " channel values differ from the approved card");
  });
  test(`loader card ${W}x${H}: the stage words change only the percent line`, async () => {
    const a = draw(W, H, {...O, stage: "Building track"}).d, b = WORDS ? await ref() : draw(W, H, O).d; let lo = H, hi = -1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = 4 * (y * W + x); if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2]) { lo = Math.min(lo, y); hi = Math.max(hi, y); } }
    assert.ok(hi >= 0, "the words are drawn");
    const k = Math.min(W, H) / 720, bar = Math.round(H * .64) + Math.max(21, Math.round(34 * k)) * 1.05;
    assert.ok(lo > bar && hi - lo < 60 * Math.max(1, k), "changed rows " + lo + " to " + hi + ", only the line under the bar");
  });
}
