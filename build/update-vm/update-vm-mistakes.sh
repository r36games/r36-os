#!/bin/bash
# Checked-against: update-vm-start.sh (hands in the log of every r36 service of this start), ultra-run/ultra_account_road.test.mjs (the same words). 28 Dec 2026.
# A log goes in, OUR OWN MISTAKES in it come out, each once: a name that was never made, a thing that is no function, something read from nothing. A game's own error is not in these logs
grep -aE "is not (defined|a function|iterable|a constructor)|Cannot (read|set) propert|Cannot access .* before init|ReferenceError|SyntaxError: " | sort | uniq -c | sort -rn | head -8 | sed 's/^ *//'
