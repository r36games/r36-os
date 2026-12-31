# The first start of a card (0.3.10)

In order, what happens and which file does it. Every later start skips what is marked (once).

1. The kernel and the board file for the screen, from BOOT. One kernel and one set of board files for both system sides (docs/ota-updates.md).
2. The power-on film, then the pill loader (`build/r36s-image/ultra-splash.c`). The pills follow `/run/r36-stage` and nothing else.
3. (once) `setup-import.py` reads `BOOT/r36-setup.json` when the desktop app left one: Wi-Fi, time zone, time, language, Kids on with its PIN, the console's name. The file is wiped and its answers are kept in `/var/lib/r36/setup-from-card.json`.
4. (every start) `firstboot.sh` looks whether the games drive reaches the end of the card, and says so in the journal. When it does not (a new card, or a card where it could not be done before): a drive with only our own things on it is made new in its place, about 46 s on the R36 Ultra with a 64 GB card, the card's own films waiting on the system drive meanwhile. A drive with anything of a person's on it is copied into the free part behind it, every file read back and compared, and only then does one write make that the games drive; the old drive's own room stays unused. What computers leave on a drive (System Volume Information and such) counts as nobody's. A power cut at any point is made good at the next start, and nothing is done on the first start of a new system. The menu waits for this, because it keeps its saves on that drive. Test: `build/grow-vm/grow-vm.sh`.
   While it runs, `/run/r36-first-note` holds `en` or `es` and the loader shows "Getting your card ready" under the pills (`/opt/r36/splash/first-<language>-<w>x<h>.r36t`). While a person's things are copied it shows "Moving your games to the whole card" instead, and the pills follow the copy's own number (`/run/r36-grow.pct`), for as long as it takes.
   The kernel takes the new table first, with the card locked against udev, and the card is written only then. If the kernel does not take it, nothing has changed: the old drive goes on, and the next start copies again with what was saved since (28 Dec 2026, `build/r36s-image/test-one-drive.sh`). The kernel is asked through python3 (`kpart`): addpart, delpart and resizepart are not on our consoles. It is asked once, for nothing, before a file is copied. What programs a device's cards have: `devices/<device>/programs.txt`, read from the cards themselves; `build/check-programs.py` holds every update and every new card against it, and none is made that calls another. EVERY ROUND before a signature has these rows for both consoles: a new card of 32 GB ends with the whole card; a drive with a save on it that has to move keeps the save; a drive that has the whole card stays as it is.
5. The menu. Wi-Fi, the Library, the link and the screen check wait for it.
6. (once) The first-start questions: language, Wi-Fi, signing in, and last "Where are you?", only when the console is still on UTC by then ("The time zone" below). While they are up `/run/r36-first-run` exists and background work waits (`hold.sh`: the code cache, the startup picture, the shader warm-up).

## The board

(28 December 2026; tried on pretend cards only, not yet on a console.) One card holds the board files of every console it is made for; the start files name one. `panel.py` (`r36-panel.service`) runs once the menu has drawn, or 30 s after its turn came if it never does, and not at all when `BOOT/r36-panel-ok` is there. That file is the lock: which board file, and who said so (`app`, `read`, `pressed`).

- **No `BOOT/r36-board.json`:** as before. The screen is read from the console's own system if it can be, else 90 s for a button; no press: the next of the device's `panels`, and off.
- **The app or `build/boards/board-card.sh` is sure** (`"sure": true`): they write the start files and the lock themselves, so nothing runs. If the lock is missing, the console puts the three start files right, locks, and starts again once by itself if it had started with another file.
- **A list** (`candidates`): each file in turn, 60 s for any button, then the next, with no press of power. One tone at each change. A press locks the file in use. When each has had two turns: the first one back in the start files, three tones, the lights blink, off. Switched on again it waits once more on the first and goes off; it never begins a new round by itself. A new list from the app, or `r36-board-result.json` removed, begins again.
- **Switched off during the wait** counts as that file's turn: the next start goes straight on to the next file.
- **What counts as a press:** any key but power that goes down and comes up again. A board file of another family listens on the wrong pins, so a key that is down before the wait, stays down, or chatters (more than 12 times in a second) does not count. A person who presses buttons on a dark screen still locks it: the words for the owner say to press only when there is a picture.
- **Which files are tried:** only names that are whole on `BOOT/dtb` and in the device's `panels` or `more_boards`. The others are named in the log and left out. None left: as with no `r36-board.json`.
- **A power cut** at any write leaves start files that name a board file on the card. An `extlinux.conf` that is gone is put back from `good.conf`. **A full BOOT:** nothing can be remembered, so nothing is started again: 60 s for a button, then the three tones and off.

