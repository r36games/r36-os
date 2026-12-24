# Autoscale: the most picture this machine can hold

Import from `./kit/autoscale/index.mjs`. For games in a browser, on anything from an old laptop to a gaming PC. The hardware's name gives only the
first guess. The game's own view is then timed behind the loading screen, and the answer is watched while people play.

```js
const gl = renderer.getContext(), chip = chipTimer(gl)
const scaler = createAutoscale({levels: 12, apply: setPicture, key: 'my-game 1.2', about: machine({gl}), store: localStorage})
// behind the loading card, once everything is made: draw the heaviest usual view
await scaler.calibrate({gl, draw: () => renderer.render(scene, camera)})
// each picture
chip.begin(); renderer.render(scene, camera); chip.end()
scaler.frame(msSinceLast, {work: gameMs, chip: chip.ms, counts: playing})
// at a camera cut, a menu, a loading screen: a change that was waiting is made here
scaler.quiet()
// Options: the player's own choice, or null for automatic
scaler.choose(level)
```

## What it does
- **Level 0 is the least the game allows, the last level is everything.** `apply(level)` sets sharpness, shadow size, effects and so on. Drawing
  only: physics, rules, view width and anything two players share never follow it.
- **A better picture only comes in at a quiet moment.** A lighter one waits for one too, for at most `patience` (6) seconds. When play is badly slow
  (under 60 % of the rate) it comes at once, and jumps straight to about where it should hold.
- **The same machine gets the same level.** The answer is kept per game, graphics chip and screen. A level that did not hold is asked again only after
  a rest, which doubles.
- **It lets go when the picture is not what is slow.** Two levels given up with nothing gained: the picture goes back, and stays.
- **At the lowest level and still slow, it writes one line** beginning `AUTOSCALE at its lowest level`. That game needs fixing.
- One long stop, a hidden tab, loading and menus change nothing.

## On a console
The locked rate and the console's limits stay as they are. Pass `rate: 30` (or the locked rate) and it only chooses how much picture to spend inside
them, by the chip's measured time. It never touches the clocks. Not yet run on a console.

## Budget
0 draws, 0 triangles, under 0.005 ms a picture on the build box. Tests: `node --test kit/autoscale/autoscale.test.mjs`. `sim.mjs` is the pretend
machine they use: 288 of them measured behind the loading screen, 48 without.

## Hold: how much the machine can keep (before loading)
`hold.mjs`. Autoscale works by time, after everything is loaded. A machine can run out of memory before that: BLACKLINE 1.9.14 on a
1.6 GB TV loaded as a desktop PC, grew to 930 MB and ended with `EGL_BAD_ALLOC` (21 Dec 2026). Hold is decided first, by the same
rule on a PC, a phone, a TV and a console.

```js
const about = machine({gl}), runs = runMemory(localStorage, 'my-game', about)
const h = hold({about, maxTexture: gl.getParameter(gl.MAX_TEXTURE_SIZE), store: localStorage, key: 'my-game'})   // a console passes memoryMB
// h.smooth -> antialias for the renderer; h.textureMax -> fitPicture(w, h, h.textureMax) for every stored picture;
// h.shadowMax -> the largest shadow; fitSharpness(innerWidth, innerHeight, devicePixelRatio, h.dotsMax) -> the first pixel ratio
runs.begin('load', {step: h.step}); /* ...load... */ runs.phase('play', {loadMs})
canvas.addEventListener('webglcontextlost', () => runs.lost()); addEventListener('visibilitychange', () => runs.hidden(document.hidden))
addEventListener('pagehide', () => runs.end({fps, low, level: scaler.level}))
```

- **Four steps: least, small, medium, full.** A quarter of the machine's memory is the budget; the step follows it. Only how big stored
  pictures are, chip edge smoothing, shadow size and the first sharpness. Never what is in the game.
- **A run that ends badly lowers it one step for that machine and game:** graphics lost, stopped while loading in view, or twice
  running while playing in view. A phone closing a hidden program does not count. The player's own choice wins; Automatic forgets.
- **Every run leaves a line** (step, level, load time, rate, clean or not), the last twelve, from `runs.report()`: that is how a
  machine we do not own gets measured.
- Not yet in any game. Thresholds come from one TV and the handhelds' known figures; they are first values, to be moved by measurements.
  Tests: `node --test kit/autoscale/hold.test.mjs`.
