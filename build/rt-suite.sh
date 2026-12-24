#!/bin/bash
# Checked-against: an earlier runner of ours (the same tests, the same 400 s limit for each, the same language check; it kept only the last 15 lines of a failure, 20 Dec 2026: a failed check among 16 could not be named).
# rt-suite.sh RUNTIME_TREE OUT_FOLDER [AT_ONCE=1]: every *.test.mjs in a runtime tree, one line for each; OUT_FOLDER keeps the WHOLE output of every test, passed or failed, and the load when it ran
set -u; cd "$1/ultra-run" || exit 1; export O=$2 N=${NODE:-node}; mkdir -p "$O"
one() { local t=$1 f s r; f=$O/$(echo "${t#./}" | tr / _).txt; s=$(date +%s); { echo "# $t at $(date +%T), load $(cut -d' ' -f1-3 /proc/loadavg)"; timeout 400 nice -n 15 "$N" --test "$t"; } > "$f" 2>&1; r=$?
  if [ $r = 0 ]; then echo "PASS $t $(($(date +%s)-s))s"; else echo "FAIL($r) $t $(($(date +%s)-s))s: $(grep -E '^ *not ok' "$f" | head -3 | sed 's/^ *//' | tr '\n' ';' | cut -c1-200) all of it in $f"; fi; }; export -f one
find . -name "*.test.mjs" -not -path "./node_modules/*" -not -path "./out/*" | sort | xargs -P "${3:-1}" -I{} bash -c 'one {}'
[ ! -f tools/i18n_check.mjs ] || "$N" tools/i18n_check.mjs > "$O/i18n_check.txt" 2>&1 && echo "PASS i18n_check" || echo "FAIL i18n_check: $(grep -m3 -E 'LITERAL|MISSING|problem' "$O/i18n_check.txt" | tr '\n' ';')"
echo SUITE-DONE
