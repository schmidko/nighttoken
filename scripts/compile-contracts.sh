#!/usr/bin/env bash
set -euo pipefail

# Preview runs ledger-v9: language 0.28, compiler 0.36.1, contract runtime 0.21.0.
# Keep the compiler in a repo-local directory so the version is reproducible.
compact_bin="${COMPACT_BIN:-$HOME/.local/bin/compact}"
compact_version="${COMPACT_VERSION:-0.36.1}"
compact_dir="${COMPACT_DIRECTORY:-$PWD/.compact}"

mkdir -p "$compact_dir"
COMPACT_DIRECTORY="$compact_dir" "$compact_bin" update "$compact_version" >/dev/null
COMPACT_DIRECTORY="$compact_dir" "$compact_bin" compile contracts/studio-token.compact contracts/managed/studio-token
COMPACT_DIRECTORY="$compact_dir" "$compact_bin" compile contracts/claim-campaign.compact contracts/managed/claim-campaign
