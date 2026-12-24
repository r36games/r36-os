# AI: path followers, traffic, opponents, people, chase and flee

Import from `./kit/ai/index.mjs`. Engine-free, no allocation per frame.

```js
const ring = createPath(points, {closed: true, speeds})          // a road or track centre line
const opp = createDrivers(ring, {count: 6, lanes: [-0.6], topSpeed: 44, kind: 'opp', rubber: 1, qa: uqa})
const traffic = createDrivers(ring, {count: 10, lanes: [1.2], topSpeed: 22, qa: uqa})
const people = createPeople({count: 24, waypoints, walkable: (x, z) => onPavement(x, z), qa: uqa})
opp.track(uqa); traffic.track(uqa); people.track(uqa)            // behaviour QA reads their states
function frame(dt) {
  opp.step(dt, {s: ring.nearest(car.x, car.z, lastS)}); traffic.step(dt)   // kinematic
  const c = opp.control(i); /* kit/vehicle input */ opp.sync(i, x, z, yaw, speed, dt)  // or physics cars
  people.scatter(car, 10); people.step(dt); people.chase(0, thief); people.flee(1, dog)
}
```

Drivers: speed from the path and the bend ahead (v = sqrt(lateral g / curvature)), gap keeping behind the car in front
(IDM: never closer than `gap`, 1.2 s headway), lanes as offsets in lane widths, a rubber band for opponents (+-15% by
distance to the player), pure-pursuit steering for physics cars, and a stuck car (wanting to move, under 0.5 m/s for
2 s) reverses for 1 s. A car waiting behind another is not "wanting to move". People walk between waypoints, keep apart
(separation), slide along walls given by `walkable`, face the way they move, re-pick a goal after 3 s without
progress; `chase` arrives and stops at 1.2 m, `flee` runs until 18 m away, `scatter` parts a crowd round a threat.

Hooks: `uqaState(i)` (`p`, `v`, `yaw`, `want`, and for people `anim`, `animSpeed`) for the stuck, overlap, moonwalk and
anim/speed detectors; `qa` gets `kit.ai.unstick`, `kit.ai.chase`, `kit.ai.flee`; `timing()` reports agents, unsticks,
overlaps, re-picks and own cost.

## Budget

**0 draws, 0 triangles; at most 96 agents in one group; at most 1.0 ms a frame on the console per group, checked as
0.05 ms on the build box.** Measured (node, this PC): 64 cars in 3 lanes 0.018 ms a frame, 32 people 0.010 ms. Tests: 12
cars in 2 lanes for 3 minutes never close under 2 m and never stand 4 s. More agents throw RangeError;
`checkBudget()` throws when the cost goes over. Tests: `node --test --test-concurrency=1 kit/ai/ai.test.mjs`.
