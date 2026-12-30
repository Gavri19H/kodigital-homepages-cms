#!/usr/bin/env bash
# Replaces api/src, including untracked files. Run in a throwaway copy.
set -euo pipefail
if [[ $# != 2 ]]; then
  echo "usage: $0 <base commit> <patch or none>" >&2
  exit 2
fi
here=$(cd "$(dirname "$0")" && pwd -P)
root=$(cd "$here/../../.." && pwd -P)
patch=$2
if [[ $patch != none ]]; then
  if [[ -f $patch ]]; then
    [[ $patch = /* ]] || patch="$PWD/$patch"
  else
    patch="$here/${patch%.patch}.patch"
  fi
  [[ -r $patch ]] || { echo "cannot read $patch" >&2; exit 2; }
fi
cd "$root"
[[ $(git rev-parse --show-toplevel) = "$root" && ! -L api && ! -L api/src ]]
base=$(git rev-parse --verify --end-of-options "$1^{commit}")
# Check the entire replacement before discarding any current source.
stage=$(mktemp -d "$root/api/.lay.XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT
git archive "$base" api/src | tar -xf - -C "$stage"
if [[ $patch != none ]]; then
  git apply --directory="${stage#"$root/"}" -- "$patch"
fi
[[ -d "$stage/api/src" ]]
rm -rf -- api/src
mv "$stage/api/src" api/src
