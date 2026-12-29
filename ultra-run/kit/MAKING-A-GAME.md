# Making a game for ultra-run

For a person. Written 11 Dec 2026 from the runtime as it stood that night; every "measured" below names the device. Verified on: e2499d5c (16 Dec 2026).
Never ship placeholder boxes, flat untextured scenery, silent audio, or synthesised SFX.

## The idea

A game is one folder: an `index.html`, module script files, a settings file `ultra-game.json`, and whatever
pictures and sounds it loads. You write it as a web game and test it in a desktop browser. ultra-run then plays the
same folder on the handheld with no browser: it reads the page for its module scripts and its elements, gives the
scripts the browser things a game uses, and draws straight to the graphics chip.

Start by copying `kit/template/` (a small three.js game) and read `games/demo/` (DUSKWING, a whole game in raw
WebGL2, about 600 lines in five files). Both run in a browser and in ultra-run and pass the kit's tests.

## The three commands

Run from the runtime's folder, on a Linux PC set up as the README says.

```
node ultra-run.mjs check <game folder>
node kit/ultra_pc_test.mjs <game folder>
PLAYWRIGHT_CORE=<path> CHROME_BIN=<path> node kit/ultra_browser_test.mjs <game folder>
```

1. **The checker** reads the game's text and lists what it uses that the runtime provides, provides in part, or
   does not provide. It finds names in text, so a library such as three.js trips it with things the game never
   calls: those lines end `in library files only` and can be ignored (the PC test counts them apart).
2. **The PC test** runs the checker, plays the game off-screen twice (held at 60 and at 30 frames a second) with
   scripted keys, and prints the "is my game ready" page: faults, whether play was reached, draw calls and
   triangles, and a predicted frame rate on the R36 Ultra as a range. It saves a picture and the reports in
   `ultra-pc-test/<game>/`. Options: `--prekeys="wait:2 ENTER"` (keys from load, to get through a menu),
   `--keys="LEFT:2 w+RIGHT:1"` (keys once the game is being played), `--seconds=30`, `--query="a=1"`, `--quick`
   (one run instead of two). Put a game's usual test keys in its settings file under `"test"`.
3. **The browser test** serves the folder, plays it in headless Chromium with the same keys, saves a picture and
   prints `errors []` or the page's errors.

How far to trust the prediction: it is printed with every result. In short: the ratio between PC and console comes
from one game. The one independent check so far (a second game) was predicted at 24 to 40 frames a second and
measured at 20 to 23 on the console. Treat the low end of the range as the hopeful case.

`kit/probe/` is a page that prints what the runtime really offers (which browser features exist, what keys are
called). Run it when in doubt, or after the runtime changes:

```
node ultra-run.mjs probe --site=kit --state=../state/probe --offscreen --prekeys="wait:1 SPACE:0.2 a:0.2 PGUP:0.2" --seconds=4
```

## The page

ultra-run takes three things from `index.html`:

- every `<script type="module" src="...">`, loaded in order: that is the game;
- the import map, if there is one (`<script type="importmap">`), so `import * as THREE from 'three'` works;
- the page's elements, kept so the game can find them (`getElementById`), but never drawn.

Classic scripts, inline scripts and modules run in a browser's order (since 14 Dec 2026; `"pageScripts": false` in
`ultra-game.json` runs module files only). It applies no style sheet and lays nothing out. An
ordinary element reports a width and height of 0; a canvas reports its own `width` and `height`. Size the game from
`window.innerWidth` and `innerHeight` (720 x 720 on the R36 Ultra).

## The settings file, `ultra-game.json`

Beside `index.html`. A game written for the runtime needs only a few lines (`kit/template/ultra-game.json`):

