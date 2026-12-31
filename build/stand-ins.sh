#!/usr/bin/env bash
# Checked-against: test-update-gate.sh, r36s-image/test-update-key.sh, r36s-image/test-sign-update.sh (they pack a pretend update and call this), check-programs.py (it wants every program our system calls on the card). 1 Jan 2027.
# THE SMALL PROGRAMS THAT A CARD'S BUILD MAKES, for a test that packs a pretend update: the public code has their source only, so stand-ins go into the test's runtime folder. A built one that is there is the one used.
#   bash build/stand-ins.sh FOLDER      FOLDER is the test's own, given as RTO to sign-update.sh
O=$(cd "$(dirname "$0")" && pwd)/r36s-image/overlay/usr/local; D=${1:?FOLDER}/usr/local; mkdir -p "$D/bin" "$D/lib/r36"
for p in bin/ultra-splash bin/r36-landing lib/r36/r36-memguard; do [ -e "$O/$p" ] || { echo 'a stand-in' > "$D/$p"; chmod +x "$D/$p"; }; done
