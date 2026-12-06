# Midnight Token Studio

Create, distribute, and reward on Midnight without exposing user keys.

## MVP status

The application implements the complete browser-side MVP workflow in safe demo
mode: token creation, single transfer validation, CSV distribution planning,
claim campaign configuration, public claim routes, activity history, and local
browser persistence. The public runtime health check is available at
`/api/health`.

The transaction boundary is isolated in
[src/lib/midnight-adapter.ts](src/lib/midnight-adapter.ts). The `studio-token`
contract is compiled for Preview's ledger v9 and has been deployed there; the
mint and transfer flow was validated end-to-end from the CLI. See
[docs/preview.md](docs/preview.md).

Browser wallet mode is still intentionally guarded: the Midnight DApp Connector
is not wired into the adapter yet.

## Run locally

```bash
cp .env.example .env.local
npm run contracts:compile   # Compact 0.36.1, language 0.28, runtime 0.21.0
npm run contracts:assets    # copies the contract and ZK assets into the app
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Default configuration is
safe Preview demo mode and does not need a local node.

## Wallet mode

The DApp Connector connection, token deployment and transfer are wired in
[src/lib/midnight-wallet.ts](src/lib/midnight-wallet.ts) and
[src/lib/midnight-token.ts](src/lib/midnight-token.ts). Keys stay in the wallet;
the app only holds the connector. The flow is tested end-to-end on Preview with
1AM: connect, deploy, mint and transfer. Lace 2.5.2 still pins its Preview node
to Blockfrost's retiring endpoint and cannot submit there.

Remaining work:

1. End-to-end browser test with a supported wallet, then Preprod.
2. Test the campaign and claim screens end-to-end in the browser; add whitelist/NIGHT eligibility later.

See [docs/mvp.md](docs/mvp.md) for the delivery boundary and
[docs/concept.md](docs/concept.md) for the wider product scope.
