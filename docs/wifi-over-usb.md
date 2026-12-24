# Wi-Fi from the desktop app over USB

The console is plugged into a computer by USB-C. R36GAMES opens there as a USB drive (usb-drive.sh, gadget function
`mass_storage.games`). While the computer has the drive, the console has `/games` unmounted and `/run/r36-usb-drive` exists.
The console never reads or writes the drive while the computer has it. Everything below follows from that.

## Request (the app writes)

`GAMES/.r36/wifi-request.json`, written as a temp file, renamed, then flushed:

    {"id": "<random, up to 64 chars>", "action": "join" | "forget", "ssid": "...", "psk": "...", "country": "AU", "hidden": false}

`timezone` is also accepted. The rules are the same as for the card file: an SSID of 1 to 32 bytes, and a password of 8 to 63
characters, 64 hex digits, or empty for an open network. For compatibility, a top-level `GAMES/r36-wifi.json` with the same
fields is also read, and `BOOT/r36-wifi.json` still works at first start.

## When the console acts

1. The computer lets go of the drive (Eject, or the cable is pulled). usb-drive.sh `take()` runs fsck, mounts `/games`,
   then calls `wifi-import.py --live` before the drive can be handed out again.
2. Once each time usb-drive.sh starts, which is just after start-up.

The importer reads the request, overwrites it with zeros and removes it at once (also on any error). It then saves the
network with the same code as first start (`/var/lib/r36/wpa.conf`, mode 0600). It joins the way Settings > Wi-Fi does
(wpa_cli: reconfigure, select, up to 25 s for COMPLETED, then up to 15 s for an address). A network that fails to join is not
kept, as in Settings; the networks the console knew before stay. This takes up to about 45 s, and only when there is a
request. Meanwhile the drive stays with the console.

## Status (the console writes, the app reads)

`GAMES/.r36/wifi-status.json`, written only onto the console's own mount:

    {"id": "<the request id>", "state": "connected" | "failed" | "forgotten", "ssid": "...", "ip": "192.0.2.23", "error": "", "at": <unix seconds>}

`error` is one of these plain phrases:

- `Wrong password`
- `Network not found (this console uses 2.4 GHz only)`
- `Could not join`
- `Joined, but the network gave no address` (state connected, ip empty)
- `Saved. Wi-Fi is off on the console; it joins when Wi-Fi is on` (state failed; the network is kept)
- `Network name or password has the wrong length`
- `The Wi-Fi request could not be read` (id empty)

It never contains the password.

## The app flow

1. Write the request, then eject the drive (from the app, or ask the user to).
2. Show "The console is joining <name>" for up to 60 s.
3. A console that was ejected while still plugged in keeps the drive until the cable is pulled and put back (usb-drive.sh).
   So the app asks the user to unplug and plug back in. When R36GAMES reappears, read `wifi-status.json` and match the `id`.
   If the `id` is not there yet, show "Still joining, plug in again in a moment".

## Not in this version: a live link

The gadget also has a CDC NCM function (`ncm.play`). Windows 10 2004 and later, and Windows 11, bind NCM with the in-box
UsbNcm driver. But that link is the console-to-console play link. The console takes 10.77.0.2 and treats a far end that
answers at 10.77.0.1 as another console, and then keeps its games drive. It runs no DHCP for a computer and, by design,
carries game traffic only. A live HTTP status over USB would need
its own design for addresses and access, so it is left out of this version.
