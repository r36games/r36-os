# OS updates over Wi-Fi (R36 Games OS 0.3.2 and later)

*Working notes, for people changing the OS. Dates and old version numbers are left as they were written.*

Checked against: build/r36s-image/assemble.sh and mkimg.py (card layout), build/patch-image.sh (AB=1), build/sign-update.sh,
build/r36s-image/overlay/usr/local/lib/r36/slot.sh, setup.sh and home.sh, ultra-run/ultra_update.mjs (makeBundleUpdater) in the
runtime repo, build/qemu-boot.sh ab and ota (the proofs). 16 Dec 2026.

## The rule

A failed, cut or bad update never leaves a console that does not start. The running system is never written. An update goes onto
the other system drive, starts once on trial, and is kept only when its home menu draws AND a small test shows that it can play a game (`trial-good.sh`, since 0.3.14). Anything else starts the old one again.

## Card layout

| part | what | size |
|---|---|---|
| sectors 64..32767 | U-Boot | |
| p1 BOOT (FAT) | Image, dtb, extlinux/extlinux.conf (DEFAULT a or b), extlinux/good.conf, extlinux/factory.conf, boot.scr, r36slot.txt | 256 MB |
| p2 system A (ext4) | the first system | 1920 MB |
| p4 system B (ext4) | the second system, empty on a new card | 1920 MB |
| p3 R36GAMES (FAT32) | your games, saves; grown to the end of the card at first start | rest |

p4 sits on the card between p2 and p3, so firstboot can still grow p3. Every card made from 0.3.2 has both slots (assemble.sh,
or patch-image.sh with AB=1, the default).

Cards made before 0.3.2 have one system drive and R36GAMES already grown over the rest of the card: a second slot cannot be added
there without shrinking a FAT drive full of the player's games, which is not safe to do on the console. Those cards get no Wi-Fi OS
update (Settings says so; the updater refuses with "this card has one system drive") and are rewritten with a new card. No
console has been sold with a one-slot card: the first stock is due 18 Dec and ships with 0.3.2 cards, so every customer console
has both slots.

### A card with one system drive

The runtime does put an update onto such a card when it has a newer one (`swap()` in ultra_update.mjs), in place. Since 23 Dec 2026 (ultra_update_swap.mjs) the player's files are linked into the new
system folder, the two folders change places in one step, and PREVIOUS.json and BACK.json let the next start finish what a power cut left. Whatever can't keep its name is in `/opt/r36-update/kept`.
build/test-update-cut.mjs cuts the power at every step.

## The kernel and BOOT

The kernel and screen trees live on BOOT, shared by both slots. An update changes the system drive (opt/r36, etc, usr) only and leaves drivers out (sign-update.sh), so nothing that needs a new kernel, driver or board
file can arrive over Wi-Fi yet. A bad one of those stops both sides, and the way back does not help: they change only with a card that was tried on a real console first.

### Plan: a kernel and board files for each side (25 Dec 2026; nothing of it is built)

**What it becomes.** BOOT holds `/a/Image`, `/a/dtb/` and `/b/Image`, `/b/dtb/`; each label in extlinux.conf names its own. An update that brings a kernel brings its drivers and trees with it, all under the one signature.
The first `/Image` and `/dtb` stay for good, never written again: `factory.conf` starts from them. A card uses 30 of BOOT's 256 MB today, so three sets fit.

**Five rules**

1. `slot.sh write` fills the spare side's folder at every update: from the update when it brings a kernel, otherwise a copy of the running side's. Never two sides on one folder, or the next write would change the kernel under the good side.
2. The kernel, its trees and its drivers travel together or not at all. All our kernels are called `6.12.79-r36s`, so a driver from another build would be let in: each build gets its own name first (LOCALVERSION).
3. The files are written under new names, synced, read back from the card and compared; only then does the label name them, and only then does the trial open. BOOT is FAT and has no journal.
4. `panel.py` changes the screen tree by name in the start file: the name must exist in both sides' folders before it does.
5. `slot.sh card` (the desktop app, card in the computer) does the same with the same code.

**What could stop a console starting**

