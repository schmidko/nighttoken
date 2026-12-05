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
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Default configuration is
safe Preview demo mode and does not need a local node.

## Before enabling wallet mode

The token contract and its Preview deployment are done. What remains:

1. Integrate the Midnight DApp Connector behind the adapter; never add recovery
   phrases, private keys, or a server-side signer.
2. Implement the real `connect`, `createToken` and `transfer` calls in the
   guarded wallet adapter.
3. Build and deploy the `claim-campaign` contract.
4. Test the browser flow on Preview, then Preprod.

See [docs/mvp.md](docs/mvp.md) for the delivery boundary and
[docs/concept.md](docs/concept.md) for the wider product scope.
