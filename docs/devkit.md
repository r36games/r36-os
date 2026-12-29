# Devkit link contract (OS 0.3.8, `devkit-1`)

*Working notes, for people changing the OS. Dates and old version numbers are left as they were written.*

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
  - Optional: `query`, `keys`, `prekeys`, `seconds`, `seed`, `step` (frames), `record` (name), `replay` (name or inline recording), `clip` (bool), `screen` (`{fps <=10, px <=360}`, or `false`), `watch` (`"fatal"`), `uqa` (`true` or a bot name), `counters` (`true`: the graphics chip's counters, about 1 ms a picture), `net` (`"host"`, or `"join"` with `code`), `params` (`{"module.key": v}`), `fresh` (own, empty state and settings), `saves: "player"` (a scripted run on the real save; without it every run with `keys`, `prekeys`, `replay`, `seconds`, `step` or `uqa`, and every run of the menu itself (`_home`, without the account), plays on a copy of the save and the settings, which goes when it ends), `nonet` (no network), `mute`, `cap` (seconds, ended by the link), `prof`.
- `tune` (max-out pass, 18 Dec): one run's process settings, for an A/B on the console. `{semi: MB (0 = node's own young generation; games get 16), heap_grow: percent (node --heap-growing-percent), trace_gc: bool (collector lines in log.txt), reducer: bool (node's big clearing by the clock, about every 100 s; games on the R36 Ultra run without it), cores: "1-3" (taskset list), double_buffer: bool (SDL KMSDRM double buffer), malloc_1m: bool (only blocks of 1 MB and more go straight back to the system; 128 KB otherwise), opaque: false (the finished picture's alpha is not cleared before each swap)}`. Each value is checked by the link and again by the launcher; anything else in `tune` is dropped. It never sets a clock or a governor.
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
- `asked.ndjson` (0.3.14): what computers asked the console while the run was on, with the link's processor time for each, and every second in which the link took over a tenth of a core. The run then says `disturbed: {s, most, calls}`. Its speed in those seconds is not the game's own: fetch `asked.ndjson` with `frames.ndjson`, and read the two side by side.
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

These three are taken by our three test Ultras only (from 0.3.14, the third from 0.3.15.1, `LIVE` in `link.mjs`). Any other console answers `403 {error: "not here", why}`, with Developer mode on too, and says `code: false` in `GET /v1/dev/status`. Running, measuring and driving a game that is on the console stay.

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
- `draw`, `present` (the swap), `gpu` and `bound` come from the frame counter's record. They are `null` where there are no counters: a run that did not ask (`counters: true` in the launch, since 0.3.14), qemu, a PC. One read over 200 ms switches the counters off for the rest of the run; the report's `limits.stuck` says when.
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

1. **Write down** what Settings shows: each player's name and colour, and whether Kids is on. The grown-up keeps the PIN; it is never copied or sent.
2. **Copy the drive** (all but films and music) to the computer and compare it. List every file's sha256 before and after.
3. **Preferred, when somebody can take the card out:** console off, card in a reader, BOOT and the system side in use mounted read only. Copy `/opt/r36/state`, `/var/lib/r36` and `/etc/r36/name` to a folder only the owner can open. These hold the PIN's hash and the Wi-Fi password: they stay on that computer and are never printed.

If players or PIN are lost afterwards, try these in order:

1. **Nothing to do.** The console keeps a second copy (`profiles.json.good`) and uses it by itself when the first is damaged.
2. **Both damaged.** Kids stays on if it was on, and its PIN is 0000 again (`settings/profiles.test.mjs`). Add the players again by name from step 1. Saves are on the games drive under each player's folder; a player added again gets a new folder, so move the old folder's saves into it.
3. **The copy from step 3.** Console off, card in a reader, put `state` back as it was, compare it, start.

A system update is never part of such a test, and the second system side stays as it is.

## Your AI builds on this R36 (`ai: 1`, system 0.3.14)

**On three consoles only, for now** (27 December 2026, `LIVE` in `link.mjs`): a game's program has the system's rights until games run inside the fence, so code that is still being worked on is taken by our three test Ultras and by no other console. Everywhere else `ai` is missing in hello and info, info says `live_code: false`, Settings > About says it under Developer mode (from `live-code.json` in the link's run folder), `POST /v1/pair` with `build: true` answers `403 {error: "refused", why: "not here"}` with nothing on the screen, and every `/v1/ai/*` answers `403 {error: "not here"}`. The console decides it by an id made from its own key: no computer, setting or file can switch it on. A new card for a test Ultra has a new key and needs a new system version. Test: `build/r36s-image/test-live-refused.mjs`. A finished game over the link (`PUT /v1/games`, then Play) is not touched.

The flow is number 24 in R36-FLOWS. No Developer mode: one question on the screen gives ONE computer the right to run, reload, look, say and ask. It does not open `/v1/dev/*`, `/v1/launch` or `/v1/stop`. Every call is signed as
elsewhere on the link (protocol 1), over the cable or the home Wi-Fi. Does this console know it: `ai: 1` in `GET /v1/hello` and `GET /v1/info`. Ask that, never the version.

Errors every call can give: `401 {error}` not paired or a bad signature; `403 {error: "no right"}` paired, but the question was never answered with Yes (or it was taken off under My devices); `409 {error: "busy", why, holder?}`
`why`: `computer` (another computer's AI is at work, `holder` is its name) or `bench` (a developer's run is on); `409 {error: "replaced", holder}` another computer took over (see Who has the console); `429 {error: "wait", wait_s}`; `423 {error: "guard", why}` heat or battery, `why` in words.

### The question

`POST /v1/pair {app_pub, app_name, build: true}` is the pairing there is, with one mark. The screen asks "Let your AI build on this R36?" with `app_name` (at most 40 letters: the computer's name) and the short code (`code` of the key, as at pairing, only to look at).
The call is held while the question stands: 60 s, and up to 60 s more while a parent types the PIN.

| Answer | Means |
|---|---|
| `200 {ok, name, model, device_id, device_pub, proof, build: true}` | Yes. Paired as well, if it was not. Asked again later it answers the same at once |
| `200` without `build` | an older system: paired only |
| `403 {error: "refused", why: "no"}` | B |
| `403 {error: "refused", why: "none"}` | nobody answered |
| `403 {error: "refused", why: "pin"}` | A, but the PIN was not given |
| `409 {error: "busy"}` | another question or a film is on the screen: later |
| `429 {error: "wait", wait_s}` | it was refused less than a minute ago, or too many questions |

A computer that is paired by the old question is asked once more, for this is more than it was given. One key on one card: a second program never joins it. Over a cable that is trusted already it is asked all the same.

### Who has the console

One computer at a time, and nothing stays locked.

- `POST /v1/ai/connect {name}` -> `200 {ok, took: name|null, ...}` and all that `GET /v1/ai` says. At the start of every piece of work. It takes over from any other computer at once (`took` is its name), unless that one was heard in the last 5 s: `409 busy`, `why: "computer"`.
  The screen shows the name the person said Yes to, not `name`. The first call of a computer that does not connect counts as well, when nobody has the console.
- The one that was replaced gets `409 {error: "replaced", holder}` for every call, a held one too, until it connects again. It stops then and tells its person; it does not connect by itself. Its question goes from the screen (`none`), and a file still on its way is not taken.
- `GET /v1/ai` every 3 s says "I am there" (never `connect`). Every signed call counts, and so do the bytes of a file that arrives. A `wait` that is held does not. 10 s without any, and the console is free: the line and the question go, Show my AI goes from the pause menu.
  Nobody took over meanwhile (Wi-Fi was away for 20 s): the same computer goes on with its next call, no new connect, and what `sync` had already is not sent again.
- `POST /v1/ai/bye {saved?}` -> `{ok}`: free at once. `saved: true`: every version is in the person's account, so the console may say "Your game is in My games". Without it the console says nothing.
- A game on the screen holds nothing. The next computer's game takes the place of one an AI opened, never of one the person opened.

### Running and reloading

The same three steps as Hot reload, on their own routes. `id`: the game's id. Files are kept beside the version that runs until `run`, so nothing changes under a player.

- `POST /v1/ai/sync {id, files: {path: sha256}}` -> `{id, need: [path], same, refused: [path]}`. The whole list of the new version, `ultra-game.json` in it. `409 {error: "taken", from: "store"|"drive"|"console", use}`: a game of that name is here from elsewhere
  and is not touched: do it again with `id: use`. `507 {error: "no room", need, free}` in bytes.
- `PUT /v1/ai/files/<id>/<path>` one file (raw body, `Content-Length`, at most 200 MB) -> `{ok, sha256}`. Only what `need` names.
- `POST /v1/ai/run {id, again?, watch?, says?, look?}` puts that version in the place of the last one and starts it. The answer is held until it has played for 3 s or has failed, at most 25 s. While somebody plays, the version first waits for a calm moment, 12 s at the most, and that comes on top: give this call 45 s, and go on with the 3 s call beside it.
  - `says`, 1 to 40 letters: what is new, in the person's words ("Three rivals are in"). It stands as your line when the new version is on the screen.
  - `look`, 1 to 60 letters: the name of a thing in the new version (its `name` in the scene) the eye should go to, for when the console would not find it itself. The version is given it (`window.ultraArrive.look`); nothing is drawn from it yet.
  -> `202 {ok, state, run, version, times, ...}`. `times {files, started, picture}`: ms since the `sync` of this version until its last file was here, its program ran, its first picture stood on the screen; `null` for what has not been. `state`:
  - `playing` (with `faults` when it has some, and `shown: "world"|"things"|"light"|"flash"|"none"`, `things: n` from a game on the kit: what the person was shown as new. Say no more than that in your chat). `failed {why, lines, back}` as in the news.
  - `starting`: the 25 s are over. The news and `GET /v1/ai` tell the rest.
  - `waiting`, `why: "paused"`: the pause menu, Settings or a film is open over the game, or the screen is off. It comes on by itself when the person goes on; the news says `started`. Quit there: it is in My games and stays closed.
  - `waiting`, `why: "playing"`: the person plays something else, or a film or a page is open. It is in My games, and the menu says "Your AI has a game ready". The person opens it.
  - `quit`: the person quit it. The new version is in My games and is not opened. To ask for it: `again: true`, and the console itself asks "Open <name> again?"; the answer comes as the news `answer`, and with Yes it starts.
  - `run` with nothing new since the last one starts the same version again. `watch: false`: nobody asked to watch, it runs without sound. Without it there is sound.
  - `400 {error: "files missing", need}`, `400 {error: "no ultra-game.json"}`.
- The running version is ended as Quit ends it, so the game's own save is written, and the new one starts from it.
- Between two versions there is no menu and no loading card: the picture the last one stood on goes on standing as it was, with your line on it, until the new one has its own (0.3.14). Hands off the console (no button for 2.5 s, or nothing was being played): the new version stands still and waits for A Play. Hands on: play goes on at once, slowly for its first second. One that does not start gives way to the last good one behind that same picture.
- **The same place.** The new version goes on where the person was. A game on the kit (`r36-base.mjs`) goes straight back into the round, with no title and no controls card, at the same time of the round, and `pose` puts the person at the same spot. What only the game knows (its own clock, the score, the wave, what was picked up) it hands over itself: `where: g => ({score, left, wave})` in its spec gives it, `back: (g, v) => {...}` takes it, after `start` and `pose`. A game without the kit sets `window.ultraWhere = () => value` (anything JSON can hold, 64 KB) and reads `window.ultraHere` when it starts; without it, it starts from its beginning. A title or a results screen has no place (`null`).
- **For the best show** a game on the kit needs nothing. One without it may set `window.ultraHero = () => [left, top, right, bottom]` (0 to 1 of the screen: where the player's own thing is, so no word covers it; `null`: nowhere) and `window.ultraCalm = () => true` on a straight, in the air or between two waves, a good moment for the next version while somebody plays (on the kit: `calm: g => ...` in its spec). Give things in the scene a `name`, and keep it from version to version: that is how the console knows what is new.
- A version that ends or shows no picture within 60 s is `failed`: the last one that played comes back and starts. With no such one the menu comes back.
- `POST /v1/ai/stop` -> `{ok, stopped: id|null}`. Only its own game, never another. The menu comes back. It counts as no Quit of the person.

### Saying and asking

- `POST /v1/ai/say {text, who?}` -> `{ok, on: "game"|"menu"|null}`. One line, 1 to 60 letters (accents are letters). What you are doing now, in plain words: "Planting the trees". It is there at once, whole, comes and goes softly, lower left, or higher up when the player's own thing is there. Over a game it stands 4 s; over the menu, or on the last picture while a version is on its way, until the next one. A new line takes the place of the old one. `null`: something else is open. More than 60: `400 {error: "too long", max: 60}`. At most one a second. Never write the person's own sentence back at them: `who: "you"` is still taken, from apps that send it, and nothing of it is shown. Any other `who` than that or `"ai"`: `400`.
- **While the world is built in stages** the engine says each piece itself, on the game's window: `new CustomEvent('stage', {detail: {id, stage, line, state, look, played}})`. `coming`: `line` is there at once; `in` or `back` with the same `id`: it goes, after 1.2 s at the least, or by itself after 12 s. The engine brings the piece in and moves the view; the console shows the line and nothing else (ultra_ai.mjs, `part`).
- `POST /v1/ai/ask {text}` -> `202 {ask}`; 1 to 120 letters. The game stands still under it, in its own light; A Yes, B No; it stands 60 s. `409 {error: "busy", why: "question"|"playing"|"film"}`: one at a time, never over another game. At most one every 5 s.
- `GET /v1/ai/ask/<ask>` -> `{ask, answer: null|"yes"|"no"|"none"}`. `null`: it still stands. Wait 60 s for it, not 45, or take it back: `DELETE /v1/ai/ask/<ask>` -> `{ok}`.

### Looking

- `GET /v1/ai/look` -> `image/jpeg`, the screen of its own game as it is now, 720 wide on the Ultra and 640 on the R36S. `409 {error: "not on"}` when its game is not on the screen: nothing else is ever shown. At most one a second.
- What the person sends with START, Show my AI: the news `shown` names it, and it waits until the next one takes its place or the console restarts. `GET /v1/ai/shown/<show>` -> `{show, at, id, version, seconds, pictures, buttons}`;
  `GET /v1/ai/shown/<show>/picture.jpg` the screen, full size; `GET /v1/ai/shown/<show>/strip.jpg` the ten seconds before it as one picture: 20 small ones, 5 across and 4 down, one each half second, the oldest top left (`pictures` says how many there are);
  `buttons`: `[{t, b, v}]`, `t` seconds before the picture (0 to 10), `b` A B X Y (names of the jobs, by place: A bottom, B right, X left, Y top; not what is printed) L1 R1 L2 R2 L3 R3 UP DOWN LEFT RIGHT START SELECT or LX LY RX RY, `v` 1 down, 0 up, or -1 to 1 for a stick.

### How a message travels to the running game and back (for whoever adds one)

```
the AI -> the app on the PC -> POST /v1/ai/<kind>, signed -> r36-link: ai-link.mjs -> RUN/ai/now.json -> the game's own program: ultra_ai.mjs, tick() -> window.<something> in the game
the AI <- the app on the PC <- the answer, or a news item  <- r36-link: ai-link.mjs <- RUN/ai/<kind>.json <- the same program, when the game has done it
```

- Two programs, small files between them, no socket. `RUN` is `/run/r36-link` on a console and `R36_LINK_RUN` in tests. Each file has ONE writer and is written whole (`wj`: a side file, then a rename), so nobody reads half of one. `now.json` is the link's alone; everything else in `RUN/ai` is the program's that has the screen.
- **In, in ai-link.mjs.** The `POST` block (`if (M === 'POST') {`, where `say` and `ask` are) has the signature, the right and "is it this computer's turn" (`refused`) behind it already. A body is at most 16 KB there; `sync` alone has 2 MB (the `body(req, ...)` line). `screenNow()` says whether the AI's own game has the screen (`'game'`); it never touches another game. Keep the thing in a variable, put it into the object `write()` writes, call `write()`.
- **Over, in ultra_ai.mjs.** `tick()` reads `now.json` every 500 ms, and every 100 ms while something is on its way (the `quick` timer: `now.coming`, `wait`, `now.next`). It must do each number once: remember the last one done (`lookAt`, `askedId` are the pattern). `j.id === host.game && !loading()` means the right game is there and has its picture. Everything in it is caught by `safe()`: a fault here never stops a game, so a refusal must be written as an answer, not thrown.
- **Back.** The program writes its own file with the same number. `GET /v1/ai/look` is the whole road in one line, there and back: `look = Date.now(); write();` then the link looks for `look.json {n: look}` every 100 ms, 4 s at most. A question goes the other way out: `answer.json {id, answer}` is seen by the link's own timer and told as news with `tell('answer', {...})`, which every held `GET /v1/ai/wait` gets at once.
- **A program that goes takes its unfinished work with it.** `seen.json` has its `pid`; a file of another pid is of a program that has gone (`here()` shows the check). `gone(...)` clears the leftovers when the link starts.

**So `order` would be:** `POST /v1/ai/order {orders: [...]}`, held until it is done, answer `200 {done: [...]}`, one entry for each order, in their order.

1. Link: a list, not one place: `orders.push({n: ++orderN, orders})`, in `now.json` as `orders: [...]`; an entry leaves it when its answer is there. `say` may lose a line to a newer one, an order may not. Over 16 KB for a whole circuit: give it its own size on the `body(req, ...)` line.
2. Program: for each `n` above the last one done, `await window.ultraOrder(orders)` one after the other, then `orders.json {pid, n, done: [...]}`, with the last few answers and not only the newest, so none is lost between two looks of the link.
3. Speed: the two waits are 500 ms and 100 ms. Let the `quick` timer run while an AI is connected and the game takes orders (`typeof window.ultraOrder === 'function'`): then an order is at the game in 100 ms and the answer is back in 100 more. Reading one small file of memory ten times a second costs nothing that can be measured.
4. An order does not wait for hands off and does not hold the picture: `held`, `next` and the last picture that stands belong to a new version. What stays: `say` before it, `here` in every answer, the question, faults (`seen.json faults`), and the calm moment when an order moves the player (`calmYet` in ultra_ai.mjs, its figures in `HANDS`, ultra_stage.mjs).
5. After the program starts again (a crash, a new version) the numbers go on, the world does not: the app sends the list again from the start, so the game's save must be the list of orders itself.

### The news

- `GET /v1/ai/wait?after=<seq>` is held up to 25 s -> `{seq, news: [...]}`; `news` is empty when nothing happened. Ask again at once with the new `seq` (0 the first time; the last 50 are kept).
- One thing: `{seq, at, kind, id, version, run, ...}`. `kind`:
  - `started {times}` it plays. `failed {why, lines: [string], back: version|null, times}` it did not: `why` in one line, `lines` the last 40 of its own, `back` the version that was put back.
  - `ended {why: "crash"|"memory"|"guard"|"itself", text, lines}` it stopped after it had played. `quit` the person quit. `opened` the person opened it.
  - `answer {ask, answer}`. `shown {show}`.
- **Here.** `here`, in the state and in every news item, is where the player stands and looks in your game, at most a second old: `words` is one plain line ("on the road, 40 m past the start line, facing the first bend, standing still"), the numbers are the game's own metres, `facing` is the direction of view on the ground, `on` what is under them when the game knows it. "Put a jump here" means there: a spot `d` metres in front is `x + facing.x * d`, `z + facing.z * d`. `null`: nothing of yours is played, or the game does not say. A game on the kit says it by itself from the things that have a `name`; better words come from `look: g => '...'` in its spec. A game without the kit sets `window.ultraLook = () => ({words, x, y, z, ...})`.
- `GET /v1/ai` -> `{ai: 1, lang: "en"|"es", seq, game: null|{id, name, version, state: "off"|"starting"|"playing"|"paused"|"waiting"|"quit", run, waits: "paused"|"playing"|null, times}, ask: id|null, shown: show|null, last_failed: null|the news, here: null|{words, x, y, z, facing: {x, z}, speed, on}, screen: [w, h]}`. Write what you say and ask in `lang`.

Never over these routes: saves, photos, films, the account, other games, the console's log, measurements.
