# R36 Games OS

R36 Games OS is an operating system for the R36S and R36 Ultra handhelds. It runs from its own SD card. Turn the console on and it goes
straight to a menu of games. Games are web games: HTML and JavaScript, played by a small player with no browser on the console.

<img src="docs/pictures/menu.png" width="360" alt="The home menu"> <img src="docs/pictures/game-page.png" width="360" alt="A game's page in the menu">

The home menu and a game's page at the R36 Ultra's size. The pictures come from the player in this repo, run on a computer.

This repo is the operating system: the card, the player, the home menu, settings, updates and the start screen. It does not hold the
website, the Store's server or the games you see in the Store. Two small example games are here, Paper Wing and Bumper Park.
Make, our model editor on the console, is not here either, so **Open in Studio** in the Store's Library has nothing to open.

## Which consoles

| Console | Screen | What is proven |
|---|---|---|
| R36S, type 2 board with amplifier | 640 x 480 | Our 0.3.0 card started on a real one on 15 Dec 2026: start screen, menu and controls. A 0.3.10 test card has run on one since |
| Other R36S boards | 640 x 480 | Board files for nine more are on the card. We have not tried them |
| R36 Ultra | 720 x 720 | Our cards up to 0.3.9, and a 0.3.10 test card, have run on a real one |

**Not proven yet:** the code here is 0.3.12, which is newer than the cards you can download. No card has been built from this repo from start to finish,
and none has been started on a console. Treat it as a build for people who like to try things.

## Install

You need a microSD card of 16 GB or more and a computer that can write it. **Writing the card wipes it.**

1. Keep the card that came with your console somewhere safe. Use a different card for this.
2. Get the image for your console from the [0.3.6.2 release](https://github.com/r36games/r36-games-app-releases/releases/tag/os-v0.3.6.2):
   `r36games-os-0.3.6.2-r36s.img.zst` for the R36S, `r36games-ultra-0.3.6.2.img.zst` for the R36 Ultra.
3. Write it with the R36 Games desktop app, which downloads and checks it for you. Or unpack the `.zst` and write the `.img` with a card
   writer. The `.sha256` file beside each image lets you check your download.
4. Turn the console off and put the card in. If your console has two slots, use **TF1** ([which slot](docs/card-slots.md)).
5. Turn it on. When you see the picture, press any button. On an R36S that stays black, wait about two minutes: it switches off by
   itself. Turn it on again and it tries the next kind of screen.

Your own games go on the card's drive called **R36GAMES**: a `.html` file, a `.zip`, or a folder with an `index.html`.

**A game is a program. Only put games on your card that come from someone you trust.** There is no fence around a game yet: it can reach
your other games, your saves, your account and your Wi-Fi settings on the card. We are working on one.

**If a child uses the console, set your own parents' PIN first.** On 0.3.6.2 there is no PIN until you set one: Settings, Parents. In the newer
code here it starts as 0000 until you change it: Settings, Family, Parents.

## Go back

Turn the console off, take the card out, and put your old card back. R36 Games OS never writes to storage inside the console, so
nothing in it has changed. Copy your games and saves off the R36GAMES drive first if you want to use the card for something else.

If the screen stays black, put the card in a computer. The BOOT drive has a file called `R36-REPORT.txt` that says what happened.

## Known problems in 0.3.6.2

- Kid mode is not finished in that version. Do not rely on it alone.
- A parent PIN must be exactly 4 numbers. A longer one is not saved.
- Playing with other people does not start.
- It cannot update itself over Wi-Fi. A newer version needs a new card.

## What it sends

With no Wi-Fi it sends nothing. On Wi-Fi it sets its clock and talks to r36sgames.com for the Store, your account and updates.
What the site does with it is in the [privacy policy](https://r36sgames.com/legal/privacy/).

- **Play reports are on by default.** After a game the console sends the kind of console, the game and version, how long you played, how it
  ended, errors, and picture speed. No names, saves or typed text. This version can't say whose profile was playing, so the site doesn't
  count its reports, and it keeps no play report. Turn them off in Settings, System, About.
- **Once you link the console to an account**, it tells the site its system version, which games are on it and how much room is left. While
  you play it also sends which game is running and how fast. The site keeps the latest answer, not a history. If the account has a child's
  profile, the site doesn't keep or show what is being played. The play reports switch does not stop this. Unlinking the console does.
- **Crash reports are off** until you say yes. One holds the game, the versions, the error and the last part of the console's log. The site
  deletes it after 90 days. With them on, the console also sends its heat, battery and picture speed once a minute, and the site throws
  that away. Change your answer in Settings, System, About. On 0.3.6.2 both switches are in Settings, About.

A build of your own talks to the same address. Set `ULTRA_CRASH_URL` and the Store address in `ultra-run/ultra_store_client.mjs` to change that.

## Build it

You need Linux, Docker, git, make, about 25 GB of free disk, and a few hours the first time.

```
git clone https://github.com/r36games/r36-os && cd r36-os
make image DEVICE=r36s          # or DEVICE=r36-ultra
```

The card is in `dist/`. Every source is downloaded at a fixed version. One step runs a `--privileged` container.

**R36 Ultra Wi-Fi.** The built-in Wi-Fi needs two firmware files that we found no licence for, so they are not here. You can add your own
copy: see [docs/BUILD.md](docs/BUILD.md). A USB Wi-Fi stick works without them if its chip is supported.

To try the player on a computer, with no console:

```
cd ultra-run && npm ci && npm run build && npm run demo
```

## What is where

| Folder | What it holds |
|---|---|
| `build/` | makes the card, checks it, makes updates |
| `build/r36s-image/overlay/` | the card's own services: start, keys, charging, Wi-Fi, updates |
| `devices/` | one folder for each console |
| `ultra-run/` | the player, home menu, settings and store screen |
| `ultra-run/kit/` | parts a game can use: menus, pad, sound, online play |
| `docs/` | how it works |

## Licence

The OS is [MPL-2.0](LICENSES/MPL-2.0.txt). The kit and example games are [MIT](LICENSES/MIT.txt). Kernel and driver patches are GPL-2.0.
Details: [LICENSING.md](LICENSING.md), [other people's work](THIRD-PARTY-NOTICES.md), [names](TRADEMARKS.md).

Help is welcome: [CONTRIBUTING.md](CONTRIBUTING.md). Found a security problem? [SECURITY.md](SECURITY.md).
