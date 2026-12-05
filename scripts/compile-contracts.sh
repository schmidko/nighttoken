#!/usr/bin/env bash
set -euo pipefail

compact_bin="${COMPACT_BIN:-$HOME/.local/bin/compact}"
"$compact_bin" compile contracts/studio-token.compact contracts/managed/studio-token
