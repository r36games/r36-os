#!/bin/bash
# bring-over.sh on two folders in place of the sides: what the player did after an update was written comes along, whole or not at all; the old side is never changed. Linux; each case has its own new folder. 25 Dec 2026
set -u; export LC_ALL=C; H=$(cd "$(dirname "$0")" && pwd); B=$H/overlay/usr/local/lib/r36/bring-over.sh; TOP=$(mktemp -d); fail=0; i=0
ok() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: $2, not $3"; fail=1; fi; }
G=opt/r36/games ST=opt/r36/state V=var/lib/r36
side() { # a system as slot.sh write finds it
  mkdir -p $1/$G/_home $1/$G/surf/a $1/$G/golf $1/$ST/surf $1/$V $1/etc/r36 $1/opt/r36-store; echo menu1 > $1/$G/_home/home.mjs; head -c 300000 /dev/urandom > $1/$G/surf/a/m.bin; echo golf > "$1/$G/golf/a file é.txt"
  echo '{"volume":5}' > $1/$ST/settings.json; echo save1 > $1/$ST/surf/save.json; echo home-wifi > $1/$V/wpa.conf; echo good > $1/$V/slot-log.txt; ln -s /usr/share/zoneinfo/Etc/UTC $1/etc/localtime; echo 1 > $1/etc/r36/version; echo '{}' > $1/opt/r36-store/installed.json; }
new() { i=$((i + 1)); W=$TOP/$i; mkdir -p $W/gone; o=$W/old n=$W/new; side $o; cp -a $o $n; echo menu2 > $n/$G/_home/home.mjs; echo 2 > $n/etc/r36/version; echo trial > $n/$V/slot-log.txt; }   # (the update's own files over the copy)
sum() { ( cd $1 && find . -printf '%y %m %s %T@ %l %p\n' | sort; cd $1 && find . -type f -print0 | sort -z | xargs -0 cat ) | sha256sum; }
run() { local a; a=$(sum $o); env R36_BR_ID=${ID:-u$i} R36_BR_OLD=$o R36_BR_NEW=$n R36_BR_TMP=$W/t R36_BR_WHY=$W/why "$@" bash $B > $W/log 2>&1; r=$?; ok "  the old side is as it was" "$(sum $o)" "$a"; }

