# Contracts boundary

The web application must never compile or invent contract artifacts in a user
session. Contract source and the exact Midnight toolchain versions are versioned
here; generated artifacts (including proving keys) stay out of the app tree and
are rebuilt locally or in CI.

## Preview target

Preview runs ledger v9 (protocol version `2,001,100`). Compile with Compact
`0.36.1` and language `0.28`; the generated contract reports runtime `0.21.0`
and must be proved with a ledger-v9 proof server (for example
`midnightntwrk/proof-server:9.0.2`). `npm run contracts:compile` installs that
compiler into a repo-local `.compact` directory and writes
`contracts/managed/studio-token`.

For the browser flow, `npm run contracts:assets` copies the contract module into
`src/contracts/studio-token` and the proving keys/ZKIR into
`public/contracts/studio-token`.

The first Preview deployment and the mint/transfer flow are documented in
[docs/preview.md](../docs/preview.md).

MVP contracts required before wallet mode is enabled:

1. `studio-token`: creator-controlled unshielded token mint plus transfer.
2. `claim-campaign`: fixed-reward vault, claim window, max claim count,
   creator-only withdrawal, and one claim per identity.

`src/lib/midnight-adapter.ts` is the sole browser-facing integration point.
Its wallet implementation must use artifacts built with a version compatible
with the target network. Until those artifacts are audited and deployed, the
application deliberately stays in `demo` mode.
