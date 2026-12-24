# The first start of a card (0.3.10)

In order, what happens and which file does it. Every later start skips what is marked (once).

1. The kernel and the board file for the screen, from BOOT. One kernel and one set of board files for both system sides (docs/ota-updates.md).
2. The power-on film, then the pill loader (`build/r36s-image/ultra-splash.c`). The pills follow `/run/r36-stage` and nothing else.
3. (once) `setup-import.py` reads `BOOT/r36-setup.json` when the desktop app left one: Wi-Fi, time zone, time, language, a child's profile, the console's name. The file is wiped and its answers are kept in `/var/lib/r36/setup-from-card.json`.
4. (once) `firstboot.sh` makes the games drive as big as the card. About 46 s on the R36 Ultra with a 64 GB card: the card's own films go to the system drive and back while the drive is made again. The menu waits for this, because it keeps its saves on that drive.
   While it runs, `/run/r36-first-note` holds `en` or `es` and the loader shows "Getting your card ready" under the pills (`/opt/r36/splash/first-<language>-<w>x<h>.r36t`).
5. The menu. Wi-Fi, the Library, the link and the screen check wait for it.
6. (once) The first-start questions: language, who plays, Wi-Fi, and "Where are you?" when nobody has set a time zone. While they are up `/run/r36-first-run` exists and background work waits (`hold.sh`: the code cache, the startup picture, the shader warm-up).

## What the desktop app can put in r36-setup.json

The fields are listed at the top of `setup-import.py`. With the file there, the console asks nothing at the first start, unless it says `"ask": true`: then what is in the file is used and the questions still come.
`null` is the same as not sent. `BOOT/r36-setup-reads.json` is on every card from 0.3.10, `{"format": 1, "reads": ["ask"]}`: the app looks there before it writes a word an older card would not know. A new word is added to `reads` in `patch-image.sh`.
Test: `R36_RT=<ultra-run> bash build/r36s-image/test-ask.sh`.

## The battery's number

`gauge.py` keeps it (asked by `r36-keys.py` every 10 s) and writes it into the chip's counter, so every reader sees the same number.

- **It is counted charge.** The chip counts what goes in and out. The count starts from an honest point: the voltage at the start, or the charger saying Full. Ten quiet minutes (under 40 mA) count as an honest point too, for a console that stops charging at 80 %.
- **It moves one point in 30 s at most,** up or down. It never jumps.
- **A low voltage in a game does not change it.** Only a voltage that stays outside what the count allows does, slowly. The warnings and the safe switch-off go by the real voltage, not by this number.
- **The resting curve is the maker's own** (the factory board file, 3124 mAh). Until 25 December it was the Odroid Go 2's from the kernel, which reads 3.97 V as 90 %; the maker's says 69 %. That made the jumps.
- **The battery's real size is measured in ordinary use:** charge counted from full down to 30 % or less. `/run/r36-battery.json` has it, Settings > Battery health and the console's report show it.

`BOOT/r36-gauge-off` (an empty file) switches it off. Tried with the readings of two consoles from 24 and 25 December; not yet on a console.

## The time zone

`/etc/localtime` is the only truth. `timeset.py --timezone` sets it, called by the setup file, by a trusted computer, by the first-start question and by Settings, Date and time. The runtime reads it back every time (`ultra_zone.mjs`) and follows a change within 5 s without a restart. A card nobody told is on UTC and says so. Nothing asks the network where the console is.

## Gates that came from the first start of 20 Dec 2026

- `build/parse-gate.sh IMAGE`: reads every program on the finished card and starts every built-in one to its first picture. The start gate (`start-gate.sh`) had started the broken Multiplayer page, seen no missing file, and let it through.
- The release check runs `press_shown.test.mjs` and `ultra_zone.test.mjs` of the runtime, reads every program of the runtime commit, and compares the kernel's patch list with our source (`build/kernel-list.sh`).

## The film's landing and its sound (0.3.10)

`ultra-splash` starts `r36-landing` together with the film and tells it when the landing picture will show and when it did. `r36-landing` sets the speaker or headphones and the level itself, at level 0 first, keeps the mixer running on silence and places the sound by the moment it is heard. `r36-keys`, which comes up seconds later, leaves a route and level it finds right alone. Too late for its beat (80 ms), the sound is left out; nothing waits for it.

Each start report has a `== landing` part: `picture 6.10 sound 6.10 apart 2 ms cuts 0`, in seconds since power-on, or `silent:` and why. `build/test-landing-sound.sh` fails at more than 80 ms. Before 0.3.10 the sound waited for `r36-keys`: 2.6 s late on the public 0.3.6.2 Ultra, about 13 s at an R36S's first start.
