#!/usr/bin/env bash
set -euo pipefail

src="contracts/managed/studio-token"
if [ ! -d "$src" ]; then
  echo "Missing $src. Run \"npm run contracts:compile\" first." >&2
  exit 1
fi

mkdir -p src/contracts/studio-token/contract public/contracts/studio-token
cp "$src/contract/index.js" src/contracts/studio-token/contract/index.js
cp "$src/contract/index.d.ts" src/contracts/studio-token/contract/index.d.ts
rm -rf public/contracts/studio-token/compiler public/contracts/studio-token/keys public/contracts/studio-token/zkir
cp -R "$src/compiler" "$src/keys" "$src/zkir" public/contracts/studio-token/
echo "Synced browser contract assets into src/contracts and public/contracts."
