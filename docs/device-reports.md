# Device reports (format 1)

Every start, the console writes what happened to the card's BOOT drive (FAT, partition 1, mounted at `/boot/firmware`), so a
console that fails can be diagnosed by putting its card into a computer. The desktop app reads these files. Agreed with the
desktop app on 16 Dec 2026. Writer: `/usr/local/lib/r36/devreport.py`.

## Files

| Path on BOOT | What |
|---|---|
| `R36-REPORT.txt` | This start, readable. A summary header, then the detail report.sh gathers (screen, sound, input, storage, battery, clocks, graphics, services, menu log, kernel messages). |
| `r36-report.json` | This start, the fields below. |
| `r36-reports/1.json`, `1.txt` | This start (the same content as the two above). |
| `r36-reports/2.*`, `3.*` | The two starts before, newest first. Older starts are dropped. |

Over USB (the console plugged into a computer as the R36GAMES drive), the computer cannot see BOOT. Just before the drive is
handed over, the same files are copied to `GAMES/.r36/reports/` (`r36-report.json`, `R36-REPORT.txt`, `1.*`, `2.*`, `3.*`).

Size: a .txt is at most 120 KB and a .json at most 40 KB, so all eight BOOT files stay under 1 MB.

## When each is written

| Stage (`stage`) | Unit | When |
|---|---|---|
| `started` | `r36-boot-mark.service` | Right after BOOT is mounted, before sysinit (no initramfs, so this is the earliest point). Starts a new slot 1, moving 1 to 2 and 2 to 3. Has only the base fields, with `reached_menu: false`, and (28 Dec 2026) the first two fields of `board_facts`: the board file and who chose it. |
| `early` | the same run of `r36-boot-mark.service` (0.3.6.2) | At once after `started`, with no wait, within 3 s of the marker: the `power` section and `dmesg_power`, as the json and as a short `R36-REPORT.txt` headed "EARLY". A start that dies seconds in (0.3.6 on a tested R36S stopped at 6.6 s, twice) still leaves its charger data. |
| `charging` | `r36-charge.service` (R36S, r36s-charge) | Every 5 minutes while the charging screen holds the start: one `charge_log` sample, and one line under "charging screen" in the text. `charging-start`, `charging-unplugged`, `charging-empty` mark how the screen ended. |
| `menu` | `r36-report.service` (report.sh) | 12 s and 40 s after the menu service, again each time. |
| `stopped` | `r36-report-final.service` | When the console is switched off cleanly. `clean_stop: true`. |

How to read it: `stage: started` alone means the kernel ran and userspace started, but the console never reached the full report
(display or service failure, or power lost early). `reached_menu: false` with `stage: menu` means the report ran but the menu never
drew. `clean_stop: false` on an older slot means that start ended with the power pulled or a crash.

## JSON fields

Base (in every stage): `format` (1), `boot_id`, `os` (e.g. "R36 Games OS for r36-ultra 0.3.1-test8"), `kernel`, `console`
(device.json name), `board` (device-tree model), `compatible` (list), `at` (UTC ISO time; no RTC, so it can be wrong before
Wi-Fi time), `uptime_seconds`, `stage`, `reached_menu`, `clean_stop`. `started` adds `kernel_to_marker_seconds`.

Power (0.3.6.2; `early`, `charging`, and the full stages, which keep the early `power` as `power_at_start` and the last 48
`charge_log` samples): `early_written_seconds`, `power` {`battery_mv`, `battery_percent`, `battery_status`, `charger_in`,
`chip` (the RK817 charger chip, pmic.py: `sys_sts`, `on_source`, `off_source` (why the last start ended), `chrg_out`, `chrg_in`,
`chrg_term` as hex, and `switched_on_by` "power key" | "charger" | "other", `charger_in`, `input` e.g. "floor 4.5 V, limit 1500 mA",
`charging_enabled` (false = paused by smart charging or heat), `charge_ma`), `board` (device.json power numbers), `power_supply`
[every supply's type, online, status, capacity, voltage, current, limits], `charge_hold` (the charging screen's kind while it holds)},
`dmesg_power` (the kernel's charger, PMIC and power key lines), `charge_log` [{`s` uptime, `kind`, `mv`, `pct`, `status`, `in`, `ma`,
`chip_charging`, `input`}].

