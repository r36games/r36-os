# Animation: standard rig, blending, animated crowds

Import from `./kit/anim/index.mjs`.

```js
const rig = mapRig(skinnedMesh.skeleton.bones)            // the 17 standard bones, found by name (Mixamo and the usual)
const hero = createBlender(rig, makeLocomotion(), {fade: 0.2, qa: uqa, id: 'hero'})   // or your own clips
function frame(dt) { hero.move(groundSpeed); hero.update(dt) }                     // idle, walk, run, no foot slide
const crowd = createCrowd(THREE, scene, {count: 300})     // ONE draw for the whole crowd, limbs swing in the shader
crowd.set(i, x, z, yaw, speed); crowd.show(gov.pick('crowd', 300, 0)); crowd.update(dt)
```

**Standard rig** (`STANDARD_RIG`): hips, spine, chest, neck, head, upperArm/lowerArm/hand L and R, upperLeg/lowerLeg/foot
L and R. Every factory character maps to it, so clips and the blender are shared; `mapRig` throws for a missing bone.
**Blender**: clips on the standard rig (`{duration, speed, keys: {bone: [t, x, y, z, w] ...}}`), crossfaded by slerp with
weights that sum to 1, at most 3 layers; `move(speed)` picks idle, walk or run and sets the playback rate to the ground
speed over the clip's own, and locomotion layers stay phase-synced while they cross, so feet do not slide.
**Crowd**: a 72-triangle person, instanced; per person position, facing, speed and a phase; the vertex shader swings
arms and legs (idle sway, walk, run by speed) and bobs the body. No skinning anywhere.

Hooks: `uqaState()` (`anim`, `animSpeed`) for the anim/speed and T-pose detectors; `qa` gets `kit.anim.play`;
`timing()` and `cost()` for the timing report.

## Budget

**Crowd: 1 draw, at most 330 people and 24,000 triangles (a third of the frame). Blender: 0 draws of its own, at most
3 layers, at most 0.4 ms a frame on the console per character, checked as 0.02 ms on the build box.** More people or
triangles throw RangeError; `checkBudget()` throws when cost, draws or triangles go over.
Tests: `node --test --test-concurrency=1 kit/anim/anim.test.mjs`.