| What | What saves it | Is that so today |
|---|---|---|
| The new kernel dies or hangs before the first program runs | Our bootloader gives a trial one start (`boot.scr`, r36tries). Then the player switches off and on | Only where our bootloader is the one that runs. **A bootloader that reads extlinux.conf by itself starts the same bad kernel for ever**: try-init.sh puts DEFAULT back, but it needs a kernel that runs |
| It starts, but there is no picture, pad or menu | `try-init.sh` has put DEFAULT back; the guard switches off after 180 s | Yes for the menu. A menu that draws on a dark screen, or with a dead pad, would be kept: see the proof |
| A system that was kept has a menu that falls again and again (a file read wrong into memory, or wrong on the card) | `menu-mend.sh`. The first fall of any program: what memory holds is held against the card (`memory-look.py`, the wrong file gets a name) and let go, before the next start, which goes without the startup snapshot. Two falls of the menu in a row, or 3 quick ends: the startup snapshot and node's compiled pieces are set aside and made anew; two more: the graphics driver's cache too; two more: the other side is put on trial for the next switch-on (`slot.sh back`) and a plain screen says what to do. What it was: `BOOT/r36-menu.txt`, with the kernel's own line | First form since 0.3.15.1 (`build/r36s-image/test-one-drive.sh`), help at the first fall since 0.3.18 (`test-menu-mend.sh`, `test-early-start.mjs`). Before it, the menu started again every 6 s for ever |
| Power cut while BOOT is written | Rule 3; the good side's files are not touched | To be proven, also with a damaged FAT |
| Drivers and kernel do not match (no Wi-Fi, no sound) | Rule 2 | No |
| Wi-Fi is dead on the new kernel | On a trial with a new kernel, a console that had Wi-Fi before must see the radio again, or it is not kept | To be built |

**The first row decides who may have it.** Which bootloader ran can be read on a console without changing it: U-Boot writes its version into `/proc/device-tree/chosen/u-boot,version`, if it is built to. That is read first, on an R36S and on
both Ultras, and goes into the device report. Over Wi-Fi, a kernel is offered only to a console whose own report shows our bootloader and a counted try; any other gets it with the card in a computer, where the same app can put it right.

**The order**

1. 0.3.13: no kernel. The bootloader's version goes into the report. `slot.sh` learns rules 1, 3 and 5, and uses them only when an update brings a kernel.
2. The build gives each kernel its own name; `sign-update.sh` takes a kernel, its trees and drivers as one set or refuses.
3. The next version may bring a kernel, with `min_from` 0.3.13, because the side in use does the writing. So the site must be able to offer an older console 0.3.13 first and the kernel after it.
4. First a kernel that differs in its name only, on our own consoles. After that one that cures something.

**How it is proven**

- qemu: a kernel that stops at once, one that hangs, one without its drivers, a missing tree; power cut at each step of the write to BOOT; three updates in a row, so that each side is written over once; an update without a kernel after one with.
- Real consoles, one of each bootloader, with the card's copy beside it: the same broken kernels, started by hand. The way back is watched, not assumed.
- Kept only when a person's side of it works: picture, pad, sound, Wi-Fi, charging and switching off, each checked on the real console before the version goes further than ours.

**Not in this plan.** The bootloader itself is never updated. The card's drives keep their sizes: one drive for the player's things outside both sides would mean moving drives on cards full of games. The new side brings them over at its first start instead.

## Trying a new system on the R36 Ultra over Wi-Fi, without taking the card out

For a change to the runtime or the system, not to the kernel or the board files.

1. `RTO=<runtime folder> RTO_COMMIT=<the runtime's commit> build/sign-update.sh VERSION r36-ultra` makes the bundle. The commit goes into `/etc/r36/build.json`, and the console's report names it. Without it nothing is signed (a folder name that ends in the commit will do). VERSION must be newer than what is on the console. Customers' consoles take only bundles signed with the release key. A test card takes the test key as well (docs/test-cards.md).
2. A trusted computer sends it over the link (`ota-link.mjs`: POST, then PUT `/v1/update`). It goes onto the spare side while the console keeps running.
3. The menu says "Update ready" and "Restarting in 10", counts down and restarts by itself (27 Dec 2026; before: a button to press). Bottom button: Restart now. Right button: Dismiss, then there is no second countdown until the console was switched off and on; the next start takes the update, and Settings > Updates has "Restart now". It counts only at the menu, awake, with no game, film or song on and nothing being fetched, installed or typed; else it begins when that is over. The system that shows this is the one an update comes TO, so people see it with the update after the one that brings it. Known: until the desktop app 1.2.0 the app restarts the console itself, at once, when nobody plays, so the countdown is not seen there. It is kept once the menu draws and the play check has played; otherwise the next start is the old system.

