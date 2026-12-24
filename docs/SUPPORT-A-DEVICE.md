# Add your console

Each console is one folder in `devices/`. [devices/README.md](../devices/README.md) says what goes in it.

1. Start the card of the closest console on yours. Even with a black screen it writes `R36-REPORT.txt` to its BOOT drive: board name,
   screen, sound card, pad, battery and kernel messages.
2. Copy `devices/r36s/` to `devices/<your-console>/` and edit `device.json`: `name`, `screen`, `panels` (best guess first),
   `clock_max_khz`, `thermal_c` and `status` (`works`, `partly` or `untested`).
3. If no board file fits, add yours as `devices/<id>/<name>.dts`. It is GPL-2.0: keep its copyright lines.
4. Open a pull request with the report. Say what works: screen, buttons, sticks, sound, headphones, battery, Wi-Fi.

Look through `R36-REPORT.txt` before you post it, and take out anything you would not want public.