| Key | What it does |
|---|---|
| `name` | shown while loading and on menus |
| `query` | what follows the `?` in the game's address. `res=1` fixes full sharpness; `fps=60` fixes the frame rate |
| `playing` | a selector for an element that is visible only while the game is being played. Tests start their keys and their clock from it; light rules use it |
| `lights` | names for the stick lights and the rules that apply when the game asks for nothing (below) |
| `pad` | `false`: no Gamepad object; the sticks arrive as keys instead |
| `keymap` | rename keys, for example `{"PageUp": "ArrowUp", "PageDown": "ArrowDown"}` |
| `test` | `{"prekeys": "...", "keys": "...", "seconds": 30}` for the kit's tests (the runtime ignores it) |

Older browser games that cannot be changed can instead list their HTML menus (`menus`), their HTML readouts (`hud`)
and their page canvases (`layers`) for the runtime to draw; `games/blackline/` and `games/dustline/` do. A new
game should not: it costs more (below) and is a second code path.

### How the game looks on the console's home menu (optional)

The home menu shows every game folder by itself. These keys make its tile, hero and info sheet the game's own; all are optional:

| Key | What it does | When it is missing |
|---|---|---|
| `tagline` | one line under the name | nothing |
| `order` | place on the shelf, lowest first (games played in the last two weeks come first, most recent first) | after the numbered games, by name |
| `color` | the game's colour (any CSS colour): the menu's accent, the PLAY button, the launch flood and the "starting" page | a colour made from the folder name |
| `genre` | small word above the name, e.g. `"RACING"` | `GAME` |
| `description` | two or three sentences on the info sheet (the top button) | the tagline |
| `controls` | `[["A", "Jump"], ["L1", "Clutch"]]`, listed on the info sheet. `A` is the job name of the bottom button (`B` right, `X` left, `Y` top): the menu shows what is on that button of the pad in the hand | the bottom button chooses, Hold START: home |
| `art` | `{"cover": "art/cover.jpg", "background": "art/bg.jpg", "logo": "art/logo.png"}`, paths inside the game folder | see below |
| `liveCount` | an address whose answer holds the number of players online now (the first whole number in it); the top bar adds it up | no online count |

Art sizes: `cover` 240 x 320 (3:4, JPEG about 15 kB), `background` 720 x 720 (JPEG about 60 kB, kept dark at the bottom
third where the shelf sits), `logo` a PNG with a clear background, at most 520 x 96. Larger files cost start time on the
console. `preview` (a short muted clip) is read but not yet played: the menu plays no video until one is measured at 60.
Fallbacks, in order: the game's own file, then the menu's own pack (`menu-next/art/<folder>-cover.jpg`), then a cover
drawn from the game's name and colour, so a game with no art still has a clean tile.

## What the runtime provides

Seen working on 11 Dec 2026 (the probe page, the demo, the template, or the two older games):

| Thing | Notes |
|---|---|
| WebGL2 | `canvas.getContext('webgl2')`. three.js r180 works. No WebGL 1 context. Smooth edges: `"gl": {"smooth": 4}` in `ultra-game.json`, if the game draws straight onto its canvas. No change in the game. `antialias: true` alone does nothing. Test it on a console before release |
| 2D canvas | for textures and for layers. The console's font is DejaVu Sans |
| `requestAnimationFrame` | paced to the screen: 60, 40, 30 or 24 a second on the Ultra's 120 Hz panel, never above 60 |
| Keys | `keydown` and `keyup` on `window` |
| Gamepad API | one pad object for the sticks (below) |
| Web Audio | buffer sources (loop, playbackRate), gain (with scheduled ramps), one compressor, low-pass and high-pass filters, `createBuffer`, `decodeAudioData` for WAV files. 24,000 samples a second |
| `localStorage` | kept in a file per game, written half a second after a change |
| `fetch` | the game's own files by relative address |
| `Image` | png, jpg, webp |
| `WebSocket`, `WebAssembly`, IndexedDB (get, put, getAllKeys, clear only) | present; WebSocket and IndexedDB are used by one older game, WebAssembly by none yet |
| Extras, absent in a browser | `window.ULTRA` (set to 1), `window.ultraLights(name, ms)` with `.set({color, effect, ms})` and `.release()`, `window.ultraPresent()` |

