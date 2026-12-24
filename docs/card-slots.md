# Card slots

R36S (and any R36 with two slots): the R36 Games OS card goes in **TF1**. The RK3326 boot ROM starts from the first SD
controller (mmc@ff370000, the slot marked TF1 on the shell), so the console only starts from a card in TF1.

**TF2** is optional storage: a second microSD there (FAT32, exFAT or ext4) is mounted at /media/external and shows as
External storage in the Media app, with Eject in its list. Hot-plug works; eject before pulling it out.

**Make a card for a friend** (Settings > Storage): a spare card in TF2 becomes a new R36 Games OS card made from the running
system, with its games and none of its saves, settings, Wi-Fi or keys (friend-card.sh). It never writes the card the console
started from or the built-in storage. A console with one slot does the same through a USB card reader.

The built-in storage (eMMC, R36S only) is never written: it is opened read only, and only on test cards.

Checked against: a test R36S boots our test card from TF1 (15 Dec 2026); the TF2 rule is
build/r36s-image/overlay/etc/udev/rules.d/60-r36-external.rules.
