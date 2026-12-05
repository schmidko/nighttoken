"use client";

import { CompiledContract } from "@midnight-ntwrk/compact-js";
import { deployContract, findDeployedContract } from "@midnight-ntwrk/midnight-js-contracts";
import {
  dappConnectorProofProvider,
  dappConnectorWalletProviders,
} from "@midnight-ntwrk/midnight-js-dapp-connector-proof-provider";
import { FetchZkConfigProvider } from "@midnight-ntwrk/midnight-js-fetch-zk-config-provider";
import { indexerPublicDataProvider } from "@midnight-ntwrk/midnight-js-indexer-public-data-provider";
import type { PrivateStateProvider } from "@midnight-ntwrk/midnight-js-types";
import { CostModel } from "@midnightntwrk/ledger-v9";
import { MidnightBech32m, UnshieldedAddress } from "@midnightntwrk/wallet-sdk-address-format";
import { Contract as StudioTokenContract } from "@/contracts/studio-token/contract/index.js";
import type { WalletSession } from "./midnight-wallet";
import { getMidnightConfig } from "./midnight-config";

const ASSETS_URL = "/contracts/studio-token";
const STORAGE_KEY = "midnight-token-studio:wallet-contracts:v1";

export type CreatedToken = {
  transactionId: string;
  tokenId: string;
  mintTxId: string;
};

type StoredContract = {
  contractAddress: string;
  ownerSecret: string;
  txId: string;
  mintTxId: string;
  createdAt: string;
};

type DeployResult = {
  deployTxData: { public: { txId: string; contractAddress: string } };
  callTx: Record<string, (...args: unknown[]) => Promise<{ public: { txId: string } }>>;
};

type CallResult = { public: { txId: string } };

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function fromHex(hex: string): Uint8Array {
  return Uint8Array.from(hex.match(/.{1,2}/g)?.map((byte) => Number.parseInt(byte, 16)) ?? []);
}

function loadContracts(): Record<string, StoredContract> {
  try {
    return JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}") as Record<string, StoredContract>;
  } catch {
    return {};
  }
}

function saveContract(record: StoredContract): void {
  const all = loadContracts();
  all[record.contractAddress] = record;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
}

function decodeAddress(address: string): Uint8Array {
  const decoded = MidnightBech32m.parse(address.trim()).decode(UnshieldedAddress, "preview");
  return new Uint8Array(decoded.data);
}

function officialIndexer() {
  const config = getMidnightConfig();
  const subscriptionURL = config.indexerUrl.replace(/^http/, "ws").replace(/\/graphql$/, "/graphql/ws");
  return { queryURL: config.indexerUrl, subscriptionURL };
}



function createPrivateStateProvider(): PrivateStateProvider {
  const states = new Map<string, Map<string, unknown>>();
  const signingKeys = new Map<string, unknown>();

  const view = (address: string) => {
    const key = address.toLowerCase();
    let store = states.get(key);
    if (!store) {
      store = new Map();
      states.set(key, store);
    }
    return {
      async get(id: string) {
        return store.get(id);
      },
      async set(id: string, state: unknown) {
        store.set(id, state);
      },
      async remove(id: string) {
        store.delete(id);
      },
      async clear() {
        store.clear();
      },
    };
  };

  return {
    forContract: (address: string) => view(address),
    clearAll: async () => states.clear(),
    setSigningKey: async (address: string, key: unknown) => {
      signingKeys.set(address.toLowerCase(), key);
    },
    getSigningKey: async (address: string) => signingKeys.get(address.toLowerCase()) ?? null,
    removeSigningKey: async (address: string) => {
      signingKeys.delete(address.toLowerCase());
    },
    clearSigningKeys: async () => signingKeys.clear(),
    exportPrivateStates: async () => {
      throw new Error("Private state export is not supported in the browser demo.");
    },
    importPrivateStates: async () => {
      throw new Error("Private state import is not supported in the browser demo.");
    },
    exportSigningKeys: async () => {
      throw new Error("Signing key export is not supported in the browser demo.");
    },
    importSigningKeys: async () => {
      throw new Error("Signing key import is not supported in the browser demo.");
    },
  } as unknown as PrivateStateProvider;
}

function compiledContract() {
  const contract = StudioTokenContract as unknown as Parameters<typeof CompiledContract.make>[1];
  return CompiledContract.make("studio-token", contract).pipe(
    CompiledContract.withVacantWitnesses,
    CompiledContract.withCompiledFileAssets(`${window.location.origin}${ASSETS_URL}`),
  );
}

