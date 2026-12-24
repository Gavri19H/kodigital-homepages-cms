#!/bin/bash
# Installs Chromium and its system packages. Downloads run in short tries: a slow package server once held one part
# for 18 minutes. After a slow or failed try the runner's first mirror is dropped and the next one is used.
# Same packages as `npx playwright install --with-deps chromium`.
set -uo pipefail
packages=$(npx playwright install-deps --dry-run chromium | grep -oP -- '--no-install-recommends \K[^"]+' | head -1)
if [ -z "$packages" ]; then echo "package list not found, plain install"; exec npx playwright install --with-deps chromium; fi
fetch() {
  sudo timeout -k 5 45 apt-get update -qq &&
    # shellcheck disable=SC2086
    sudo timeout -k 5 60 apt-get install -y -qq --no-install-recommends --download-only $packages
}
for try in 1 2 3 4; do
  if fetch; then break; fi
  echo "try $try too slow or failed"
  [ "$try" = 4 ] && exit 1
  [ -f /etc/apt/apt-mirrors.txt ] && [ "$(grep -c . /etc/apt/apt-mirrors.txt)" -gt 1 ] && sudo sed -i 1d /etc/apt/apt-mirrors.txt
done
# shellcheck disable=SC2086
sudo apt-get install -y -qq --no-install-recommends $packages && npx playwright install chromium
