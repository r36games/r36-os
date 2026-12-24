# devices/: one folder per console

Each folder is one console or board revision. The image build (`make image DEVICE=<id>`, which runs
`build/card-from-source.sh`) reads only what is here, so adding a console needs no change anywhere else.
How to find your board's details and send them in: [CONTRIBUTING.md](../CONTRIBUTING.md).

| File | What the build does with it |
|---|---|
| `device.json` | Required. `id` (the folder name), `name`, `screen` (`640x480`), `slots`, `clock_max_khz`, `thermal_c` `[warn, stop]`, `status` (`works`, `partly`, `untested`), `charge_ua` (optional: the most battery charging current; written into every board file), `base` (optional, default `r36s`: the base card it starts from). |
| `device.json` `panels` | The board files (device trees) to try, best guess first. The first is the card's default; the others are tried at first start until a button is pressed on a picture that can be seen. Each must be on BOOT: one of the RK3326 board files the build compiles, or one of yours below. |
| `<name>.dts` | Your own board file, when none of the existing ones fits. Compiled in the card's own kernel tree (`rockchip/`, so `#include "rk3326.dtsi"` and the dt-bindings work) and put on BOOT. GPL-2.0: keep its original copyright lines. |
| `overlay/` | Files laid over the system drive after the common ones, path for path (`overlay/etc/...` becomes `/etc/...`). A `*.service` under `overlay/etc/systemd/system/` with `WantedBy=multi-user.target` is started at power on. |
| `splash/` | Only for a base card (`r36s`): the start film and off picture (`*.r36v`), the landing sound and the BOOT pictures. |

Build one console's card: `make image DEVICE=<id>` (about 25 GB of disk and 1 to 3 hours the first time). The card is
`dist/r36games-os-<version>-<id>.img.zst` with its `.sha256`.

Never add firmware or binaries whose licence does not allow redistribution; never add anyone's games.
