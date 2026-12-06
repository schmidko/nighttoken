#!/usr/bin/env node
/**
 * End-to-end claim-campaign test on Preview:
 * fresh token -> campaign -> deposit -> claim -> duplicate rejection ->
 * close -> withdraw. Runs unattended because the dust wallet replays its
 * timeline first.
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
const contractsDir = path.resolve(here, "../../../contracts/managed");
const runPath = path.resolve(here, "..", "campaign-e2e.json");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function loadGeneratedContract(name) {
  const source = path.join(contractsDir, name, "contract", "index.js");
  const target = path.resolve(here, "..", ".generated", name, "contract", "index.js");
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(source, target);
  return import(pathToFileURL(target).href);
}

const { Contract: TokenContract } = await loadGeneratedContract("studio-token");
const { Contract: CampaignContract } = await loadGeneratedContract("claim-campaign");

const { facade, seeds, keystore } = await createPreviewFacade();

function compiled(name, ctor) {
  const assets = path.join(contractsDir, name);
  return CompiledContract.make(name, ctor).pipe(
    CompiledContract.withVacantWitnesses,
    CompiledContract.withCompiledFileAssets(assets),
  );
}

function indexer() {
  return indexerPublicDataProvider({
    queryURL: PREVIEW.indexerHttpUrl,
    subscriptionURL: PREVIEW.indexerWsUrl,
  });
}

async function unshieldedBalances(address) {
  return indexer().queryUnshieldedBalances(address);
}

async function waitForWalletToken(color, minimum, timeoutMs = 180_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const state = await facade.unshielded.waitForSyncedState();
    const value = BigInt(state.balances?.[color] ?? 0);
    if (value >= minimum) return value;
    await sleep(3_000);
  }
  throw new Error(`Wallet did not receive ${minimum} of ${color}`);
}

async function waitForTokenColor(address, timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const balances = await unshieldedBalances(address);
    const entry = balances?.find((balance) => balance.balance > 0n && !/^0+$/.test(balance.tokenType));
    if (entry) return entry;
    await sleep(3_000);
  }
  throw new Error(`No unshielded balance was indexed for ${address}`);
}

try {
  console.log("waiting for full wallet sync (dust replay can take a while) ...");
  const started = Date.now();
  let lastLog = 0;
  const progress = facade.state().subscribe((state) => {
    const now = Date.now();
    if (now - lastLog < 10_000) return;
    lastLog = now;
    console.log(
      `sync ${Math.round((now - started) / 1000)}s shielded=${state.shielded?.progress?.appliedIndex} dust=${state.dust?.progress?.appliedIndex}`,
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
      // Unshielded inputs the wallet adds for a receiveUnshielded payment must
      // be signed by the wallet, not just balanced.
      const signed = await facade.signRecipe(recipe, keystore.signDataAsync);
      const finalized = await facade.finalizeRecipe(signed);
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
  const privateStateProvider = levelPrivateStateProvider({
    privateStoragePasswordProvider: () => "PreviewSmokeTest!2026",
    accountId: "preview-smoke",
  });
  const publicDataProvider = indexer();

  const providersFor = (name) => {
    const assets = path.join(contractsDir, name);
    const zkConfigProvider = new NodeZkConfigProvider(assets);
    const proofProvider = httpClientProofProvider({
      url: PREVIEW.proofServerUrl,
      zkConfigProvider,
    });
    return {
      privateStateProvider,
      publicDataProvider,
      zkConfigProvider,
      proofProvider,
      walletProvider,
      midnightProvider,
      config: { networkId: "preview", ttlSeconds: 3600 },
    };
  };

  console.log("deploying a fresh studio-token ...");
  const ownerSecret = randomBytes(32);
  const token = await deployContract(providersFor("studio-token"), {
    compiledContract: compiled("studio-token", TokenContract),
    privateStateId: "studio-token",
    initialPrivateState: {},
    args: [ownerSecret],
  });
  const tokenAddress = token.deployTxData.public.contractAddress;
  const mint = await token.callTx.mint_fixed_supply(ownerSecret, 1_000_000n);
  console.log("token:", asJson({ address: tokenAddress, deployTxId: token.deployTxData.public.txId, mintTxId: mint.public.txId }));

  const tokenBalance = await waitForTokenColor(tokenAddress);
  const tokenColor = Uint8Array.from(Buffer.from(tokenBalance.tokenType, "hex"));
  console.log("token color:", tokenBalance.tokenType);

  const creatorSecret = randomBytes(32);
  const now = BigInt(Math.floor(Date.now() / 1000));
  const start = now - 600n;
  const end = now + 7_200n;
  console.log("deploying the claim campaign ...");
  const campaign = await deployContract(providersFor("claim-campaign"), {
    compiledContract: compiled("claim-campaign", CampaignContract),
    privateStateId: "claim-campaign",
    initialPrivateState: {},
    args: [creatorSecret, tokenColor, 1_000n, 10n, start, end],
  });
  const campaignAddress = campaign.deployTxData.public.contractAddress;
  console.log("campaign:", asJson({ address: campaignAddress, deployTxId: campaign.deployTxData.public.txId }));

  const walletBytes = Buffer.from(keystore.getAddress(), "hex");
  const deposit = 20_000n;
  console.log("moving 20,000 tokens from the token treasury to the wallet ...");
  const toWallet = await token.callTx.transfer(ownerSecret, { bytes: walletBytes }, deposit);
  console.log("moved:", asJson({ txId: toWallet.public.txId }));
  const received = await waitForWalletToken(tokenBalance.tokenType, deposit);
  console.log("wallet token balance:", received.toString());

  console.log("depositing 20,000 tokens into the campaign ...");
  const funding = await campaign.callTx.deposit(creatorSecret, deposit);
  console.log("funded:", asJson({ txId: funding.public.txId }));

  console.log("claiming once ...");
  const claim = await campaign.callTx.claim({ bytes: walletBytes });
  console.log("claimed:", asJson({ txId: claim.public.txId }));

  console.log("trying a duplicate claim (must fail) ...");
  let duplicateRejected = false;
  try {
    await campaign.callTx.claim({ bytes: walletBytes });
  } catch (error) {
    duplicateRejected = true;
    console.log("duplicate claim rejected:", error?.message ?? error);
  }
  if (!duplicateRejected) throw new Error("duplicate claim unexpectedly succeeded");

  console.log("closing the campaign ...");
  const close = await campaign.callTx.close(creatorSecret);
  console.log("closed:", asJson({ txId: close.public.txId }));

  const remaining = deposit - 1_000n;
  console.log(`withdrawing the remaining ${remaining} tokens ...`);
  const withdraw = await campaign.callTx.withdraw_remaining(
    creatorSecret,
    { bytes: walletBytes },
    remaining,
  );
  console.log("withdrawn:", asJson({ txId: withdraw.public.txId }));

  await sleep(5_000);
  const campaignLeft = await unshieldedBalances(campaignAddress);
  const walletState = await facade.unshielded.waitForSyncedState();
  const walletBalances = walletState.balances ?? {};
  console.log("campaign treasury after withdraw:", asJson(campaignLeft));
  console.log("wallet balances:", asJson(walletBalances));

  const result = {
    network: "preview",
    token: {
      address: tokenAddress,
      color: tokenBalance.tokenType,
      ownerSecret: ownerSecret.toString("hex"),
      deployTxId: token.deployTxData.public.txId,
      mintTxId: mint.public.txId,
    },
    campaign: {
      address: campaignAddress,
      creatorSecret: creatorSecret.toString("hex"),
      deployTxId: campaign.deployTxData.public.txId,
      start: start.toString(),
      end: end.toString(),
      reward: "1000",
      maxClaims: "10",
    },
    toWalletTxId: toWallet.public.txId,
    fundingTxId: funding.public.txId,
    claimTxId: claim.public.txId,
    closeTxId: close.public.txId,
    withdrawTxId: withdraw.public.txId,
    duplicateRejected,
    campaignTreasuryAfter: campaignLeft,
    completedAt: new Date().toISOString(),
  };
  fs.writeFileSync(runPath, `${JSON.stringify(result, null, 2)}\n`, { mode: 0o600 });
  console.log("RESULT", asJson(result));
} finally {
  await facade.stop();
}
