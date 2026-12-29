#!/bin/bash
# Checked-against: card-from-source.sh and r36s-image/build-boot.sh (they ask it), docker info (NCPU, MemTotal: what Docker itself has, which on some computers is less than the whole). 25 Dec 2026.
# HOW MANY COMPILE JOBS THIS COMPUTER HAS ROOM FOR: one for each processor and one for each 2 GB of memory, whichever is less, and never none.
#   bash build/jobs.sh [MOST]      prints one number; MOST: no more than this, however large the computer
set -uo pipefail
case "${1:-1}" in *[!0-9]*|0*) echo "jobs: a whole number from 1, not $1" >&2; exit 2;; esac
read -r C M <<< "$(docker info --format '{{.NCPU}} {{.MemTotal}}' 2>/dev/null | tail -1)"
[[ "${C:-}" =~ ^[1-9][0-9]*$ ]] || C=$(nproc 2>/dev/null || echo 1)
[[ "${M:-}" =~ ^[1-9][0-9]*$ ]] || M=$(awk '/^MemTotal:/{printf "%.0f", $2 * 1024}' "${MEMINFO:-/proc/meminfo}" 2>/dev/null)
# (a computer sold with 8 GB says 7.6: rounded to the nearest)
G=$(( (${M:-0} + 1073741824) / 2147483648 )); J=$C; [ "$G" -ge "$J" ] || J=$G; [ -z "${1:-}" ] || [ "$J" -le "$1" ] || J=$1
[ "$J" -ge 1 ] || J=1; echo "$J"
