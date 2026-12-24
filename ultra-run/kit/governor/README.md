# Frame-budget governor

Import `createGovernor` from `./kit/governor/index.mjs`. Lifted from the island's `core/governor.mjs` and made general.

```js
const gov = createGovernor({tier, targetMs: 20, qa: window.uqa})     // tier 'pc' = off, all detail kept
function frame(dt) {
  const t0 = performance.now()
  update(dt); render()
  const shed = gov.note(performance.now() - t0, dt)                    // the frame's own work, in ms
  camera.far = gov.pick('distance', 300, 120)                         // full detail .. least the game allows
  crowd.count = Math.round(gov.pick('crowd', 40, 0))
  effects.on = shed.effects < 2; lodBias = gov.share('lod')
}
```

Every 2 s window in which over 10% of frames run past `targetMs` sheds one level. Levels fill the steps in the order
given (default `effects` 2, `crowd` 3, `distance` 3, `lod` 2: ten levels, cheapest loss first). 10 s of good windows
give one level back. A level shed again within 30 s of coming back waits twice as long next time (to 120 s), so the
picture does not flap. Steps are the game's own: `steps: [{name: 'shadows', levels: 1}, ...]`, 1 to 8 steps of 1 to 4
levels. Never shed the hero model or the controls' response.

Hooks: `qa` gets `uqa.event('kit.governor', {dir, level, of, ms})` on every shed and recovery (behaviour QA sees when
detail dropped). `timing()` is the timing report (frame-work p50, p99, worst, frames over 50 ms, levels, sheds,
recoveries, own cost); write it to `factory/kit-timing.json` at the end of a `?qa` run.

## The drawing budget (20 Dec 2026)

`createBudget({tris, draws, fps})` keeps the rendered frame inside the console's limits, and gives back what it took. `note(triangles, draws, counts)`
once a frame returns `{view, detail, cuts}`: over for half a second takes a fifth off the view at once (four times at most; the detail group goes with the second cut);
3 seconds under 85 % of the limit and the view eases back, the detail group last, under 70 %. A cut soon after something came back doubles the next wait, up to a
minute, so the two never flicker. `counts` false (a loading screen) changes nothing. On `r36-base.mjs` a game with a loading screen of its own sets `g.loading = true`
while it shows. Tests: `node --test kit/governor/budget.test.mjs`.

## Power profile

The gate's console visit (the Ultra's and the R36S stage alike) writes `factory/power.json`: battery % a minute,
charging, CPU and GPU MHz, hottest SoC C, the play fps, frame-time p99, feel figures (p99, worst frame), the layout
type, and `cap30` when the visit also ran capped at 30. It ships beside the game. `powerPlan(profile, type)` (15 Dec, feel first):

- **drive, gun, action, sport, stunt, flight (and platform, and any unknown type) are never capped to 30 fps.** The plan
  lowers the CPU, and the GPU when the visit held its frame rate, to clock x p99 x 1.15 / 20 ms, only when that is under
  the visit's clock.
- **A 30 fps cap only for puzzle, kids, adventure, roll, pinball**, and only when the measured 30-capped run holds 30
  (fps 29.5+, p99 within 33 ms) and every feel figure is within 5 % of uncapped. Otherwise no cap.
- **idle**: every game drops to the lowest clock step in menus and pause.

The runtime (ultra-run.mjs) applies it: at start it reads power.json and ultra-game.json, `createClocks` lowers
`scaling_max_freq` and the GPU devfreq `max_freq` to the next available step up (never above the cap it found, never
1512 MHz), the shell's title and pause call `window.ultraPower.idle(true)`, play calls `idle(false)`, and quit
restores the clocks it found. The game's pacer uses `gov.plan.fpsCap`. Off on PC (`plan` null).

## Budget

**0 draws, 0 triangles, at most 0.1 ms a frame on the console** of its own work, checked as **0.005 ms on the build box**
(the console runs game code 13 to 18.5 times slower: kit/ultra-ratios.json). Measured on the build box: 0.0001 ms in the
node bench (200,000 frames), 0.0016 ms in the kit demo under ultra-run. Settings outside targetMs 8 to 50, more than 8 steps or more than 4 levels a step
throw RangeError, and `checkBudget()` throws RangeError when the measured cost per frame goes over.
`node kit/kit-budget.mjs [game]` runs the check. Tests: `node --test kit/governor/governor.test.mjs`.
