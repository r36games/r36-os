# Raspberry Pi 4 and 400

The same system as the handhelds, on a television. The first cards started on a real Pi 4B on 27 and 28 December 2026; not tried on a Pi 400 yet.
The card is put together on a Raspberry Pi: `build-card.sh`, whose first lines say what it needs. Its Debian system has what every R36 card's has (the one list in `build/r36s-image/mkcard.sh`), and no card is made that lacks a program our system calls (`build/check-programs.py`, `programs.txt`): 0.3.16.1 went out without `zstd`, and a Pi made from it cannot unpack an update. It has two systems like every R36, and takes the same updates (`slot.sh`): the Pi's own firmware starts the new one once (`tryboot.txt`), and the old one stays the normal start until the new menu has drawn. Tested with a pretend firmware (`build/r36s-image/test-slot-pi.sh`), not on a real Pi yet. The cards made up to 28 December have one system and take none.

| Only here | Why |
|---|---|
| `overlay/etc/asound.conf`, `overlay/etc/modprobe.d/r36-rpi4-sound.conf` | Sound goes to the HDMI socket nearest the power plug, and that is always sound card 0, whatever is on USB. A webcam's microphone took its place and the start sound was silent. |
| `overlay/usr/local/lib/r36/wifi-5g.sh`, `test-wifi-5g.sh` | After each join: over to 5 GHz when the same network is heard there. On 2.4 GHz the radio is shared with a Bluetooth controller and Wi-Fi falls to 5 to 7 Mbit/s. |
| `overlay/usr/local/lib/r36/screen-first.sh`, `r36-splash.service.d/20-rpi4-screen.conf`, `test-screen-first.sh` | The Pi's own screen driver is loaded before the start film. It came three seconds into the film and took the screen away from it: black until the menu, and the start sound over a television that was changing over. |
| `src/screen-hold.c`, `overlay/usr/local/lib/r36/screen-hold`, `r36-screen.service`, `test-screen-hold.sh` | The signal to the television goes on between two programs. At every change between menu and game the kernel switched it off and on twice, and a television says so on the glass. A small program opens the screen's card before the start film, sets the mode once the way our programs do and keeps the card open. It is started by the film's service and nothing waits for it: without it all is as before. |
| `src/r36-bt-pair.c`, `r36-bt-pair.service` | A PlayStation controller on its cable is paired, so it works without the cable after. Nothing in the air can pair. |
| `src/r36-landing-no-mixer.patch` | The start sound on a sound card with no mixer (HDMI): it fills the card's queue itself, and opens the card again when it was taken away. A change to `build/r36s-image/r36-landing.c`. |
| `services-off` | Services for parts a Pi does not have. The card has them off, and an update leaves them off. |
| `r36-wired@.service`, `81-r36-wired.rules` | The network socket. |

Two built programs are not kept in this repo: `overlay/usr/local/lib/r36/r36-bt-pair` (`build-card.sh` compiles it from `src/r36-bt-pair.c`: gcc and libsystemd-dev) and `overlay/usr/local/bin/r36-landing` (`build/r36s-image/r36-landing.c` with the patch above, built for arm64 as `build/r36s-image/build-splash.sh` builds the handhelds' one). An update made for a Pi needs both in `overlay/` first.

Not here, because the runtime does it for every console: which controller it is and which button is the bottom one (`ultra_padkind.mjs`), that a controller's battery is not the console's, and what the console says it is when it signs in.
Open: the HDMI sound has no mixer, so two programs cannot be heard at once.
