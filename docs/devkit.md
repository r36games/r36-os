# Devkit link contract (OS 0.3.8, `devkit-1`)

Console code: `usr/local/lib/r36/devkit-link.mjs` (routes), `devkit-pad.py` (input), `opt/r36/pack/launcher.mjs` (`/start?dev=`, `/stop`, `/running.now`). Runtime: `ultra-run/ultra_devkit.mjs` (frame record, record and replay, params, net), `ultra_watch.mjs --live`, `games/_bench-empty`. Tests: `build/r36s-image/test-devkit-link.mjs`, `test-early-start.mjs`, `ultra-run/ultra_devkit.test.mjs`. Shell client and gate stage: `factory/devkit.mjs`.

**Every route:**
- It is protocol 1 signed: `X-R36-Key`, `X-R36-Time`, and `X-R36-Sig` over `r36-link-v1\nMETHOD\npath?query\ntime\nsha256(body)`, from a paired, pinned computer.
- Developer mode must be on (Settings > About > Developer mode, `state/developer.json {"on": true}`). It is off by default. When it is off, every route answers **404**, signed or not.
- Errors: `401` not paired / stale / bad signature / replay; `409 {error: "busy", holder}` while another computer holds the lock; `429 {error: "wait"}` past the rate limit; `423 {error: "guard", why}` when a run may not start.
- Rate limits are per computer, per minute: control (POST) 30, input 1500, read (GET) 300, stream opens 12, file PUTs 4000. Concurrent streams: 2 screens, 3 frame streams, 2 log streams.
- The cable (10.55.0.2:8740, the R36S's only link) and Wi-Fi (port 8740) carry the same routes.

**Guards** (`GET /v1/dev/status` `guard.rules`):

| Guard | Rule |
|---|---|
| Battery | No start under **30 %** unless on the charger. A run is stopped under **20 %** off the charger. |
| Heat | A run is paused (SIGSTOP) at **80 C** on the hottest zone and goes on at **70 C**. A console whose own first heat point (`device.json` `thermal_c`) is lower ends the run there instead, by itself (`end_c`): the R36S ends at **70 C** and starts under **55 C**. No temperature to read: no run starts, and one that runs ends. |
| Speaker | Test runs (keys, replay, seconds, or `mute: true`) play with the speaker off. The mixer is saved first (`alsactl store`) and restored after. |
| Lock | One computer owns the console while its run lives, and for 60 s after. |
| Screen | Every run is watched. Black 6 s, frozen 5 s, or nothing shown 15 s after load is a fault. `watch: "fatal"` ends the run on a fault. |

## Routes

### Runs

**`POST /v1/launch`** starts a game, or replaces the running one.
- Body:
  - Required: `{id}`.
  - Optional: `query`, `keys`, `prekeys`, `seconds`, `seed`, `step` (frames), `record` (name), `replay` (name or inline recording), `clip` (bool), `screen` (`{fps <=10, px <=360}`, or `false`), `watch` (`"fatal"`), `uqa` (`true` or a bot name), `net` (`"host"`, or `"join"` with `code`), `params` (`{"module.key": v}`), `fresh` (own state and settings), `nonet` (no network), `mute`, `cap` (seconds, ended by the link), `prof`.
- `tune` (max-out pass, 18 Dec): one run's process settings, for an A/B on the console. `{semi: MB (0 = node's own young generation; games get 16), heap_grow: percent (node --heap-growing-percent), trace_gc: bool (collector lines in log.txt), cores: "1-3" (taskset list), double_buffer: bool (SDL KMSDRM double buffer)}`. Each value is checked by the link and again by the launcher; anything else in `tune` is dropped. It never sets a clock or a governor.
  - The three memory parts of a game (0.3.10). `late: bool`, off unless asked for (a large picture stays its small file until the game sends it; it saves the most as a game loads, but gave Blackline one late frame of 45 to 48 ms as driving starts). The other two are on unless turned off: `let_go: bool` (copies that have been sent go back), `malloc: bool` (the C library gives memory back: `MALLOC_ARENA_MAX=2`, trim and mmap at 128 KB). The run says which it had on the `pieces` line of its `log.txt`. They are for games only: not the menu, Settings, the Store, Connect, Play together or Studio
  - Known gap (20 Dec 2026, can wait): a game started from the Play together lobby takes over the lobby's own program, so it runs without `malloc`. It does have `let_go`. To close it, `launchGame` in the runtime's `ultra-run.mjs` would give the new program the three settings
- Reply: `202 {ok, run, id}`. `run` is a string id, for example `"261218093012-a1b2c3"` (UTC time and 6 hex). Other answers: `404 no game`, `423 guard`, `409 busy`.
- `id` may be a game folder, `_bench-empty` (a clear and a swap only), or `_home` (the menu idle; `seconds` becomes `cap`).
- Restart is the same launch again.

**`POST /v1/stop`**
- Body: `{}`.
- Reply: `{ok, stopped: id|null, run}`. It also ends a game the player started.

**`GET /v1/dev/status`**
- Reply: `{proto: "devkit-1", dev, device_id, transport, run, lock, guard: {temp_c, battery, charging, mem_free_mb, paused, why, rules}, limits}`.

**`GET /v1/dev/runs`**
- Reply: `{runs: [...]}`, the last 10 run records (newest first), each as `GET /v1/dev/runs/<run>` gives it.

**`GET /v1/dev/runs/<run>`**
- Reply: `{run, id, state: starting|running|paused|ended, why, code, started, ended, faults: [{kind, at}], cpu_max_khz, net, report, summary, files}`.

**`GET /v1/dev/runs/<run>/<file>`**
- Files: `frames.ndjson`, `log.txt`, `uqa.ndjson`, `report.json`, `summary.json`, `crash.json`, `before.jpg`, `after.jpg`, `input.json`, `feel.json`, and `clip/` (which lists its `f-NNNNNN.jpg` files).
- `summary` holds `{frames, js|draw|present|dt: {p50, p95, p99, max}, budget_ms, hitches, gc_ms, shader_builds, texture_uploads}`.

### Screen

**`GET /v1/dev/screen?fps=N`**
- Reply: a `multipart/x-mixed-replace; boundary=r36frame` stream of JPEGs from the live run.
- Default 10 fps at 320 px wide, which is at most 10 fps and 360 px. The stream is reopened every 10 min.

**`GET /v1/dev/screenshot`**
- Reply: the newest `image/jpeg`.
- With `?full=1`: a full-size `image/png` of the next frame.

### Input

**`POST /v1/dev/input`**
- Body: `{events: [...]}`, at most 64 events. Each event is one of:
  - `{b: A|B|X|Y|L1|R1|L2|R2|SELECT|START|L3|R3|UP|DOWN|LEFT|RIGHT, v: 0|1}`
  - `{x: LX|LY|RX|RY, v: -1..1}`
  - `{k: evdev key, v}`
  - `{a: evdev abs, v}`
- Reply: `{ok, n}`.
- Events go through a uinput twin of the pad (`r36-link-joypad`). The runtime reads it beside the real pad, so a game cannot tell the two apart.

### Hot reload

**`POST /v1/dev/sync`**
- Body: `{id, files: {"rel/path": sha256}}`.
- Reply: `{id, need: [paths], extra: [paths], same, refused: [paths]}`. A file may be of any kind. `refused` names a path that may not go (outside the game, hidden, over 239 characters). A console before 24 Dec 2026 left out endings it did not know and did not say so: `need` and `same` together were then fewer than the files asked about.

**`PUT /v1/dev/files/<id>/<rel path>`**
- Body: the file. The signature hashes the body.
- Reply: `{ok, id, path, sha256, bytes}`. The file is written beside the old one and renamed into place.

**`POST /v1/dev/reload`**
- Body: `{id, remove?: [paths], restart?: true}`.
- Reply: `{ok, removed, restarted, run, ms}`. A live devkit run restarts with the same options as a new run.

### Telemetry

**`GET /v1/dev/frames?run=&from=`** streams NDJSON:
- One line per frame: `{f, t, dt, js, draw, present, gpu: {fragment, tiler, memory, gpuPct, fragPct, tilerPct, memPct, memMB, tris, quads, mhz}, bound, draws, tris, budget, rt: {present, loop, input, audio}, c: {sh, tex, gc, fsw, parse}, j, in}`.
- `draws` and `tris` are the frame's draw calls and triangles, counted from the WebGL calls on every run (triangles, strips and fans; instanced calls times their count). `gpu.tris` is the Mali's own count where counters run.
- `{sys: 1, at, state, temp_c, battery, charging, mem_free_mb}` every second.
- `{end: true, run, code, why}` when the run ends.

Frame fields:
- `draw`, `present` (the swap), `gpu` and `bound` come from the frame counter's record. They are `null` where there are no counters (qemu, a PC).
- `rt` is the runtime's own cost, timed apart.
- `c` holds the frame's causes:
  - `sh`: shader builds
  - `tex`: texture uploads
  - `gc`: GC ms
  - `fsw`: game-thread file writes
  - `parse`: JSON parse ms
- `j` is the juice count from `window.__juice`. `in` is the pad event count.

**`GET /v1/dev/logs/stream?unit=r36-*`**
- Reply: NDJSON `{at, src: journal|menu, line}`, live from `journalctl -f` and the menu log.

**`GET /v1/dev/crashes`**
- Reply: `{crashes: [{run, id, code, faults, why, at}], previous_boot: "<journal -b -1>"}`.

### Record, replay and compare

**Recording** is `launch {record: "name"}`. The pad events are kept with their frame numbers in `{v, game, seed, step, frames, events: [[frame, type, code, value]]}`.

**`GET /v1/dev/recordings`**
- Reply: `{recordings: [{name, game, seed, frames, events, at}]}`.

**`GET /v1/dev/recordings/<name>`**
- Reply: the recording.

**`PUT /v1/dev/recordings/<name>`**
- Body: a recording from the sim or the virtual console.
- Reply: `{ok, name, events}`.

**Replay** is `launch {replay: "name", clip?}`.
- It uses the recording's seed and the frame counter's step mode (`--step=<frames + 120>`), and ends by itself.
- A clip is kept in `clip/` at 10 fps and 360 px.

**`POST /v1/dev/ab`**
- Body: `{recording, ids: [a, b], rounds: 2}`.
- Reply: `202 {ok, ab, order}`. The order is A B A B.

**`GET /v1/dev/ab/<ab>`**
- Reply: `{ab, state: running|done|failed, why, order, runs: [full run records, as GET /v1/dev/runs/<run>], compare: {js_p95|draw_p95|present_p95|dt_p95: {a, b}}}`.

### Tuning and QA

**`POST /v1/dev/params`**
- Body: `{set: {"module.key": value}}`.
- Reply: `{ok, run, applied, unknown, values: {module: [{key: value}]}}`. `409 {error: "no run"}` when no run is live; `504` when the game does not answer in 3 s.
- Kit modules register their live params in `window.__params`.

**`GET /v1/dev/params`**
- Reply: `{values: {module: [{key: value}]}}` (with `seq`, `applied` and `unknown` of the last set, once one was made). `409 {error: "no run"}` when no run is live.

**Dial goals:** run with `uqa: true` (adds `?qa&uqa=1`). The goal values are in `runs/<run>/uqa.ndjson`.

**Behaviour-QA bot:** `launch {uqa: "goal", seconds: 600, clip: true}`. The run's events are in `uqa.ndjson`.

**Two-target multiplayer:**
1. Launch `{net: "host"}` on one target.
2. Read `runs/<run>.net.code`.
3. Launch `{net: "join", code}` on the other.

### Feel sign-off

**`POST /v1/dev/feel`**
- Body: `{run, ratings: {name: score}, notes}`.
- Reply: `{doc, sig, device_pub, signed}`. `doc` is `{kind: "r36-feel-v1", game, version, os, build, model, device_id, run, summary, ratings, notes, by, at}`. `sig` is base64url (no padding) of the ed25519 signature over the exact UTF-8 bytes of `JSON.stringify(doc)` as the console made it; the reply keeps the key order, so `JSON.stringify(reply.doc)` gives the same bytes. Check it against hello's `device_pub`.
- The app writes `tests/feel-baseline.json` from it.

### Bench set (for the build calculator)

| Bench | What it measures |
|---|---|
| `_bench-empty` | The empty frame |
| `_home` | The menu idle |
| `rt` in every frame | The runtime overhead split into present/swap, loop, input and audio |

## Testing on a person's own console

The games drive can be copied and compared from the computer it is plugged into. Players and the parent PIN cannot: they are in `/opt/r36/state` on the system side, and no link route reads them. So, before a test heavier than playing one game:

1. **Write down** what Settings shows: each player's name and picture, which one is a child, and the time limits. The grown-up keeps the PIN; it is never copied or sent.
2. **Copy the drive** (all but films and music) to the computer and compare it. List every file's sha256 before and after.
3. **Preferred, when somebody can take the card out:** console off, card in a reader, BOOT and the system side in use mounted read only. Copy `/opt/r36/state`, `/var/lib/r36` and `/etc/r36/name` to a folder only the owner can open. These hold the PIN's hash and the Wi-Fi password: they stay on that computer and are never printed.

If players or PIN are lost afterwards, try these in order:

1. **Nothing to do.** The console keeps a second copy (`profiles.json.good`) and uses it by itself when the first is damaged.
2. **Both damaged.** The console plays as a child and Settings stays shut. Card in a reader, the app's *New parent PIN*, start the console: the grown-up is back in (`build/r36s-image/test-back-in.mjs`). Add the players again by name from step 1. Saves are on the games drive under each player's folder; a player added again gets a new folder, so move the old folder's saves into it.
3. **The copy from step 3.** Console off, card in a reader, put `state` back as it was, compare it, start.

A system update is never part of such a test, and the second system side stays as it is.
