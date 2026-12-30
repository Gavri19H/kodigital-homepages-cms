#!/bin/bash
# a-one.sh <test file>: one file alone, its own time limit; one RED line per failing case, one FILE line
f=$1; k=$(echo "$f" | tr '/' '_'); s=$(date +%s)
timeout -k 10 "${LIMIT:-300}" npx vitest run --maxWorkers=1 --reporter=verbose --reporter=json --outputFile="/tmp/$k.json" "$f" > "/tmp/$k.log" 2>&1; x=$?
node scripts/ci/a-one.cjs "$f" "/tmp/$k.json" "/tmp/$k.log" $x $(( $(date +%s) - s )); rm -f "/tmp/$k.json" "/tmp/$k.log"; exit 0
