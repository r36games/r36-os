# Build it, and everything longer

[The card](#the-card) · [Wi-Fi firmware](#the-r36-ultras-wi-fi-firmware) · [Updates and your own card](#updates-and-your-own-card) · [Faster 3D](#our-mesa) ·
[The player on a computer](#the-player-on-a-computer) · [Checks](#checks) · [Write a card by hand](#write-a-card-by-hand) ·
[Known problems](#known-problems) · [What it sends](#what-it-sends) · [What is where](#what-is-where)

## The card

```
make image DEVICE=r36s UPDATES=off
make image DEVICE=r36-ultra UPDATES=off
```

The Raspberry Pi 4's card is not made this way: it is put together on a Raspberry Pi, see [devices/rpi4/README.md](../devices/rpi4/README.md).

**What you need**
- An x86-64 Linux computer. We have not tried it on Windows, on a Mac or on an ARM computer.
- Docker, git, make, curl and python3. Your user must be allowed to run Docker. One step runs a `--privileged` container, which Docker without
  root normally cannot do.
- About 25 GB of free disk. We have not measured this from a fresh copy yet.
- A few hours the first time, most of it for the kernel. We have not timed this either. The kernel is kept for the next build. It uses one processor and
  2 GB of memory for each compile job, up to what the computer has. `JOBS=2` keeps it to two.

**What to know first**
- Commit your changes. The player is taken from the last commit, not from loose files.
- Each command makes one console's card: `dist/r36games-os-<version>-<console>.img.zst`, with a `.sha256` beside it. Then
  [write it by hand](#write-a-card-by-hand).
- Your card calls itself 0.3.16.1 whatever you changed. `VERSION=0.3.16.1-mine` in front of `make` gives it a name of its own.
- Every source is downloaded at a fixed version. The Debian packages come from one day of snapshot.debian.org, which can be slow.
  `MIRROR=http://deb.debian.org/debian` in front of `make` is quicker, but the packages are then the newest ones.
- Each build leaves a folder `work/card-...`, which you can delete. `work/cache` makes the next build shorter; to delete it you need sudo.

**What this has and has not been through.** The scripts are the ones our own cards are made with, put in one order for you. The whole run has not
been done from a fresh copy of this repo yet. If a step stops, please open an issue with its last lines.

## The R36 Ultra's Wi-Fi firmware
Do this before you build. The driver is built from source, but it needs two firmware files that we found no licence for, so they are not here.
You can add your own copy, for your own console. Either:

```
bash build/rk915-firmware.sh /path/to/the/system/drive/of/the/card/that/came/with/it
bash build/rk915-firmware.sh fetch        # from the driver's public repo
```

Both check the files against known sums and put them in `devices/r36-ultra/overlay/`, where git ignores them.
Please do not hand out a card that has them. A USB Wi-Fi stick works without them if its chip is supported.

Already have a card? Put the two files in `firmware/rockchip/` on its BOOT drive. The console copies them in at the next start.

## Updates and your own card
The code trusts our update key, and automatic updates are on unless you say otherwise. A card you build without `UPDATES=off` therefore fetches our next
version by itself, counts down from ten and restarts into it. That puts our system in place of yours, with your changes gone.

- **`UPDATES=off`** makes a card with automatic updates switched off. Games then don't update by themselves either. Settings, System, Updates has the switch,
  and "Check for updates now" there still offers our version.
- **Your own key** shuts our updates out altogether, and lets you make your own. Make one, once:

```
openssl genpkey -algorithm ed25519 -out ~/my-update-key.pem && chmod 600 ~/my-update-key.pem
openssl pkey -in ~/my-update-key.pem -pubout -outform DER | tail -c 32 | od -An -v -tx1 | tr -d ' \n'
```

Put the 64 letters and numbers it prints in `OS_KEYS` in `ultra-run/ultra_update.mjs`, in place of ours. Commit, and build your card. Keep the key file safe
and out of the repo: a console takes no update without it.

To make an update later, commit your changes. The parts that are compiled for the console are made once, with Docker, and again only when their C code changes:

```
bash build/r36s-image/build-splash.sh        # the start screen and two small programs
bash ultra-run/native/build-arm64.sh         # the player's own part
```

Then this, with a version newer than the one on the console:

```
OUT=~/my-update PUBLIC=1 LOOK=0 START=0 bash build/make-rto.sh . HEAD
mkdir -p ~/my-update/opt/r36/out && cp -r ultra-run/out/a64 ~/my-update/opt/r36/out/
KEY=~/my-update-key.pem RTO=~/my-update RTO_COMMIT=$(git rev-parse --short HEAD) bash build/sign-update.sh 0.3.90 r36s ~/my-update-signed
```

It also needs zstd and python3, and a file in `docs/release-notes/` named after the version, which says what is new ([ota-updates.md](ota-updates.md) has its form).
`LAST_FILES=<folder>` in front of the last line compares it with your update before, so that no file is left out by mistake: the folder holds one list for each
console (`r36s.txt`), one path a line. An update changes the system, not the kernel or the board files: those need a new card. Your computer can send
it to a console that trusts that computer, with `build/link-client.mjs`; see [ota-updates.md](ota-updates.md). We have not tried this with a card built from this repo.
`build/make-update-key.sh` is for our own first key and will refuse.

## Our Mesa
The cards we make carry Mesa 26 with a small change of ours. Without it a card uses Debian's Mesa, which is slower in 3D games. To have it:

```
bash build/ultra-mesa-deb13.sh ~/mesa build/ultra-mesa/021-panfrost-index-cache-on-first-use.patch
ULTRA_MESA=~/mesa/ultra-mesa-26.0.4-deb13-arm64.tar.zst make image DEVICE=r36s UPDATES=off
```

## The player on a computer
Debian or Ubuntu: `sudo apt install build-essential pkg-config libsdl2-dev libgles-dev`, and Node.js 22.15 or newer. The Node in Debian 13 and Ubuntu 24.04
is older than that: get it from [nodejs.org](https://nodejs.org).

```
cd ultra-run
npm ci
npm run build
npm run demo                 # the example game Paper Wing, in a window
node ultra-run.mjs duskwing --site=games --offscreen --prekeys="wait:2 ENTER" --seconds=12 --shot=picture.png@3
```

The demo needs a screen. The keys: arrows to steer, Enter to choose, Space to go back, Escape for Start. The last line needs no screen and saves a picture.

## Checks
```
make check                   # private details, and scripts that name files which are not here. Enough for a change to the docs
make test                    # the player's tests and the card's tests, about two and a half hours: most of them play a real menu
make test PART=1/8           # one part of eight of both, for running the parts side by side
```

Both need Node. `make test` needs `npm ci` and `npm run build` in `ultra-run` first. It says SKIP for a test that needs something you don't have: the
packages `device-tree-compiler` and `alsa-utils`, a container, a real card or update. `ROOT=1` adds the tests that make and mount drives; they use sudo,
so only on a computer you can throw away.

## Write a card by hand
1. Your own image is in `dist/`. Ours are on the [download page](https://r36sgames.com/download/).
2. Check the image against its `.sha256` file.
3. Unpack the `.zst` (`zstd -d`). That needs up to 8 GB of room.
4. Write the `.img` to the whole card with a card writer. **This wipes the card.**

If the screen stays black, put the card in a computer. The BOOT drive has a file called `R36-REPORT.txt` that says what happened.
Want the card back for something else? Copy your games and saves off the R36GAMES drive first.

## Known problems
In 0.3.16.1:

- There is no fence around a game yet: a game on the card can reach the rest of the card. Only put on games from someone you trust.
- Kids only hides. It locks nothing, and its PIN is 0000 until you change it: Settings, Kids.
- On an R36 Ultra a short tap of the power button may not wake a dark screen. The next version cures it.
- On an R36 Ultra the small light does not show while it sleeps. The next version cures it.
- The Raspberry Pi 4 card 0.3.16.1 does not update itself. A new card is being made.
- Playing nearby with no router is written and switched off: [nearby-play.md](nearby-play.md).
- The desktop app does not find a Raspberry Pi 4 yet.
- Most of the newer R36S board files have not been seen on a real console: `devices/kinds.json` says which.

## What it sends

With no Wi-Fi it sends nothing. On Wi-Fi it sets its clock and talks to r36sgames.com for the Store, your account and updates. A console that
is signed in also holds a line to net.r36sgames.com while its menu is open, to hear when the account's games change, and games played with
others online go through that address. What the site keeps, and for how long, is in the [privacy policy](https://r36sgames.com/legal/privacy/).

- **Play reports are on by default.** After a game the console sends the kind of console, the game and version, the day, how long you
  played, how it ended, how many errors and freezes there were, and the picture speed. No names, saves, typed text, clock times or
  addresses. Turn them off in Settings, System, About.
- **It may ask you to rate a game** on the menu, and sends your answer. The same page turns the question off.
- **Once you sign in on the console,** it tells the site its system version, its name and which games are on it, and it sends your saves,
  scores and what you unlocked, so they follow you to another console. While you play it also says which game is running and how fast,
  unless play reports are off.
- **Crash reports are off** until you say yes. One holds the game, its version, the system's version, the error and the last lines of the
  console's log, with network addresses taken out. Change your answer in Settings, System, About.
- **With Kids on, nothing about play is sent:** no play report, no rating, no crash report.
- **Developer mode** (Settings, System, About) measures heat, load, memory and battery every ten seconds. That goes to nobody: a computer
  you paired can read the last hour over the cable or Wi-Fi.

**A card you build yourself talks to the same address,** shows our Store and sends the same reports. The Store address and `ULTRA_CRASH_URL`, in
`ultra-run/ultra_store_client.mjs`, change that.

## What is where

| Folder | What it holds |
|---|---|
| `build/` | makes the card, checks it, makes updates |
| `build/r36s-image/overlay/` | the card's own services: start, keys, charging, Wi-Fi, updates |
| `devices/` | one folder for each console |
| `ultra-run/` | the player, home menu, settings and store screen |
| `ultra-run/kit/` | parts a game can use: menus, pad, sound, online play |
| `docs/` | how it works. Most of it is working notes |
