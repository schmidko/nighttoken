# Midnight Token Studio

Create, distribute, and reward on Midnight without exposing user keys.

## MVP status

The application implements the complete browser-side MVP workflow in safe demo
mode: token creation, single transfer validation, CSV distribution planning,
claim campaign configuration, public claim routes, activity history, and local
browser persistence. The public runtime health check is available at
`/api/health`.

The transaction boundary is isolated in
[src/lib/midnight-adapter.ts](src/lib/midnight-adapter.ts). Wallet mode remains
intentionally guarded until version-compatible Compact artifacts have been
compiled, tested, and deployed.

## Run locally

```bash
cp .env.example .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Default configuration is
safe Preview demo mode and does not need a local node.

## Before enabling wallet mode

1. Build and test the Compact artifacts described in [contracts/README.md](contracts/README.md).
2. Run a local proof server for the test wallet environment.
3. Integrate the Midnight DApp Connector in the adapter; never add recovery
   phrases, private keys, or a server-side signer.
4. Deploy and test on Preview, then Preprod.

See [docs/mvp.md](docs/mvp.md) for the delivery boundary and
[docs/concept.md](docs/concept.md) for the wider product scope.
