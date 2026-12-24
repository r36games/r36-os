# OS updates over Wi-Fi (R36 Games OS 0.3.2 and later)

Checked against: build/r36s-image/assemble.sh and mkimg.py (card layout), build/patch-image.sh (AB=1), build/sign-update.sh,
build/r36s-image/overlay/usr/local/lib/r36/slot.sh, setup.sh and home.sh, ultra-run/ultra_update.mjs (makeBundleUpdater) in the
runtime repo, build/qemu-boot.sh ab and ota (the proofs). 16 Dec 2026.

## The rule

A failed, cut or bad update never leaves a console that does not start. The running system is never written. An update goes onto
the other system drive, starts once on trial, and is kept only when its home menu draws. Anything else starts the old one again.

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

The kernel and screen trees live on BOOT, shared by both slots. An update changes the system drive (opt/r36, etc, usr) only;
a kernel change still needs a new card. (A later step can put an Image per slot on BOOT; not needed for 0.3.2.)

So a bad kernel or board file stops both sides, and the way back does not help: those two change only with a card that was tried on a real console first.

### Open work (20 Dec 2026): the way back starts too late on an R36S with its own bootloader

`DEFAULT` names the new side from the moment it is written. It goes back to the good side when `slot.sh boot` runs in the new side's own start (setup.sh). Our bootloader counts the tries itself (boot.scr), so a side that dies
before that still goes back. The R36S clones read extlinux.conf by themselves and run no script: there, a new side that dies before setup.sh is started again and again. Ideas to weigh: look the new side over (init, libraries,
setup.sh) before it is put on trial; or arm the way back from the old side.

## Trying a new system on the R36 Ultra over Wi-Fi, without taking the card out

For a change to the runtime or the system, not to the kernel or the board files.

1. `RTO=<runtime folder> RTO_COMMIT=<the runtime's commit> build/sign-update.sh VERSION r36-ultra` makes the bundle. The commit goes into `/etc/r36/build.json`, and the console's report names it. Without it nothing is signed (a folder name that ends in the commit will do). VERSION must be newer than what is on the console. Customers' consoles take only bundles signed with the release key. A test card takes the test key as well (docs/test-cards.md).
2. A trusted computer sends it over the link (`ota-link.mjs`: POST, then PUT `/v1/update`). It goes onto the spare side while the console keeps running.
3. The console says "Update ready. Press A to restart". It is kept once the menu draws; otherwise the next start is the old system.

Not yet done on a real Ultra from 0.3.10. The R36S does the same over the USB cable.

## Signed feed

Made by `build/sign-update.sh VERSION DEVICE` (RTO= the runtime folder): bundle.tar.zst (the files patch-image.sh writes on a card),
manifest.json, manifest.json.sig.

manifest.json: `{"kind":"r36os-bundle","device":"r36s","devices":["r36s"],"version":"0.3.3","min_from":"0.3.2","size":N,
"sha256":"<hex>","url":"https://downloads.r36sgames.com/os/r36s/0.3.3/bundle.tar.zst","made":"<UTC>"}`

manifest.json.sig: `{"alg":"ed25519","key":"<public key hex>","sig":"<hex>"}`, over `r36os-bundle-v1\0` + the manifest bytes.
The public key is pinned in the runtime (ultra_update.mjs OS_KEYS), separate from the store's game key. The private half lives
only on the computer that signs (mode 600): never in git, never on an image. Test proofs use their own throwaway key (KEY=).
When the key is missing, or is not the one the consoles trust, `sign-update.sh` stops and makes nothing. A lost key is put back from its safe copy.
`build/make-update-key.sh` was for the very first key only: it refuses when any key or version exists.

Feed:
- `GET https://r36sgames.com/api/os/<device>/latest` -> `{"manifest":"<manifest.json text, byte for byte>","sig":{...}}`, 404 when none.
- The bundle from the manifest's `url` (Cloudflare R2, downloads.r36sgames.com, Range for resume). The url is inside the signature
  and the console checks size and sha256 before unpacking, so the download host is not trusted.
- Storage, one upload per release: `os/<device>/<version>/{bundle.tar.zst,manifest.json,manifest.json.sig}` and `os/<device>/LATEST`.

The console refuses, before using one byte of the bundle: no signature, an unknown key, a signature that does not match, another
device, a version that is not newer, an installed version older than min_from, a size or sha256 that differs, or a path in the
tar outside opt, etc and usr.

## When

- Download: in the background, on Wi-Fi that is not metered or a phone hotspot, only while no game is open (a game starting stops
  the download at once; it resumes later). Automatic updates can be switched off in Settings > System > Updates.
- Write to the other slot: at power-on, after five idle minutes at the home menu, or at once from Settings ("Install now"). Never
  during play. The running system is untouched, so this step needs no undo.
- Start the new version: only when the player says so. Once the other slot is written the screen says "Update ready. Press A to restart" (status stage ready, ota-link.mjs) and the console restarts only on that A press, never by itself.
- Battery: no write under 30 % unless on the charger (the updater checks, and slot.sh write checks again itself).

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
5. The guard: no menu in 180 s switches the console off; the next start is the good slot, which notes "went back"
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
