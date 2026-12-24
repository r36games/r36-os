#!/bin/bash
# THE RUNTIME OVERLAY (RTO=<folder> for patch-image.sh and sign-update.sh) made from one runtime commit, with only what a console runs.
#   bash build/make-rto.sh [RUNTIME_REPO] [COMMIT]     (defaults: this repo, HEAD) -> $HOME/r36os-build/rto-<short commit>
# The add-on, node, its two libraries, fonts and sounds are not here: pack/build-pack.sh puts those on the base card.
# Shipped into /opt/r36: the top-level *.mjs and *.json of ultra-run/, and games/, kit/, settings/, lang/ (the words, 16 Dec: without it the runtime does not start), vendor/ (the linkedom bundle, fast start). Never shipped: tests (*.test.mjs,
# *_test.mjs, test/ folders), docs (*.md), kit/demo, any proof/ or dev/ folder, shell and Python tools, compat/, net/, tools/.
# The files come from git (git archive of the commit), not the working tree, so nothing uncommitted or untracked gets in.
# Ends with the same private-string scan image-gate.sh makes on a PUBLIC=1 card, as a warning: the image gate is the hard stop.
set -euo pipefail
U=${1:-$(cd "$(dirname "$0")/.." && pwd)}; C=$(git -C "$U" rev-parse --short "${2:-HEAD}"); R=${OUT:-$HOME/r36os-build/rto-$C}; O=$R/opt/r36
[ -e "$R" ] && { echo "$R is already there (one folder per commit): use it or move it away"; exit 1; }
mkdir -p "$O"
# PUBLIC=1: the private titles (build/private-titles.txt) are left out
# (16 Dec) a game folder with a manifest but no index.html is a stub (an empty game folder): never on a card, it would be a
# tile that cannot start. PUBLIC=1 also leaves out demo (PAPER WING, the runtime's own example game for builders).
STUB=""; for g in $(git -C "$U" ls-tree --name-only "$C" ultra-run/games/ | sed 's#ultra-run/games/##'); do
  git -C "$U" cat-file -e "$C:ultra-run/games/$g/ultra-game.json" 2>/dev/null && ! git -C "$U" cat-file -e "$C:ultra-run/games/$g/index.html" 2>/dev/null && STUB="$STUB --exclude=ultra-run/games/$g"; done
[ "${PUBLIC:-0}" = 1 ] && STUB="$STUB --exclude=ultra-run/games/demo"; [ -n "$STUB" ] && echo "left out (stub or demo):$(echo $STUB | sed 's#--exclude=ultra-run/games/# #g')"
PTX=""; if [ "${PUBLIC:-0}" = 1 ]; then while read -r t; do case "$t" in ""|"#"*) continue;; esac; PTX="$PTX --exclude=ultra-run/games/$t"; done < "$(dirname "$0")/private-titles.txt"; fi
offlist() { bash "$(dirname "${BASH_SOURCE[0]}")/games-off.sh" "$(dirname "${BASH_SOURCE[0]}")/../devices" "$1"; }   # (devices/preload-off.txt: preloaded games left off)
for t in $(offlist all); do STUB="$STUB --exclude=ultra-run/games/$t"; echo "left off (devices/preload-off.txt): $t"; done
git -C "$U" archive --format=tar "$C" ultra-run | tar -x -C "$O" --strip-components=1 --wildcards --no-wildcards-match-slash \
  'ultra-run/*.mjs' 'ultra-run/*.json' \
  --wildcards-match-slash 'ultra-run/games/*' 'ultra-run/kit/*' 'ultra-run/settings/*' 'ultra-run/lang/*' 'ultra-run/vendor/*' \
  --exclude='*.test.mjs' --exclude='*_test.mjs' --exclude='*.md' --exclude='test' --exclude='proof' --exclude='dev' --exclude='tools' --exclude='tests' --exclude='ultra-run/games/*/factory' --exclude='ultra-run/kit/demo' $PTX $STUB
