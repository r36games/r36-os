#!/bin/bash
# Checked-against: r36-landing.c, ultra-splash.c (its own code paced into memory, R36_BEAT), pretend-sound.c (a sound device on the real clock that writes down when sound is heard), splash-sound-test.sh (the script this replaced: it never looked at the film)
# THE LANDING AND ITS SOUND TOGETHER, or no sound at all (0.3.10). Fails when they are more than 80 ms apart.
#   bash build/test-landing-sound.sh        needs docker (debian:trixie); about a minute
#   LANDING_IMAGE=r36-landing-test:trixie   (22 Dec 2026) an image made by build/landing-test-image.sh: debian:trixie with the same three packages already in it.
#   The compiler was fetched inside the release check's 200 s: on a slow line (0.4 MB a second that day) the download alone took longer and the check failed
#   with every case passing. With the image the test is the same compile and the same cases; without the variable nothing changes.
#   (29 Dec 2026) the Raspberry Pi's own program, made from the same source and its patch, against a card of its own: a queue of 4080 frames, no controls, one that stands still or is gone, one that never opens.
#   bash build/test-landing-sound.sh rpi4   that program through the consoles' cases too (a second minute)
set -u; H=$(cd "$(dirname "$0")" && pwd); D=$(dirname "$H")/devices
if [ "${IN:-}" != 1 ]; then PI=$(mktemp -d); patch -s -o $PI/landing.c "$H/r36s-image/r36-landing.c" "$D/rpi4/src/r36-landing-no-mixer.patch" || { echo "FAIL the Raspberry Pi's patch does not go onto r36-landing.c"; exit 1; }
  docker run --rm -e IN=1 -v "$H":/s/build:ro -v "$D":/s/devices:ro -v $PI:/s/pi:ro "${LANDING_IMAGE:-debian:trixie}" bash /s/build/test-landing-sound.sh "$@"; r=$?; rm -f $PI/landing.c; rmdir $PI; exit $r; fi
