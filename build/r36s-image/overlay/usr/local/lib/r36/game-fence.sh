#!/bin/bash
# Checked-against: pack/launcher.mjs spawnGame (its only fence was unshare -n, for one kind of test run), factory/uf-jail.sh (docker, the build box only), r36-memguard.c and r36-keys.py (how they find a game). 24 Dec 2026.
# A FENCE ROUND A GAME'S PROGRAM, A FIRST STEP. Off unless the launcher is asked (R36_GAME_FENCE=1, or r36-game-fence.txt on BOOT of a test card).
# SHUT: other games' saves, writing the system, the runtime or any game's files, the disks, other programs, systemd and D-Bus (a way to run anything as root), /root, /home, BOOT, the developer runs' file, the kernel's settings.
#   game-fence.sh <node> [node options] <ultra-run.mjs> <game id> [options]      from the launcher, with FENCE_HERE (the runtime's folder), FENCE_SAVES (the folder of all saves), FENCE_SAVE (this game's), FENCE_GAME, FENCE_AFTER (the closing menu's process, or empty)
# Ends with 97 when it cannot be put up: then no game has been started. FENCE_READY is a file made the moment before the game's program takes over.
set -u; SELF=$(readlink -f "$0"); say() { echo "[fence] $*" >&2; }; no() { say "not put up: $*"; exit 97; }
if [ -z "${FENCE_IN:-}" ]; then
  for v in FENCE_HERE FENCE_SAVE FENCE_GAME; do [ -n "${!v:-}" ] || no "$v is not given"; done; for t in unshare setpriv mount findmnt; do command -v $t > /dev/null || no "no $t here"; done
  RUN=${FENCE_RUN:-/run}/r36-fence; export FENCE_CC=${FENCE_CACHE:-/var/cache/r36-game-code}/$FENCE_GAME; mkdir -p "$RUN" "$FENCE_SAVE" "$FENCE_CC" || no "no room for its folders"; export FENCE_READY=$RUN/ready.$$ FENCE_IN=1 FENCE_RUNDIR=$RUN; rm -f "$FENCE_READY"
  # THE MENU HAS GONE: inside, another program's number means nothing, so it is watched from here and said with a file
  if [ -n "${FENCE_AFTER:-}" ]; then export ULTRA_AFTER_GONE=$RUN/gone.$$; rm -f "$ULTRA_AFTER_GONE"; A=$FENCE_AFTER; ( while kill -0 "$A" 2>/dev/null; do sleep .01; done; : > "$ULTRA_AFTER_GONE" ) & fi
  W=(); [ "$(id -u)" = 0 ] || W=(-Ur)   # (tests, as a plain user)
  # (killed by force, this script takes unshare with it, and unshare takes the game: a parent's death is a signal to the child)
  setpriv --pdeathsig KILL -- unshare ${W[@]+"${W[@]}"} -m -p -f --kill-child=KILL -- bash "$SELF" "$@" & U=$!
  kids() { cat /proc/$U/task/$U/children 2>/dev/null; }; X=0; trap 'X=1; k=$(kids); [ -z "$k" ] || kill -TERM $k 2>/dev/null' TERM INT   # (unshare keeps "stop" to itself: handed on, so the game saves and ends)
  while :; do wait $U; r=$?; kill -0 $U 2>/dev/null || break; done; [ -e "$FENCE_READY" ] || [ $X = 1 ] || r=97; rm -f "$FENCE_READY" "$RUN/gone.$$"; exit $r
