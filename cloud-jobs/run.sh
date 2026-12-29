#!/bin/bash
# cloud-jobs/run.sh <job>: on a Claude cloud machine. Reads cloud-jobs/<job>.txt: line 1 = branch to test; then "tsc" or "test file|words of the case names" per line.
# Uses the browser that is installed there. Changes, commits and pushes nothing. Results: /tmp/job/*.log, the summary goes to standard output.
cd "$(git rev-parse --show-toplevel)" || exit 1
J=/tmp/job; mkdir -p $J; cp cloud-jobs/$1.txt $J/list.txt; B=$(head -1 $J/list.txt); sed 1d $J/list.txt > $J/todo.txt
git fetch -q origin "$B" && git checkout -q FETCH_HEAD || exit 1
# Some tests read older code out of the history: bring it once, here, before two tests ask for it at the same time.
[ "$(git rev-parse --is-shallow-repository)" = false ] || git fetch -q --unshallow origin "$B" 2>&1 | tail -2; echo "history: $(git rev-list --count HEAD) commits, shallow $(git rev-parse --is-shallow-repository)"; echo "testing $B $(git log --oneline -1 | cut -c1-90)"
cd api && npm ci > $J/npm.log 2>&1 || { echo "npm ci failed"; tail -5 $J/npm.log; exit 1; }
P=/tmp/pwb; mkdir -p $P/chromium_headless_shell-1217/chrome-headless-shell-linux64 $P/chromium-1217/chrome-linux64
h=$(ls /opt/pw-browsers/chromium_headless_shell-*/chrome-headless-shell-linux64/chrome-headless-shell | head -1); c=$(ls /opt/pw-browsers/chromium-*/chrome-linux64/chrome /opt/pw-browsers/chromium-*/real/chrome-linux64/chrome 2>/dev/null | head -1)
ln -sfn "$h" $P/chromium_headless_shell-1217/chrome-headless-shell-linux64/chrome-headless-shell; ln -sfn "$c" $P/chromium-1217/chrome-linux64/chrome
export GITHUB_ACTIONS=true P05_PROOFS=1 PLAYWRIGHT_BROWSERS_PATH=$P T330_BROWSER=1 T346_BROWSER=1 T348_BROWSER=1 B29_BROWSER=1
one(){ f=${1%%|*}; w=${1#*|}; [ "$w" = "$1" ] && w=; s=$(date +%s)
  if [ "$f" = tsc ]; then node --max-old-space-size=8192 node_modules/typescript/bin/tsc --noEmit > $J/tsc.log 2>&1; echo "TYPE CHECK exit $? after $(( $(date +%s)-s )) s"; head -20 $J/tsc.log; return; fi
  n=$f-$(echo "$w" | cksum | cut -d' ' -f1); if [ -n "$w" ]; then set -- -t "$w"; else set --; fi
  npx vitest run test/$f.test.ts "$@" --reporter=verbose --maxWorkers=1 2>&1 </dev/null | sed 's/\x1b\[[0-9;]*m//g' > $J/$n.log
  { echo "== $f | $w |$(grep -E '^ +Tests ' $J/$n.log | tr -s ' ') | $(( $(date +%s)-s )) s"; grep -A1 -E '^ +×' $J/$n.log | grep '→' | sed -E 's/[0-9]{4,}/N/g; s/lg[a-z]_[A-Z0-9]+/ID/g' | cut -c1-150 | sort | uniq -c | sort -rn | head -5; grep -E '^ +×' $J/$n.log | sed 's/^ *//' | cut -c1-170 | head -14; grep -E 'draws-as-old|carried rows that differ|not measured' $J/$n.log | cut -c1-220 | sort | uniq -c | head -12; grep -oE '(opened|MISSED)$' $J/$n.log | sort | uniq -c | tr '\n' ' '; grep -A26 MISSED $J/$n.log | cut -c1-120 | head -30; [ -n "$(grep -E '^ +Tests ' $J/$n.log)" ] || grep -E 'Error|error' $J/$n.log | head -2 | cut -c1-200; } > $J/$n.sum; cat $J/$n.sum; }
export -f one; export J; xargs -P 2 -d '\n' -I{} bash -c 'one "$1"' _ {} < $J/todo.txt; echo "JOB $1 FINISHED"
