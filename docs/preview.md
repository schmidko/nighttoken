# Preview smoke test

End-to-end check of the `studio-token` contract against the public Midnight
Preview network, driven by the CLI tooling in `tools/preview/`.

**Status:** passed on 2026-12-05. Deploy, fixed-supply mint and a transfer to the
test wallet all landed on Preview, and the wallet reads the new token back from
the indexer.

## What was tested

1. Deploy `studio-token` with a fresh owner secret.
2. `mint_fixed_supply` for 1,000,000 raw units.
3. `transfer` of 1,000 units from the contract to the test wallet.
4. Read the wallet balances back from the public Preview indexer.

## Network and toolchain

| Component | Version / value |
| --- | --- |
| Network | Midnight Preview, protocol version `2,001,100` (ledger v9) |
| Compact compiler | `0.36.1` |
| Compact language | `0.28` |
| Contract runtime | `0.21.0` |
| Proof server | `midnightntwrk/proof-server:9.0.2` (local, port 6300) |
| midnight-js | `5.0.1` |
| Wallet SDK | `@midnightntwrk/wallet-sdk` `2.0.1` |
| Node.js | `24` |

Preview is already past the ledger-v8/ledger-v9 fork. The contract must
therefore be compiled with language `0.28`; the previous `0.23` artifacts
(runtime `0.16.0`) are not deployable there.

## Wallet

- Unshielded address:
  `mn_addr_preview14ft4gla53yjpav02znu8ezleh75xzdryg05s03q37dxea64z3gnswdxv60`
- Seed: `tools/preview/.wallet.json` (mode `0600`, gitignored). Never commit it.
- Funding: 5,000 tNIGHT from the Preview faucet
  (`https://faucet.preview.midnight.network`).
- Dust registration (self-funded, starts tDUST generation):
  `00f5abb3042ca7b40ea6eea14485d56866dc497db08f7da89cdf6bd138ea829ea3`

## Results

| Step | Transaction |
| --- | --- |
| Deploy | `00367b24fb9c6299ac663db3e328e29a91c3a557cb87a95e0fb59b9b78fa7bb449` |
| Mint | `00207e88b5ff0cea4d595306dfa6af2213913558cc2ff6dd3c7e06baaaa92af23e` |
| Transfer | `00e7128a3e394e2cde0a0f55b0c710352c6abdba793cd8e20cab62bd905b1ad2c8` |

- Contract address:
  `6990e5d9630e05c6423c2f32e43f8dd08567404a7e03a05cfc1c9558f9964599`
- Token color:
  `39576cfaca34976a0e65aa0e07f83d38f4ea58fe2d4b04ebb28153908ac09820`
- Test wallet balance after the transfer: `1,000` raw units of that token, plus
  the 5,000 tNIGHT it was funded with.

The contract keeps the rest of the fixed supply (`999,000` units) until the
owner transfers it out.

## Reproduce

```bash
cd tools/preview
npm install
npm run wallet:init          # prints the address; seed stays in .wallet.json
# fund the printed address with tNIGHT from the Preview faucet
npm run dust:register
npm run deploy               # waits for the dust sync, then deploy/mint/transfer
```

Start the proof server before `dust:register` and `deploy`:

```bash
docker run --rm -p 127.0.0.1:6300:6300 midnightntwrk/proof-server:9.0.2
```

The artifacts are built from this repository:

```bash
npm run contracts:compile    # installs Compact 0.36.1 into ./.compact
```

## Known constraints

- A fresh dust wallet replays the whole Preview dust timeline before it can pay
  fees (about 10 minutes in this run). `register-dust.mjs`/`deploy.mjs` wait for that
  sync, so the first deploy is not instant.
- The public Preview RPC occasionally closes `@polkadot/api` WebSocket
  connections with `1000 (Normal Closure)`. The run succeeded anyway; if
  submission becomes unreliable, point `relayURL` at a dedicated Preview node.
- The test wallet's state lives in memory only. Every new process re-syncs;
  there is no snapshot restore yet.
- Lace on the same machine could not submit a dust registration (its
  `SubmissionError` happened after proving, before the node). The CLI path is
  independent of Lace and does not use the browser extension.
