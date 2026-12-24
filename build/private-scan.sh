#!/bin/bash
# THE PRIVATE-STRING SCAN on a folder laid out as the card's / (an overlay), with the rules image-gate.sh's PUBLIC=1 scan uses on p2:
# its PRIVATE pattern, files under 4000000 bytes, its SKIPEXT left out, comment lines in /etc passed over outside its ETCKEEP.
#   bash build/private-scan.sh ROOT [LABEL]    one "LABEL/path:line" per hit, never the matched text; exit 1 on any hit
# release-preflight.sh runs it before any build (17 Dec 2026: the 0.3.5 build was stopped late, at the image gate, by a name in comments).
set -uo pipefail
ROOT=${1:?ROOT}; LABEL=${2:-$ROOT}; G="$(dirname "$0")/image-gate.sh"; [ -d "$ROOT" ] || { echo "private scan: no folder $ROOT"; exit 1; }
PRIVATE=$(sed -n "s/^PRIVATE='\(.*\)'$/\1/p" "$G"); [ -n "$PRIVATE" ] || { echo "private scan: no PRIVATE in $G"; exit 1; }
# (17 Dec: names that must never ship, kept OUT of git in PRIVATE_EXTRA, one word per line; each word is matched in any case)
PX=${PRIVATE_EXTRA:-$HOME/.config/r36os/private-words.txt}; if [ -f "$PX" ]; then while IFS= read -r w; do w=$(printf '%s' "$w" | tr -cd 'A-Za-z'); [ -n "$w" ] || continue
  ci=$(printf '%s' "$w" | sed 's/./[\U&\L&]/g'); PRIVATE="$PRIVATE|(^|[^A-Za-z])$ci([^A-Za-z]|$)"; done < "$PX"; fi
eval "$(grep -E "^export SKIPEXT=" "$G")"; [ -n "${SKIPEXT:-}" ] && [ -n "${ETCKEEP:-}" ] || { echo "private scan: no SKIPEXT/ETCKEEP in $G"; exit 1; }
(cd "$ROOT" && find . -type f -size -4000000c -print0) | LC_ALL=C awk -v RS='\0' -v sk="$SKIPEXT" '{p=substr($0,2); if (p !~ sk) print p}' \
  | while IFS= read -r p; do LC_ALL=C awk -v re="$PRIVATE" -v f="$p" -v lab="$LABEL" '
      f ~ /^\/etc\// && f !~ ENVIRON["ETCKEEP"] && /^[ \t]*#/ {next} $0 ~ re {print lab " " f ":" FNR}' "$ROOT$p"; done > "${TMPDIR:-/tmp}/pscan.$$"
# (18 Dec, 0.3.7) DPKG=<folder holding var/lib/dpkg>: a hit in a file byte for byte its Debian package's (the md5 in dpkg's status
# Conffiles or the package's .md5sums) is the distro's own text, told and dropped, the same rule as image-gate.sh's private()
if [ -n "${DPKG:-}" ] && [ -s "${TMPDIR:-/tmp}/pscan.$$" ]; then P="${TMPDIR:-/tmp}/pscan.$$"; : > "$P.k"
  while IFS= read -r l; do f=${l#"$LABEL "}; f=${f%:*}; m=$(md5sum < "$ROOT$f" | cut -d' ' -f1)
    if grep -qE "^ $f $m( |$)" "$DPKG/var/lib/dpkg/status" 2>/dev/null || cat "$DPKG"/var/lib/dpkg/info/*.md5sums 2>/dev/null | grep -qxF "$m  ${f#/}"
    then echo "$LABEL $f: Debian's own file byte for byte (dpkg md5 $m), not ours"; else echo "$l" >> "$P.k"; fi; done < "$P"; mv "$P.k" "$P"; fi
n=$(wc -l < "${TMPDIR:-/tmp}/pscan.$$"); head -60 "${TMPDIR:-/tmp}/pscan.$$"; rm -f "${TMPDIR:-/tmp}/pscan.$$"
[ "$n" = 0 ] && { echo "$LABEL: no private strings"; exit 0; }; echo "$LABEL: $n lines hold a private string (the text is not printed)"; exit 1
