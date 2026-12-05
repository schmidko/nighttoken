#!/usr/bin/env node
/**
 * Starts the dedicated Preview test wallet against the public Preview indexer,
 * waits for it to sync and prints its address and unshielded balances.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as bip39 from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import { WalletSeeds } from "@midnightntwrk/wallet-sdk-hd";
import { createKeystore, PublicKey, UnshieldedWallet } from "@midnightntwrk/wallet-sdk-unshielded-wallet";
import {
  InMemoryTransactionHistoryStorage,
  ProtocolVersion,
} from "@midnightntwrk/wallet-sdk-abstractions";

const here = path.dirname(fileURLToPath(import.meta.url));
const walletPath = path.resolve(here, "..", ".wallet.json");

if (!fs.existsSync(walletPath)) {
  console.error(`No test wallet at ${walletPath}. Run "npm run wallet:init" first.`);
  process.exit(1);
}

const { mnemonic } = JSON.parse(fs.readFileSync(walletPath, "utf8"));
const seeds = WalletSeeds.fromMasterSeed(bip39.mnemonicToEntropy(mnemonic, wordlist));
const keystore = createKeystore({ kind: "schnorr", secret: seeds.unshielded }, "preview");

const configuration = {
  networkId: "preview",
  indexerClientConnection: {
    indexerHttpUrl: "https://indexer.preview.midnight.network/api/v4/graphql",
    indexerWsUrl: "wss://indexer.preview.midnight.network/api/v4/graphql/ws",
  },
  txHistoryStorage: new InMemoryTransactionHistoryStorage(),
  forks: ProtocolVersion.V9NativeForkSchedule,
};

const wallet = await UnshieldedWallet(configuration).startWithPublicKey(
  PublicKey.fromKeyStore(keystore),
);
await wallet.start();

try {
  const address = keystore.getBech32Address().toString();
  console.log(`address: ${address}`);
  console.log("syncing from the public Preview indexer ...");
  const state = await wallet.waitForSyncedState();
  const asJson = (value) =>
    JSON.stringify(value, (_key, item) => (typeof item === "bigint" ? item.toString() : item), 2);
  console.log(`synced: ${asJson(state.progress ?? {})}`);
  console.log(`balances: ${asJson(state.balances)}`);
} finally {
  await wallet.stop();
}
