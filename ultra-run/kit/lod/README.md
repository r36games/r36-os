# Chase camera, detail and frame budget

Import `createCamera`, `span`, `trackRange`, `detail`, `createBudget` and `ULTRA_LIMITS` from `./kit/lod/index.mjs`.

```js
const camera = createCamera()
const scene = createBudget({draws:24,triangles:68988})
function frame(car,w,h) {
  scene.reset()
  const e = camera.follow(track,car,w,h)
  camera.project(e.x,e.y,e.z,e.yaw,e.pitch,e.focal,e.horizon,w,h)
  const {offset,count} = trackRange(world,car.z,16,110)
  if(count && scene.take(count/3)) drawRoad(camera.matrix,offset,count)
}
```

Use one camera per view. The eye and column-major matrix are reused. After projection, `visible(x,y,z,radius)` rejects off-screen spheres. `detail(relativeZ,29,79)` returns near, far or culled, with a 6 m rear margin. `span(origin,step,count,lo,hi)` returns a clamped half-open group range. Road offsets and counts are in indices.

## Budget

Math and culling add zero draws and zero triangles. The complete frame is limited to 30 draws and 69,000 triangles. Sunny Rally reserves 6 draws and 12 triangles for overlays, leaving **24 draws and 68,988 triangles** for the entire scene, including the road, vehicles, sky, water, pickups and effects. Reserve essential draws first. `fits(triangles, reservedDraws)` previews capacity. `take(triangles)` charges one draw or returns false without charging. Do this before each submission.

The 1,000,000,000 byte device ceiling includes runtime, allocations and graphics resources. Draw accounting cannot measure process memory. Check peak memory on the device.

Run `node --test kit/lod/lod.test.mjs`.
