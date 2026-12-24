#!/bin/bash
# Test for build/r36s-image/overlay/usr/local/lib/r36/shader-warm.sh (0.3.8) on any Linux machine: fake games, power supplies and
# game runs. Proves: no run on battery under 50 % off the charger; each game warmed once; nothing again on a second pass; a changed
# game warmed again; a game started mid-run stops the warm run and the game is finished later; a Mesa change warms every game again.
# Usage: bash build/test-shader-warm.sh     (exit 0 = all cases pass)
set -u
SW=$(cd "$(dirname "$0")" && pwd)/r36s-image/overlay/usr/local/lib/r36/shader-warm.sh
T=$(mktemp -d "${TMPDIR:-/tmp}/shader-warm-test.XXXXXX"); F=0
ok() { if eval "$2"; then echo "ok   $1"; else echo "FAIL $1"; F=1; fi; }
mkdir -p $T/games/alpha $T/games/bravo $T/games/_home $T/ps/bat $T/ps/ac $T/mesa $T/rt/out/a64
for g in alpha bravo _home; do echo '{"test":{"prekeys":"wait:1 ENTER:0.15"}}' > $T/games/$g/ultra-game.json; done
echo Battery > $T/ps/bat/type; echo Mains > $T/ps/ac/type; echo 0 > $T/ps/ac/online; echo 40 > $T/ps/bat/capacity
: > $T/mesa/libgallium-26.0.4.so; : > $T/rt/ultra-run.mjs; echo a > $T/rt/ultra_webgl2.mjs; echo b > $T/rt/out/a64/ultra_native.node
cat > $T/fakerun.sh <<'R'
#!/bin/bash
echo "$1" >> "$T_LOG"; sleep "${T_RUNSECS:-0.2}"
R
chmod +x $T/fakerun.sh
export R36_BG_RUN=$T/run R36_SW_GAMES=$T/games R36_SW_STATE=$T/state R36_SW_PS=$T/ps R36_SW_RUN=$T/fakerun.sh R36_SW_POLL=0.2 R36_SW_TICK=0.1 R36_SW_RT=$T/rt R36_SW_MESA=$T/mesa T_LOG=$T/runs R36_SW_BUSY="[ -e $T/busy ]"
: > $T/runs
timeout 2 bash $SW > /dev/null 2>&1
ok 'battery 40 % off the charger: nothing runs' '[ ! -s $T/runs ]'
echo 60 > $T/ps/bat/capacity; timeout 10 bash $SW > /dev/null 2>&1
ok 'battery 60 %: both games warmed once, never the menu' '[ "$(sort $T/runs | tr "\n" " ")" = "alpha bravo " ]'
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
( sleep 0.3; touch $T/busy; sleep 1; rm -f $T/busy ) & T_RUNSECS=0.8 timeout 15 bash $SW > $T/out 2>&1
ok 'Mesa changed, on the charger: a game started mid-run stopped it and it went on after' 'grep -q "stopped for a game" $T/out && grep -q "all warm" $T/out'
ok 'after the stop both games still ended warm' '[ "$(bash $SW status)" = "{\"games\":2,\"warm\":2}" ]'
[ $F = 0 ] && echo "shader-warm: all cases pass"; exit $F
