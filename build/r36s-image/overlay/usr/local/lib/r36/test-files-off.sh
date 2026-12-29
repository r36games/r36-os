#!/bin/bash
# Checked-against: slot.sh lay() (a new side is a copy of the running one with the update laid over it, so nothing is ever taken off), build/test-files.py (the same names: no update for users carries them), r36-bring.service (starts this first). 25 Dec 2026.
# A TEST CARD THAT GETS A VERSION FOR USERS IS AN ORDINARY CONSOLE FROM ITS FIRST START. Its test settings would otherwise stay through every later version: another Store address, our test key, the test cable. The new side does it for itself,
# before anything reads them, because an older system would not. The side it came from stays as it was. A version that ends in -TEST keeps them. An ordinary console has none: a few looks, nothing written.
#   test-files-off.sh [ROOT]     (ROOT: for test-test-files-off.sh)
R=${1:-}; V=$(cat "$R/etc/r36/version" 2>/dev/null); [[ $V =~ [0-9]$ ]] && ! [[ $V =~ -TEST[0-9]*$ ]] || exit 0; n=0; U=etc/systemd/system
cd "${R:-/}" || exit 0
# (everything in etc/r36 that begins with "test": no update for users carries such a name, build/test-files.py)
for f in etc/r36/test* etc/r36/sshd_test etc/r36/sshd_wifi $U/r36-store.service.d/test-env.conf $U/r36-home.service.d/test-env.conf etc/ultra-live.conf \
  $U/multi-user.target.wants/r36-cable.service $U/r36-cable.service $U/multi-user.target.wants/r36-testlink.service $U/r36-testlink.service usr/local/lib/r36/cable.sh; do
  [ -f "$f" ] || [ -L "$f" ] || continue; rm -f "$f" && n=$((n + 1)); done
[ $n = 0 ] || { sync -f "$R/etc/r36"; echo "test files off: $n"; [ -n "$R" ] || echo "r36 test files off: $n" > /dev/kmsg; }; exit 0
