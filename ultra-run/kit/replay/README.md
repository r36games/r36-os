# Replay tape

Import `PoseTape` from `./kit/replay/index.mjs`. No dependencies. A ring of flat state samples for an instant replay viewer
(stunt games, killcams, action highlights, race ghosts). The same tape is what behaviour-qa's replay-mismatch check compares a rerun of the recorded input against.

```js
const tape = new PoseTape({capacity: 360, fields: ['x','y','z','yaw','t','score','phase'],
  linear: ['x','y','z','t'], angles: ['yaw'],
  groups: {actors: ['id','x','y','z','pose'], events: ['id','t','x','y','z','kind','seed']}})
if (g.ticks % 2 === 0) tape.record(g)           // after the step, before drawing (30 Hz from a 60 Hz step)
const s = tape.sample(seconds * 30, scratch)    // fractional position, caller-owned scratch, no allocation
```

- Fields are finite numbers, strings, booleans or null; nested or missing values throw and the visible ring stays intact.
- `linear` fields interpolate, `angles` turn the shortest arc, the rest (labels, score, phase, groups) step. Keep unwrapped
  wheel, crank, flip and spin phase as linear when winding matters.
- `at(i)` and groups in `sample` are borrowed: read-only while the live clock is frozen. Copy out anything durable.
- Give each actor a stable `id`; never blend actors by array index across spawns. Cap actors and recent events.
- Rebuild fragments from origin, seed and age with the live gravity, so forward and backward seeks agree.

Hide marks (skids, decals, wakes) newer than the replay cursor. A race ghost is a separate small stream (about 10 Hz, quantised), checked for length and finite fields on load and replaced only by a faster valid run.

Rules for the viewer (feel-bible.md section 11): playback never changes score, seeded random, saves or live timers and plays
no reward sounds; reset camera damping on a seek or cut; clear held input on return.
Test: `node --test kit/replay/replay.test.mjs`.