Not provided (the probe confirms each is absent): Workers, XMLHttpRequest, OffscreenCanvas,
createImageBitmap, `<audio>` and `new Audio()`, video. Web Audio oscillators are
accepted and silent (delay and reverb are mixed since 0.3.7); a panner, shaper or analyser passes the sound on unchanged. Touch, mouse
and pointer listeners are accepted but nothing ever fires them. Leaving the page (`location.href = ...`) or
reloading it ends the game and returns to the console menu.

## The pad

**The four face buttons go by their place** (28 Dec 2026), the same in every game and menu:

| Place | What it does | Job name in code | Printed on an R36S and an R36 Ultra | PlayStation pad | Xbox pad |
|---|---|---|---|---|---|
| bottom | chooses, the main action | `A`, `buttons[0]` | B | cross | A |
| right | goes back | `B`, `buttons[1]` | A | circle | B |
| left | the second action | `X`, `buttons[2]` | Y | square | X |
| top | the third action | `Y`, `buttons[3]` | X | triangle | Y |

`A`, `B`, `X` and `Y` in your code are job names, never what is printed, so **never type a letter into the game's words or pictures.** Ask what is on the button of the pad in the hand:

```js
import {faceWords, drawButton, handSig} from './kit/controls/hand.mjs';   // a game with only the shell: './shell/hand.mjs'
faceWords('{bottom} Jump   {right} Back')   // B Jump   A Back on an R36; the cross and the circle on a PlayStation pad; Enter and Space at a keyboard
drawButton(ctx, 'bottom', x, y, r)          // the round button with its colour and its letter or sign
handSig()                                   // changes when another pad is picked up: draw again what you kept
```

On a console with the older system the same calls name the button that does the job there, so a game is right on both.

New games: `"layout": {"type": "gun"}` in ultra-game.json and `kit/controls` (one layout per game type, both sticks, every button apart;
`kit/controls/index.mjs` opens with the API). What follows is the old pad, kept for games without a `layout`.

