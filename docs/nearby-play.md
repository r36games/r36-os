<!-- Checked-against: the runtime's net/nearby.sh, ultra_net.mjs (NEARBY_PLAY), games/together/together.mjs, lang/en.mjs; r36-wifi@.service; build/r36s-image/test-nearby.sh. 29 Dec 2026 -->
# Playing nearby with no router

One console makes a small Wi-Fi of its own (R36-WORD and four numbers), others join it. It is written and hidden. **The one switch is `NEARBY_PLAY` in the runtime's `ultra_net.mjs`.** It becomes `true` in one commit once the run below has passed on two real consoles. Even then it shows only where the radio says it can make a network (`nearby.sh able`). Until then no screen has a word of it.

What is known: an R36 Ultra's radio (rk915) lists AP, read on one console on 29 Dec 2026 and tried by nobody. An R36S depends on the Wi-Fi stick in it.

## The run on two real consoles (owed)

Nobody starts `nearby.sh` on a console before step 1 has passed. Call the two consoles A and B: A makes the network, B joins.

1. **The safety timer alone, on one console.** `systemd-run --unit=wifi-back --on-active=120 systemctl start r36-wifi@wlan0`, then `systemctl stop r36-wifi@wlan0`. The link drops. It must be back by itself after two minutes. If it is not, stop here: a switch off and on brings it back.
2. On **both** consoles, before anything else: `systemd-run --unit=wifi-back --on-active=600 systemctl start r36-wifi@wlan0`. It needs no menu, no game, no link and not the new service; starting the home Wi-Fi ends the small one. Set it again before each round.
3. `touch /run/r36-nearby-try` on both (gone at the next start), then close and open Play online.
4. **The way back first.** A: Play nearby, Start a local game. Then from a job set beforehand (`systemd-run --on-active=60 systemctl kill -s KILL r36-nearby`), because the link is gone by then. Measure the seconds until A answers on the home Wi-Fi again.
5. A starts again. B: Play nearby, sees R36-WORD, joins with the code. Start a game, play five minutes, both leave. Both are on the home Wi-Fi again: measure the seconds.
6. B joins with a wrong code: it is told so, and is back on the home Wi-Fi.
7. A is switched off while B is on its network: B is back on the home Wi-Fi by itself within about a minute and a half.
8. A phone scans the two codes on A and plays.

`sha256sum /var/lib/r36/wpa.conf` before and after on both: the same. Passed: set `NEARBY_PLAY` to true, and nothing else.

## If the radio cannot do it: what goes out, in one commit

- `net/nearby.sh`; its two lines in `build/runtime-top.txt`; `build/services-check.sh`'s nearby line; `build/r36s-image/test-nearby.sh` and its line in the release check; this page
- `ultra_net.mjs`: `NEARBY_PLAY`, `NEARBY`, `NEARBY_SH`, `onNearby`, `sh`, `nearbyCan`, `nearbyAble`, the `nearby` part of the door, and the nearby half of `relays`, `lanHosts` and `phone` (the cable's half stays)
- `games/together/together.mjs`: `near`, `nearOk`, `lookNear`, `joinNear`, `startNear`, `endNear`, the row and the page `nearby`
- `kit/shell/online.mjs`: `hotspot` in `localHost`, `hotspots` in `localRooms`, `hotspotJoin`, and `stop` in leave
- Texts, English: Play nearby; Local game; No internet needed; Start a local game; Friends join your console with a code; Leave the local game; Back to normal Wi-Fi; End the local game; Phones: scan 1 for the Wi-Fi, then 2 to play; No console found close by; Looking for consoles close by; `tog.title.nearby*`, `tog.nearbyStart*`, `tog.nearbyJoin*`, `tog.nearbyEnd*`, `tog.nearbyLeave`, `tog.nearbyPick.sub`, `tog.noNearby*`, `tog.nearbyTell`, `tog.near.code`, `tog.nowifi.near`; and the same keys in Spanish
- Tests: the nearby lines of `ultra_kidnet.test.mjs`

**These stay, they do not use it:** the play cable (`usb-drive.sh`, 10.77.0.1), games on the same Wi-Fi, "Local (no internet)" in the shared game words, and "Phones: scan to play" in a room, which the cable shows too.

For later, not built: the radio also lists a network of its own beside the home Wi-Fi, on the same channel, so the home Wi-Fi could stay on.
