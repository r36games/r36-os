# HUD cache

Import `createHudCache` from `./kit/hud-cache/index.mjs`. Supply a layer factory returning a canvas in the compositor. An optional `createCanvas` creates offscreen sprites.

```js
const hud = createHudCache({createLayer:id=>shell.layer(id)})
const score = hud.layer('score')
hud.reset(scale)
score.size(12,12,128,48)
const plaque = hud.sprite('plaque',128,48,paintPlaque)
if(score.start(points)) {
  hud.stamp(score.g,plaque,0,0,true)
  drawDigits(score.g,points)
}
```

Use logical coordinates. `start(key)` shows the layer, clears only on change, and returns whether to paint. Use `invalidate()` for theme changes and `hide()` for menus. After `reset(scale)`, size each layer and rebuild sprites. Keys must identify the whole bitmap. The last stamp argument requests a native pixel copy on a cleared background. Leave it false to composite transparent artwork over other content.

## Budget

Six visible layers maximum, accounted as **6 draws and 12 triangles** per frame. A sprite adds no GPU submissions. Count the total across visible caches. Sunny Rally hides its menu when the driving HUD is visible. The default 16 MiB cache counts RGBA layers, sprites and optional pixel copies. If a pixel copy would exceed the limit it uses regular compositing. An oversized required allocation throws. Read `bytes` and `visibleLayers` for diagnostics.

Run `node --test kit/hud-cache/hud-cache.test.mjs`.
