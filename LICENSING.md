# Licensing

| Part | Licence |
|---|---|
| The operating system: `build/`, `devices/`, `splash/`, `docs/`, `tools/`, and `ultra-run/` (the player, home menu, settings, store screen, native part, sounds and the R36 Sans font) unless a line below says otherwise | [MPL-2.0](LICENSES/MPL-2.0.txt) |
| `ultra-run/kit/` and the example games `ultra-run/games/duskwing` and `ultra-run/games/bumper-park` | [MIT](LICENSES/MIT.txt) |
| `ultra-run/menu-sounds/` | CC0 1.0 |
| Kernel, driver and board file changes: `build/r36s-image/kernel-patches/`, `build/rk915-patches/`, any `devices/*/*.dts` | GPL-2.0, as the code they change. A board file whose first line names another choice (GPL-2.0+ or MIT) keeps it |
| Mesa changes: `build/ultra-mesa/` | MIT, as Mesa |
| Other people's work | its own licence, see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) |

**Why MPL-2.0.** Anyone may use, change, sell and bundle this OS. If they change one of its files and hand it out, they share that
file's source under the same terms, so a fix for one handheld can come back to every handheld. It works file by file, so games and
closed graphics drivers can run in the same program without taking on its terms. It also gives a patent licence from everyone who
contributes. The kit is MIT because its files are copied into your game and should put no terms on it beyond keeping the notice.

A game is a separate work. Running on R36 Games OS puts no licence on it.

**Earlier copies.** An older version of this code was public for a few days in December 2026, first under MPL-2.0 and then under
Apache-2.0. Anyone who has one of those copies keeps the terms it came with. This version is offered under the terms above.

The licences cover code, not names or logos: see [TRADEMARKS.md](TRADEMARKS.md).

## GPL and LGPL parts on a card

This repo holds build scripts and patches. A finished card also holds free software under the GPL and LGPL, each under its own licence.

| Part | Licence | Source |
|---|---|---|
| Linux 6.12.79, board files, modules | GPL-2.0 | pinned in `build/r36s-image/build-boot.sh`, plus `build/r36s-image/kernel-patches/` |
| U-Boot v2025.10 | GPL-2.0+ | the same script |
| rocknix-joypad pad driver | GPL-2.0 | the same script |
| RK915 Wi-Fi driver, R36 Ultra | GPL-2.0 | pinned in `build/card-from-source.sh`, plus `build/rk915-patches/` |
| Raspberry Pi 4 card: Raspberry Pi's Linux kernel and its modules | GPL-2.0 | the package `linux-image-rpi-v8` of Raspberry Pi's archive, as `devices/rpi4/build-card.sh` installs it; its source is that archive's source package |
| Debian 13 programs | each its own | `licences/card-packages.txt` on the card's BOOT drive names every package and version. Sources: https://snapshot.debian.org |

The sources for the cards R36 Games hands out are at https://github.com/r36games/r36-games-os-gpl-sources, with the written offer.
If you hand out a card you built, the same duties are yours: give the matching source, and keep the notices.