Not yet done on a real Ultra from 0.3.10. The R36S does the same over the USB cable.

## Signed feed

Made by `build/sign-update.sh VERSION DEVICE` (RTO= the runtime folder): bundle.tar.zst (the files patch-image.sh writes on a card),
manifest.json, manifest.json.sig.

manifest.json: `{"kind":"r36os-bundle","device":"r36s","devices":["r36s"],"version":"0.3.3","min_from":"0.3.2","size":N,
"sha256":"<hex>","url":"https://downloads.r36sgames.com/os/r36s/0.3.3/bundle.tar.zst","made":"<UTC>","parts":{"at":N,"size":N,"sha256":"<hex>"},"notes":{"en":["..."],"es":["..."]}}`

`notes` is "What's new", from `docs/release-notes/VERSION.json`: 1 to 8 lines of 120 letters at most, as many in Spanish as in English. No file, another version's name or another version's text in it: no update is made.
`"important":true` is left out unless the file says so.

`parts` (0.3.13) is the list of the bundle's pieces. The bundle is one ordinary .tar.zst for every older console; `build/bundle-parts.py` cuts it where one file ends and the next begins, each piece a zstd frame of its own, and puts the
list at the end in a frame zstd steps over: `at`, `size` and `sha256` say where it is and what it must be. A console from 0.3.13 on reads the list with Range, takes every piece whose files it has already, byte for byte, from its own
drive, and fetches the rest with Range. A piece is used only with the list's checksum, the list only with the signed manifest's. If anything does not fit (no Range, another list, a bent piece) it fetches the whole bundle as before.
Two builds of 0.3.13 with only the version changed: 0.1 MB instead of 21.9. No file is added to what is published; the host has to answer Range with 206, as it does. Proof: `build/test-update-parts.mjs <ultra-run>`.

manifest.json.sig: `{"alg":"ed25519","key":"<public key hex>","sig":"<hex>"}`, over `r36os-bundle-v1\0` + the manifest bytes.
The public key is pinned in the runtime (ultra_update.mjs OS_KEYS), separate from the store's game key. The private half lives
only on the computer that signs (mode 600): never in git, never on an image. Test proofs use their own throwaway key (KEY=).
When the key is missing, or is not the one the consoles trust, `sign-update.sh` stops and makes nothing. A lost key is put back from its safe copy.
`build/make-update-key.sh` was for the very first key only: it refuses when any key or version exists.

Feed:
- `GET https://r36sgames.com/api/os/<device>/latest` -> `{"manifest":"<manifest.json text, byte for byte>","sig":{...}}`, 404 when none.
  From 0.3.13 the console adds `v=<the version it has>`. The site offers the newest version whose `min_from` is not above `v`; else the version that `min_from` names, step by step. No `v`: an older console, treated as 0.3.7.
  The console checks `min_from` itself as well.
- The bundle from the manifest's `url` (Cloudflare R2, downloads.r36sgames.com, Range for resume). The url is inside the signature
  and the console checks size and sha256 before unpacking, so the download host is not trusted.
- Storage, one upload per release: `os/<device>/<version>/{bundle.tar.zst,manifest.json,manifest.json.sig}` and `os/<device>/LATEST`.

The console refuses, before using one byte of the bundle: no signature, an unknown key, a signature that does not match, another
device, a version that is not newer, an installed version older than min_from, a size or sha256 that differs, or a path in the
tar outside opt, etc and usr.

## Games: what is new, and what loads first (agreed with the website side, 25 Dec 2026; built in 0.3.13)

Both fields are written once, in the game's `ultra-game.json`, which is one of the checked files, so they are there before the check.

- **What is new**: `"changelog": {"en": "...", "es": "..."}`, at most 120 characters each, for this version only. A plain string still
  works and is English. The packer puts the English line in the signed package and in /api/catalog as the plain string `changelog`, and the
  Spanish one beside it as `changelog_es` (an empty string when there is none). It stays a string because consoles up to 0.3.12 show it as
  it comes.
