# Game sound: engine, positional, music, one format

Import from `./kit/audio/index.mjs`.

**One format: WAV, PCM 16-bit, 24000 Hz, mono** (`AUDIO_FORMAT`). The console's runtime decodes WAV; it has no OGG
decoder, and MP3 only in builds with the minimp3 add-on. `checkSound(name, bytes)` throws RangeError for anything else.

```js
const ctx = new AudioContext()                         // inside the first keydown
const mix = createMixer(ctx, {maxVoices: 12, qa: window.uqa})
const buf = n => fetch(n).then(r => r.arrayBuffer()).then(b => mix.decode(n, b))
const engine = createEngine(mix, {on: [[1000, await buf('a/on_1000.wav')], [3000, ...], [5500, ...]],
                                  off: [[1000, await buf('a/off_1000.wav')], [4000, ...]], idleRpm: 900, maxRpm: 7000})
const space = createSpace(mix, {ref: 4, max: 60}), music = createMusic(mix, {fade: 2})
const siren = space.add(sirenBuf, x, z, {loop: true}); music.play('city', cityBuf)
function frame(dt) {
  mix.begin()
  engine.update(car.rpm, car.throttle)                 // rpm layers: two rungs either side, on and off throttle
  siren.x = cop.x; siren.z = cop.z; siren.vx = cop.vx; siren.vz = cop.vz
  space.update(cam.x, cam.z, car.vx, car.vz)           // distance gain, doppler pitch, voice stealing
  music.update(dt)                                     // equal-power crossfade after music.play(name, buf)
  mix.end()
}
```

Engine: recorded loops at a ladder of rpm, the two rungs either side of the rpm crossfaded at equal power, rate =
rpm / rung, on-throttle and off-throttle ladders mixed by load (one ladder works too). A rung changes only on the voice
that is silent at that moment: no gap, no click. Positional: gain falls from `ref` to silent at `max`; closing speed
bends pitch (doppler); when the mixer is full the quietest looping emitter gives its voice up. There is no panner on
the console, so there is no left/right. Music: `play()` crossfades from the current track over `fade` seconds.
Every gain and rate is sent only when it moves a step (gain 0.015, rate 0.6%), so a steady sound costs nothing.

Hooks: `qa` gets `kit.audio.music` on every track change; `mix.timing()` reports voices, peak voices, refused voices,
native sets and the peak in one frame, decoded MB, own cost.

## Budget

**0 draws, 0 triangles; at most 0.5 ms a frame on the console between `mix.begin()` and `mix.end()` (checked as
0.03 ms on the build box); at most 16 voices (default 12),
4 of them the engine; at most 24 native value sets in one frame; at most 64 MB of decoded sound.** Measured on the build box: 0.0022 ms a frame in the
node bench (engine, 8 emitters, music), 0.0167 ms in the kit demo under ultra-run (engine, 10 emitters, music). Settings past these throw RangeError, `mix.keep()` throws when decoded
sound would pass its budget, and `mix.checkBudget()` throws when cost, sets or voices go over.
Tests: `node --test kit/audio/audio.test.mjs`.

## On the web

Our web build encodes every .wav to AAC-LC in an .m4a beside it, loop-safe
(1024 samples of context and an exact MP4 edit list; every file is decoded back and checked), and drops the .wav from the web build only.
Console packages and the game source keep WAV. `fetchSound(path)` and `loadSounds` fetch the .m4a on the web (not `window.ULTRA`) and fall back
to the .wav; on the console they always fetch the .wav. `checkSound` lets MP4 through on the web only.

## Vehicle sound classes

`classes.json` is the one list of vehicle sound classes (car-v8, car-i6, car-i4, rotary, bike, jetski, boat, jet, prop-plane,
helicopter, truck, train, kart, rc) with each class's library tag words and game words, and the other sound groups (surface, weapon, fx) the audio-match pass checks (`fx/foley`: objects dragged, scraped, squeezed or handled; `fx/voice`: speech, our own made voice only when the catalogue and credits say so); `classes.mjs` is the same list for games (`checkClass(setClass, vehicleClass)` throws on a
mismatch). Every recording set carries one; the rigs in `kit/modules/engine-rig` and `kit/modules/surface-rig` and the
audio-match pass refuse a set whose class is not the vehicle's. Tests: `node --test kit/audio/classes.test.mjs`.
