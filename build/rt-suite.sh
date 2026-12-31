#!/bin/bash
# Checked-against: an earlier runner of ours (the same tests, the same language check; it kept only the last 15 lines of a failure, 20 Dec 2026: a failed check among 16 could not be named).
# (29 Dec 2026: 1800 s for one test, not 400: home_states plays a real menu for a quarter of an hour, three others for 400 s and more. How long each one takes: tools/test-times.txt)
# rt-suite.sh RUNTIME_TREE OUT_FOLDER [AT_ONCE=1]: every *.test.mjs in a runtime tree, one line for each; OUT_FOLDER keeps the WHOLE output of every test, passed or failed, and the load when it ran. Exit 1 when one fails. With PART=2/4 only that part (tools/part.sh)
set -uo pipefail; cd "$1/ultra-run" || exit 1; export SAY="$1/build/say-red.sh" O=$2 N=${NODE:-node}; mkdir -p "$O"; bad=0; P=${PART:-}; L=$(find . -name "*.test.mjs" -not -path "./node_modules/*" -not -path "./out/*" | bash ../tools/part.sh "$P" | sort) || exit 2
one() { local t=$1 f s r; f=$O/$(echo "${t#./}" | tr / _).txt; s=$(date +%s); { echo "# $t at $(date +%T), load $(cut -d' ' -f1-3 /proc/loadavg)"; timeout 1800 nice -n 15 "$N" --test "$t"; } > "$f" 2>&1; r=$?
  if [ $r = 0 ]; then echo "PASS $t $(($(date +%s)-s))s"; else echo "FAIL($r) $t $(($(date +%s)-s))s: $(grep -E '^ *not ok' "$f" | head -3 | sed 's/^ *//' | tr '\n' ';' | cut -c1-200) all of it in $f"; [ -z "${CI:-}" ] || { bash "$SAY" "$t" "$f"; tail -60 "$f"; }; return 1; fi; }; export -f one
[ -z "$L" ] || xargs -P "${3:-1}" -I{} bash -c 'one {}' <<< "$L" || bad=1
case "$P" in ''|1/*) if "$N" tools/i18n_check.mjs > "$O/i18n_check.txt" 2>&1; then echo "PASS i18n_check"; else bad=1; echo "FAIL i18n_check: $(grep -m3 -E 'LITERAL|MISSING|problem' "$O/i18n_check.txt" | tr '\n' ';')"; fi;; esac   # (the words, once: with the first part)
echo "SUITE-DONE${P:+ part $P}: $(grep -c . <<< "$L") tests, $([ $bad = 0 ] && echo "none failed" || echo "SOMETHING FAILED")"; exit $bad
