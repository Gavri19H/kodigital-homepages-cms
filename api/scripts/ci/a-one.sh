#!/bin/bash
# a-one.sh <test file or file#piece/pieces>: alone, with its own time limit; one RED line per failing case, one FILE line
p=$1; f=${p%%#*}; k=$(echo "$p" | tr '/#' '__'); s=$(date +%s); C=(); [ "$p" = "$f" ] || { echo "$p" > "/tmp/$k.pieces"; export TEST_PIECES="/tmp/$k.pieces"; C=(--config scripts/ci/pieces.config.ts); }
timeout -k 10 "${LIMIT:-300}" npx vitest run "${C[@]}" --maxWorkers=1 --reporter=verbose --reporter=json --outputFile="/tmp/$k.json" "$f" > "/tmp/$k.log" 2>&1; x=$?
node scripts/ci/a-one.cjs "$p" "/tmp/$k.json" "/tmp/$k.log" $x $(( $(date +%s) - s )); rm -f "/tmp/$k.json" "/tmp/$k.log"; exit 0