`BOOT/r36-board-result.json` holds where it stands (`named`, `read`, `pressed`, `trying`, `no picture seen`), `BOOT/r36-board-log.txt` the last 40 lines of what each start did.
Not covered: a board file so wrong that the system never starts. Nothing of ours runs then, and the card stays on that file until it is back in a computer.
Tests (Linux, no console): `build/boards/test-first-start.py`, `build/boards/test-board-card.sh`, `build/test-panel-files.py`.

## What the desktop app can put in r36-setup.json

The fields are listed at the top of `setup-import.py`. With the file there, the console asks nothing at the first start, unless it says `"ask": true`: then what is in the file is used and the questions still come.
`null` is the same as not sent. `BOOT/r36-setup-reads.json` is on every card from 0.3.10, `{"format": 1, "reads": ["ask"]}`, from 0.3.14 with `"pin"` too (`"kids": {"pin": "4821"}` with no `"profile"` sets a new PIN and leaves Kids on or off as it is): the app looks there before it writes a word an older card would not know. A new word is added to `reads` in `patch-image.sh` and to `setup_reads` in `devreport.py`. `BOOT/r36-report.json` is written at every start by the system that runs; when it is there, its `setup_reads` counts and not the other file (none in it: only `ask`), so an update and a way back to an older system are both told right.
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

`/etc/localtime` is the only truth. `timeset.py --timezone` sets it, called by the setup file, by a trusted computer, by the first-start question and by Settings, Date and time. The runtime reads it back every time (`ultra_zone.mjs`) and follows a change within 5 s without a restart. A card nobody told is on UTC and says so.

It sets itself on Wi-Fi (0.3.18). The date and the time come from systemd-timesyncd, as before. The place comes from our own website: its answers to a console's check-in and to its look for a new system say in their head (`X-R36-Zone`) in which time zone the address lies that asked. Nothing more is sent for it, the website keeps none of it, and no other service is asked. `ultra_zone.mjs` (`heard`) takes it when there is no zone yet, or when the one in use came the same way and the console is somewhere else now.

- **`/var/lib/r36/zone-by`** holds who set which zone: `net Australia/Sydney` or `hand Australia/Sydney`. It counts only while that zone is the one in use. It goes along with an update (`bring-over.sh` keeps `/var/lib/r36`).
- **A person's own choice stays:** one made in Settings or at the first start (`hand`), and one from the computer that made the card (no mark). A computer on the link then sets the time and leaves the zone (`link.mjs`, `POST /v1/time`).
- **Settings, Date and time, Time zone, Automatic** switches it on again, or off.
- **A phone's hotspot or a VPN** may stand in another city than the person. On a hotspot (one that says it counts data) it is taken only while there is no zone yet; the next ordinary Wi-Fi puts it right. Behind a VPN the zone is the VPN's until somebody chooses.
- **No Wi-Fi at all** (an R36S): the R36 Games app sends its own time and zone at each connection, as before.

## Gates that came from the first start of 20 Dec 2026

- `build/parse-gate.sh IMAGE`: reads every program on the finished card and starts every built-in one to its first picture. The start gate (`start-gate.sh`) had started the broken Multiplayer page, seen no missing file, and let it through.
- The release check runs `press_shown.test.mjs` and `ultra_zone.test.mjs` of the runtime, reads every program of the runtime commit, and compares the kernel's patch list with our source (`build/kernel-list.sh`).

## The film's landing and its sound (0.3.10)

`ultra-splash` starts `r36-landing` together with the film and tells it when the landing picture will show and when it did. `r36-landing` sets the speaker or headphones and the level itself, at level 0 first, keeps the mixer running on silence and places the sound by the moment it is heard. `r36-keys`, which comes up seconds later, leaves a route and level it finds right alone. Too late for its beat (80 ms), the sound is left out; nothing waits for it.

Each start report has a `== landing` part: `picture 6.10 sound 6.10 apart 2 ms cuts 0`, in seconds since power-on, or `silent:` and why. `build/test-landing-sound.sh` fails at more than 80 ms. Before 0.3.10 the sound waited for `r36-keys`: 2.6 s late on the public 0.3.6.2 Ultra, about 13 s at an R36S's first start.
