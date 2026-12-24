#!/bin/bash
# Checked-against: kernel-patches/ (what our source says), one-kernel build's patches.txt (what a kernel was really built with). 20 Dec 2026, 0.3.10.
# THE SOURCE AND THE SHIPPED KERNEL CARRY THE SAME PATCHES. 20 Dec: patches 0001 and 0002 had been in our source since 16 Dec and in no kernel on any card, and nothing said so.
#   kernel-list.sh write <kernel-patches folder> <file>        what is in the folder now, less what HELD names, with fingerprints: the kernel's build keeps it beside the Image
#   kernel-list.sh check <kernel-patches folder> <patches.txt> 0: the kernel was built with exactly the patches our source says. HELD: one line each, "<patch> <why it is not in the kernel>"
set -uo pipefail; W=$1; D=$2; F=$3; now() { (cd "$D" && for p in linux/*.patch joypad/*.patch; do [ -f "$p" ] || continue; grep -qE "^$p " HELD 2>/dev/null || echo "$(tr -d '\r' < "$p" | sha256sum | cut -c1-64) $p"; done); }
bad=0; while read -r p why; do case "$p" in ''|'#'*) continue;; esac; [ -f "$D/$p" ] || { echo "HELD names $p, which is not there"; bad=1; }; [ -n "$why" ] || { echo "HELD: no reason for $p"; bad=1; }; done < <(cat "$D/HELD" 2>/dev/null); [ $bad = 0 ] || exit 1
case $W in write) now > "$F"; echo "kernel patches: $(wc -l < "$F") in, $(grep -cvE '^(#|$)' "$D/HELD" 2>/dev/null || true) held";;
check) [ -s "$F" ] || { echo "the kernel says nothing of its patches ($F)"; exit 1; }; d=$(diff <(now | sort -k2) <(sort -k2 "$F")) && { echo "kernel patches: the source and the kernel agree, $(wc -l < "$F") patches"; exit 0; }
  echo "THE SOURCE AND THE KERNEL DO NOT CARRY THE SAME PATCHES:"; sed -n 's/^< [0-9a-f]* /  in our source, not in the kernel (or changed since): /p;s/^> [0-9a-f]* /  in the kernel, not in our source (or changed since): /p' <<< "$d"; exit 1;;
*) echo "write or check"; exit 2;; esac