# a game's factory/ folder is the factory's working notes (book state, dials, prechecks), never shipped; only its measured power
# profile, factory/power.json, is read on the console (settings/power.mjs autoPlan), so that one file comes back
git -C "$U" archive --format=tar "$C" ultra-run/games | tar -x -C "$O" --strip-components=1 --wildcards --no-wildcards-match-slash 'ultra-run/games/*/factory/power.json' $STUB 2>/dev/null || true
# (17 Dec) a game's credits/CREDITS.md is read on the console (kit/shell ultra-shell.mjs: the credits screen, every asset with its
# licence and source), so that one .md per game comes back too; the start gate (build/start-gate.sh) found it missing on cards
git -C "$U" archive --format=tar "$C" ultra-run/games | tar -x -C "$O" --strip-components=1 --wildcards --no-wildcards-match-slash 'ultra-run/games/*/credits/CREDITS.md' $PTX $STUB 2>/dev/null || true
# every game's loader is the console's current one (release-build.sh does the same): a game carries a copy of kit/shell in its shell/
# folder, and an old copy showed the old logo on that game's loading screen (test6, 16 Dec)
for g in "$O"/games/*/shell; do [ -f "$g/ultra-load.mjs" ] || continue; for f in ultra-load.mjs load-card.mjs loading-news.mjs; do [ -f "$O/kit/shell/$f" ] && cp -f "$O/kit/shell/$f" "$g/"; done; mkdir -p "$g/brand"; cp -f "$O"/kit/shell/brand/* "$g/brand/"; done
# PUBLIC=1: the home menu's own art for the private titles goes too (never on a public card)
if [ "${PUBLIC:-0}" = 1 ]; then while read -r t; do case "$t" in ""|"#"*) continue;; esac; for f in "$O"/games/_home/art/$t-* "$O"/games/_home/pack/$t.*; do [ -f "$f" ] && rm -f "$f"; done; done < "$(dirname "$0")/private-titles.txt"; fi
n=$(find "$R" -type f | wc -l); echo "runtime $C -> $R ($n files)"
# THE LOOK CHECK (16 Dec): the home menu drawn from this overlay must match the runtime's approved pictures (ultra-run/proof/reference,
# tools/visual_check.mjs), or no overlay is made. LOOK=0 skips it (a runtime with no check, or no screen to draw on).
if [ "${LOOK:-1}" = 1 ] && [ -f "$U/tools/visual_check.mjs" ]; then NODE=${NODE:-node}
  "$NODE" "$U/tools/visual_check.mjs" "$O" "$O/games" | grep -E "^(ok|FAIL) +home|LOOK|approved" || { echo "THE HOME MENU DOES NOT LOOK AS APPROVED: overlay $R not made"; mv "$R" "$R.failed-look"; exit 1; }; fi
# THE ASSET GATE, a hard stop (17 Dec): every asset path a game names is a file in this overlay (build/asset-gate.sh), or no overlay is
# made, so no card of any kind gets a runtime with a game whose pictures or models are missing. image-gate.sh checks the card again.
AG=$(GATE_TMP=${GATE_TMP:-${TMPDIR:-/tmp}} bash "$(dirname "$0")/asset-gate.sh" "$O/games") && echo "$(tail -1 <<< "$AG")" || { printf '%s\n' "$AG" | head -40; echo "A GAME NAMES ASSET FILES THAT ARE NOT IN THE OVERLAY: overlay $R not made"; mv "$R" "$R.failed-assets"; exit 1; }
# THE START GATE, a hard stop (17 Dec): every game starts offscreen for 4 s with this overlay's runtime and asks for no file that is
# not there (build/start-gate.sh; catches the names joined at run time the asset gate cannot read, SUNFALL's models). START=0 skips it.
if [ "${START:-1}" = 1 ]; then SG=$(GATE_TMP=${GATE_TMP:-${TMPDIR:-/tmp}} bash "$(dirname "$0")/start-gate.sh" "$R") && echo "$(tail -1 <<< "$SG")" || { printf '%s\n' "$SG" | head -40; echo "A GAME ASKS FOR FILES THAT ARE NOT IN THE OVERLAY, OR DOES NOT START: overlay $R not made"; mv "$R" "$R.failed-start"; exit 1; }; fi
PRIVATE=$(sed -n "s/^PRIVATE='\(.*\)'$/\1/p" "$(dirname "$0")/image-gate.sh")
# (17 Dec: names that must never ship, kept OUT of git in PRIVATE_EXTRA, one word per line; each word is matched in any case)
PX=${PRIVATE_EXTRA:-$HOME/.config/r36os/private-words.txt}; if [ -f "$PX" ]; then while IFS= read -r w; do w=$(printf '%s' "$w" | tr -cd 'A-Za-z'); [ -n "$w" ] || continue
  ci=$(printf '%s' "$w" | sed 's/./[\U&\L&]/g'); PRIVATE="$PRIVATE|(^|[^A-Za-z])$ci([^A-Za-z]|$)"; done < "$PX"; fi
if grep -rIlE "$PRIVATE" "$O" > "$R.private.txt"; then echo "WARNING: $(wc -l < "$R.private.txt") files hold private strings (a PUBLIC=1 card will fail the image gate): $R.private.txt"
else rm -f "$R.private.txt"; echo "no private strings"; fi
