#!/usr/bin/env node
/**
 * Creates or reads the dedicated Preview test wallet used by the smoke test.
 *
 * The seed never leaves this machine: it is written to tools/preview/.wallet.json
 * (gitignored, mode 0600). The Bech32m address is printed on stdout so it can be
 * funded from a wallet that already holds tNIGHT.
 */
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import * as bip39 from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import { WalletSeeds } from "@midnightntwrk/wallet-sdk-hd";
import { createKeystore } from "@midnightntwrk/wallet-sdk-unshielded-wallet";

const here = path.dirname(fileURLToPath(import.meta.url));
const walletPath = path.resolve(here, "..", ".wallet.json");
const showOnly = process.argv.includes("--show");

function deriveAddress(mnemonic) {
  const entropy = bip39.mnemonicToEntropy(mnemonic, wordlist);
  const seeds = WalletSeeds.fromMasterSeed(entropy);
  const keystore = createKeystore({ kind: "schnorr", secret: seeds.unshielded }, "preview");
  return keystore.getBech32Address().toString();
}

function readWallet() {
  if (!fs.existsSync(walletPath)) return undefined;
  const wallet = JSON.parse(fs.readFileSync(walletPath, "utf8"));
  if (typeof wallet.mnemonic !== "string") throw new Error(`${walletPath} has no mnemonic`);
  return wallet;
}

let wallet = readWallet();

if (wallet === undefined) {
  if (showOnly) {
    console.error(`No test wallet at ${walletPath}. Run "npm run wallet:init" first.`);
    process.exit(1);
  }
  const mnemonic = bip39.entropyToMnemonic(randomBytes(32), wordlist);
  wallet = {
    network: "preview",
    createdAt: new Date().toISOString(),
    mnemonic,
    address: deriveAddress(mnemonic),
  };
  fs.writeFileSync(walletPath, `${JSON.stringify(wallet, null, 2)}\n`, { mode: 0o600 });
  console.error(`Created test wallet at ${walletPath} (mode 0600, gitignored).`);
}

const address = deriveAddress(wallet.mnemonic);
if (address !== wallet.address) {
  throw new Error(
    `Stored address ${wallet.address} does not match the stored mnemonic (${address}). Refusing to continue.`,
  );
}

console.log(address);
