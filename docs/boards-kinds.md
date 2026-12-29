# `devices/kinds.json`: the table of kinds, format 1

Checked-against: our design notes, `devices/README.md` and `devices/*/device.json` of the OS (how a console is named there), `hardware.py` (root compatible and model name a board), `panel_match.py` `commands()` (the shared key for a screen). 28 Dec 2026. Readers ignore fields they do not know; a field may be missing or null.

The file lives in the OS repository at `devices/kinds.json`. A copy is built into the desktop app and read by the website's tool. One record a kind.

```json
{
 "format": 1,
 "draft": true,
 "seed": "boards-41-20261228",
 "kinds": [
  {
   "id": "r36s-clone-type2-amp",
   "row": 26,
   "names": {"darkosre": "R36S-V12 2023-08-18 Variant 2 Panel 1", "arkos4clone": "Clone R36s Type 2 (With Amplifier)", "plain": "R36S copy, type 2, with amplifier"},
   "family": "clone",
   "chip": "RK3326",
   "runs": true,
   "why_not": null,
   "line": "r36s",
   "dtb": "rk3326-r36s-type2-with-amplifier.dtb",
   "dtb_source": {"repo": "https://github.com/AveyondFly/distribution_rocknix", "commit": "c371e7c542ba29cfedb5ce4a8fabf618cb284c8e", "path": "projects/ROCKNIX/devices/RK3326/linux/dts/rockchip/rk3326-r36s-type2-with-amplifier.dts", "licence": "GPL-2.0+ (SPDX line of the file)"},
   "also_try": [],
   "model": ["Clone R36s Type 2 With Amplifier"],
   "compatible": ["xifan,r36s"],
   "fingerprints": [
    {"cmds_sha": "0123456789abcdef", "n": 24, "amp": "gpio3 12 high", "pad": "89abcdef01234567", "model_has": ["r36s"], "from": "dArkOSRE-R36 <path of the maker's tree>"}
   ],
   "tell": {"card_files": ["rk3326-evb-lp3-v12-linux.dtb"], "card_label": "EMUELEC", "print": "R36S-V12 2023-08-18", "shell": "R36S", "notes": ""},
   "screen": "640x480",
   "wifi": false,
   "sound": {"amp": true, "speaker": "HP", "headphones": "SPK"},
   "sticks": 2,
   "memory_mb": 1024,
   "rails": "a",
   "held_out": false,
   "state": "plays-30",
   "seen": {"date": "2026-12-15", "what": "R36 Games OS 0.3.0 public card: splash, menu, controls"}
  }
 ]
}
```

## Fields

| Field | Meaning |
|---|---|
| `id` | our name for the kind: lower case, digits, hyphens; never changes once a console has reported under it |
| `row` | the row, 1 to 41, of the community firmware's table (`reports/bench-boards-20261228.md`); null for a kind outside that table (other chips, kinds found later) |
| `names` | `darkosre`, `arkos4clone`, `rocknix` as those projects write it; `plain` is what the app shows a person (English, no jargon) |
| `family` | `genuine`, `clone`, `soysauce`, `other-chip` |
| `runs` | false: this system cannot run on it; `why_not` says why in one plain sentence ("It has another main chip (Allwinner A33). R36 Games OS is made for the RK3326 chip.") |
| `line` | which card image: `r36s` (640x480 family) or `r36-ultra` (720x720 family); null when `runs` is false or not decided |
| `dtb` | our board file for it (a name in `BOOT/dtb`), or null when none exists yet |
| `dtb_source` | where that file comes from: `repo`, `commit`, `path`, `licence` exactly as its file says |
| `also_try` | other board files with the SAME power rails to try in turn when `dtb` gives no picture |
| `model`, `compatible` | the device-tree model words and the first root compatible our `dtb` reports: this joins a console's report to a kind |
| `fingerprints` | what the MAKER's board file on the old card looks like for this kind, one record for each known maker file: `cmds_sha` (first 16 hex of sha256 of the screen's start-up commands, lowercase hex, '11' and '29' left out, joined by "\n"; the rule of `panel_match.py commands()`), `n` (how many commands), `amp` (the speaker amplifier pin, or "none"), `pad` (a short hash of the pad wiring), `model_has` (words in the maker's model or compatible), `from` (which project file showed it) |
| in a fingerprint: `rst`, `en`, `mux_en` | the pins of the screen's reset, the screen's supply and the switch between the two sticks, written "<address of the pin controller> <pin> <high or low>": the address, because makers name the controllers differently (`gpio3@ff270000` and `gpio@ff270000` are one part) |
| in a fingerprint: `dtb` | our board file for a console with THIS maker's file, when one kind was made with more than one screen (rows 34, 36, 37); without it, the kind's own `dtb` |
| `same_as` | the ids of kinds whose makers' files are the same in every key: the checker names them together ("one of 2 boards"), sure when one board file of ours drives them all |
| `fit` | how our board file agrees with the maker's, in words |
| `tell` | what an owner can see: `card_files` (board file names on the old card), `card_label` (name of its games drive), `print` (white print on the board), `shell` (console shape), `notes` |
| `screen`, `wifi`, `sound`, `sticks`, `memory_mb` | the hardware, as far as it is known; unknown is null |
| `rails` | a letter for the power family: two kinds with the same letter have the same supply voltages on every rail, so trying one's board file on the other cannot put a wrong voltage anywhere |
| `held_out` | true: kept aside for the final blind check; its reports are scored by us and never shown to whoever builds its board file |
| `rails_of` (beside `kinds`) | the power family of every board file named, from the supplies written in the file; a tool of ours compares them with the makers' files |
| `state` | `unseen`, `starts`, `menu`, `plays-30`. Only a real console's report moves it. `seen` then says which report |

## How a maker's board file is matched to a kind (the checker's rule)

1. Read the fingerprint of the maker's file (our own reader is the reference; the app has its own reader that must give the same `cmds_sha` for the same file).
2. Kinds whose `fingerprints` hold that `cmds_sha`: one kind: that is it, "exact". Several: split them by `rst`, `mux_en`, `amp`, `pad`, `en`, then `model_has`. When the maker's file does not let us read its buttons, a pin it does not name is no evidence. When NO kind with that screen agrees with a pin the file does name, it is a board we have not met: a list, never "exact". Still several and one board file of ours drives them all: sure, with the ids in `one_of`; else ask the owner what `tell` offers (shape, print) and carry the rest as `candidates`.
3. None: the kind whose commands agree with at least nine in ten of the maker's is "close": offered as "should work, not seen yet", its `also_try` carried as `candidates`.
4. Still none, or no old card: the owner's answers give `candidates` by `tell.shell` and family.
5. A file that names another chip (`compatible` without `rockchip,rk3326`/`rockchip,px30`, or no device tree at all on a card with the marks of another chip in `tell`): "cannot run", nothing is written.

## What the app writes onto the new card (`BOOT/r36-board.json`)

```json
{"format": 1, "kind": "r36s-clone-type2-amp", "dtb": "rk3326-r36s-type2-with-amplifier.dtb", "how": "exact: the old card's board file", "sure": true, "candidates": ["rk3326-r36s-type2-with-amplifier.dtb"], "app": "1.3.0"}
```

`sure` true: the app has also put `dtb` on the `FDT` line of `extlinux/extlinux.conf`, `good.conf` and `factory.conf` (the same replacement `panel.py use()` makes) and written `r36-panel-ok` (`<dtb> app`). `sure` false: `candidates` is the list the console tries in turn, `dtb` (the first) is on the `FDT` lines, and there is no `r36-panel-ok`.
