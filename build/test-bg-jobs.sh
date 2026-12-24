#!/bin/bash
# Test for overlay/usr/local/lib/r36/bg.sh, shader-warm.sh beside it, panel_match.py's small reads, and launcher.mjs ending background jobs (19 Dec 2026).
# Checked-against: test-shader-warm.sh (the warm run alone; nothing about memory or two jobs at once).
#   NODE=<node 22> bash build/test-bg-jobs.sh     (exit 0 = all cases pass)
set -u; H=$(cd "$(dirname "$0")" && pwd); O=$H/r36s-image/overlay; B=$O/usr/local/lib/r36/bg.sh; T=$(mktemp -d "${TMPDIR:-/tmp}/bg-test.XXXXXX"); F=0; ok() { if eval "$2"; then echo "ok   $1"; else echo "FAIL $1"; F=1; fi; }
mem() { echo "MemAvailable:   $(( $1 * 1024 )) kB" > $T/mem.new; mv $T/mem.new $T/mem; }; export R36_BG_RUN=$T/run R36_BG_MEMINFO=$T/mem R36_BG_TICK=0.05 R36_BG_WAIT=0.1; mkdir -p $T/run; mem 600
cat > $T/job.sh <<'J'
#!/bin/bash
echo "start $1 $(date +%s%N)" >> $L; sleep 300 & echo $! > $L.child; sleep ${2:-0.5} & wait $!; kill $(cat $L.child); echo "end $1 $(date +%s%N)" >> $L; exit ${3:-0}
J
export L=$T/log; : > $L; bash $B a 100 bash $T/job.sh a 0.4 7 >/dev/null; ok "the command's own exit code" "[ $? = 7 ]"; ok 'its note is gone after' '[ -z "$(ls $T/run/r36-bg)" ]'
: > $L; bash $B a 100 bash $T/job.sh a & bash $B b 100 bash $T/job.sh b & wait; ok 'two jobs never overlap' '[ "$(cut -d" " -f1 $L | tr "\n" " ")" = "start end start end " ]'
: > $L; mem 200; timeout 1 bash $B a 350 bash $T/job.sh a; ok 'too little memory: it does not begin' '[ ! -s $L ]'; mem 600
: > $L; echo blackline > $T/run/r36-game; timeout 1 bash $B a 100 bash $T/job.sh a; ok 'a game is open: it does not begin' '[ ! -s $L ]'; rm -f $T/run/r36-game
: > $L; bash $B a 100 bash $T/job.sh a 0.8 > $T/out & P=$!; sleep 0.35; C=$(cat $L.child); echo x > $T/run/r36-game; sleep 0.4; ok 'a game starts: the job and everything it started end' '! kill -0 $C 2>/dev/null && ! grep -q end $L'; rm -f $T/run/r36-game; wait $P; ok 'the game is over: it runs again to its end' 'grep -q "^end" $L'
: > $L; bash $B a 100 bash $T/job.sh a 0.8 > $T/out & P=$!; sleep 0.35; mem 60; sleep 0.4; ok 'memory runs low: it ends' '! grep -q end $L'; mem 600; wait $P; ok 'and goes on again when there is room' 'grep -q "^end" $L'
# the launcher: a game's start ends what is running before the game's own program begins
mkdir -p $T/rt/pack $T/rt/games/g1 $T/rt/games/_home; cp $O/opt/r36/pack/*.mjs $T/rt/pack/; echo '{}' > $T/rt/games/g1/ultra-game.json; echo '{"home":true}' > $T/rt/games/_home/ultra-game.json; : > $T/rt/games/g1/index.html
cat > $T/rt/ultra-run.mjs <<'U'
import {appendFileSync, existsSync} from 'node:fs'; const id = process.argv.slice(2).find(a => !a.startsWith('-')); let alive = true; try { process.kill(+process.env.JOBPID, 0); } catch { alive = false; }
appendFileSync(process.env.T_OUT, id + ' job-alive=' + alive + ' game-note=' + existsSync(process.env.R36_BG_RUN + '/r36-game') + '\n'); setTimeout(() => {}, id === '_home' ? 4000 : 600); process.on('SIGTERM', () => process.exit(0));
U
setsid sleep 300 & J=$!; sleep 0.1; mkdir -p $T/run/r36-bg; echo "-$J" > $T/run/r36-bg/shaders; : > $T/l.txt; PORT=$((20000 + RANDOM % 20000))
( cd $T/rt && JOBPID=$J T_OUT=$T/l.txt ULTRA_LAUNCHER_PORT=$PORT timeout 8 ${NODE:-node} pack/launcher.mjs > $T/launch.txt 2>&1 ) & sleep 1.2; curl -s -m 2 "http://127.0.0.1:$PORT/start?game=g1" >/dev/null || python3 -c "import urllib.request;urllib.request.urlopen('http://127.0.0.1:$PORT/start?game=g1')"; wait $! 2>/dev/null
ok 'the menu leaves background jobs alone' 'grep -q "^_home job-alive=true game-note=false" $T/l.txt'; ok 'a game starts with them gone, and says it is open' 'grep -q "^g1 job-alive=false game-note=true" $T/l.txt'; ok 'back in the menu the note is gone' '[ "$(tail -1 $T/l.txt)" = "_home job-alive=false game-note=false" ]'
# the screen check: the same trees found as with one big read, across every 4 MB edge, in little memory
python3 - "$O/usr/local/lib/r36" $T <<'P' && ok 'the screen check finds every tree, in under 60 MB' true || ok 'the screen check finds every tree, in under 60 MB' false
import sys, os, struct, glob, resource; sys.path.insert(0, sys.argv[1]); import importlib, random
f = sys.argv[2] + '/mmcblk9p1'; tree = lambda n, k: b'\xd0\x0d\xfe\xed' + struct.pack('>I', n) + bytes([k]) * (n - 8); want = []
with open(f, 'wb') as o:
    o.truncate(130 << 20)
    for k, (at, n) in enumerate([(5000, 90000), ((4 << 20) - 2, 70000), ((8 << 20) - 60000, 1900000), ((12 << 20), 5000), ((50 << 20) - 1, 300000), ((127 << 20), 80000)]): o.seek(at); b = tree(n, k + 1); o.write(b); want.append(b)
import panel_match as m; m.glob.glob = lambda p: ['/x/mmcblk9'] if p.startswith('/sys') and 'p*' not in p else ['/x/mmcblk9p1']; ro = os.open; m.os = type('O', (), {**{k: getattr(os, k) for k in dir(os)}, 'open': staticmethod(lambda p, fl: ro(f, fl))})
got = list(m.sources()); mb = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024; print('    found', len(got), 'of', len(want), 'peak MB', round(mb)); sys.exit(0 if got == want and mb < 60 else 1)
P
kill $J 2>/dev/null; [ $F = 0 ] && echo "bg: all cases pass"; exit $F
