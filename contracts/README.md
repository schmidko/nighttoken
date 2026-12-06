# Contracts boundary

The web application must never compile or invent contract artifacts in a user
session. Contract source and the exact Midnight toolchain versions are versioned
here; generated artifacts (including proving keys) stay out of the app tree and
are rebuilt locally or in CI.

## Claim campaign V1

One deployed `claim-campaign` contract per campaign. The contract is the token
treasury. The creator first moves tokens from the token treasury to their own
wallet with `studio-token`'s `transfer`, then funds the campaign with its
`deposit` circuit. `deposit` uses `receiveUnshielded`, so the creator's wallet
pays the tokens into the contract and signs the unshielded inputs.

- `deposit(secret, amount)`: creator-only, `receiveUnshielded` payment into the
  campaign.
- `claim(recipient)`: open, one claim per wallet address, within the time
  window and below `max_claims`.
- `close(secret)`: creator-only early stop.
- `withdraw_remaining(secret, recipient, amount)`: creator-only after the end
  or close.

Times are Unix seconds, matching Compact's block-time predicates.

The Preview E2E (deposit, claim, duplicate rejection, close, withdraw) passes;
see [docs/preview.md](../docs/preview.md).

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

Contracts:

1. `studio-token`: creator-controlled unshielded token mint and transfer.
2. `claim-campaign` (V1): fixed-reward claim campaign, time window, max claims,
   one claim per wallet address, creator close/withdraw.

V1 of `claim-campaign` supports open campaigns only. Whitelist proofs and NIGHT
balance/holding eligibility are not enforced yet; NIGHT eligibility needs an
oracle/verifier because Compact cannot read another address's balance.

`src/lib/midnight-adapter.ts` is the sole browser-facing integration point.
Its wallet implementation must use artifacts built with a version compatible
with the target network. Until those artifacts are audited and deployed, the
application deliberately stays in `demo` mode.

## Compiling

`npm run contracts:compile` compiles both contracts with Compact 0.36.1
(language 0.28). If the compiler's `zkir` step is blocked in a sandboxed
environment (`Operation not permitted`), run the compile from a normal terminal.