fi
trap 'exit 143' TERM INT; mount --make-rprivate / || no "the mounts are shared"
flags() { local o; o=$(findmnt -n -o OPTIONS --target "$1" 2>/dev/null | tail -1); for k in nosuid nodev noexec noatime relatime nodiratime; do case ",$o," in *",$k,"*) printf ',%s' $k;; esac; done; }
ro() { mount -o "remount,bind,ro$(flags "$1")" none "$1" 2>/dev/null; }   # ("none": else mount looks the place up in fstab and wants its disk, hidden by now)
hide() { [ -e "$1" ] || return 0; if [ -d "$1" ]; then mount -t tmpfs -o size=64k,mode=755,ro fence "$1" 2>/dev/null; else mount --bind /dev/null "$1" 2>/dev/null; fi || no "could not hide $1"; }
# what is written stays as it is: a place of its own, taken before everything else turns read only
KEEP=("$FENCE_HERE/state" "$FENCE_SAVE" /tmp /run /var/lib/r36 /var/cache/r36-mesa /games/Screenshots "$FENCE_CC"); for f in ${FENCE_KEEP:-}; do KEEP+=("$f"); done
mkdir -p "$FENCE_HERE/state"; echo 800 > /proc/self/oom_score_adj 2>/dev/null   # (out of memory, the game goes first; written with root's rights, so the game cannot take it back)
# STEP 3, when the launcher gives a door: the state folder the game sees is a copy without the account's key or the PIN, and of the doors it sees its own only
if [ -n "${FENCE_VIEW:-}" ]; then VOWN=$FENCE_RUNDIR/view.$BASHPID; DOWN=$FENCE_RUNDIR/door.$BASHPID; mkdir -p "$VOWN" "$DOWN"; mount --bind "$FENCE_VIEW" "$VOWN" && mount --bind "$FENCE_DOOR" "$DOWN" || no "its door"
  mount --bind "$VOWN" "$FENCE_HERE/state" || no "the state folder stays open"; for h in "$FENCE_VIEWS" "$FENCE_WAS" "$FENCE_MARKS"; do hide "$h"; done; mount -t tmpfs -o size=64k,mode=755 fence-doors "$FENCE_DOORS" || no "the other doors stay open"; mkdir -p "$FENCE_DOOR"
  mount --bind "$DOWN" "$FENCE_DOOR" && mount -o remount,bind,ro none "$FENCE_DOOR" && mount -o remount,ro none "$FENCE_DOORS" || no "its own door"; umount "$VOWN"; umount "$DOWN"; fi
