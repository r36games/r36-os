# In-game UI: speedo, minimap, objective markers, dialogue

Import `createUI` from `./kit/ui/index.mjs`. One 2D canvas marked `data-ultra-layer` holds every widget.

```js
const ui = createUI({canvas: hudCanvas, width: innerWidth, height: innerHeight, qa: uqa})
const speedo = ui.speedo({max: 200}), map = ui.minimap({path: [[x, z], ...], makeCanvas})
const marks = ui.markers({max: 2}), talk = ui.dialogue()
talk.say('MARA', ['Get to the pier before the ferry leaves.'])
function frame(dt) {
  speedo.set(kmh, gear); map.dot(0, car.x, car.z, '#ff5a3c', true)
  v.set(goal.x, goal.y, goal.z).project(camera); marks.set(0, (v.x + 1) / 2 * W, (1 - v.y) / 2 * H, metres, v.z > 1)
  talk.update(dt); if (pressedA) talk.next()
  ui.update()                     // redraws only when something it shows changed
}
```

Sizes are in mm: the Ultra is 720 px over 71.8 mm, the R36S 640 px over 71.1 mm (the shell's own figures), so one layout
reads the same on a 4" 720 x 720 and a 640 x 480. `ui.px(mm)` is the only way to a font; anything under 2.1 mm (21 px at
720 x 720, 19 px at 640 x 480) throws RangeError. Markers on screen show a ring and the distance; off screen or behind,
an arrow on the edge. Dialogue types out, wraps to the box, `next()` completes the line or moves on.

Hooks: `qa` gets `kit.ui.resize` and `kit.ui.dialogue`; `rects()` gives widget rectangles for the UI-overlap
detectors; `timing()` reports redraws, peak redraws a second, the text floor and own cost.

## Budget

**1 draw and 2 triangles (one layer quad); at most 20 layer redraws a second (each sends the layer to the chip); at most
0.4 ms a frame on the console, checked as 0.02 ms on the build box; no text under 2.1 mm.** The speedo needle redraws at most
15 times a second. `checkBudget()` throws when the cost or the redraw rate goes over.
Tests: `node --test --test-concurrency=1 kit/ui/ui.test.mjs`.
