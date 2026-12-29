#!/bin/bash
# Checked-against: build/rt-suite.sh and tools/os-tests.sh (they give it their list), tools/test-times.txt. 25 Dec 2026.
# ONE PART OF A LIST OF TESTS, for a computer that runs the parts side by side. Every test is in exactly one part, a new one too. The slow ones are dealt out first, each to the part with the least to do.
#   ... | bash tools/part.sh 2/4        names come in, one a line; the names of part 2 of 4 come out. No part named: all of them
set -euo pipefail; export LC_ALL=C; P=${1:-}; [ -n "$P" ] || exec cat
[[ "$P" =~ ^([1-9][0-9]?)/([1-9][0-9]?)$ ]] && [ "${BASH_REMATCH[1]}" -le "${BASH_REMATCH[2]}" ] || { echo "PART is one of how many, like 2/4, not $P" >&2; exit 2; }
awk -v T="$(dirname "$0")/test-times.txt" 'BEGIN{while ((getline l < T) > 0) {split(l, a, " "); if (l !~ /^#/ && a[2] != "") w[a[2]] = a[1]}} NF{print (($1 in w) ? w[$1] : 1), $1}' \
  | sort -k1,1nr -k2,2 | awk -v n="${BASH_REMATCH[1]}" -v m="${BASH_REMATCH[2]}" '{b = 1; for (i = 2; i <= m; i++) if (s[i] + 0 < s[b] + 0) b = i; s[b] += $1; if (b == n) print $2}' | sort
