#!/bin/bash
# Checked-against: hand-back.sh, card-from-source.sh step 4 (the only caller). 25 Dec 2026.
# ONE BUILD'S FOLDER GOES BACK TO THE PERSON WHO BUILT IT, and nothing else does: not what a link in it points at, not the folder beside it. Needs no root: a pretend chown writes down what it is given, and the rights are really set.
#   bash build/test-hand-back.sh
set -u; H=$(cd "$(dirname "$0")" && pwd); W=$(realpath "$(mktemp -d)"); bad=0; ok() { echo "ok   $*"; }; fail() { echo "FAIL $*"; bad=1; }
mkdir -p $W/bin $W/work/card-1/croot/etc $W/work/card-1/build/wk/work $W/work/card-2 $W/work/cache $W/other; echo mine > $W/other/file; echo x > "$W/work/card-1/croot/etc/a name with a space"; echo x > $W/work/card-2/x
ln -s $W/other $W/work/card-1/out-dir; ln -s $W/other/file $W/work/card-1/croot/etc/out-file; ln -s ../../card-2 $W/work/card-1/croot/beside; ln -s /nowhere $W/work/card-1/dead
chmod 000 $W/work/card-1/build/wk/work; chmod 500 $W/work/card-1/croot; chmod 500 $W/other
B=$(command -v bash); printf '#!%s\nprintf "%%s\\n" "$@" >> %s/given\n' "$B" $W > $W/bin/chown; chmod +x $W/bin/chown
go() { : > $W/given; PATH=$W/bin:$PATH bash $H/hand-back.sh "$@" 2> $W/err; }
go $W/work/card-1 1000:1000 || fail "it stopped: $(cat $W/err)"
[ "$(head -1 $W/given)" = -h ] && ok "a link is changed, not what it points at (-h)" || fail "chown without -h"
[ "$(sed -n 2p $W/given)" = 1000:1000 ] && ok "to the person who built" || fail "to: $(sed -n 2p $W/given)"
x=$(sed '1,2d' $W/given | grep -vE '^(-h|1000:1000)$' | grep -vE "^$W/work/card-1(/|$)"); [ -z "$x" ] && ok "nothing outside the folder" || fail "outside: $x"
grep -qE "/(out-dir|beside)/" $W/given && fail "it went through a link" || ok "it goes through no link"
for f in "croot/etc/a name with a space" out-dir dead croot/etc/out-file build/wk/work; do grep -qxF "$W/work/card-1/$f" $W/given && ok "handed back: $f" || fail "left out: $f"; done
[ "$(stat -c %a $W/work/card-1/build/wk/work)$(stat -c %a $W/work/card-1/croot)" = 700700 ] && ok "a shut folder in it can be opened and deleted" || fail "a shut folder stayed shut: $(stat -c %a $W/work/card-1/build/wk/work $W/work/card-1/croot | tr '\n' ' ')"
[ "$(stat -c %a $W/other)" = 500 ] && ok "the rights behind a link are as they were" || fail "the rights behind a link changed"
ln -s $W/work/card-2 $W/work/card-link
for a in / . "" "$W/work/card-1/.." "$W/work/card-link" "$W/not-there" "$W/other/file"; do go "$a" 1000:1000 && fail "it took the folder '$a'" || { [ -s $W/given ] && fail "it changed something for '$a'" || ok "refused: '${a#$W}'"; }; done
go $W/work/card-2 "root" && fail "it took a name for a number" || ok "refused: no numbers for the person"
c=$(grep -o 'hand-back.sh /[^"]*' $H/card-from-source.sh | grep -v tools/); [ "$c" = 'hand-back.sh /c $OWNER' ] && grep -q -- '-v "$CARD":/c debian' $H/card-from-source.sh && ok "make image gives it that build's own folder only" || fail "make image calls it with: $c"
[ $bad = 0 ] && echo "HAND BACK: PASS" || { echo "HAND BACK: FAIL"; exit 1; }
