# The base card

`build/card-from-source.sh` runs these for you. This is what each one does.

| Step | Script | Needs |
|---|---|---|
| Kernel, board files, U-Boot | `build-boot.sh` | docker |
| The small C programs on the card | `build-splash.sh` | docker |
| Debian 13 system | `mkcard.sh` | root, arm64 or qemu for arm64 |
| Built-in storage switched off in every board file | `lock-dtb.sh` | device-tree-compiler |
| Battery values and crash memory in every board file | `battery-dtb.sh`, `crash-dtb.sh` | device-tree-compiler |
| The image | `assemble.sh` | root, arm64 or qemu for arm64 |

**Why this base.** Plain Debian 13 and our own player, with the RK3326 kernel 6.12 patches, board files and U-Boot setup of the ROCKNIX
family (GPL-2.0). The start-up parts are Rockchip's rkbin, whose licence allows copying and handing on. All sources are pinned in
`build-boot.sh`, and the card carries the list in `licences/` on its BOOT drive.

**Kernel patches.** `kernel-patches/` holds ours. The ones named in `kernel-patches/HELD` are not in the kernel on our cards, so
`build-boot.sh` leaves them out. `HELD=1` puts them in, at your own risk.

**`overlay/`** is laid over the system drive path for path: the start, the pad and power keys, charging, Wi-Fi, updates and the app link.

**Your own games** go on the card's R36GAMES drive. `import-games.mjs` runs at each menu start and takes `Name.html`, zips and folders.
