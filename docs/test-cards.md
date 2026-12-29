# Test cards (0.3.10)

*Working notes, for people changing the OS. Dates and old version numbers are left as they were written.*

A test card is a card whose version ends in `-TEST` and a number, built with `TEST_KEY=~/r36os-build/keys/test-ed25519.pub`. It carries the public half of the test key at `/etc/r36/test-key.pub`. `image-gate.sh` refuses any other card that has it, `patch-image.sh` takes it off every other card, and the console itself looks at the version too. The private half never leaves the build machine, is not the release key, and the release key is never used for a test.

## Trying a runtime in one game, without a new card

1. `bash build/test-runtime.sh <ultra-run folder> <ultra_native.node for the console> <name> <out>`: one signed bundle, the whole runtime folder with its add-on at `out/a64/ultra_native.node`.
2. `R36_LINK_URL=http://<address>:8740 node build/link-client.mjs testruntime <out>/<name>`
3. `node build/link-client.mjs try <game> <name> '{"query": "between=1", "seconds": 60}'`: every option of `POST /v1/launch` (docs/devkit.md) works.

All of this has to be true at once: a test card, developer mode on, a computer trusted on that console, and the test key's signature on that very runtime. On a customer's card the routes answer 404.

- Only a game starts this way, never the menu or one of the console's own apps. The memory guard is the normal one.
- It has its own saves and its own code cache. `"saves": "player"` uses the player's saves.
- The console says "Test runtime" when the game starts. It does not ask for a press for each one: the trusted computer can press the bottom button over the link itself, so a press would prove nothing. The signature is the yes.
- The permission is in memory. After the next start nothing of it can be started and its folders are gone. The last three are kept until then.

## Trying a whole system, without a new card

`KEY=~/r36os-build/keys/test-ed25519.pem RTO=<runtime> RTO_COMMIT=<its commit> bash build/sign-update.sh 0.3.10-TEST4 r36-ultra`, then `node build/link-client.mjs update <folder>`. It goes onto the spare side, on trial, as any update (docs/ota-updates.md). The console asks for A to restart; with developer mode on, the trusted computer can press it. The kernel and the board files are shared by both sides and need a card.

## Measuring with the second kernel

A test card built with `BENCH_KERNEL=<kernel-bench/out>` carries a measuring kernel, `6.12.79-r36s-bench`, beside the usual one, `6.12.79-r36s`. The usual one always starts by itself.

1. `node build/link-client.mjs kernel bench`, then `node build/link-client.mjs power restart`: the next start, and only that one, uses the measuring kernel.
2. `node build/link-client.mjs kernel` says which kernel runs and which starts next. Write the name beside every reading, and never mix the two: the measuring kernel has event points, probes and wait times built in, so its speed is its own.
3. The start after that is the usual kernel again. If a measuring start never reaches the menu, copy `extlinux/good.conf` over `extlinux/extlinux.conf` on the BOOT drive, on any computer.

It has more in it: the kernel's own event points (tracefs), probes, scheduler wait times, graphics buffer counts, time held back by heat. No function tracing, which slows everything. `image-gate.sh` refuses any card that has any part of it without the test key.

## The fast settings (R36 Ultra test cards, 23 December 2026)

Two ways to start lie on the BOOT drive.

| | Plain | Best |
|---|---|---|
| Graphics | 480 MHz | 600 MHz at 1.175 V |
| Memory | 666 MHz | 786 MHz at 1.10 V, timing left to the start-up firmware |
| Graphics voltage by chip grade | no | yes, for the steps the maker has rows for |
| Kernel | `/Image` | `/trial-best/Image` (0010 added) |

The processor's voltage by grade, the heat limits, battery care and the power off are the same in both. The maker has no 600 MHz row, so that step uses the maker's highest graphics voltage for every chip.

**The first start of a new card is the plain one. Switch it off and on once, and every start from then on is the best one.** Each best start is asked for again only when the start before it ended in order. If a best start hangs, restarts by itself or is cut off, the next one is plain, with nobody doing anything. After two bad ends in a row it stays plain until it is asked for.