async function buildProviders(session: WalletSession) {
  const origin = window.location.origin;
  const zkConfigProvider = new FetchZkConfigProvider(`${origin}${ASSETS_URL}`, {
    // The provider stores `fetch` and calls it as a method, which browsers reject
    // with "Illegal invocation". Bind it to window explicitly.
    fetchFunc: window.fetch.bind(window),
  });
  // Fetch the artifacts in the page first: a wallet that proves remotely must not be
  // asked to reach this dev server itself. The provider caches these values.
  await Promise.all([
    zkConfigProvider.getArtifactRuntimeVersion(),
    ...["mint_fixed_supply", "transfer"].flatMap((circuit) => [
      zkConfigProvider.getProverKey(circuit),
      zkConfigProvider.getVerifierKey(circuit),
      zkConfigProvider.getZKIR(circuit),
    ]),
  ]);
  const proofProvider = await dappConnectorProofProvider(
    session.api,
    zkConfigProvider,
    CostModel.initialCostModel(),
  );
  const { walletProvider, midnightProvider } = await dappConnectorWalletProviders(session.api);
  // Read through the public Preview indexer. The wallet's own indexer URL can
  // carry a short-lived session token that expires while the page is open.
  const publicDataProvider = indexerPublicDataProvider(officialIndexer());

  return {
    privateStateProvider: createPrivateStateProvider(),
    publicDataProvider,
    zkConfigProvider,
    proofProvider,
    walletProvider,
    midnightProvider,
    config: { networkId: "preview", ttlSeconds: 3600 },
  };
}

/** Deploys a fresh studio-token instance and mints its fixed supply. */
export async function createTokenWithWallet(
  session: WalletSession,
  input: { name: string; symbol: string; totalSupply: string; decimals: number },
  onProgress?: (message: string) => void,
): Promise<CreatedToken> {
  if (session.networkId !== "preview") {
    throw new Error("Switch the wallet to Midnight Preview before creating a token.");
  }

  onProgress?.("Preparing the wallet and ZK artifacts…");
  const providers = await buildProviders(session);
  const ownerSecret = crypto.getRandomValues(new Uint8Array(32));
  const supply = BigInt(input.totalSupply.replace(/[^0-9]/g, "") || "0");
  if (supply <= BigInt(0)) throw new Error("The token supply must be positive.");

  onProgress?.("Step 1 of 2: deploy the token contract — confirm in your wallet.");
  const deployed = (await deployContract(providers as never, {
    compiledContract: compiledContract() as never,
    privateStateId: "studio-token",
    initialPrivateState: {},
    args: [ownerSecret],
  } as never)) as unknown as DeployResult;

  const contractAddress = deployed.deployTxData.public.contractAddress;
  onProgress?.("Step 2 of 2: mint the fixed supply — confirm again in your wallet.");
  const mint = await deployed.callTx.mint_fixed_supply(ownerSecret, supply);
  const record: StoredContract = {
    contractAddress,
    ownerSecret: toHex(ownerSecret),
    txId: deployed.deployTxData.public.txId,
    mintTxId: mint.public.txId,
    createdAt: new Date().toISOString(),
  };
  saveContract(record);
  console.info("Token deployed on Preview", record);

  return {
    transactionId: record.txId,
    tokenId: contractAddress,
    mintTxId: record.mintTxId,
  };
}

/** Reads the unshielded token balance the contract itself holds (its treasury). */
export async function getTreasuryBalance(
  session: WalletSession,
  contractAddress: string,
): Promise<{ tokenColor: string; balance: bigint } | null> {
  // Read through the public Preview indexer. The wallet's own indexer URL can
  // carry a short-lived session token that expires while the page is open.
  const publicDataProvider = indexerPublicDataProvider(officialIndexer());
  const balances = (await publicDataProvider.queryUnshieldedBalances(
    contractAddress as never,
  )) as ReadonlyArray<{ balance: bigint; tokenType: string }> | null;
  if (!balances) return null;

  const entries = balances
    .filter((entry) => entry.balance > BigInt(0) && !/^0+$/.test(entry.tokenType))
    .sort((left, right) => (right.balance > left.balance ? 1 : right.balance < left.balance ? -1 : 0));
  const best = entries[0];
  return best ? { tokenColor: String(best.tokenType), balance: best.balance } : null;
}

/** Sends part of a token's treasury to a Preview unshielded address. */
export async function transferWithWallet(
  session: WalletSession,
  input: { tokenId: string; recipient: string; amount: string },
): Promise<{ transactionId: string }> {
  const record = loadContracts()[input.tokenId];
  if (!record) {
    throw new Error("This token was not created in wallet mode on this device.");
  }

  const providers = await buildProviders(session);
  const deployed = (await findDeployedContract(providers as never, {
    compiledContract: compiledContract() as never,
    contractAddress: record.contractAddress as never,
    // The contract has no witnesses, so there is no private state to name.
    // Naming an id the provider holds nothing under is refused explicitly.
  } as never)) as unknown as DeployResult;

  const amount = BigInt(input.amount.replace(/[^0-9]/g, "") || "0");
  if (amount <= BigInt(0)) throw new Error("The transfer amount must be positive.");

  const transfer = (await deployed.callTx.transfer(
    fromHex(record.ownerSecret),
    { bytes: decodeAddress(input.recipient) },
    amount,
  )) as unknown as CallResult;

  return { transactionId: transfer.public.txId };
}