Buttons arrive as keys. Read `e.key`, never `e.code` (the runtime's `code` for the space bar is not `Space`), and
listen on `window` (a listener on `document` hears nothing; seen on 11 Dec 2026).

| On the handheld | Key |
|---|---|
| bottom button | `Enter` |
| right button, and three of the back buttons | `' '` (space) |
| far left back button | `x` |
| left button | `s` |
| top button, left stick click | `r` |
| SELECT | `c` |
| START | `Escape`, sent when START is let go (a tap: down, then up 60 ms later); the full pad lights button 9 for 100 ms then |
| D-pad left, right | `ArrowLeft`, `ArrowRight` |
| D-pad up, down | `PageUp`, `PageDown` (nothing sends `ArrowUp` or `ArrowDown`) |
| START held a second (Hold START: home) | the home card over the game (Keep playing, Settings, Quit to home); the runtime does this, the game sees no START at all. A ring and "Hold to go home" show while it is held |
| SELECT + START held a second | the same, the old way, kept as the fallback for 0.3.6; START then reaches the game at once, as before |
| SELECT + L1 | the runtime's Settings over the game (the game sees the SELECT press only) |

While the home card, Settings or a dark screen is up the game stands still, whichever way it draws (0.3.14): no pictures, no sound, and `performance.now()`, `setTimeout` and `setInterval` stop and go on from where they were, so nothing jumps. A game needs to do nothing for it. `Date` stays the real time. A game that must go on says so with `window.ultraGoesOn = true`, or a function that answers; a game with an open line to other players keeps its clock and timers by itself.

These are the standard keys. The player may change them in Settings (another button, two buttons swapped, turbo,
hold); the runtime then sends your game the keys of the buttons they chose, so read keys, not buttons.

The sticks: `navigator.getGamepads()[0]` when the console offers it: `axes[0]` is the left stick, -1 left to 1
right; `buttons[7].value` is the right stick pushed up, 0 to 1; `buttons[6].value` is it pulled down. Both are
already curved for a driving game's feel. With `"pad": false`, or on a PC, the pad list is empty and the sticks are
keys: right stick up `w`, down `s`, left stick the left and right arrows. A real stick may stop short of full
travel, so never wait for exactly 1. Always keep a keys path: it is also how the tests drive the game.

(This table is from the console's pad service source. The kit's builder had no console in hand.)

## Readouts and menus: layer canvases

There is no HTML on the screen, so a game draws its words itself: on a 2D canvas marked `data-ultra-layer`, placed
by its inline style with `left`, `right`, `top`, `bottom` and `width` (px, %, vw or vh; none given means centred).
The runtime draws each visible layer over the 3D picture at the screen's own sharpness; a browser shows the same
canvas as a page element (add `position:fixed` for the browser). Hide a layer with the `hidden` attribute.

A layer is sent to the graphics chip again every time anything is drawn on it. So: several small layers, not one
full-screen one; redraw a layer only when its words change; keep the full-screen menu layer hidden during play.
On the console, drawing one older game's readouts, map and lights this way cost about 3.5 ms of every frame
(measured: 15 ms a frame before, 18 to 20 after), so readouts are not free. `games/demo/demo-hud.mjs` shows the pattern.

## Stick lights

On the R36 Ultra every game has `window.ultraLights` (absent in a browser and on a console without lights, so always call it with `?.`):

```js
window.ultraLights?.set({color: 'red', effect: 'flash', ms: 600});   // limiter flash: red and off, about 3 a second, for 600 ms
window.ultraLights?.set({color: 'yellow'});                          // rev lights: solid until changed or released
window.ultraLights?.set({effect: 'rainbow'});                        // also 'breathe', 'off'
window.ultraLights?.release();                                       // let go: the game's rules, or the console's own glow at once
window.ultraLights?.('win', 2000);                                   // the older call: a named state or a colour, ms optional
```

Colours: `red yellow green cyan blue purple white`. Effects: `solid` (the default), `flash`, `breathe`, `rainbow`, `off`.
`set()` returns `false` for anything the lights cannot show. The stick lights take one of ten fixed modes (as on the
stock firmware), so `breathe` and `rainbow` are the lights' own colours and a colour is not chosen for them. Named states
and page-driven rules can be listed in `ultra-game.json` under `lights` (see `ultra_lights.mjs`). The console changes the
lights at most three times a second; each change holds a core 15 to 31 ms, so never change them every frame.

The player decides last: Settings > Lights (Lights on/off, Effect, Colour, Brightness) set to anything but Follow the game
holds every game's lights off; the lights go dark while the screen sleeps; in the menu they glow red at low battery,
yellow while charging, green when full, otherwise a slow breathe.

## Saved data

`localStorage`. One small JSON string is the simplest. On the console it is a file per game.

## Sound

Play sound through Web Audio buffers using **real recorded 24 kHz mono 16-bit PCM WAV files** loaded with `fetch` and `decodeAudioData`. Never synthesise gunshots, engines, or foley, and never recycle a single recording across distinct weapon classes. Fill each buffer once and never call `getChannelData` on it again: each call makes the runtime copy the buffer to its mixer again at the next play, and the mixer holds 256. Create the AudioContext from the first key press (a browser requires that). Send a pitch or volume change only when the value has moved.

A sound has a place: `createPlaced` in `shell/placed.mjs` (the kit's `audio/placed.mjs`) works out how loud it is and which side it is on from the camera every few frames; through the console's speaker that is the fade only. The title never waits for a sound: `loadInSlices` in `shell/sound-slices.mjs` brings them in behind it, in the order they are heard, a little at a time. An ambience in a place (a pond, a crowd) gets `bus: 'amb'`, so it follows the player's Ambience row. With a camera that stands far off, set `ref` to about its distance from the play.

## The loading card moves

The card can only draw while your loading lets go. Between two pieces of work (a car built, a texture painted, a town laid out) write `await turn()`, from `shell/turns.mjs` (`shell.turn()`, on the base `g.turn()`); for a loop `await inTurns(function* () { ...; yield; ... })`. It draws a picture only when the last one is older than 150 ms. No piece longer than about 15 ms on a PC: a console is ten times slower, and one block of 1 s here stood still for 13 s there, at 0 %.

A title is shown when its scene is there: `createShell({scene: promise})`, or a function that says true. Until then the card stays. A game of the kids type starts by itself when its title was left alone for 8 s (`selfStart: seconds`, 0 turns it off).

## What the menu can be told

- A pause row says for itself whether it leads back to the title: `wayOut: true`, or `wayOut: false` for one like "End the turn". Without it the menu goes by its words.
- A title row may turn and act: `{label, right, turn, act}`. Left and right turn it, A does it.
- `createShell({volumes: ['sfx', 'amb']})`: only the volumes the game has. `newOver: false`: a game with one endless save, which says Continue and offers no new start.
- `createControls({sticks: {look: 'Found words', camera: false}})`: the right stick does something other than look, so no rows for looking.

## For small hands

Three pieces every game shares, so that none invents its own. Each is one file with no imports, copied by `kit/shell/install.sh`.

- **Easy** (`shell/easy.mjs`, the kit's `easy/`): `createShell({easy: true})` gives `shell.easy` and one row on the title, Easy, On or Off. The player can choose it once for every game on their page in Settings; else it is on for a new save and in a game made for small children, off for an old save; the row, once turned, always wins. An Easy run is sent to no board and shows no score. `shell.easy.on` is the one flag: when it is true nobody loses, no clock runs out and no way is locked. `shell.easy.steer(mine, pilot, dt)` mixes the game's own test pilot with the player's input by one number (`help`); `shell.easy.hold(name, down, dt)` makes a tap count where the game wants a hold. It is never read from the Kids switch or from which console it is.
  A button that is held goes through `easy.steer()` or `easy.hold()`; a button that is struck (a menu, a leap, a goal square) through `easy.press(name, down, wants, dt)`: true on one step for each press, and one press is made for a child who waits. For a thing with its own moment give `{timed: true}`: his early press waits for the moment. In Easy a button kept down through a card is a hold again when play goes on, never a new press.
- **The one-button test** (`qa/one-button.mjs`): plays the game with one button pressed at random times and says whether its good thing happened within ten seconds and whether it ever stood still. A game for a small child passes it.
- **The button hint** (`shell/hint.mjs`, the kit's `hint/`): `drawHint(ctx, {b: 'A', cx, cy, size, t})` draws one pulsing picture of the button to press on the game's own HUD canvas, in place of a sentence. `b` is the job name (`'A'`: the bottom button); the picture shows what is on that button of the pad in the hand. No words. `createHints().want('A', wanted, pressed, dt)` says when: gone once the button was pressed. `hintAt(W, H, size, [boxes])` finds a corner that covers nobody who is being driven.

## The player's settings (`window.ultraSettings`)

The runtime has its own Settings (`ultra_settings.mjs`), the same for every game: the SETTINGS tile on the console
menu, and over any game with SELECT + L1 (the game is paused under it: its frames wait and its sound stops). Most
settings act on the game with no work from you: button layout, swaps, turbo and hold buttons, stick dead zone,
sensitivity, inverted up/down and stick as D-pad change the keys and sticks your game receives; render scale and
frame cap go through the pacer (`window.__r.setPixelRatio`, so set `window.__r` as the template does); master, music
and effects volumes act on every buffer source (music is a looped buffer of 15 s or more, everything else is an
effect); brightness, screen off when idle, the low battery warning and the FPS readout are the runtime's own; online
play set to off or to a local server redirects your `WebSocket` (off: it fails to connect, as with no network).

What a game may read (all optional; in a browser `window.ultraSettings` is undefined, so use `?.`):

| Call | Gives |
|---|---|
| `ultraSettings.get('network.name')` | the player's name, '' if none (offer it as the default name) |
| `ultraSettings.get('network.online')` | `'global'`, `'lan'` or `'off'`; `network.lanHost` the typed address |
| `ultraSettings.get('display.quality')` | `'custom'`, `'low'`, `'balanced'` or `'high'`: cut effects on `low` |
| `ultraSettings.get('display.scale')`, `.cap` | render share (`'auto'` or 0.5 to 1) and frame cap (`'auto'`, 30, 40, 60, 120) |
| `ultraSettings.get('sound.music')`, `.effects`, `.master`, `.mute` | 0 to 100, already applied by the runtime |
| `ultraSettings.get('controls')` | this game's controls (`map`, `swapAB`, `swapXY`, `deadzone`, `sens`, `invertY`, `stickDpad`, `turbo`, `hold`) |
| `ultraSettings.all()` | everything above as one object |
| `ultraSettings.on(fn)` | `fn(all)` after every change, while the sheet is up |
| `ultraSettings.open()` | opens the sheet: put a SETTINGS row in your pause menu that calls it |
| `ultraSettings.isOpen()` | true while it is up |

In the settings file, `"playerName": "<localStorage key>"` makes the runtime write the player's name into that key at
start when one is set (BLACKLINE: `blackline-name`). The settings live in `/opt/ultra-run/state/settings.json`
(controls under `controls.global` and `controls.games.<game>`; a game's own choice wins). Tests: `ULTRA_SETTINGS=<file>`
uses another file, `F10` opens the sheet, `--padev="SECS:CODE:VALUE,..."` feeds pad events, `--nosettings` leaves it out.

## Host and join: playing together (`window.ultraNet`)

The console gives rooms; the game gives its own sync. The MULTIPLAYER tile (shown only while Wi-Fi is up; `games/together`)
lets a player host a room for any game whose settings have `"multiplayer"`, find rooms Online or Local (no internet), or type a
4-letter code. Everyone readies up, the host presses START and every console starts the game in the room (same runtime
process, `ultraNet.go`). The game then finds `ultraNet.session` set and is already back in its room with the same seat.

In `ultra-game.json`: `"multiplayer": {"min": 2, "max": 4, "modes": ["race"], "query": "track=0"}` (`query` is added to every
console's start so all play the same thing). The runtime mounts `window.ultraNet` only for games that have it.

| Call | What it does |
|---|---|
| `ultraNet.session` | set when the lobby started this game in a room; `null` when played alone (then do nothing different) |
| `ultraNet.joined` | a promise: true once back in the room after the hand-over |
| `ultraNet.seat`, `isHost`, `players`, `room` | seat 0 is the host; `players` = `[{seat, name, ready, on, ping}]` (`on` false: still loading) |
| `ultraNet.broadcast(bytes, {reliable})`, `send(seat, bytes, {reliable})` | Uint8Array, 1 KB at most. `reliable: false` is dropped (not queued) when the link is backed up: use it for state that the next packet replaces |
| `ultraNet.on('message', (fromSeat, bytes) => ...)` | also `'join'`, `'leave'`, `'room'`, `'launch'`, `'error'` (`full`, `update`, `gone`, `host-left`), `'lost'` (it reconnects by itself for 30 s) |
| `ultraNet.now()` | the room's shared clock in ms (the room server's, offset by half the round trip): start things at the same moment with it |
| `ultraNet.ping` | round trip to the room server in ms |
| `ultraNet.snapshots({quat, vel, extrapolate})` | per player state buffer: `push(id, t, array)`, `sample(id, t)` interpolates between snapshots, extrapolates by velocity at most 250 ms past the newest |
| `ultraNet.hostSync({rate, write, read, delay})` | authoritative host: the host writes the world `rate` times a second, the others read it and draw `delay` ms in the past |
| `ultraNet.inputDelay({delay, size})` | lockstep-lite for action games: `local(frame, bytes)` sends this frame's input, `inputs(frame)` returns every seat's input once all are in (a missing one repeats its last after a few frames) |
| `ultraNet.stats()` | bytes and messages each way, dropped sends |

Rules:
- **Binary, small, few.** Pack numbers into a Uint8Array (positions Float32, rotations and speeds as Int16). Budget about
  3 KB/s each way per console for 4 players at 15 sends a second (DUSTLINE: 45 bytes a buggy, measured 2.2 KB/s up from the
  host, 0.8 KB/s from a player). The RK915 Wi-Fi has room for far more, but every packet costs radio time and battery.
- **Pick the model by genre.** Racing and free movement: each console owns its own player and sends its state; the others run
  the same physics with the sent inputs and are pulled to the sent state (snap when far off). Shooters and anything with
  shared objects: authoritative host (`hostSync`), the host also runs the bots for empty seats. Fighting and tight action:
  `inputDelay`. Turn games: reliable messages, nothing else.
- **Start together by the shared clock** (`at = ultraNet.now() + 4000`), never by "when the message arrives".
- **The host drives the bots of empty seats** and sends them like players, so every console sees the same race or match.
- **Nothing changes when played alone**: put all of it in its own module, loaded only when `ultraNet.session` is set.
- **Same release only.** A room carries its release version; a console on another release sees "Update needed" and cannot join.
- Worked example: `net/dustline/dust-net.mjs` (+ `dustline_net_patch.py`). Self test: `node net/net_selftest.mjs`.
  Two-player proof: `net/net_pair_console.sh` (the Ultra hosts, the PC's ultra-run joins; LAN and through the relay).

## Detect the device (`window.ultraDevice`)
The runtime gives every game the facts of the console it is on, read once at start:
- `id`: `r36ultra`, `r36s`, `offscreen` or `other`. `model`: the device tree's model string.
- `screen`: `{w, h, aspect, hz}`. The Ultra is 720x720, 1, 120. The R36S is 640x480, 1.333, 59.
- `cpu`: `{cores, mhz}`. `ramMB`. `storage`: `emmc`, `sd` or `disk`.
- `gpu`: `{renderer, version, driver, extensions}`. The driver is `panfrost` on the Ultra and `mali-blob` on the R36S.
  - `gpu.has('EXT_color_buffer_float')` checks for an extension.
  - `gpu.limits` holds `maxTexture`, `maxCubeTexture`, `maxRenderbuffer`, `maxTextureUnits`, `maxVertexAttribs`, the uniform and varying vector counts, `maxSamples`, `maxDrawBuffers`, `max3dTexture`, `maxArrayLayers`, `maxUniformBlockSize` and `highpFragment`. These are read from the game's own WebGL2 context the first time they are asked for, and are null before the game has one.
- `online`: true only with a network address and not ULTRA_NOWIFI. `clockTrusted`: false on a console with no clock battery and no network (the R36S).

Never work out who is playing from these: an R36S is not a child. Whether Kids is on is `shell.player.kid`, asked of the console's own switch, and a game uses it only to leave things out (a store, a link, playing with people online). Easier play is Easy, above, a choice on the title.

Pick the quality tier from these, and never from the device name alone. `--device` prints the object, which is useful in tests. To test the R36S profile on the build computer, use `ULTRA_NOWIFI=1 node ultra-run.mjs <game> --offscreen --size=640x480 --hz=59 --device`. The measured differences are in `compat/R36S-VS-ULTRA.md`.

## The budget on this chip

The R36 Ultra: four Cortex-A35 cores held at 1008 MHz (1296 throttles), Mali-G31 held at its top in play on our patched Mesa (ultra-mesa: BLACKLINE 30.1 fps against 10.8 on stock Mesa), 1 GB, 720 x 720 at 120 Hz. The game's code runs on
one core.

| What | The number | Where it comes from |
|---|---|---|
| Game code | 13 to 18.5 times slower than on a desktop PC (Core i7-9700K) | one game in ultra-run on both, 11 Dec 2026 |
| One graphics call (any `gl.` call) | about 8 millionths of a second | console: 335 calls a frame took 2.6 ms |
| Showing the picture | 1.5 to 3 ms a frame | console profile: 8.8 % of an 18 to 20 ms frame |
| Time for a frame | 16.7 ms at 60, 25 at 40, 33.3 at 30 | the pacer holds a rate only while fewer than 15 % of frames run late: slow frames decide, not the average |
| So, a slow frame's game code as timed on that PC | under 0.7 ms for 60, under 1.1 ms for 40, under 1.6 ms for 30, with about 100 graphics calls | worked from the lines above at the slow end; the PC test does this sum for your PC |
| Draw calls and triangles | the budget: 80 draw calls and 60,000 triangles on the Ultra, 40 and 30,000 on the R36S | tools/r36-gate, p95 and peak in play (80,000 held 59 to 60 parked in one game) |
| Play | no shader program or texture first used in it: warm what the title shows, open the menu, and give the rest to `createShell({behind: [...]})`; Play waits for what is left | the gate's warm-builds check |
| Texture memory | not measured | the console has 1 GB in all |
| Memory clean-up pauses | 2 to 6 ms each in ultra-run | console, one game. Make nothing new every frame |
| A fixed-step rule loop | one game's car physics cost about 2.5 ms a step, 100 steps a second: a quarter of the core | console, in the browser |
| Building scenery during play | 190 to 300 ms a piece | console. Build at load |
| Lighting worked out per pixel | one small per-pixel job on signs cost 7 ms a frame | console. Light at the corners or bake it into colours |
| Heat | a menu with an idle animation loop held the console at 90 C; the launcher refuses to start a game above 88 C | console, browser kiosk. Menus draw seldom, pause draws nothing |

### Milliseconds for each kind of surface

Triangles and draw calls miss most of what a 3D game costs: how much of the screen each kind of surface fills. The figures are from
`chip/surface-costs.json` (real Ultra, 480 MHz). `kit/ultra_browser_test.mjs` works out your game's own picture.

| Kind of surface | ms, one full 720x720 screen, bare shader | through a three.js material | budget, ms a picture at 30 | at 60 |
|---|---|---|---|---|
| One colour, or colours at the corners, no light | 0.7 | 5.0 | 5 | 2.5 |
| One picture with its smaller copies, no light | 1.1 | 5.0 | 7 | 4 |
| A picture with no smaller copies (no mipmaps) | 5.6 | 9.5 | 1 | 0.5 |
| Light worked out at the corners | 1.5 | 5.2 | 7 | 4 |
| Light worked out at every dot (Lambert, Phong, Standard) | 4.1 | 9.0 | 8 | 4 |
| The game's own shader: counted as lit until kit/chip/price.mjs gives its price | 4.1 | price it | 8 | 4 |
| Each see-through layer, at the least; a lit one costs what lit costs | 0.8 | 5.0 | 6 | 3 |
| Triangles, each 1,000 small ones | 0.09 | 0.09 | 6 | 3.6 |
| **Everything, the runtime's own 2.5 ms included** | | | **20** | **11** |

What each surface costs is worked out from the first two columns: a road that fills a third of the screen, lit at every dot by three.js, is 9 / 3 = 3 ms.
The first column was timed on the Ultra. The three.js column is worked out from the console's own compiler and not yet timed: three.js ends every material with a
colour step of about 19 steps a dot. A 640x480 screen is 0.59 of these.
Each budget is a limit for that kind; all of them together must stay inside the last line.

DUSKWING for scale: 6 draw calls, 20,000 triangles, 90 graphics calls and 0.19 ms of code a frame on the PC;
predicted 60 on the Ultra. It has not yet run on a console.

## Is it ready

The PC test's page is the checklist. A game is ready to try on a console when every line is `[ ok ]`, the browser
test prints `errors []`, and the predicted range is the rate you want. Then it needs a real run on the handheld:
nothing here measures what the graphics chip itself can keep up with.
