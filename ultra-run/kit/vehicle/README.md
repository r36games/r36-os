# Vehicle

Import `createVehicle` and `checkVehicle` from `./kit/vehicle/index.mjs`. The track supplies `slope(z)` and `height(z)`. Coordinates are metres along +Z and metres right of the road centre, with angles in radians.

```js
const drive = createVehicle(track, {autoDrive:true, cruise:17.5, limit:4.46})
const car = drive.reset()
const previousZ = drive.step(car, 1/120, stickX)
```

Call `reset(existingState, z, x)` between races. Each step mutates that state and returns the previous Z for crossing checks. Steering is -1 to 1. With `autoDrive:false` supply a fourth argument for throttle from 0 to 1. Use a fixed step no longer than 1/30 second. Set `car.boost` in seconds. Read speed, vx, jump, pitch, roll, spin and bob for rendering.

Tune `steerSpeed`, `recenter`, `coast`, `edgeWidth`, `bendBrake`, `acceleration` and `totalAcceleration` for other handling. The controller reserves acceleration for bends, eases off near road edges and reuses the tangent between steps.

## Budget per car

Physics uses zero draws and zero triangles. At load time call `checkVehicle(kind, indexCounts)` with one triangle index count per draw. Include repeated meshes and optional effects at their peak. It throws if either limit is exceeded.

| Kind | Draws | Triangles | Included |
| --- | ---: | ---: | --- |
| player | 5 | 8,500 | Body, two axles, shadow, boost |
| near | 2 | 1,800 | Rival and shadow |
| far | 1 | 250 | Single rival mesh |
| showroom | 4 | 18,500 | Display body, two axles and shadow |

Run `node --test kit/vehicle/vehicle.test.mjs` from the kit branch root.