S=/s/build/r36s-image; T=$(mktemp -d); bad=0; { command -v gcc > /dev/null 2>&1 && [ -e /usr/include/alsa/asoundlib.h ]; } || (apt-get -qq update && apt-get -qq install -y --no-install-recommends gcc libc6-dev libasound2-dev) > /dev/null 2>&1 || { echo "no compiler"; exit 1; }; echo "compiler: $(gcc --version | head -1)"
gcc -O2 -Wall -Wno-misleading-indentation -o $T/film $S/ultra-splash.c -lm && gcc -O2 -w -shared -fPIC -o $T/libasound.so.2 $S/pretend-sound.c && gcc -O2 -Wall -Wno-misleading-indentation -Werror -o $T/r36-landing $S/r36-landing.c $T/libasound.so.2 -lm && gcc -O2 -Wall -Wno-misleading-indentation -Werror -o $T/r36-landing-pi /s/pi/landing.c $T/libasound.so.2 -lm || { echo "FAIL does not compile"; exit 1; }; P=$T/r36-landing
mkdir -p $T/film-d; cp /s/devices/r36s/overlay/opt/r36/splash/splash-640x480.r36v $T/film-d/; W=$(find /s/devices /s/build -name landing.wav | head -1); cp "$W" $T/film-d/landing.wav
# when the first sample that can be heard comes in the file itself, read here and not by the program
AT=$(grep -abo data $T/film-d/landing.wav | head -1 | cut -d: -f1); FIRST=$(od -An -v -t d2 -w4 -j $((AT + 8)) $T/film-d/landing.wav | awk '{a=$1<0?-$1:$1; b=$2<0?-$2:$2; if (a>=300||b>=300) {printf "%.5f", (NR-1)/48000; exit}}')
awk -v f="$FIRST" 'BEGIN{exit !(f > .2 && f < .8)}' || { echo "FAIL the sound file's first sound at '$FIRST' s is not where the build puts it"; exit 1; }; echo "the file's first sound that can be heard: $FIRST s in"
new() { R=$T/$1; mkdir -p $R/dev/snd $R/run $R/var/lib/r36 $R/opt/r36/state $R/etc/r36 $R/proc/device-tree; : > $R/dev/snd/pcmC0D0p; cp $S/overlay/etc/r36/boards.json $R/etc/r36/; printf 'R36 Ultra\0' > $R/proc/device-tree/model; echo '{"volume": 50}' > $R/var/lib/r36/keys.json; }
# go NAME WANT(together|none|any) [ENV...]: one run of the film; the gap is the device's own note less the film's own note
go() { local n=$1 want=$2; shift 2; env LD_LIBRARY_PATH=$T R36_ROOT=$R SND_OUT=$R/heard R36_BEAT=1 R36_LANDING=$P ULTRA_SPLASH_DIR=$T/film-d "$@" $T/film test 640x480 > $R/film.txt 2>&1
  for i in $(seq 1 300); do pidof $P > /dev/null || break; sleep .02; done; local P H2 G; P=$(awk '/^landing picture at/{print $4}' $R/film.txt); H2=$(awk '/^heard at/{print $3}' $R/heard 2>/dev/null); G=$(awk -v h="${H2:-0}" -v p="${P:-0}" -v f=$FIRST 'BEGIN{printf "%.0f", (h-f-p)*1000}')
  if [ -z "$P" ]; then echo "FAIL $n: the film showed no landing"; bad=1; elif [ $want = none ]; then [ -z "$H2" ] && echo "ok   $n: no sound ($(cat $R/run/r36-landing))" || { echo "FAIL $n: a sound was heard, $G ms after the landing"; bad=1; }
  elif [ $want = any ]; then echo "     $n: $(cat $R/run/r36-landing)"; elif [ -z "$H2" ]; then echo "FAIL $n: nothing was heard: $(cat $R/run/r36-landing)"; bad=1; elif [ ${G#-} -le 80 ]; then echo "ok   $n: $G ms apart by the device's own note; the start report says: $(cat $R/run/r36-landing)"; else echo "FAIL $n: $G ms apart"; bad=1; fi; }
has() { grep -qE "$1" $R/heard && echo "ok   $2" || { echo "FAIL $2: $(tr '\n' '|' < $R/heard)"; bad=1; }; }
quiet() { awk '/^level/{l=$2} /^path/{if ($5 != 0) x=1} /^heard/{if ($5 != l || l == 0 || l == 255) x=1} END{exit x}' $R/heard && echo "ok   $1: the path switched at level 0, the sound at the player's own level" || { echo "FAIL $1: $(tr '\n' '|' < $R/heard)"; bad=1; }; }
[ "${1:-}" != rpi4 ] || { P=$T/r36-landing-pi; echo "the Raspberry Pi's program, the consoles' cases:"; }
new cold; go "a cold start" together; has "^path SPK" "the Ultra's speaker"; has "^level 179" "volume 50 is level 70 %"; quiet "a cold start"
new first; unlink $R/var/lib/r36/keys.json; for i in 1 2 3 4 5 6; do (timeout 8 sh -c 'while :; do :; done' &) ; done; go "a first start: nothing saved yet, the processor busy" together SND_SLOW_MS=400; quiet "a first start"; sleep 4
new phones; go "headphones in" together R36_HEADPHONES=1; has "^path HP" "to the headphones"; ! grep -q "^speaker 1" $R/heard && echo "ok   the speaker stays off" || { echo "FAIL the speaker came on"; bad=1; }
new muted; echo '{"sound.mute": true}' > $R/opt/r36/state/settings.json; go "muted" none; [ ! -s $R/heard ] && echo "ok   the sound chip is not touched" || { echo "FAIL muted, yet: $(cat $R/heard)"; bad=1; }
new zero; echo '{"volume": 0}' > $R/var/lib/r36/keys.json; go "volume 0" none
new late; go "the device slow, ready just after the landing: only the quiet first part is passed over" together SND_SLOW_MS=1800
new toolate; go "the device ready a second too late" none SND_SLOW_MS=2900
new retry; go "the device rejected the first audible block and missed the beat" none SND_RETRY_MS=250
has "^retry at " "the first audible write was rejected"
grep -q '^silent: the speaker was ready too late' $R/run/r36-landing || { echo "FAIL a rejected write counted as heard"; bad=1; }
new short; head -c $((AT + 16)) $T/film-d/landing.wav > $T/short.wav
env LD_LIBRARY_PATH=$T R36_ROOT=$R SND_OUT=$R/heard $P $T/short.wav < /dev/null
grep -q '^silent: the sound file is not whole' $R/run/r36-landing && [ ! -s $R/heard ] || { echo "FAIL a truncated file reached the sound device"; bad=1; }
new cut; go "the stream cut before the landing" together SND_CUT_AT=1.0
new cut2; go "the stream cut in the quiet first part" together SND_CUT_AT=1.75
new nocard; unlink $R/dev/snd/pcmC0D0p; (sleep 1; : > $R/dev/snd/pcmC0D0p) & go "the card comes a second late" together
new swap; printf 'Game Console R36S\0' > $R/proc/device-tree/model; go "the genuine R36S, whose two ways are swapped" together; has "^path HP" "its speaker is on the other way"
new stale; echo '{"speaker": "HP", "headphones": "SPK", "volume": 70}' > $R/var/lib/r36/audio.json; go "what the last start used comes before the list" together; has "^path HP" "the last start's way"
# ---- a card of its own (29 Dec 2026). The sound file of these cases says in every sample how many ms it is into the file, so the device can tell that sound and picture are together all the way, and not at the first sample alone
P=$T/r36-landing-pi; echo "the Raspberry Pi's program, a card of its own:"; mkdir $T/film-m; cp $T/film-d/splash-640x480.r36v $T/film-m/
perl -e 'my $n = 139200; my $f = int($ARGV[0] * 48000 + .5); print pack("a4Va4a4VvvVVvva4V", "RIFF", 36 + $n * 4, "WAVE", "fmt ", 16, 1, 2, 48000, 192000, 4, 16, "data", $n * 4); for my $i (0 .. $n - 1) { my $m = $i < $f ? 0 : 1000 + int($i / 48); print pack("s<s<", $m, $m ? 1000 : 0) }' $FIRST > $T/film-m/landing.wav
own() { local n=$1 w=$2; shift 2; go "$n" $w ULTRA_SPLASH_DIR=$T/film-m SND_QUEUE=4080 SND_NO_MIXER=1 SND_MARKS=1 "$@"; }
# step NAME LONGEST: every mark within 20 ms of the film, heard to the end, and never silent for longer than LONGEST ms after a stop
step() { awk -v n="$1" -v m="$2" -v p="$(awk '/^landing picture at/{print $4}' $R/film.txt)" '/^mark/{d = ($4 - p) * 1000 - $2; if (d < 0) d = -d; if (d > w) w = d; c++; e = $2; if (s) { g = ($4 - s) * 1000; if (g > q) q = g; s = 0 } } /^(still|gone)/{ if ($3 > p + .4) s = $3; k++ }
  END{ ok = c > 20 && w <= 20 && e > 2800 && q <= m; printf "%s %s: %d marks, at most %.0f ms from the film, the last %.0f ms into the sound, %d stops, silent for %.0f ms at most\n", ok ? "ok  " : "FAIL", n, c, w, e, k, q; exit !ok }' $R/heard || bad=1; }
new own; own "HDMI: a queue of 4080 frames that begins when it is full" together; step "in step to the end" 0
new still; own "it stands still in the middle of the sound (the screen takes a new mode)" together SND_STILL_AT=2.9; step "opened again and on where the film is" 400; grep -q "opened again: 1," $R/run/r36-landing || { echo "FAIL the start report does not say so: $(cat $R/run/r36-landing)"; bad=1; }
new gone; own "it is gone before the landing and twice after, closed for 0.2 s each time" together SND_GONE_AT=0.6,2.6,3.4 SND_SHUT_MS=200; step "and again, as often as needed" 450
new early; own "it stands still from before the landing until after the beat" any SND_STILL_AT=1.6 SND_SHUT_MS=700; step "the rest is heard, in step" 0
new never; own "no screen: the device never opens" none SND_NEVER=1; grep -q "^silent: the sound device did not open" $R/run/r36-landing || { echo "FAIL it says: $(cat $R/run/r36-landing)"; bad=1; }
A=$(sha256sum < /s/pi/landing.c | cut -c1-64); if [ ! -e /s/devices/rpi4/overlay/usr/local/bin/r36-landing ]; then echo "--   the Raspberry Pi's program is not built here (devices/rpi4/README.md)"; else grep -qa "r36-landing made from $A" /s/devices/rpi4/overlay/usr/local/bin/r36-landing && echo "ok   the program in the Raspberry Pi's overlay is made from this source" || { echo "FAIL the program in the Raspberry Pi's overlay is not made from this source (${A:0:12})"; bad=1; }; fi
[ $bad = 0 ] && echo "landing sound: passed" || echo "landing sound: FAILED"; exit $bad
