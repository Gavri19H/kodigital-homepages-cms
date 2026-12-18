#!/usr/bin/env bash
# Deploys a code change to the fixed-address relay. See README.md.
# Needs the KoDigital AWS keys in the environment (AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY).
set -euo pipefail
export AWS_PAGER="" AWS_REGION="${AWS_REGION:-us-east-1}"
FN=cms-fixed-ip-relay
DIR="$(cd "$(dirname "$0")" && pwd)"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
ZIP="$TMP/relay.zip"

node --test "$DIR/index.test.mjs"
(cd "$DIR" && zip -q "$ZIP" index.mjs)
aws lambda update-function-code --function-name "$FN" --zip-file "fileb://$ZIP" --query LastModified --output text
aws lambda wait function-updated-v2 --function-name "$FN"
URL="$(aws lambda get-function-url-config --function-name "$FN" --query FunctionUrl --output text)"
echo "Outgoing address: $(curl -s "${URL%/}/__ip")"
