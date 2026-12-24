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
| `started` | `r36-boot-mark.service` | Right after BOOT is mounted, before sysinit (no initramfs, so this is the earliest point). Starts a new slot 1, moving 1 to 2 and 2 to 3. Has only the base fields, with `reached_menu: false`. |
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
`dmesg_errors`, `warnings` (CPU CAPPED, GPU CAPPED, STOCK MESA lines), `boot_seconds` (systemd-analyze total), `menu_up_seconds`
(when /run/r36-menu-up last appeared, seconds since the kernel started; later than the first draw if the menu restarted), `boot_time`, `blame` (the 15 slowest units).

Readers must ignore fields they do not know; new fields may be added in format 1. A change that removes or renames a field
raises `format`.

## Privacy

Nothing personal is written: no Wi-Fi network names or passwords, no IP or MAC addresses, no serial numbers, no game save or
file names from the games drive (paths under /games are written as `/games/[file]`). Everything taken from logs passes through
`scrub()` in devreport.py. The desktop app scrubs again before showing or sending.

## Safe writes

Each file is written as `name.tmp`, fsynced, renamed over the old one, and then the folder is fsynced. Pulling the power at any
moment leaves the old file or the new one, never a torn one. Stray `.tmp` files are cleared at the next start. The FAT
dirty flag is set by Linux for as long as BOOT is mounted read-write (true before this feature too). A pulled power cord leaves
the flag set but the files intact. Keeping BOOT read-only between writes would clear that too, but other writers share BOOT
(r36-panel-ok, settings, cpu-watch), so it is a separate change.

## Gate

`build/image-gate.sh` fails a card unless devreport.py is on it and r36-boot-mark, r36-report and r36-report-final are enabled,
and (0.3.6.2) unless devreport.py has the early report and the charging samples. `build/qemu-boot.sh CHECK=1` checks in the
emulator that the early report was written within 3 s of the marker and kept in the full report.
