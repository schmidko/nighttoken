# MVP delivery boundary

## Implemented application flows

- Wallet connection state and network-aware configuration.
- Create a fungible token draft with name, symbol, supply, and decimals.
- Single transfer validation.
- CSV import, validation, distribution preview, and idempotency-friendly batch plan.
- Campaign configuration for open, whitelist, or NIGHT-holder eligibility.
- Public claim route and explicit transaction confirmation state.
- Persistent browser demo data so the full product flow can be tested without a chain.

## Required before live wallet mode

The `studio-token` artifact is built for ledger v9 and already deployed on
Preview; see [preview.md](preview.md). The remaining items below still apply.

- A compiled, tested `studio-token` Compact artifact and deployment flow.
- A compiled, audited `claim-campaign` Compact artifact.
- Midnight DApp Connector/Lace integration pinned to the target network's support matrix.
- Local proof server configured in the test wallet environment.
- Testnet deployment, faucet funding, and end-to-end transaction tests.

## Safety boundary

The server never receives recovery phrases or private keys. Transaction signing,
balancing, and proof generation remain in the user wallet/proof environment.
