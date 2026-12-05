#!/usr/bin/env node
/**
 * Builds the full Preview wallet facade (shielded + unshielded + dust) from the
 * dedicated test wallet and syncs it against the public Preview network.
 *
 * Kept separate from the CLI scripts so dust registration, deployment and the
 * circuit calls all share exactly one wallet setup.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as bip39 from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import { WalletSeeds } from "@midnightntwrk/wallet-sdk-hd";
import { WalletFacade, WalletEntrySchema, mergeWalletEntries } from "@midnightntwrk/wallet-sdk-facade";
import { ShieldedWallet } from "@midnightntwrk/wallet-sdk-shielded";
import { DustWallet } from "@midnightntwrk/wallet-sdk-dust-wallet";
import { createKeystore, PublicKey, UnshieldedWallet } from "@midnightntwrk/wallet-sdk-unshielded-wallet";
import { InMemoryTransactionHistoryStorage, ProtocolVersion } from "@midnightntwrk/wallet-sdk-abstractions";

const here = path.dirname(fileURLToPath(import.meta.url));
const walletPath = path.resolve(here, "..", ".wallet.json");

export const PREVIEW = {
  networkId: "preview",
  indexerHttpUrl: "https://indexer.preview.midnight.network/api/v4/graphql",
  indexerWsUrl: "wss://indexer.preview.midnight.network/api/v4/graphql/ws",
  relayUrl: "wss://rpc.preview.midnight.network",
  proofServerUrl: "http://127.0.0.1:6300",
};

export function loadWallet() {
  if (!fs.existsSync(walletPath)) throw new Error(`No test wallet at ${walletPath}`);
  const wallet = JSON.parse(fs.readFileSync(walletPath, "utf8"));
  const entropy = bip39.mnemonicToEntropy(wallet.mnemonic, wordlist);
  const seeds = WalletSeeds.fromMasterSeed(entropy);
  const keystore = createKeystore({ kind: "schnorr", secret: seeds.unshielded }, PREVIEW.networkId);
  return { wallet, seeds, keystore };
}

export async function createPreviewFacade() {
  const { seeds, keystore } = loadWallet();

  const configuration = {
    networkId: PREVIEW.networkId,
    indexerClientConnection: {
      indexerHttpUrl: PREVIEW.indexerHttpUrl,
      indexerWsUrl: PREVIEW.indexerWsUrl,
    },
    relayURL: new URL(PREVIEW.relayUrl),
    provingServerUrl: new URL(PREVIEW.proofServerUrl),
    txHistoryStorage: new InMemoryTransactionHistoryStorage(WalletEntrySchema, mergeWalletEntries),
    costParameters: { feeBlocksMargin: 3 },
    forks: ProtocolVersion.V9NativeForkSchedule,
  };

  const facade = await WalletFacade.init({
    configuration,
    shielded: (config) => ShieldedWallet(config).startWithSeed(seeds.shielded),
    unshielded: (config) => UnshieldedWallet(config).startWithPublicKey(PublicKey.fromKeyStore(keystore)),
    dust: (config) => DustWallet({ ...config, skipLedgerV8DustHistory: true }).startWithSeed(seeds.dust),
  });

  await facade.start(seeds);
  return { facade, seeds, keystore };
}

export const asJson = (value) =>
  JSON.stringify(value, (_key, item) => (typeof item === "bigint" ? item.toString() : item), 2);
