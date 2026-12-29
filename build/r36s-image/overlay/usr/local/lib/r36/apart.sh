#!/bin/bash
# Checked-against: shader-warm.sh (its game ran on the player's own save), game-fence.sh (the same tools, for a game somebody plays), pack/launcher.mjs fenceEnv (which folder a game saves in: settings/profiles.mjs savesRoot, ultra_onetile.mjs saveFolder), ultra-run.mjs --state. 25 Dec 2026.
# A GAME THE CONSOLE RUNS BY ITSELF TOUCHES NOTHING THE PLAYER OWNS. Until 0.3.13 the run that makes a new game's pictures ready was started like any other: at its end, or when the console was switched off in the middle, it wrote its own few seconds of play over
# the player's save, and a second write took the copy before it too. Here the kernel keeps the rule, whatever a game does: such a run sees every drive, /run and /sys read only and has no network (no score, no room, no order to the console's own doors). What it may
# write is a place in memory, begun as a copy of the save and the settings. That place belongs to this run alone and is gone with it, also when it is killed or the power goes. Only the graphics and program caches stay writable: they are what the run is for.
#   apart.sh <runtime folder> <games folder> <game> -- <node> ultra-run.mjs <game> [options]      the program starts with --state=<that place>. 97: this cannot be done here, and then NO game has been started
# R36_APART_KEEP: more folders that stay writable (tests). R36_APART_MB: the size of the place (64)
set -u; no() { echo "[apart] not started: $*" >&2; exit 97; }
if [ "${1:-}" != in ]; then for t in unshare mount findmnt ip; do command -v $t > /dev/null || no "no $t here"; done; unshare -m -n true 2>/dev/null || no 'this kernel or this user cannot'; exec unshare -m -n -- bash "$(readlink -f "$0")" in "$@"; no 'the kernel has no room apart'; fi
shift; RT=$1 SITE=$2 G=$3; shift 4; P=/run/r36-apart; mount --make-rprivate / || no 'the mounts are shared'; ip link set lo up 2>/dev/null
mkdir -p $P && mount -t tmpfs -o size=${R36_APART_MB:-64}m,mode=700 r36-apart $P && mkdir $P/state $P/tmp || no 'no place of its own'
for k in "${MESA_SHADER_CACHE_DIR:-}" "${NODE_COMPILE_CACHE:-}" ${R36_APART_KEEP:-}; do [ -n "$k" ] && [ -d "$k" ] && { mount --bind "$k" "$k" || no "$k"; KEEP="${KEEP:-} $k"; }; done
# everything else that can be written to, but for memory of its own: read only. Read back from the kernel, not believed
rw() { findmnt -rn -o TARGET,FSTYPE,OPTIONS | while read -r m t o; do case "$t" in proc|devtmpfs|devpts|mqueue|autofs) continue;; esac; case ",$o," in *,ro,*) continue;; esac; m=$(printf '%b' "$m"); for k in $P ${KEEP:-}; do [ "$m" = "$k" ] && continue 2; done; case "$m" in /dev|/dev/*) continue;; esac; printf '%s\n' "$m"; done; }
while read -r m; do f=; for k in nosuid nodev noexec noatime relatime nodiratime; do case ",$(findmnt -n -o OPTIONS --mountpoint "$m" | tail -1)," in *",$k,"*) f="$f,$k";; esac; done; mount -o "remount,bind,ro$f" none "$m" 2>/dev/null; done < <(rw)
left=$(rw | tr '\n' ' '); [ -z "$left" ] || no "still open: $left"
# the save as it is now, whichever player and whichever folder it is in; one that is too large for the place is left out, and the game starts as if new
S=$(cd "$RT" && "$1" --input-type=module -e 'const [rt, site, id] = process.argv.slice(1), P = await import(rt + "/settings/profiles.mjs"), O = await import(rt + "/ultra_onetile.mjs").catch(() => null), s = P.savesRoot(rt + "/state"); console.log(s + "/" + (O ? O.saveFolder(s, site, id) : id))' "$RT" "$SITE" "$G" 2>/dev/null)
[ -n "$S" ] || echo '[apart] whose save it is could not be told: it starts as if new'
if [ -n "$S" ] && [ -d "$S" ] && [ "$(du -sm "$S" | cut -f1)" -le $((${R36_APART_MB:-64} / 2)) ]; then cp -r "$S/." $P/state/ || no 'the save could not be copied'; fi
for f in "${ULTRA_SETTINGS:-$RT/state/settings.json}"; do [ ! -f "$f" ] || cp "$f" $P/settings.json; done; export ULTRA_SETTINGS=$P/settings.json TMPDIR=$P/tmp HOME=$P/tmp XDG_RUNTIME_DIR=$P/tmp
unset ULTRA_SAVES_ROOT ULTRA_ACCOUNT_FILE; cd "$RT" || no 'no runtime'; exec "$@" --state=$P/state
