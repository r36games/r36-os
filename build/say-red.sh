#!/bin/bash
# Checked-against: rt-suite.sh and os-tests.sh, which call it (they put the last 60 lines of a red test in the log, and that log is only for people who are signed in to GitHub). 1 Jan 2027.
# A RED TEST SAYS ITS NAME ON THE PAGE OF THE CHECK, where everybody can read it. Anywhere but on GitHub's own computers it says nothing.   say-red.sh TEST ITS-OUTPUT
[ "${GITHUB_ACTIONS:-}" = true ] || exit 0
one() { sed -e 's/%/%25/g' -e 's/\r//g' | awk 'NR > 1 {printf "%%0A"} {printf "%s", $0}'; }
echo "::error title=red%3A $(sed 's/[:,%]/ /g' <<< "$1")::$({ grep -aE '^ *(not ok|FAIL)|Error:' "$2" | head -8; echo ...; tail -25 "$2"; } | cut -c1-300 | head -c 3500 | one)"