- **What loads first**: `"first"`, passed on unchanged in the signed package. The game's code and words (js, mjs, json, html, css, wasm, fonts, each under 4 MB) are always among it, named or not: a game cannot wait for those. Exact paths, in the order they load; one list for every
  model, or `{"ultra": [...], "r36s": [...]}`. It holds what the first screen and the first minute need. The game starts when all of it is
  there and has been checked; every other file is the rest. No `first`, a model that is not named, or a path that is not in the pack: the
  game loads whole. Our packer refuses a pack with a path in `first` that is not in it. Games signed by the site have no `first` yet.
- **A game that asks for a file of the rest that is not there yet waits for it**: the answer is the whole, checked file, and asking moves it to the front.
  Files load one at a time. When loading cannot go on (no Wi-Fi, a full card) the answer is 503 and the game asks again; 404 is a file the pack does not have.
  A synchronous read cannot wait and does not find it. If the game is closed first, the rest goes on loading at the menu.
- On the console: `.coming.json` in the game's folder and `coming` in installed.json until it is whole (`ultra_store_client.mjs` installSigned, `ultra_coming.mjs`). Its own play does not stop its loading; another game's does. An update
  is never played in halves: only a new game is.
- **A new version that does not start goes back.** The version before stays until the new one has been played for 20 seconds and closed in order. One that stops by itself with an error in under 20 seconds: the version before is back at
  once, the menu says so, and that version is not offered again by itself (`ended` in ultra_store_client.mjs). When the card is short of room, kept versions go first.
- `first` in /api/catalog is another thing: the day the game first came to the Store. The load list is never in the catalogue.
- **`first` weighs 10 MB at most, in few files.** Measured on one R36 Ultra (0.3.10) in one house on 25 Dec 2026, signal -59 to
  -62 dBm, 69 to 73 of 100: loading, sha256 and writing to the card together, one file at a time. From the PC at home 30 MB in 51.5 s and
  45.5 s (0.58 and 0.66 MB a second); from downloads.r36sgames.com 7.3 MB in 12.2 s and 10.5 s (0.60 and 0.69). At the slowest of them
  10 MB takes about 17 s. Not measured: many small files, another house, an R36S.
- **Why so slow (the same console and day; read, nothing changed).** Not the card: 30 MB checked and written in 2.1 s, 14 MB a second. Not the
  processor: each core about 30 % busy. Not power saving: it is off, and a ping takes 2 ms. Not the router, its channel or the internet: the
  PC, on the same router and channel 13, got the 7.3 MB file in 1.0 s; the console took 10.5 to 31.3 s (0.23 MB a second at the worst).
  Loading without writing and checking gave the same 0.61. That points at the console's own receiving: the driver reports 6.5 to 26 Mbit/s
  towards the console during loads and 58 to 65 from it. It is a pointer until a second Ultra is measured. Not a missing file: the maker's
  own system (EmuELEC 4.7, 12 Aug 2025, from the built-in storage of an Ultra) has no rk915_cal.bin and no rk915_rf_para.txt either, and
  its two firmware files and the driver's tuning table are the same as ours, byte for byte. The radio leaves its counters of good and bad
  packets at 0, so they say nothing. Still open: the aerial or this one console, and how the driver or the firmware receives (no packet went
  out bundled; the next point is about those that come in).
- **Does our driver take the router's offer to send in bundles? By its source, yes** (rk915, src/umac_if.c ampdu_action, 25 Dec 2026, read only). It says yes to every offer and hands the lane and the first number on to the radio's own
  program (rpu_prog_ba_session_data). It never hands on how many packets a bundle may have, it does not look whether the radio took the order, and its own limit of 32 (`max_rx_aggregation_subframes`) is commented out, so the router is
  told 64. What the radio does with it cannot be read: that program is closed. What would show it, on a console, reading only: `agg_status` of the router in the kernel's debug folder while something loads. If no lane is open there, the
  router never offered; if one is open and packets still come one by one, it is the radio's program.
- **One file at a time.** Four at once were slower than one: 0.41 against 0.61 MB a second.

## When

