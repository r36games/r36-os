#!/bin/bash
# Checked-against: jobs.sh, card-from-source.sh, r36s-image/build-boot.sh. 25 Dec 2026.
# THE BUILD ASKS FOR NO MORE THAN THE COMPUTER HAS. Docker refuses more processors than there are, and too many compile jobs run out of memory.
#   bash build/test-jobs.sh
set -u; H=$(cd "$(dirname "$0")" && pwd); W=$(mktemp -d); bad=0; ok() { echo "ok   $*"; }; fail() { echo "FAIL $*"; bad=1; }
mkdir $W/bin; B=$(command -v bash); GB=1073741824
# a pretend docker: "info" says what it has, anything else writes down what it was asked
cat > $W/bin/docker <<J
#!$B
[ "\$1" = info ] && { echo "\$HAS"; exit; }; printf '%s\n' "\$@" > $W/asked
J
chmod +x $W/bin/docker
is() { local o; o=$(HAS="$1" PATH=$W/bin:$PATH bash $H/jobs.sh $2 2>/dev/null); [ "$o" = "$3" ] && ok "$4: $o" || fail "$4: $o, not $3"; }
is "2 $((4 * GB))" '' 2 "2 processors, 4 GB"; is "1 $((16 * GB))" '' 1 "1 processor, 16 GB"; is "32 $((16 * GB))" '' 8 "32 processors, 16 GB"; is "8 $((76 * GB / 10))" '' 4 "8 processors, sold as 8 GB"
is "4 $((GB / 2))" '' 1 "half a GB: still one"; is "16 $((64 * GB))" 4 4 "no more than was asked"; is "2 $((64 * GB))" 4 2 "asked for 4, there are 2"
printf 'MemTotal: 4194304 kB\n' > $W/mem; o=$(HAS='0 0' MEMINFO=$W/mem PATH=$W/bin:$PATH bash $H/jobs.sh); n=$(nproc); [ "$n" -le 2 ] || n=2; [ "$o" = "$n" ] && ok "Docker says nothing: the computer's own numbers: $o" || fail "Docker says nothing: $o, not $n"
bash $H/jobs.sh none 2>/dev/null && fail "a word was taken for a number" || ok "a word is no number"
# the kernel step on a computer with 2 processors, and on ours as before
boot() { rm -f $W/asked; HAS="$1" B=$W/b PATH=$W/bin:$PATH env $2 bash $H/r36s-image/build-boot.sh > /dev/null 2>&1; o=$(tr '\n' ' ' < $W/asked); for w in $3; do case " $o " in *" ${w/=/ } "*|*" $w "*) ;; *) fail "$4: no $w in: $o"; return;; esac; done; ok "$4: $3"; }
boot "2 $((4 * GB))" "X=1" "--cpus=2 JOBS=2 --memory=3g" "kernel step, 2 processors"; boot "8 $((16 * GB))" "X=1" "--cpus=4 JOBS=4 --memory=3g --memory-swap=4g" "kernel step by itself, 8 processors"
boot "8 $((16 * GB))" "JOBS=8 CPUS=8 MEM_GB=16" "--cpus=8 JOBS=8 --memory=16g --memory-swap=17g" "kernel step from make image, 8 processors"
[ $bad = 0 ] && echo "JOBS: PASS" || { echo "JOBS: FAIL"; exit 1; }
