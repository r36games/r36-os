#!/bin/bash
# Test for build/r36s-image/overlay/usr/local/lib/r36/shader-warm.sh (0.3.8) on any Linux machine: fake games, power supplies and
# game runs. Proves: no run on battery under 50 % off the charger; each game warmed once; nothing again on a second pass; a changed
# game warmed again; a game started mid-run stops the warm run and the game is finished later; a Mesa change warms every game again.
# Usage: bash build/test-shader-warm.sh     (exit 0 = all cases pass)
set -u
SW=$(cd "$(dirname "$0")" && pwd)/r36s-image/overlay/usr/local/lib/r36/shader-warm.sh
T=$(mktemp -d "${TMPDIR:-/tmp}/shader-warm-test.XXXXXX"); F=0
ok() { if eval "$2"; then echo "ok   $1"; else echo "FAIL $1"; F=1; fi; }
mkdir -p $T/games/alpha $T/games/bravo $T/games/_home $T/games/_playcheck $T/ps/bat $T/ps/ac $T/mesa $T/rt/out/a64
for g in alpha bravo _home _playcheck; do echo '{"test":{"prekeys":"wait:1 ENTER:0.15"}}' > $T/games/$g/ultra-game.json; done
echo Battery > $T/ps/bat/type; echo Mains > $T/ps/ac/type; echo 0 > $T/ps/ac/online; echo 40 > $T/ps/bat/capacity
: > $T/mesa/libgallium-26.0.4.so; : > $T/rt/ultra-run.mjs; echo a > $T/rt/ultra_webgl2.mjs; echo b > $T/rt/out/a64/ultra_native.node
cat > $T/fakerun.sh <<'R'
#!/bin/bash
echo "$1" >> "$T_LOG"; sleep "${T_RUNSECS:-0.2}"; [ "$1" != "${T_BAD:-}" ] || exit "$T_CODE"
R
chmod +x $T/fakerun.sh
export R36_BG_RUN=$T/run R36_SW_GAMES=$T/games R36_SW_STATE=$T/state R36_SW_PS=$T/ps R36_SW_RUN=$T/fakerun.sh R36_SW_POLL=0.2 R36_SW_TICK=0.1 R36_SW_RT=$T/rt R36_SW_MESA=$T/mesa T_LOG=$T/runs R36_SW_BUSY="[ -e $T/busy ]"
: > $T/runs
timeout 2 bash $SW > /dev/null 2>&1
ok 'battery 40 % off the charger: nothing runs' '[ ! -s $T/runs ]'
echo 60 > $T/ps/bat/capacity; timeout 10 bash $SW > /dev/null 2>&1
ok 'battery 60 %: both games warmed once, never the menu nor the play check (a folder that begins with _ is no game)' '[ "$(sort $T/runs | tr "\n" " ")" = "alpha bravo " ]'
: > $T/runs; timeout 10 bash $SW > /dev/null 2>&1
ok 'second pass: nothing again' '[ ! -s $T/runs ]'
ok 'status counts 2 of 2 warm' '[ "$(bash $SW status)" = "{\"games\":2,\"warm\":2}" ]'
echo '{"test":{"prekeys":"wait:2 ENTER:0.15"}}' > $T/games/bravo/ultra-game.json; timeout 10 bash $SW > /dev/null 2>&1
ok 'a changed game is warmed again, alone' '[ "$(cat $T/runs | tr "\n" " ")" = "bravo " ]'
# (0.3.12) what an update does: new dates on everything, another ultra-run.mjs. Nothing runs; then each of the three files that matter, changed
upd() { sleep 1.1; touch $T/games/*/* $T/mesa/* $T/rt/ultra_webgl2.mjs $T/rt/out/a64/ultra_native.node; echo "// $RANDOM$SECONDS" >> $T/rt/ultra-run.mjs; : > $T/runs; }
upd; timeout 10 bash $SW > /dev/null 2>&1
ok 'an update with the same driver, WebGL layer and addon (new dates, another ultra-run.mjs): no game runs again' '[ ! -s $T/runs ]'
for f in rt/ultra_webgl2.mjs rt/out/a64/ultra_native.node mesa/libgallium-26.0.4.so; do echo "x$SECONDS" >> $T/$f; : > $T/runs; timeout 10 bash $SW > /dev/null 2>&1; ok "$f changed: both games run again" '[ "$(sort $T/runs | tr "\n" " ")" = "alpha bravo " ]'; done
old() { { echo "key $(stat -c %Y.%s $T/mesa/libgallium-26.0.4.so $T/rt/ultra-run.mjs $T/rt/out/a64/ultra_native.node | tr '\n' ' ')"; for g in alpha; do echo "$g $(stat -c %Y.%s $T/games/$g/ultra-game.json | tr '\n' ' ')"; done; } > $T/state; rm -f $T/state.sum; : > $T/runs; }
old; echo "// new" >> $T/rt/ultra-run.mjs; timeout 10 bash $SW > /dev/null 2>&1
ok 'a list from before 0.3.12, same driver: the game that was done stays done, only the other runs' '[ "$(cat $T/runs | tr "\n" " ")" = "bravo " ]'
old; sleep 1.1; echo y >> $T/mesa/libgallium-26.0.4.so; timeout 10 bash $SW > /dev/null 2>&1
ok 'a list from before 0.3.12, another driver: both run' '[ "$(sort $T/runs | tr "\n" " ")" = "alpha bravo " ]'
echo z >> $T/mesa/libgallium-26.0.4.so; : > $T/runs; echo 30 > $T/ps/bat/capacity; echo 1 > $T/ps/ac/online
# (29 Dec 2026) the game begins once the warm run is seen to have begun. It used to begin 0.3 s after the script and end at 1.3 s: on a slow machine the first run starts later than that (5.0 s measured on a PC), so nothing was running to stop and the case failed with the script in order
( for i in $(seq 1 300); do [ -s $T/runs ] && break; sleep 0.1; done; touch $T/busy; sleep 1; rm -f $T/busy ) & T_RUNSECS=3 timeout 60 bash $SW > $T/out 2>&1
ok 'Mesa changed, on the charger: a game started mid-run stopped it and it went on after' 'grep -q "stopped for a game" $T/out && grep -q "all warm" $T/out'
ok 'after the stop both games still ended warm' '[ "$(bash $SW status)" = "{\"games\":2,\"warm\":2}" ]'
# (29 Dec 2026) an update is being written: the writer has its lock (slot.sh write). No game is made ready beside it, one that is being made ready is ended for it, and afterwards it goes on
export R36_OTHER_LOCK=$T/other.lock; : > $R36_OTHER_LOCK; echo "v$SECONDS" >> $T/mesa/libgallium-26.0.4.so; : > $T/runs; flock $R36_OTHER_LOCK sleep 5 & K=$!; sleep 0.3; timeout 60 bash $SW > $T/out 2>&1 & P=$!; sleep 3.5
ok 'an update is being written: no game is made ready' '[ ! -s $T/runs ]'; wait $K $P; ok 'and once it is over both are' '[ "$(sort $T/runs | tr "\n" " ")" = "alpha bravo " ] && grep -q "all warm" $T/out'
echo "u$SECONDS" >> $T/mesa/libgallium-26.0.4.so; : > $T/runs; ( for i in $(seq 1 300); do [ -s $T/runs ] && break; sleep 0.1; done; flock $R36_OTHER_LOCK bash -c "for i in {1..100}; do pgrep -f '/[f]akerun.sh' > $T/beside || break; sleep 0.1; done" ) & T_RUNSECS=3 timeout 60 bash $SW > $T/out 2>&1
ok 'a write that begins in the middle ends the run, nothing runs beside it, and both games are ready afterwards' 'grep -q "stopped for a game, an update being written" $T/out && [ ! -s $T/beside ] && [ "$(bash $SW status)" = "{\"games\":2,\"warm\":2}" ]'
# (26 Dec) a game that was not started at all (apart.sh: 97) is not noted as done; one that ran and failed is, as before
again() { echo "w$SECONDS$1" >> $T/mesa/libgallium-26.0.4.so; : > $T/runs; T_BAD=alpha T_CODE=$1 timeout 10 bash $SW > $T/out 2>&1; }
again 97; ok 'not started (97): not noted, the other game is still made ready, and it does not say all warm' '[ "$(bash $SW status)" = "{\"games\":2,\"warm\":1}" ] && [ "$(sort $T/runs | tr "\n" " ")" = "alpha bravo " ] && grep -q "1 left for the next start" $T/out && ! grep -q "all warm" $T/out'
ok 'and the menu no longer says it is getting ready' '[ ! -e $T/run/r36-getting-ready.json ]'
: > $T/runs; timeout 10 bash $SW > $T/out 2>&1; ok 'the next start runs that game alone, and then all are warm' '[ "$(cat $T/runs | tr "\n" " ")" = "alpha " ] && grep -q "all warm" $T/out'
again 1; : > $T/runs; timeout 10 bash $SW > /dev/null 2>&1; ok 'a game that ran and failed is not run again until it changes' '[ ! -s $T/runs ]'
# (29 Dec 2026) the console restarts into a new system in the middle of it, which nothing waits for any more (ultra_system.mjs updateMay): the job and its game end without a word, as at a power cut. What was done stays done, the game it was busy with
# begins again from its start, and no game's own files were touched. The state lies in the cache folder that bring-over.sh carries to the other side
echo "r$SECONDS" >> $T/mesa/libgallium-26.0.4.so; : > $T/runs; sum() { cat $T/games/*/* | cksum; }; WAS=$(sum); T_RUNSECS=3 bash $SW > $T/out 2>&1 & P=$!
for i in $(seq 1 200); do [ "$(wc -l < $T/runs)" -ge 2 ] && break; sleep 0.1; done; sleep 0.3; kill -9 $P $(cat $T/run/r36-bg/shaders) 2>/dev/null; wait $P 2>/dev/null
ok 'cut off in the second game: the first is noted as done, the second is not' '[ "$(cat $T/runs | tr "\n" " ")" = "alpha bravo " ] && [ "$(bash $SW status)" = "{\"games\":2,\"warm\":1}" ]'
ok 'and nothing in the games folder changed' '[ "$(sum)" = "$WAS" ]'
rm -f $T/run/r36-bg/shaders $T/run/r36-getting-ready.json $T/run/r36-bg.lock; : > $T/runs; timeout 15 bash $SW > $T/out 2>&1
ok 'the next start: the second game alone, from its beginning, and then all are warm' '[ "$(cat $T/runs | tr "\n" " ")" = "bravo " ] && grep -q "all warm" $T/out'
# (29 Dec 2026) a game is open (the launcher's note): not one program is started until it is gone, however hot or late it is; then the pass goes on
mkdir -p $T/bin; for c in cksum cat grep basename date flock pgrep tr sleep; do printf '#!/bin/bash\necho %s >> %s\nexec %s "$@"\n' $c $T/calls "$(command -v $c)" > $T/bin/$c; done; chmod +x $T/bin/*
echo "v$SECONDS" >> $T/mesa/libgallium-26.0.4.so; : > $T/runs; mkdir -p $T/run; echo alpha > $T/run/r36-game; : > $T/calls
PATH=$T/bin:$PATH R36_SW_ASIDE=0.2 timeout 20 bash $SW > $T/out 2>&1 & W=$!; sleep 3; N=$(wc -l < $T/calls); ok "a game is open: it stands still, programs started: $N" '[ $N = 0 ] && [ ! -s $T/runs ] && kill -0 $W'
rm -f $T/run/r36-game; wait $W; ok 'the game is gone: both games are made ready' 'grep -q "all warm" $T/out && [ "$(sort $T/runs | tr "\n" " ")" = "alpha bravo " ]'
echo "u$SECONDS" >> $T/mesa/libgallium-26.0.4.so; : > $T/runs; ( while ! [ -s $T/runs ]; do sleep 0.05; done; echo alpha > $T/run/r36-game; sleep 0.8; : > $T/calls; sleep 2; wc -l < $T/calls > $T/n; rm -f $T/run/r36-game ) &
PATH=$T/bin:$PATH R36_SW_ASIDE=0.2 T_RUNSECS=1 timeout 30 bash $SW > $T/out 2>&1; ok "a game opened in the middle: the pass is stopped, then stands still (programs started: $(cat $T/n)), then ends" 'grep -q "stopped for a game" $T/out && [ "$(cat $T/n)" = 0 ] && grep -q "all warm" $T/out'
[ $F = 0 ] && echo "shader-warm: all cases pass"; exit $F
