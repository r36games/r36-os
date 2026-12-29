# Other people's work

## In this repo
| Part | Where | Licence | From, and how we know |
|---|---|---|---|
| Realtek Wi-Fi firmware, 23 files | `build/r36s-image/overlay/usr/lib/firmware/rtlwifi/`, `rtw88/` | Realtek's own terms: may be passed on unchanged with its notice, not taken apart. Full text in `build/r36s-image/overlay/usr/lib/firmware/licences/` | Debian 13 package firmware-realtek, unpacked by `build/fetch-wifi-firmware.sh`. The licence text is that package's own copyright file |
| three.js r180 | `ultra-run/kit/template/vendor/`, `ultra-run/games/bumper-park/vendor/` | MIT | https://threejs.org, notice at the top of each file |
| Space Grotesk Regular and Bold (font) | `ultra-run/kit/shell/brand/`, `ultra-run/games/_home/shell/brand/` | SIL Open Font License 1.1 | https://github.com/floriankarsten/space-grotesk, `OFL.txt` beside each copy |
| linkedom 0.18 and the parsers it uses, as one file | `ultra-run/vendor/linkedom.cjs` | ISC, with MIT and BSD-2-Clause parts, see below | npm, made by `ultra-run/tools/bundle-linkedom.sh` |
| meshoptimizer (simplifier) | `ultra-run/vendor/meshoptimizer/` | MIT | https://github.com/zeux/meshoptimizer, `LICENSE.md` beside it |
| The landing sound (`landing.wav`) | `ultra-run/splash/`, `devices/r36s/splash/` | CC0 1.0 | mixed by us from four CC0 recordings: whoosh, boom and riser from https://github.com/wyzowl/sfx-kit, and a chime made from CC0 sounds of Freesound and Kenney |
| minimp3 | `ultra-run/native/minimp3*.h` | CC0 1.0 | https://github.com/lieff/minimp3, `minimp3-LICENSE.txt` beside it |
| Light, water and portal techniques | parts of `ultra-run/kit/material/`, `portals/`, `water/` | BSD-2-Clause | OpenLara, Timur "XProger" Gagiev, https://github.com/XProger/OpenLara, full notice in each folder's `README.md` |
| RK915 driver patches 0001 to 0004 | `build/rk915-patches/` | GPL-2.0 | Adri (zenmode-adri), https://github.com/zenmode-adri/Zenith, commits named in `build/rk915-patches/README.md` |
| Ideas and values behind four kernel patches, and one patch from Linux 6.12.81 | `build/r36s-image/kernel-patches/` | GPL-2.0 | andr36oid and djparentx, https://github.com/andr36oid/kernel, listed in `CREDITS` there |
| Board files for thirteen more kinds of R36S | `devices/r36s/*.dts` | GPL-2.0+ or MIT, as each file's first line says | made from the board files of https://github.com/AveyondFly/distribution_rocknix (AURKNIX, kk&lcdyk); the copyright lines are in each file, and `devices/kinds.json` names the commit and the file each comes from |
| Device facts (screen, pad, sound) | `ultra-run/compat/profiles/` | facts, no files copied | read from the GPL-2.0 board files of https://github.com/AveyondFly/distribution_rocknix |

`linkedom.cjs` holds linkedom (ISC, Andrea Giammarchi), uhyphen (ISC, Andrea Giammarchi), html-escaper (MIT, Andrea Giammarchi),
htmlparser2, domhandler, domutils, dom-serializer and domelementtype (MIT or BSD-2-Clause, Felix Boehm), entities, css-select,
css-what, nth-check and boolbase (BSD-2-Clause or ISC, Felix Boehm) and cssom (MIT, Nikita Vasilyev).

## Downloaded when you build
| Part | Licence |
|---|---|
| Node.js 22.24.0 | MIT, with its bundled parts' notices, copied onto the card |
| @napi-rs/canvas 1.2.1 | MIT, holds Skia (BSD-3-Clause, `LICENSES/Skia-LICENSE.txt`) |
| linkedom 0.18.15 and its parsers | as above, in each `node_modules/*/LICENSE` |
| Linux, U-Boot, ROCKNIX patches and board files, pad driver, RK915 driver | GPL-2.0, see [LICENSING.md](LICENSING.md) |
| Rockchip rkbin (memory start-up, loader, BL31) | Rockchip's own terms, which allow copying and handing on. Copied to `licences/LICENSE.rockchip` on the card |
| For the Raspberry Pi 4 card: the kernel (`linux-image-rpi-v8`), the start files (`raspi-firmware`) and the radio firmware (`firmware-brcm80211`, `bluez-firmware`) from Raspberry Pi's package archive | each package's own licence, on the card in `/usr/share/doc/<package>/copyright` |
| Debian 13 packages, with Realtek, Atheros and MediaTek firmware from non-free-firmware | each package's own licence, on the card in `/usr/share/doc/<package>/copyright` |

## Not in this repo: the RK915 firmware
The R36 Ultra's built-in Wi-Fi needs `rk915_fw.bin` and `rk915_patch.bin`. We found no licence for them, so they are not here and a card
built from this repo does not carry them. `build/rk915-firmware.sh` adds your own copy for your own console. The driver itself is GPL-2.0
and is built from source.

## Made for this project
The R36 Sans font (`ultra-run/fonts/`, drawn by `ultra-run/tools/make-font.py`), the start film, the menu sunset
(`ultra-run/tools/make-dusk.py`), the pictures of the update's words, the charging pictures, the console pictures, the menu sounds and the example games. If you find something here that is yours and not named, please tell us.
