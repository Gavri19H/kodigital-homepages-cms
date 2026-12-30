#!/bin/bash
# Every made file is made again by its maker; a difference is red and named.
bad=0
run() { echo "MAKER $*"; "$@" || { echo "MAKER FAILED $*"; bad=1; }; }
run npm run -s build:icons
run npm run -s build:fonts
run npm run -s build:public-assets
run node scripts/build-public-fonts.mjs
run npm run -s build:conversions-admin
run node --import tsx scripts/inspector/build-p14-es5.ts
run node --import tsx scripts/inspector/build-p16-es5.ts
run npm run -s build:leadgen-runtime
run npm run -s verify:dyn-legacy
echo "MADE DIFFERENT:"; git status --porcelain; git diff --stat
git diff --exit-code >/dev/null || bad=1
[ -z "$(git status --porcelain)" ] || bad=1
echo "MADE STATUS $bad"; exit $bad