Full (`menu`, `stopped`): `dtb`, `panel` {`connectors` [{`connector`, `status`, `modes`}], `chosen`, `dri`}, `gpu_driver`
("ultra-mesa" | "stock" | "unknown"), `gpu` {`kernel_driver`, `devfreq`, `mesa_lib`, `menu_screen_line`, `ultra_mesa_installed`},
`inputs` (device names), `audio` (sound cards), `wifi` {`wlan0`, `state`, `driver`, `chip`, `firmware_loaded`, `firmware_errors`},
`battery` {`capacity`, `status`, `voltage_uv`}, `memory_kb`, `failed` [{`unit`, `log`: last 50 journal lines}], `last_error`,
`dmesg_errors`, `warnings` (CPU CAPPED, GPU CAPPED, STOCK MESA lines), `update_check` (27 Dec 2026: {`not_kept`: null or {`version`, `why`: lines} from BOOT/r36-check.txt, why the last new version went back by itself;
`this_start`: what the play check of this start said, trial-good.sh}), `boot_seconds` (systemd-analyze total), `menu_up_seconds`
(when /run/r36-menu-up last appeared, seconds since the kernel started; later than the first draw if the menu restarted), `boot_time`, `blame` (the 15 slowest units).

Readers must ignore fields they do not know; new fields may be added in format 1. A change that removes or renames a field
raises `format`.

## The board (`board_facts`, 28 Dec 2026, the 41 boards)

What a new kind of board answered at this start, so that a start with a dark screen says why and nobody has to read a log.
`board` was taken (it is the device-tree model line, a string, here and in what the desktop app sends), so the section is
`board_facts`. Every field may be missing. From `started` on: `format` (1), `dtb` (the board file this start ran on, its name
only), `chosen`. In the full stages the rest.

`chosen`: `how`: who chose the board file: `checker` (the desktop app named the board before the card was written and is sure:
`r36-panel-ok` is `<file> app`), `read` (read from the console's own old system, `panel_match.py`), `press` (a button was
pressed on a picture somebody could see), `single` (the card has one file), `trying` (nobody yet: the files are tried in turn).
`panel_ok` (the file as it is), `tries` (`r36-panel-try`: switches so far on a card nobody named), `read_tried`
(`r36-panel-read` exists), `checker` (`BOOT/r36-board.json` as the app wrote it: `kind`, `dtb`, `how`, `sure`, `app`,
`candidates`, at most 16 plain file names; null with no such file), `trial` (`BOOT/r36-board-result.json`, a named list's tries:
`result`, `dtb`, `starts`, `tried`), `trial_log` (the last 12 lines of `BOOT/r36-board-log.txt`).

`next_dtb`: the file the next power-on uses, when the screen check has put another one into the start files. `memory_mb`.

`verdict`: one word for each part, `screen`, `pad`, `sound`, `wifi`, `battery`: `ok`, `missing` (nothing of it answers) or
`error` (it is there and something is wrong); `why` holds one plain sentence for each part that is not ok. The words come from
what is there, never from the kernel's complaints: a working R36S logs "Failed to request panel display timing" at every start.

| Part | `ok` when | Details |
|---|---|---|
| `screen` | a connector is connected and has a mode, a driver took the screen, `/dev/dri` has a card, a backlight is there and on | `connectors` [{`connector`, `status`, `enabled`, `mode`}], `panel` [{`at`, `driver`, `is`}], `drm_driver`, `dri`, `framebuffer`, `backlight` [{`name`, `level`, `max`, `off`}], `waiting` (devices whose driver still waits for another part), `kernel` (its last 10 complaints about the screen) |
| `pad` | a pad with 8 buttons or more | `pads` [{`name`, `buttons`, `axes`, `event`}], `drivers`, `kernel` |
| `sound` | a card is there and the speaker's route for this model (`/etc/r36/boards.json`) is a choice of the mixer | `cards`, `route`, `board_known` (false: the default route), `control`, `choices`, `route_found` (null: the mixer gave no answer), `now`, `controls` |
| `wifi` | `wlan0` is there | `wlan0`, `driver`, `chip`, `sdio`. `missing` is right on a board with no Wi-Fi; `error` is a chip on the bus that made no `wlan0` |
| `battery` | a gauge is there and reads | `name`, `percent`, `mv` |

`pmic` {`name`, `at`, `driver`}: the power chip found on i2c. `mmc` [{`name`, `type`, `read_only`, `mb`, `ours`}]: the storage
devices the kernel sees; nothing on them is read.

**`screen: ok` is the kernel's side only.** No screen of this family can be asked whether it shows a picture: a wrong board
file with the right driver gives `ok` and a dark screen. Whether somebody saw a picture is `chosen.how: press` and the proof
below. At `stopped` the verdicts are the ones this start found while it ran (the screen is already dark then).

## The proof (`proof`, 28 Dec 2026)

What the final check of a kind asks for: a start, the menu, one game at 30 pictures a second. In the full stages.

- `started`: true (this report exists).
- `menu` {`drew`, `ready`, `ready_ms`, `first_picture_s`, `screen`, `seen_by_a_person`}: `drew` is true when the menu's own log
  has both its "ready" line and the runtime's "first picture" line. `reached_menu` is not enough: its flag also comes 90 s into a
  start whose menu never drew. `seen_by_a_person` is true when the board file was chosen by a press, else null (not known).