new; run; ok "nothing happened since: done" $r 0; ok "  the menu is the new one" "$(cat $n/$G/_home/home.mjs)" menu2
ID=other; run; ok "  a side written again is looked at again" "$r $(cat $n/$V/bring-done)" "0 other"; ID=
new; mkdir -p $o/$G/duck/x; echo d > $o/$G/duck/x/d; echo '{"volume":9}' > $o/$ST/settings.json; echo save2-longer > $o/$ST/surf/save.json; mv $o/$G/golf $W/gone/; echo cafe >> $o/$V/wpa.conf; ln -sfn /usr/share/zoneinfo/Australia/Sydney $o/etc/localtime; echo old >> $o/$V/slot-log.txt; echo x > $o/$G/_home/log
run; ok "a game, a setting, a save, a removed game, Wi-Fi, the time zone" $r 0
ok "  the added game is there" "$(cat $n/$G/duck/x/d)" d; ok "  the setting" "$(cat $n/$ST/settings.json)" '{"volume":9}'; ok "  the save" "$(cat $n/$ST/surf/save.json)" save2-longer; ok "  the removed game does not come back" "$(ls $n/$G | tr '\n' ' ')" "_home duck surf "
ok "  Wi-Fi" "$(tail -1 $n/$V/wpa.conf)" cafe; ok "  the time zone" "$(readlink $n/etc/localtime)" /usr/share/zoneinfo/Australia/Sydney; ok "  the system's own stays new" "$(cat $n/$G/_home/home.mjs) $(cat $n/etc/r36/version) $(cat $n/$V/slot-log.txt) $(ls $n/$G/_home)" "menu2 2 trial home.mjs"
echo mine > $n/$ST/settings.json; run; ok "the menu started again in the same start: nothing is taken back" "$r $(cat $n/$ST/settings.json)" "0 mine"
new; mv $o/$G/golf $W/gone/; echo now-a-file > $o/$G/golf; mv $o/$ST/settings.json $W/gone/; mkdir $o/$ST/settings.json; run; ok "a folder became a file, a file a folder" "$r $(cat $n/$G/golf) $(ls -d $n/$ST/settings.json/)" "0 now-a-file $n/$ST/settings.json/"
new; chmod 700 $o/$ST/surf; run; ok "only the rights of a folder" "$r $(stat -c %a $n/$ST/surf) $(cat $n/$ST/surf/save.json)" "0 700 save1"
new; mkdir $o/$G/big; head -c 5000000 /dev/urandom > $o/$G/big/b; b=$(sum $n); run R36_BR_FREE=36000000; ok "a card nearly full: no, and says why" "$r $(cat $W/why)" "1 room"; ok "  nothing was touched" "$(sum $n)" "$b"; run; ok "  with room, the next time: whole" "$r $(ls $W/why 2>/dev/null | wc -l) $(cmp $o/$G/big/b $n/$G/big/b && echo same)" "0 0 same"
new; echo x > $o/$ST/n.json; mkdir $W/bin; printf '#!/bin/bash\ncase " $* " in *" -xpf "*) cat > /dev/null; exit 0;; esac; exec /usr/bin/tar "$@"\n' > $W/bin/tar; chmod +x $W/bin/tar; run PATH=$W/bin:$PATH; ok "a copy that does nothing and says nothing is found out" "$r $(cat $W/why)" "1 copy"
new; mv $o/$ST $W/gone/; run; ok "an old side that is not whole: nothing is taken away" "$r $(cat $n/$ST/surf/save.json)" "1 save1"
new; C=var/cache/r36-mesa; mkdir -p $o/$C/ab $n/$C/ab; echo old > $n/$C/ab/x; touch -d '-1 day' $n/$C/ab/x; echo new > $o/$C/ab/x; echo golf-warm > $o/$C/warm.state; echo own > $n/$C/mine; run R36_BR_FREE=900000000; ok "games made ready while the update waited stay ready" "$r $(cat $n/$C/ab/x $n/$C/warm.state $n/$C/mine | tr '\n' ' ')" "0 new golf-warm own "
new; mkdir -p $o/$C; echo a > $o/$C/warm.state; echo k > $o/$ST/k.json; run R36_BR_FREE=100000000; ok "  with little room they are left out, and nothing else is" "$r $(ls $n/$C 2>/dev/null | wc -l) $(cat $n/$ST/k.json)" "0 0 k"
# ---- ahead of the restart, by the side in use
runa() { env R36_BR_ID=${ID:-u$i} R36_BR_OLD=$o R36_BR_NEW=$n R36_BR_TMP=$W/t R36_BR_WHY=$W/why "$@" bash $B ahead > $W/log 2>&1; r=$?; }
new; mkdir -p $o/$G/duck; head -c 9000000 /dev/urandom > $o/$G/duck/d; mv $o/$G/golf $W/gone/; runa; ok "ahead: a game added, one removed" "$r $(ls $n/$G | tr '\n' ' ')" "0 _home duck surf "; ok "  it leaves no note: the new side looks again" "$(ls $n/$V/bring-done 2>/dev/null | wc -l)" 0
P=$(sed -n 's/^pct \([0-9]*\) keep$/\1/p' $W/log | tr '\n' ' '); ok "  the numbers only go up, and end at 100" "$(tr ' ' '\n' <<< "$P" | grep . | sort -n | uniq | tr '\n' ' ')" "$P"; ok "  they move while it copies" "$([ $(wc -w <<< "$P") -ge 8 ] && echo yes) ${P##*95 }" "yes 100 "
echo later > $o/$ST/surf/save.json; run; ok "  the new side brings the last of it" "$r $(cat $n/$ST/surf/save.json) $(grep -c 'pct 100' $W/log)" "0 later 1"
new; mkdir $o/$G/big; head -c 5000000 /dev/urandom > $o/$G/big/b; b=$(sum $n); runa R36_BR_FREE=36000000; ok "ahead: no room says how much is missing, and nothing was touched" "$r $(tail -1 $W/log) $(sum $n)" "1 room $((5005312 + 33554433 - 36000000)) $b"; ok "  no note on BOOT for it" "$(ls $W/why 2>/dev/null | wc -l)" 0
new; echo x > $o/$ST/n.json; mkdir $W/bin; printf '#!/bin/bash\ncase " $* " in *" -xpf "*) cat > /dev/null; exit 0;; esac; exec /usr/bin/tar "$@"\n' > $W/bin/tar; chmod +x $W/bin/tar; touch -d '-1 hour' $o/$ST/n.json; runa PATH=$W/bin:$PATH; ok "ahead: a copy that does nothing is found out before the restart" "$r $(tail -1 $W/log)" "1 copy"
echo "(the folders are left in $TOP)"; [ $fail = 0 ] && echo "bring-over: all passed"; exit $fail
