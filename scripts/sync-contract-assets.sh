#!/usr/bin/env bash
set -euo pipefail

for name in studio-token claim-campaign; do
  src="contracts/managed/$name"
  if [ ! -d "$src" ]; then
    echo "Missing $src. Run \"npm run contracts:compile\" first." >&2
    exit 1
  fi

  mkdir -p "src/contracts/$name/contract" "public/contracts/$name"
  cp "$src/contract/index.js" "src/contracts/$name/contract/index.js"
  cp "$src/contract/index.d.ts" "src/contracts/$name/contract/index.d.ts"
  rm -rf "public/contracts/$name/compiler" "public/contracts/$name/keys" "public/contracts/$name/zkir"
  cp -R "$src/compiler" "$src/keys" "$src/zkir" "public/contracts/$name/"
done

echo "Synced browser contract assets into src/contracts and public/contracts."
