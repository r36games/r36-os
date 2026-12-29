#!/bin/bash
# Checked-against: kit/shell/ultra-shell.mjs (the one source) and factory/qa/sync-parts.sh (games load files only from
# their own folder, so shared code is copied in), 12 Dec 2026.
# Copies the shared game shell into a game folder: <game>/shell/ (ultra-shell, online, strings, menu icons, code pictures,
# and the net kit as shell/net.mjs), the loader (ultra-load.mjs, the game's entry) and shell/brand. Re-run to update a game to the current shell. Usage: bash install.sh <game dir>
unset MSYS2_ARG_CONV_EXCL   # (Git Bash on a PC: set to *, node is given /c/Users/... as it stands and looks for C:\c\Users\...; only this script's own copy of it goes)
set -e; H="$(cd "$(dirname "$0")" && pwd)"; G="${1:?game dir}"; K="$H/.."
# 18 Dec (shell refresh): a game held on an old kit after its tests failed on a new one (ultra-game.json "kit_pin": "<commit>",
# written by factory/kit_forward.py shell_refresh) gets the shell of that kit commit, unpacked once into ~/.cache/uf-kit-pins/<commit>
# from the kit repo (UF_KIT_REPO, else this kit's own repo, else ~/the runtime). UF_KIT_IGNORE_PIN=1 installs this kit anyway.
PIN=$(sed -n 's/^[[:space:]]*"kit_pin"[[:space:]]*:[[:space:]]*"\([0-9a-f]\{7,40\}\)".*/\1/p' "$G/ultra-game.json" 2>/dev/null | head -1)
if [ -n "$PIN" ] && [ "${UF_KIT_IGNORE_PIN:-0}" != 1 ] && [ -z "$UF_KIT_PINNED" ]; then
  R="${UF_KIT_REPO:-$(git -C "$K/../.." rev-parse --show-toplevel 2>/dev/null || echo "$HOME/the runtime")}"
  C="${XDG_CACHE_HOME:-$HOME/.cache}/uf-kit-pins/$PIN"
  if [ ! -f "$C/ultra-run/kit/shell/install.sh" ]; then mkdir -p "$C" && git -C "$R" archive "$PIN" ultra-run/kit factory/qa/uqa.mjs 2>/dev/null | tar -x -C "$C" || git -C "$R" archive "$PIN" ultra-run/kit | tar -x -C "$C"; fi
  echo "held on kit $PIN (ultra-game.json kit_pin): installing that kit's shell"
  UF_KIT_PINNED=1 exec bash "$C/ultra-run/kit/shell/install.sh" "$@"
fi
mkdir -p "$G/shell"
for f in ultra-shell.mjs one-look.mjs progress-look.mjs replay-screen.mjs replays.mjs run-tape.mjs replay-film.mjs ultra-load.mjs load-card.mjs connect.mjs loading-news.mjs online.mjs strings.mjs menu-icons.mjs pictures.mjs; do cp "$H/$f" "$G/shell/$f"; done
mkdir -p "$G/shell/brand" && cp "$H"/brand/* "$G/shell/brand/"   # (standard v5: the loader and the R36 Games brand: pad mark, Space Grotesk 700 and its OFL)
cp "$H/../input/index.mjs" "$G/shell/input.mjs"
cp "$H/../net/index.mjs" "$G/shell/net.mjs"
sed "s#'./index.mjs'#'./net.mjs'#" "$H/../net/servers.mjs" > "$G/shell/servers.mjs"   # (the list of servers, 25 Dec)
for k in player progress entitle easy hint; do cp "$H/../$k/index.mjs" "$G/shell/$k.mjs"; done   # (13 Dec, standard v4: player context, achievements and boards, store unlock; 25 Dec: the easy way, which the shell imports, and the button hint)
mkdir -p "$G/qa" && cp "$H/../easy/one-button.mjs" "$G/qa/one-button.mjs"   # (25 Dec: the one-button test, beside the other test code: it is not part of the game)
cp "$H/turns.mjs" "$H/../audio/placed.mjs" "$H/../audio/sound-slices.mjs" "$G/shell/"   # (25 Dec: a sound from a place, and sounds that come in behind the title a slice at a time; each is one file with no imports)
cp "$H/../replay/index.mjs" "$G/shell/replay.mjs" && sed -i "s#'../replay/index.mjs'#'./replay.mjs'#" "$G/shell/progress.mjs"   # (15 Dec: progress imports the replay tape; without it main.mjs 404s on /replay/index.mjs in a browser)
cp "$H/../net/ultra-net-pair.mjs" "$G/shell/ultra-net-pair.mjs" && sed -i "s#'./index.mjs'#'./net.mjs'#" "$G/shell/ultra-net-pair.mjs"   # (the two-client test, 13 Dec)
mkdir -p "$G/kit/controls" && cp "$H/../controls/index.mjs" "$H/../controls/card.mjs" "$H/../controls/layouts.mjs" "$H/../controls/hand.mjs" "$H/../controls/words.mjs" "$G/kit/controls/" && cp "$H/../controls/hand.mjs" "$H/../controls/words.mjs" "$G/shell/"   # (20 Dec: hand.mjs, what the person is using, and words.mjs, the one words file: a game that carries the controls carries both)
  # (14 Dec: one button layout per game type; a game turns it on with "layout" in ultra-game.json)
# (26 Dec 2026: three.js may be passed on only with its licence text beside it, and a game's copy has one line of it; as OFL.txt goes with the font)
if [ "$2" = "--base" ] || ls -d "$G"/vendor/three* >/dev/null 2>&1; then [ -f "$G/credits/THREE-LICENSE.txt" ] || { mkdir -p "$G/credits" && cp "$H/../template/vendor/THREE-LICENSE.txt" "$G/credits/THREE-LICENSE.txt"; }; fi
echo "shell copied into $G/shell/"