- `game`: null when none was played, else {`id`, `from`, `start`, `result`, `windows`, `windows_at_rate`, `minute`, `whole`, `source`}.
  `result`: `at 30`, `under 30` or `under a minute`. `minute` is the best minute of the game: 12 of the runtime's 5 s windows in a
  row, the run whose slowest window is the fastest: `fps` (the average of pictures really shown), `fps_low` (the slowest window),
  `cap` (the rate the runtime held), `late_percent` and `late_percent_worst`, `played_share`. `at 30` needs every window at 29 or
  more and 1 in 100 late at most. **The late share is a sample** (the pacer's last 60 pictures as each window closed), not a
  count of every picture; a counted minute needs the runtime (`play-proof.json`, below). `whole`: the session as the runtime's
  own last line has it (`seconds`, `fps`, `pictures`, `over_50_ms`, `gap_ms_99_of_100`). `start`: `this`, or `the one before`
  when power was pulled after the game and the next start reports it from the old log.
- A game's name (`id`) is written only when the game came with the card (`/opt/r36/games`). A game from the games drive counts,
  with `id: null` and `from: the games drive`.
- When the runtime writes `/opt/r36/state/play-proof.json` (`{format, game, boot_id, minute: {seconds, pictures,
  on_time_percent, fps, played_share}}`; it does not yet), a counted minute at 30 leads (`on_time_percent`, `source: the
  runtime, every picture of one minute`) and the log's figures stand beside it as `log`.

## The one line for the website (`r36-facts:`)

The desktop app sends the text of a card's report, not its json. So the first block of `R36-REPORT.txt` (never cut) holds, after
four lines for a person (`board file:`, `parts:`, `not ok:`, `proof:`), ONE line `r36-facts: {...}`: `format`, `stage`, `start`
(the first 8 characters of the boot id), `kind` (the app's), `dtb`, `next_dtb`, `how`, `tries`, `candidates`, `trial`, `tried`,
`model`, `compatible`, `memory_mb`, `verdict`, `why`, `pmic`, `menu` and `game`. Its values are scrubbed, and it never holds one
of the words the desktop app removes a whole line for (ssid, psk, serial, wpa: they are written `[-]`). The early report has the
line too, with `stage: early`, the board file and who chose it.

The json holds the same line as the string `facts_line`. Over the link (`GET /v1/report`) the desktop app sends the json itself
as its text, and its scrub replaces whole lines of it, which can break the json; the line is still found, by the same search.

### Who reads it

The website's door (`api/admin/_board-facts.js` in the site repository) keeps the fields named above, each of its own kind and cut
to size, and nothing else; a line over 16 KB is not read. A tool there, `kinds-status.mjs`, joins a folder of reports to
`devices/kinds.json` and says for each kind how far it got, which part fails and why, and what to do next. It only proposes a new
`state`, with the report's code; a person reads that report and edits the table. Of the kinds kept aside for the blind check
(`held_out`) it says how many reports there are and nothing else.

    node kinds-status.mjs --kinds <this repository>/devices/kinds.json --reports <folder>

A field added to the line has to be added there too, or the door drops it.

## Privacy

Nothing personal is written: no Wi-Fi network names or passwords, no IP or MAC addresses, no serial numbers, no game save or
file names from the games drive (paths under /games are written as `/games/[file]`). Everything taken from logs passes through
`scrub()` in devreport.py. The desktop app scrubs again before showing or sending.

`board_facts` and `proof` keep to the same: every word in them that comes from the console (kernel lines, a pad's name, the
app's own file) passes through `scrub()`; storage devices are named by what the kernel says of them (type, size, read only) and
never opened; a game played from the games drive is counted without its name.

## Safe writes

Each file is written as `name.tmp`, fsynced, renamed over the old one, and then the folder is fsynced. Pulling the power at any
moment leaves the old file or the new one, never a torn one. Stray `.tmp` files are cleared at the next start. The FAT
dirty flag is set by Linux for as long as BOOT is mounted read-write (true before this feature too). A pulled power cord leaves
the flag set but the files intact. Keeping BOOT read-only between writes would clear that too, but other writers share BOOT
(r36-panel-ok, settings, cpu-watch), so it is a separate change.

## Gate

`build/r36s-image/test-devreport-board.py` (no console: a pretend /sys, /proc and BOOT) checks the board, the proof, the one
line and the limits. `build/image-gate.sh` fails a card unless devreport.py is on it and r36-boot-mark, r36-report and r36-report-final are enabled,
and (0.3.6.2) unless devreport.py has the early report and the charging samples. `build/qemu-boot.sh CHECK=1` checks in the
emulator that the early report was written within 3 s of the marker and kept in the full report.