OWN=$FENCE_RUNDIR/own.$BASHPID; mkdir -p "$OWN"; mount --bind "$FENCE_SAVE" "$OWN" || no "its save folder"
for k in "${KEEP[@]}"; do [ -d "$k" ] && { mount --rbind "$k" "$k" || no "$k"; }; done
# /dev: graphics, pads, sound, the screen's terminals and the harmless ones. No disks, no memory, no kernel log
D=$FENCE_RUNDIR/dev.$BASHPID; mkdir -p "$D"; mount -t tmpfs -o size=1m,mode=755 fence-dev "$D" || no "/dev"; for d in /dev/{null,zero,full,random,urandom,tty} /dev/tty[0-9] /dev/fb0; do [ -e "$d" ] || continue; : > "$D/${d##*/}"; mount --bind "$d" "$D/${d##*/}" 2>/dev/null; done
for d in dri input snd pts; do [ -d /dev/$d ] || continue; mkdir "$D/$d"; mount --rbind /dev/$d "$D/$d" || no "/dev/$d"; done; mkdir "$D/shm"; mount -t tmpfs -o size=64m,mode=1777 shm "$D/shm"; ln -s /proc/self/fd "$D/fd"; mount --rbind "$D" /dev || no "/dev"
# the whole tree turns read only, but for what was kept
while read -r m; do m=$(printf '%b' "$m"); for k in "${KEEP[@]}" /dev "$OWN" "$D"; do case "$m/" in "$k"/*) continue 2;; esac; done; ro "$m" || case "$m" in /proc*|/sys*|/games*|"$FENCE_HERE"*|/) [ "$m" = "$(findmnt -n -o TARGET --target "$m" | tail -1)" ] && case ",$(findmnt -n -o OPTIONS --target "$m" | tail -1)," in *,ro,*) ;; *) no "$m stays open for writing";; esac;; esac; done < <(awk '{print $5}' /proc/self/mountinfo | sort -u)
# the few knobs in /sys the console's own card turns while a game is open; everything else there is read only
KNOBS=(/sys/class/leds/*); [ -n "${FENCE_VIEW:-}" ] || KNOBS+=(/sys/class/backlight/*); for s in "${KNOBS[@]}"; do t=$(readlink -f "$s" 2>/dev/null) && [ -d "$t" ] && { mount --bind "$t" "$t" && mount -o "remount,bind,rw$(flags "$t")" none "$t"; } 2>/dev/null; done; for s in /sys/power/state /sys/devices/system/cpu/cpufreq/policy0/scaling_max_freq; do [ "$s" != /sys/power/state ] || [ -z "${FENCE_VIEW:-}" ] || continue; [ -e "$s" ] && { mount --bind "$s" "$s" && mount -o "remount,bind,rw$(flags "$s")" none "$s"; } 2>/dev/null; done
# hidden: the saves of every other game (this one's own is put back), the system's ways in, private folders, developer runs, the test runtimes' list
if [ -n "${FENCE_SAVES:-}" ] && [ -d "$FENCE_SAVES" ]; then case "$FENCE_SAVE/" in "$FENCE_SAVES"/?*) ;; *) no "the save folder is not among the saves";; esac
  R=${FENCE_SAVE#"$FENCE_SAVES"/}; mount -t tmpfs -o size=1m,mode=755 fence-saves "$FENCE_SAVES" || no "could not hide the other saves"; mkdir -p "$FENCE_SAVE"; mount --bind "$OWN" "$FENCE_SAVE" || no "its own save folder"; mount -o remount,ro none "$FENCE_SAVES" || no "the covered saves stay open"; fi
for h in /root /home /boot /run/systemd /run/dbus /run/r36-link/dev /run/r36-link/test-runtimes.json /run/r36-bg /etc/shadow /etc/shadow- /etc/ssh /var/lib/systemd ${FENCE_HIDE:-}; do hide "$h"; done
[ ! -x /usr/bin/systemctl ] || [ ! -e "${FENCE_SYSTEMCTL:-/usr/local/lib/r36/fence-systemctl.sh}" ] || mount --bind "${FENCE_SYSTEMCTL:-/usr/local/lib/r36/fence-systemctl.sh}" /usr/bin/systemctl   # (power off asks the launcher)
mount -t proc proc /proc || no "/proc"; for p in /proc/sys /proc/sysrq-trigger /proc/irq /proc/bus; do [ -e $p ] && { mount --bind $p $p && ro $p; } || [ ! -e $p ] || no "$p stays open"; done
umount "$OWN" 2>/dev/null; umount -l "$D" 2>/dev/null
# its own code cache: one shared with the menu could carry a game's code into the menu
export NODE_COMPILE_CACHE=$FENCE_CC HOME=/tmp; unset FENCE_MARKS FENCE_VIEW FENCE_VIEWS FENCE_DOOR FENCE_DOORS FENCE_WAS FENCE_IN FENCE_CC FENCE_CACHE FENCE_HERE FENCE_SAVES FENCE_RUNDIR FENCE_KEEP FENCE_HIDE
cd "$(dirname "$(for a in "$@"; do case "$a" in */ultra-run.mjs) echo "$a"; break;; esac; done)")" || no "no runtime"
: > "$FENCE_READY" || no "could not say it is ready"; unset FENCE_READY; say "up for $FENCE_GAME"; unset FENCE_GAME FENCE_SAVE FENCE_AFTER
# (this shell stays as the fence's first process and the game is its child: a first process ignores its own abort, and a crash would not end it)
setpriv --no-new-privs --bounding-set=-all,+sys_nice --inh-caps=-all,+sys_nice -- "$@" & G=$!; trap 'kill -TERM $G 2>/dev/null' TERM INT
while :; do wait $G; r=$?; kill -0 $G 2>/dev/null || exit $r; done