From a trusted computer (developer mode on): `node build/link-client.mjs trial WORD`, then `power restart`. On the console: `r36-trial WORD`. With no way in: a file `r36-trial.txt` on the BOOT drive with the word in it. The start that reads the file is not changed, the one after it is.

| Word | |
|---|---|
| (none), `status` | what runs, what comes next, how many bad ends, and the real speeds read back: `graphics 600/600 MHz memory 786/786 MHz supply 1175 mV` (now, then the ceiling) |
| `best` | the best settings, from the next start on |
| `plain` | the plain ones, until `best` |
| `normal` | one plain start, then best again |
| `mem` | one start without the faster memory |
| `gpu` | one start without the faster graphics |

If nothing starts at all, copy `extlinux/good.conf` over `extlinux/extlinux.conf` on the BOOT drive, on any computer.

`image-gate.sh` refuses any of this on a card that is not a test card, and refuses a 600 MHz graphics step, a 786 MHz memory step or a graphics ceiling over 480 in the plain files of any card. 600 has been run on one console only.

## The 64 KB memory setting

Every game already runs with `MALLOC_ARENA_MAX=2`, `MALLOC_TRIM_THRESHOLD_=131072` and `MALLOC_MMAP_THRESHOLD_=131072` (the launcher sets them; nothing else in the runtime or its native part sets any). The trial changes only the last one, to 65536, for one game:

- from a trusted computer in developer mode: `tune: {"malloc_64k": true}` on `POST /v1/launch` (docs/devkit.md), and the same with `false`;
- or a file `r36-malloc64.txt` on the BOOT drive with the games' ids.

On a PC it cut private memory from about 603, 483 and 482 MB to 345, 417 and 338 MB in one game, with about twice the small page faults. Its logs do not say what the runtime it was measured against had set, so part of that gain may be on every card already. Compare it on a real Ultra, three runs each way, on Blackline and one more game: time to load, frame times (half and 99 of 100), the most memory used, and heat. It becomes the usual setting only if load and frame times hold.

## What a trusted computer may do on every other card

Add and remove games and media, set the console's name and time, start and stop games, switch it off or restart it, put on updates signed with the release key, and use the developer routes while developer mode is on. Nothing else. `PUT /v1/runtime` works only on a test card in developer mode.

## For the next build (written 24 December 2026)

DONE in this tree, not on any card yet:

1. **The fast record belongs to one console.** `r36-trial.sh` keeps a check number of the chip's own number, mixed with a word made up on that console, in `BOOT/r36fast.txt`; `boot.scr` works out the same sum before a fast start. Another console, no number, or any damage: the plain start, and the record begins again. The number is never logged. Tests: `build/test-trial.sh`, and `build/test-boot-script.sh`, which runs the real words in a real U-Boot.
2. **`panel.py` puts the right screen file into `good.conf` and `factory.conf` too.** Test: `build/test-panel-files.py`.
3. **A name of its own for each console.** Four letters of the link's id: network name `r36games-3f9a`, shown name "R36 Ultra 3F9A". A name a person gave is never changed.
4. **The first battery number.** It is kept in the console's own battery chip, not on the card, so any console can start with a wrong one. One look at the voltage before the menu shows a number (`gauge.py first`); later corrections move one point in 30 s at most (docs/first-start.md). The voltage alone never says more than 95 %.

STILL TO DO:

5. **Stick reach and the screen choice** (`state/pad-cal.json`, `BOOT/r36-panel-ok`) are not yet learned again when the console differs. `gauge.py met()` already knows when it does. Until then: **one card, one Ultra.**
6. **The chip's watchdog could end a hard freeze by itself.** The driver is in the kernel (`CONFIG_DW_WATCHDOG=y`); the node `watchdog@ff1e0000` is disabled in the board file. Switch it on in the fast start's board file only, with systemd feeding it (`RuntimeWatchdogSec`, 30 s or more). Once started it cannot be stopped without a reset line, and the node has none: power off, the charging screen and sleep must be tried. Off by default until a console has shown it.

To be seen on a console: that its bootloader does give the chip's number (the system reads that number on both Ultras, and it comes from the bootloader).
