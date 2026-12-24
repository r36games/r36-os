# Chunked world streaming

Import `createStream` from `./kit/stream/index.mjs`. Lifted from the island's `world/stream.js` and made engine-free.

```js
const world = createStream({nx: 32, nz: 32, size: 64, ring: 1, ahead: 1.5, parseMs: 2,
  load: (i, j) => fetch(`world/c${i}_${j}.chunk`).then(r => r.arrayBuffer()),  // a DATA name, never .glb/.bin/.png
  parse: (i, j, bytes) => makeChunkMesh(bytes),                              // build meshes; timed against parseMs
  drop: (i, j, mesh) => { scene.remove(mesh); mesh.geometry.dispose() },
  name: (i, j) => `c${i}_${j}.chunk`, tris: (i, j) => triCount[j * 32 + i], triCap: 45000, qa: window.uqa})
await world.start(player.x, player.z)          // at scene start, behind the loading screen: no frame budget
function frame() { world.update(player.x, player.z, player.vx, player.vz) }
```

Per frame it wants the ring round the player and the ring round where the player will be in `ahead` seconds, loads the
missing ones nearest the line of travel first (at most `inFlight` at once), parses arrivals for at most `parseMs`, and
drops chunks past `keepRing` of both. A frame in which the player stands in an unparsed chunk is a miss.

Measured in the tests (0.8 s per load, 50 m chunks, 60 m/s): without prefetch 1,021 frames in 30 s stood on an
unparsed chunk; with `ahead: 1.5` 28; with 4 loads in flight 0.

**The runtime's new-scene hold.** ultra-run holds the picture while files named `.glb .gltf .bin .png .jpg .webp .ktx
.ktx2 .basis .hdr .exr .dds` are in flight (up to 4 s). That is right for a scene start (`start()`), wrong in play: a
streamed `.glb` would freeze the screen while it loads. So streamed chunks use a data name (`.chunk`, `.dat`); `name()`
is checked once per chunk and a held name throws RangeError in play. Textures for streamed chunks are loaded at scene
start (one atlas), never per chunk.

Hooks: `qa` gets `kit.stream.miss` (with the cell) and `kit.stream.fail`; `timing()` reports loads, parses, drops,
misses, miss frames, parse average and worst, overruns, queue depth, resident chunks and triangles, own cost.

## Budget

**0 draws and 0 triangles of its own; at most 0.2 ms a frame bookkeeping on the console (checked as 0.01 ms on
the build box), plus parse time capped at parseMs (default 2,
at most 4 ms) a frame; ring at most 2, at most 49 chunks resident; triCap at most 69,000** (the shown chunks' triangles,
counted with `tris`; a chunk that would go over is parked and asked for again later). Measured bookkeeping on the build box: 0.0011 ms a frame
in the node bench (256 x 256 grid), 0.0028 ms in the kit demo under ultra-run. Settings past these throw RangeError; `checkBudget()` throws RangeError when the
cost, resident count or triangle cap is exceeded. One parse over parseMs counts as an overrun: the kit's budget check
fails a game when over 5% of parses overrun (make the chunks smaller). Tests: `node --test kit/stream/stream.test.mjs`.
