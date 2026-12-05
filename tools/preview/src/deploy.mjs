#!/usr/bin/env node
/**
 * Preview smoke test: deploy studio-token, mint the fixed supply and transfer
 * part of it back to the test wallet.
 *
 * The dust wallet has to replay the Preview dust timeline before it can pay the
 * deployment fee, so this script is meant to run unattended and log progress.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { randomBytes } from "node:crypto";
import { createPreviewFacade, PREVIEW, asJson } from "./preview-wallet.mjs";
import { LedgerTransaction } from "@midnight-ntwrk/midnight-js-types";
import { indexerPublicDataProvider } from "@midnight-ntwrk/midnight-js-indexer-public-data-provider";
import { httpClientProofProvider } from "@midnight-ntwrk/midnight-js-http-client-proof-provider";
import { NodeZkConfigProvider } from "@midnight-ntwrk/midnight-js-node-zk-config-provider";
import { levelPrivateStateProvider } from "@midnight-ntwrk/midnight-js-level-private-state-provider";
import { deployContract } from "@midnight-ntwrk/midnight-js-contracts";
import { CompiledContract } from "@midnight-ntwrk/compact-js";
import { ZswapSecretKeys } from "@midnightntwrk/ledger-v9";

const here = path.dirname(fileURLToPath(import.meta.url));
const assetsDir = path.resolve(here, "../../../contracts/managed/studio-token");
const walletPath = path.resolve(here, "..", ".wallet.json");

// The generated contract module imports @midnight-ntwrk/compact-runtime by
// bare specifier, so it has to live under tools/preview to resolve that package.
const generatedContractDir = path.resolve(here, "..", ".generated", "studio-token", "contract");
fs.mkdirSync(generatedContractDir, { recursive: true });
fs.copyFileSync(path.join(assetsDir, "contract", "index.js"), path.join(generatedContractDir, "index.js"));
const { Contract } = await import(pathToFileURL(path.join(generatedContractDir, "index.js")).href);

const { facade, seeds, keystore } = await createPreviewFacade();

const wallet = JSON.parse(fs.readFileSync(walletPath, "utf8"));
if (!wallet.ownerSecret) {
  wallet.ownerSecret = randomBytes(32).toString("hex");
  fs.writeFileSync(walletPath, `${JSON.stringify(wallet, null, 2)}\n`, { mode: 0o600 });
}
const ownerSecret = Uint8Array.from(Buffer.from(wallet.ownerSecret, "hex"));

try {
  console.log("waiting for full wallet sync (dust replay can take a while) ...");
  const started = Date.now();
  let lastLog = 0;
  const progress = facade.state().subscribe((state) => {
    const now = Date.now();
    if (now - lastLog < 10_000) return;
    lastLog = now;
    const elapsed = Math.round((now - started) / 1000);
    console.log(
      `sync ${elapsed}s shielded=${state.shielded?.progress?.appliedIndex} dust=${state.dust?.progress?.appliedIndex}`,
    );
  });
  const synced = await facade.waitForSyncedState();
  progress.unsubscribe();
  const dustBalance =
    typeof synced.dust?.balance === "function" ? synced.dust.balance(new Date()) : synced.dust?.balance;
  console.log("synced; dust balance:", asJson(dustBalance ?? null));

  const shieldedKeys = ZswapSecretKeys.fromSeed(seeds.shielded);
  const walletProvider = {
    supportedEras: ["v9"],
    getCoinPublicKey: () => shieldedKeys.coinPublicKey,
    getEncryptionPublicKey: () => shieldedKeys.encryptionPublicKey,
    balanceTx: async (tx, ttl) => {
      const adopted = facade.adoptTransaction(tx.serialize(), "Unbound");
      const recipe = await facade.balanceUnboundTransaction(adopted, {
        ttl: ttl ?? new Date(Date.now() + 3_600_000),
      });
      const finalized = await facade.finalizeRecipe(recipe);
      return LedgerTransaction.fromBytes("v9", "Finalized", finalized.serialize());
    },
  };
  const midnightProvider = {
    supportedEras: ["v9"],
    submitTx: async (tx) => {
      const adopted = facade.adoptTransaction(tx.serialize(), "Finalized");
      return facade.submitTransaction(adopted);
    },
  };

  const zkConfigProvider = new NodeZkConfigProvider(assetsDir);
  const publicDataProvider = indexerPublicDataProvider({
    queryURL: PREVIEW.indexerHttpUrl,
    subscriptionURL: PREVIEW.indexerWsUrl,
  });
  const proofProvider = httpClientProofProvider({
    url: PREVIEW.proofServerUrl,
    zkConfigProvider,
  });
  const privateStateProvider = levelPrivateStateProvider({
    privateStoragePasswordProvider: () => "PreviewSmokeTest!2026",
    accountId: "preview-smoke",
  });

  const providers = {
    privateStateProvider,
    publicDataProvider,
    zkConfigProvider,
    proofProvider,
    walletProvider,
    midnightProvider,
    config: { networkId: "preview", ttlSeconds: 3600 },
  };

  const compiledContract = CompiledContract.make("studio-token", Contract).pipe(
    CompiledContract.withVacantWitnesses,
    CompiledContract.withCompiledFileAssets(assetsDir),
  );

  let deployed;
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    try {
      console.log(`deploy attempt ${attempt} ...`);
      deployed = await deployContract(providers, {
        compiledContract,
        privateStateId: "studio-token",
        initialPrivateState: {},
        args: [ownerSecret],
      });
      break;
    } catch (error) {
      console.log(`deploy attempt ${attempt} failed: ${error?.message ?? error}`);
      if (attempt === 5) throw error;
      await new Promise((resolve) => setTimeout(resolve, 60_000));
    }
  }

  const deployment = {
    txId: deployed.deployTxData.public.txId,
    contractAddress: deployed.deployTxData.public.contractAddress,
  };
  console.log("deployed:", asJson(deployment));

  const mint = await deployed.callTx.mint_fixed_supply(ownerSecret, 1_000_000n);
  console.log("minted:", asJson({ txId: mint.public.txId }));

  const recipient = { bytes: Buffer.from(keystore.getAddress(), "hex") };
  const transfer = await deployed.callTx.transfer(ownerSecret, recipient, 1_000n);
  console.log("transferred:", asJson({ txId: transfer.public.txId }));

  const finalState = await facade.waitForSyncedState();
  console.log("wallet balances:", asJson(finalState.unshielded?.balances ?? null));

  const result = {
    network: "preview",
    address: keystore.getBech32Address().toString(),
    ...deployment,
    mintTxId: mint.public.txId,
    transferTxId: transfer.public.txId,
    completedAt: new Date().toISOString(),
  };
  fs.writeFileSync(path.resolve(here, "..", "preview-run.json"), `${JSON.stringify(result, null, 2)}\n`);
  console.log("RESULT", asJson(result));
} finally {
  await facade.stop();
}
