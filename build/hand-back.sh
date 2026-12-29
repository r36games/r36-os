#!/bin/bash
# Checked-against: card-from-source.sh step 4 (the Debian system in croot/ and the folders under build/ are made by root in a container). 25 Dec 2026.
# ONE BUILD'S OWN WORK FOLDER BACK TO WHOEVER STARTED THE BUILD, so it can be deleted without sudo. Run as root, in the container.
#   bash hand-back.sh FOLDER USER:GROUP
# Only that folder, on its own disk. A link in it is handed over as a link: what it points at is never opened or changed (find does not follow links, chown -h changes the link).
set -euo pipefail
F=${1:?FOLDER} U=${2:?USER:GROUP}; [[ "$U" =~ ^[0-9]+:[0-9]+$ ]] || { echo "hand-back: numbers are wanted, like 1000:1000, not $U" >&2; exit 2; }
[[ "$F" = /?* ]] && [ "$(realpath -m "$F")" = "$F" ] && [ -d "$F" ] || { echo "hand-back: $F is not a plain folder with its whole path" >&2; exit 2; }
# (first the shut folders, each opened before find goes into it)
find "$F" -xdev -type d ! -perm -u=rwx -exec chmod u+rwx {} \;
find "$F" -xdev -exec chown -h "$U" {} +
