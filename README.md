# R36 Games OS

A free operating system for the **R36S** and **R36 Ultra** handhelds, and for a **Raspberry Pi 4** on a television. It goes on a spare
SD card. The console starts on a menu of games, and you add more games from there.

[**Download**](https://r36sgames.com/download/) · [Install it](#install-it) · [Get games](#get-games) · [Make a game](#make-a-game) ·
[Build it yourself](#build-it-yourself) · [Report a problem](https://github.com/r36games/r36-os/issues/new/choose)

<img src="docs/pictures/my-games.png" width="32%" alt="My games, the first screen"> <img src="docs/pictures/find-games.png" width="32%" alt="Find games, where you add more"> <img src="docs/pictures/game-page.png" width="32%" alt="A game's own page">

*My games, Find games and a game's own page. The pictures were taken by a real R36 Ultra with version 0.3.16.1.*

- **New games, not old ones.** They are made for these screens and buttons. There is no emulator in it, and no copies of other consoles' games.
- **Your old card stays as it is.** The system lives on its own card and writes nothing to the storage inside the console.
- **It keeps itself up to date** over Wi-Fi on the R36 Ultra. The R36S has no Wi-Fi, so it gets new versions from the R36 Games app on a
  computer, over a USB cable. Today's card for the Raspberry Pi 4 does not update itself yet: a new one is being made
  ([known problems](docs/BUILD.md#known-problems)).
- **Films, music and photos** play from the card too.
- **You can make games for it,** in plain HTML and JavaScript, or by asking ChatGPT or Claude.

## Which consoles

| Console | Screen | What we have seen |
|---|---|---|
| R36 Ultra | 720 x 720 | 0.3.18.2 runs on our own |
| R36S, type 2 board with amplifier | 640 x 480 | 0.3.18.2 runs on a real one |
| Other R36S boards | 640 x 480 | Files for many other kinds of board are on the card. Most of them have not been seen on a real console ([the list](devices/kinds.json)). If you try one, please [tell us how it went](https://github.com/r36games/r36-os/issues/new?template=device-report.yml) |
| Raspberry Pi 4B | your television | Our first cards have started on one. 0.3.18.2 has not been tried on one yet. A Pi 400 uses the same card, but we have not tried it |

[Which R36S board do I have?](https://r36sgames.com/guides/which-r36s-board-do-i-have/)

## Install it

You need a microSD card of 16 GB or more, a card reader, and a computer with Windows or Linux. **Everything on that card is replaced,** so use a
spare one and keep the card that came with your console.

1. Get the free [R36 Games app](https://r36sgames.com/download/) and open it.
2. Put the spare card in your computer. Open **My devices**, pick the card and press **Install R36 Games OS**.
3. Press **Console** and pick yours. For an R36 Ultra or a Raspberry Pi, press **Edit settings** and put in your Wi-Fi. The R36 Ultra joins
   2.4 GHz networks only. Then press **Install**.
4. The app asks before it erases the card. Check the name and press **Yes**. If Windows then offers to format the card, press **Cancel**: the
   card is ready as it is.
5. Switch the console off and swap the cards. If there are two slots, use **TF1** ([which slot](docs/card-slots.md)).
6. Switch it on. When you see the menu, press any button.

**The screen stays black?** Switch off, check that the card is pushed all the way in, and switch on again. The R36S is made with several different
screens and the card tries them one at a time: wait about two minutes, it switches off by itself, and the next start tries the next one. If it never
shows a picture, put the card in a computer. The BOOT drive has a file called `R36-REPORT.txt` that says what happened. Your old card still works.

**To go back,** switch off and put your old card in.

The same steps with pictures: [R36 Ultra](https://r36sgames.com/guides/r36-ultra-firmware/) · [R36S](https://r36sgames.com/guides/install-r36-games-os-r36s/) ·
[Raspberry Pi 4](https://r36sgames.com/guides/raspberry-pi-4-game-console/). On a Mac, or without the app: [write the card by hand](docs/BUILD.md#write-a-card-by-hand).

## Get games

- **R36 Ultra and Raspberry Pi 4:** open **Find games**, pick one and add it. It comes over Wi-Fi.
- **R36S:** put the card in your computer, open it in the R36 Games app and press **Add games**.
- **Your own:** copy a `.html` file, a `.zip`, or a folder with an `index.html` to the card's drive called **R36GAMES**.

All of our games play [in a browser](https://r36sgames.com/games/) too, so you can try them first. That page also says which ones are ready for which console.

## New versions

- **R36 Ultra:** they come by themselves. When one is ready the menu counts down from ten and restarts into it, never during a game. **Dismiss**
  puts it off.
- **R36S:** connect it to your computer with a USB cable while the R36 Games app is open. The app puts the newest version on, and then your games.
  This works from version 0.3.7 on. A card with an older version has to be made again: back up your saves in the app first.
- **Raspberry Pi 4:** not by themselves yet. Today's card, 0.3.16.1, cannot put an update on; a new card that can is being made
  ([known problems](docs/BUILD.md#known-problems)).

The code here is **0.3.18.2**. So are the cards you download for the R36 Ultra and the R36S; the card for the Raspberry Pi 4 is 0.3.16.1. Every R36 Ultra is
offered 0.3.18.2 as an update. An R36S with an older card is still offered 0.3.16.1. What changed in each one: [docs/release-notes](docs/release-notes).
0.3.17, 0.3.18 and 0.3.18.1 were soon replaced: what they brought is in 0.3.18.2.

## Make a game

A game is a web page: HTML, JavaScript and WebGL, 720 x 720 on the R36 Ultra and 640 x 480 on the R36S.

- **Two small examples with their source:** [Paper Wing](ultra-run/games/duskwing) and [Bumper Park](ultra-run/games/bumper-park).
- **Ready parts:** [`ultra-run/kit`](ultra-run/kit) has menus, buttons, sound, saves and online play. Start with
  [MAKING-A-GAME.md](ultra-run/kit/MAKING-A-GAME.md).
- **Try it without a console:** [the player on a computer](docs/BUILD.md#the-player-on-a-computer).
- **Or ask an AI to make it:** add the free connector `https://r36sgames.com/mcp` to ChatGPT or Claude and say what you want to play.
  [How it works](https://r36sgames.com/blog/make-an-r36-game-with-chatgpt-or-claude/).

Made something? [Show us](https://github.com/r36games/r36-os/issues/new?template=game-submission.yml).

## Know this before you use it

- **A game is a program. Only put games on your card that come from someone you trust.** There is no fence around a game yet: it can reach your
  other games, your saves, your account and your Wi-Fi settings on the card.
- **If a child uses the console:** Kids is one switch in Settings. It hides games that are not for children and playing with people online, and
  nothing else. Turning it off asks for a PIN, which is 0000 until you change it, so change it, and do not rely on Kids alone.
- **On Wi-Fi the console talks to r36sgames.com, and play reports are on by default.** [What it sends, and how to turn it off](docs/BUILD.md#what-it-sends).
- [Known problems](docs/BUILD.md#known-problems).

## Build it yourself

You need an ordinary (x86-64) Linux computer with Docker, git, make, curl and python3, about 25 GB of free disk, and a few hours the first time.
For the R36 Ultra, [add its Wi-Fi files](docs/BUILD.md#the-r36-ultras-wi-fi-firmware) first.

```
git clone https://github.com/r36games/r36-os && cd r36-os
make image DEVICE=r36s UPDATES=off          # or DEVICE=r36-ultra
```

The card's image is in `dist/`. **`UPDATES=off` matters if you change anything.** Without it your card takes our updates by itself and restarts into
our system, in place of yours. The Raspberry Pi 4's card is put together on a Raspberry Pi: [devices/rpi4/README.md](devices/rpi4/README.md).

**Not proven yet:** no card has been built from this repo from start to finish. The scripts are the ones our own cards are made with. If a step stops, please
open an issue with its last lines. Everything longer is in [docs/BUILD.md](docs/BUILD.md): your own updates, the checks, and what is in which folder.

**What is here:** the card, the player, the home menu, settings, updates, the start screen and two example games. **What is not:** the website, the
server behind Find games, the other games, and the model editor.

## Help and licence

Fixes, device reports and translations are welcome: [CONTRIBUTING.md](CONTRIBUTING.md). Found a security problem? [SECURITY.md](SECURITY.md).

The system is [MPL-2.0](LICENSES/MPL-2.0.txt). The kit and the example games are [MIT](LICENSES/MIT.txt). Kernel and driver patches are GPL-2.0. Details:
[LICENSING.md](LICENSING.md), [other people's work](THIRD-PARTY-NOTICES.md), [names](TRADEMARKS.md).
