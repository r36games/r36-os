# Build it yourself

## The card
`make image DEVICE=r36s` or `make image DEVICE=r36-ultra`. It runs `build/card-from-source.sh`, which says each step at its top.
You need Linux, Docker, git, make and about 25 GB of free disk. The kernel takes most of the time and is kept for the next build.
Commit your changes first: the player is taken from the last commit, not from loose files.

**What this has and has not been through.** The scripts here are the ones our own cards are made with, put in one order for you. The
whole run has not been done from a fresh copy of this repo yet. If a step stops, please open an issue with its last lines.

## The R36 Ultra's Wi-Fi firmware
The driver is built from source. Its two firmware files are yours to add, for your own console. Either:

```
bash build/rk915-firmware.sh /path/to/the/system/drive/of/the/card/that/came/with/it
bash build/rk915-firmware.sh fetch        # from the driver's public repo
```

Both check the files against known sums and put them in `devices/r36-ultra/overlay/`, which git ignores for these two names. Then build.
No licence is stated for these files. Please do not hand out a card that has them.

Already have a card? Put the two files in `firmware/rockchip/` on its BOOT drive. The console copies them in at the next start.

## Our Mesa
The cards we make carry Mesa 26 with a small Panfrost change, built by `build/ultra-mesa-deb13.sh`. Without it a card uses Debian's
Mesa, which is slower in 3D games. Build it, then pass the result: `ULTRA_MESA=/path/to/ultra-mesa.tar make image DEVICE=r36s`.

## The player on a computer
Debian or Ubuntu: `sudo apt install build-essential pkg-config libsdl2-dev libgles-dev`, and Node.js 22.15 or newer.

```
cd ultra-run
npm ci
npm run build
npm run demo                 # the example game Paper Wing, in a window
node ultra-run.mjs duskwing --site=games --offscreen --prekeys="wait:2 ENTER" --seconds=12 --shot=picture.png@3
```

## Checks
```
make check                   # private details, and scripts that name files which are not here
make test                    # the player's tests (needs npm ci and npm run build first) and the card's tests
```

## Updates
`build/sign-update.sh` makes a signed update with your own key. A console only takes updates signed with the key on its card, so
updates you sign do not go onto our cards, and ours do not go onto yours unless you keep our key. See [ota-updates.md](ota-updates.md).
