# devices/: one folder per console

Each folder is one console or board revision. The image build (`make image DEVICE=<id>`, which runs
`build/card-from-source.sh`) reads only what is here, so adding a console needs no change anywhere else.
How to find your board's details and send them in: [docs/SUPPORT-A-DEVICE.md](../docs/SUPPORT-A-DEVICE.md).

| File | What the build does with it |
|---|---|
| `device.json` | Required. `id` (the folder name), `name`, `screen` (`640x480`), `slots`, `clock_max_khz`, `thermal_c` `[warn, stop]`, `status` (`works`, `partly`, `untested`), `charge_ua` (optional: the most battery charging current; written into every board file), `base` (optional, default `r36s`: the base card it starts from). |
| `device.json` `panels` | The board files (device trees) to try, best guess first. The first is the card's default; the others are tried at first start until a button is pressed on a picture that can be seen. Each must be on BOOT: one of the RK3326 board files the build compiles, or one of yours below. |
| `<name>.dts` | Your own board file, when none of the existing ones fits. Compiled in the card's own kernel tree (`rockchip/`, so `#include "rk3326.dtsi"` and the dt-bindings work) and put on BOOT. GPL-2.0: keep its original copyright lines. |
| `device.json` `more_boards` | Optional. Board files of kinds not yet seen on a real console (the table of kinds, `devices/kinds.json`). They are never tried by themselves: only when the card's `BOOT/r36-board.json`, written by the desktop app's board check or by `build/boards/board-card.sh`, names one. The build caps their charging current like the `panels` files and leaves the built-in storage switched off in them. |
| `device.json` `storage_read` | Optional. Which of the `panels` may see the console's built-in storage, read only, so the first start can read which screen the console has. Only board files seen on a real console belong here; every other one keeps the storage off. Without this key: all `panels` |
| `kinds.json` (in `devices/`) | The table of kinds: one record for each kind of R36-family board, which board file drives it, how its maker's card is told apart, and whether a real console has been seen running. Format: [docs/boards-kinds.md](../docs/boards-kinds.md). Checked by `build/boards/kinds.py check <folder of .dtb>`. |
| `overlay/` | Files laid over the system drive after the common ones, path for path (`overlay/etc/...` becomes `/etc/...`). A `*.service` under `overlay/etc/systemd/system/` with `WantedBy=multi-user.target` is started at power on. |
| `splash/` | Only for a base card (`r36s`): the start film and off picture (`*.r36v`), the landing sound and the BOOT pictures. |
| `build-card.sh` | Only for a board whose card is not made by `make image` (`rpi4`, put together on a Raspberry Pi). Its `device.json` has its own `base`. |
| `services-off` | Optional. One service a line, for parts this console does not have: off on its card, and `build/sign-update.sh` never switches them on. |
| `"updates": false` | In `device.json`: no update is ever signed for this console (its card has one system only, so there is nothing to go back to). |

Build one console's card: `make image DEVICE=<id> UPDATES=off`. What it needs: [docs/BUILD.md](../docs/BUILD.md). The card is
`dist/r36games-os-<version>-<id>.img.zst` with its `.sha256`.

Never add firmware or binaries whose licence does not allow redistribution; never add anyone's games.