- Looking (0.3.14): at the start, when Wi-Fi connects, on coming to the menu or lighting the screen, on Check for updates; at most once in 5 minutes. No clock, nothing with the screen off, nothing in a game. One exception: asleep on the charger, on Wi-Fi that costs nothing, 30 minutes after the screen went off and then every 6 hours; what is found goes on and starts by itself. (0.3.13: also about every half hour, whatever the screen.)
- Download: in the background, on Wi-Fi that is not a phone hotspot, only while no game is open. A game that starts stops it at once, and afterwards it goes on with what had arrived. It can be switched off in Settings > System > Updates.
- Writing the other side: straight after the download, at the lowest priority. It stands still while a game is played. The running system is untouched, so this step needs no undo.
  From the version after 0.3.17 the new side is open to the writer alone (`slot.sh write` takes a view of the drives of its own), and the job that gets games ready stands back while a write is on. Until then that job, begun in the last minutes of a write, right after a game was closed,
  kept the new side open, and the last look at it was refused: "already mounted or mount point busy" (an R36 Ultra, 29 Dec 2026). That costs a retry, never a console. The log now says where a write stopped, what was refused, and which program has the drive: that stands in [ ] at the end of the line, and the app shows a person only the plain words before it.
- Starting the new version: Update now, Later (in 1, 2, 3 or 24 hours: at the menu with nobody pressing, or as soon as a game is left), asleep on the charger, or the next power-on. (0.3.13 has Restart now, Tonight and Later.) An update sent from a computer (ota-link.mjs) says "Update ready" and names the bottom button of the pad for the restart (our consoles print B there; on systems before the one with buttons by place it said "Press A to restart").
- Battery: no write under 30 % unless on the charger (the updater checks, and slot.sh write checks again itself).

When an update goes wrong before it is on the other side (a copy that dies, an archive that does not unpack), the system in use stays, nothing is on trial, and `opt/r36-update/TRIES.json` keeps how often and in whose words. It tries again by itself after 2 minutes, then 20, then 2 hours, then once a day, because each try writes the whole other side. A press on "Update now" goes at once. A game, a low battery, a full card or lost Wi-Fi does not count as wrong: it goes on as soon as that is over, with what had arrived.

## Trial and fall back (slot.sh)

BOOT/r36slot.txt holds r36good (the slot known to start), r36try (a slot on trial) and r36tries.

1. `slot.sh write <folder>`: mkfs the other drive, copy the running system, lay the update over it, fix its fstab, check it
   (init, version, e2fsck). Only then r36slot.txt gets r36try and DEFAULT names the new slot. A power cut before that leaves
   DEFAULT on the good slot: the half written drive is never started.
2. Next start: boot.scr (our U-Boot) gives a trial slot one start, counting r36tries down; a slot whose count is spent is not
   started again (good.conf). On a bootloader that reads extlinux.conf by itself, step 3 does the same job.
3. `slot.sh boot` (setup.sh, early): on the trial slot it puts DEFAULT back to the good slot at once, so any later start (a crash,
   a hang, a power cut) is the old system, and starts a guard (180 s).
4. `slot.sh good` (home.sh, when the menu's own "[home] ready" line appears, the same moment as /run/r36-menu-up): the trial slot
   becomes the good slot and DEFAULT. Nothing else marks it good.
5. The guard: no menu in 180 s, and the console starts the good slot again by itself, which notes "went back" (0.3.13; before, it switched off and the next press of power did it). It does so only while the start file on the card names the good slot, read again at that moment, so it cannot go round and round; if not, it switches off
   (slot-wentback.json). The updater never puts that update on again by itself (BAD.json, by the sha256 of its signed manifest; TRIAL.json
   says which one was on trial) and says so in Settings. A newer version, or the same one built again, still goes on.

BOOT is FAT and a write to it can be cut. Each change is written to a new file and renamed over the old; boot.scr also falls
back from extlinux.conf to good.conf, then to factory.conf (slot A, written once by the card maker, never changed).

## Proofs

On a computer (16 checks, with our own test server, which is not in this repo): every refusal above, the battery rule, a one-slot card,
a version that went back, and a good update reaching `slot.sh write` with the running system unchanged.

In qemu (`OTA=<signed test feed> build/qemu-boot.sh ab IMAGE`):

On copies of a 0.3.2 card image, no KVM, a test unit that is never on a card:
1. A full update through the updater (a local feed, a test key): downloaded, verified, written to B, B on trial, menu up, kept.
2. A power cut in the middle of slot.sh write (qemu killed): the next start is A, unchanged.
3. A bad signature: refused, nothing written.
4. A new version whose menu never draws: the guard switches off, the next start is A, the version is marked bad.

Device proof follows on a real R36 Ultra with a test card from the card writer, under the device lock.
