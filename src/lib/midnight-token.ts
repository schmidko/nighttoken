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
import { Contract as ClaimCampaignContract } from "@/contracts/claim-campaign/contract/index.js";
import type { WalletSession } from "./midnight-wallet";
import { getMidnightConfig } from "./midnight-config";

const CONTRACTS = {
  "studio-token": {
    assets: "/contracts/studio-token",
    circuits: ["mint_fixed_supply", "transfer"],
  },
  "claim-campaign": {
    assets: "/contracts/claim-campaign",
    circuits: ["deposit", "claim", "close", "withdraw_remaining"],
  },
} as const;

type ContractName = keyof typeof CONTRACTS;

const TOKEN_STORAGE_KEY = "midnight-token-studio:wallet-contracts:v1";
const CAMPAIGN_STORAGE_KEY = "midnight-token-studio:wallet-campaigns:v1";

export type CreatedToken = {
  transactionId: string;
  tokenId: string;
  mintTxId: string;
  tokenColor?: string;
};

type StoredContract = {
  contractAddress: string;
  ownerSecret: string;
  txId: string;
  mintTxId: string;
  tokenColor?: string;
  createdAt: string;
};

export type StoredCampaign = {
  campaignAddress: string;
  tokenId: string;
  creatorSecret: string;
  reward: string;
  maxClaims: number;
  deposit: string;
  start: number;
  end: number;
  createdAt: string;
};

export type CreateCampaignResult = {
  campaignAddress: string;
  deployTxId: string;
  toWalletTxId: string;
  depositTxId: string;
};

type DeployResult = {
  deployTxData: { public: { txId: string; contractAddress: string } };
  callTx: Record<string, (...args: unknown[]) => Promise<{ public: { txId: string } }>>;
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function fromHex(hex: string): Uint8Array {
  return Uint8Array.from(hex.match(/.{1,2}/g)?.map((byte) => Number.parseInt(byte, 16)) ?? []);
}

function loadTokens(): Record<string, StoredContract> {
  try {
    return JSON.parse(window.localStorage.getItem(TOKEN_STORAGE_KEY) ?? "{}") as Record<string, StoredContract>;
  } catch {
    return {};
  }
}

function saveToken(record: StoredContract): void {
  const all = loadTokens();
  all[record.contractAddress] = record;
  window.localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(all));
}

export function getStoredToken(tokenId: string): StoredContract | undefined {
  return loadTokens()[tokenId];
}

function loadCampaigns(): Record<string, StoredCampaign> {
  try {
    return JSON.parse(window.localStorage.getItem(CAMPAIGN_STORAGE_KEY) ?? "{}") as Record<string, StoredCampaign>;
  } catch {
    return {};
  }
}

function saveCampaign(record: StoredCampaign): void {
  const all = loadCampaigns();
  all[record.campaignAddress] = record;
  window.localStorage.setItem(CAMPAIGN_STORAGE_KEY, JSON.stringify(all));
}

export function getStoredCampaign(campaignAddress: string): StoredCampaign | undefined {
  return loadCampaigns()[campaignAddress];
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

function compiledContractFor(name: ContractName, ctor: unknown) {
  const contract = ctor as unknown as Parameters<typeof CompiledContract.make>[1];
  return CompiledContract.make(name, contract).pipe(
    CompiledContract.withVacantWitnesses,
    CompiledContract.withCompiledFileAssets(`${window.location.origin}${CONTRACTS[name].assets}`),
  );
}

async function buildProviders(session: WalletSession, name: ContractName) {
  const origin = window.location.origin;
  const meta = CONTRACTS[name];
  const zkConfigProvider = new FetchZkConfigProvider(`${origin}${meta.assets}`, {
    // The provider stores `fetch` and calls it as a method, which browsers reject
    // with "Illegal invocation". Bind it to window explicitly.
    fetchFunc: window.fetch.bind(window),
  });
  // Fetch the artifacts in the page first: a wallet that proves remotely must not
  // be asked to reach this dev server itself. The provider caches these values.
  await Promise.all([
    zkConfigProvider.getArtifactRuntimeVersion(),
    ...meta.circuits.flatMap((circuit) => [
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

/** Reads the unshielded token balance a contract itself holds (its treasury). */
export async function getTreasuryBalance(
  contractAddress: string,
): Promise<{ tokenColor: string; balance: bigint } | null> {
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

async function waitForTokenColor(address: string, timeoutMs = 120_000): Promise<string | undefined> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const treasury = await getTreasuryBalance(address);
    if (treasury) return treasury.tokenColor;
    await sleep(3_000);
  }
  return undefined;
}

async function waitForWalletToken(
  session: WalletSession,
  color: string,
  minimum: bigint,
  timeoutMs = 180_000,
): Promise<bigint> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const balances = (await session.api.getUnshieldedBalances()) as Record<string, bigint>;
    const value = BigInt(balances[color] ?? 0);
    if (value >= minimum) return value;
    await sleep(3_000);
  }
  throw new Error("The wallet did not sync the token deposit in time.");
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
  const providers = await buildProviders(session, "studio-token");
  const ownerSecret = crypto.getRandomValues(new Uint8Array(32));
  const supply = BigInt(input.totalSupply.replace(/[^0-9]/g, "") || "0");
  if (supply <= BigInt(0)) throw new Error("The token supply must be positive.");

  onProgress?.("Step 1 of 2: deploy the token contract — confirm in your wallet.");
  const deployed = (await deployContract(providers as never, {
    compiledContract: compiledContractFor("studio-token", StudioTokenContract) as never,
    privateStateId: "studio-token",
    initialPrivateState: {},
    args: [ownerSecret],
  } as never)) as unknown as DeployResult;

  const contractAddress = deployed.deployTxData.public.contractAddress;
  onProgress?.("Step 2 of 2: mint the fixed supply — confirm again in your wallet.");
  const mint = await deployed.callTx.mint_fixed_supply(ownerSecret, supply);

  onProgress?.("Waiting for the token to be indexed…");
  const tokenColor = await waitForTokenColor(contractAddress);

  const record: StoredContract = {
    contractAddress,
    ownerSecret: toHex(ownerSecret),
    txId: deployed.deployTxData.public.txId,
    mintTxId: mint.public.txId,
    tokenColor,
    createdAt: new Date().toISOString(),
  };
  saveToken(record);
  console.info("Token deployed on Preview", record);

  return {
    transactionId: record.txId,
    tokenId: contractAddress,
    mintTxId: record.mintTxId,
    tokenColor,
  };
}

/** Sends part of a token's treasury to a Preview unshielded address. */
export async function transferWithWallet(
  session: WalletSession,
  input: { tokenId: string; recipient: string; amount: string },
): Promise<{ transactionId: string }> {
  const record = loadTokens()[input.tokenId];
  if (!record) {
    throw new Error("This token was not created in wallet mode on this device.");
  }

  const providers = await buildProviders(session, "studio-token");
  const deployed = (await findDeployedContract(providers as never, {
    compiledContract: compiledContractFor("studio-token", StudioTokenContract) as never,
    contractAddress: record.contractAddress as never,
    // The contract has no witnesses, so there is no private state to name.
  } as never)) as unknown as DeployResult;

  const amount = BigInt(input.amount.replace(/[^0-9]/g, "") || "0");
  if (amount <= BigInt(0)) throw new Error("The transfer amount must be positive.");

  const transfer = (await deployed.callTx.transfer(
    fromHex(record.ownerSecret),
    { bytes: decodeAddress(input.recipient) },
    amount,
  )) as unknown as { public: { txId: string } };

  return { transactionId: transfer.public.txId };
}

/**
 * Deploys a claim campaign and funds it. Three wallet confirmations:
 * deploy, move the deposit into the wallet, deposit into the campaign.
 */
export async function createCampaignWithWallet(
  session: WalletSession,
  input: {
    tokenId: string;
    name: string;
    reward: string;
    maxClaims: number;
    deposit: string;
    start: number;
    end: number;
  },
  onProgress?: (message: string) => void,
): Promise<CreateCampaignResult> {
  if (session.networkId !== "preview") {
    throw new Error("Switch the wallet to Midnight Preview before creating a campaign.");
  }

  const tokenRecord = loadTokens()[input.tokenId];
  if (!tokenRecord) {
    throw new Error("This token was not created in wallet mode on this device. Create a token first.");
  }
  if (!tokenRecord.tokenColor) {
    throw new Error("The token color is unknown. Recreate the token in wallet mode so the campaign can reference it.");
  }

  const reward = BigInt(input.reward.replace(/[^0-9]/g, "") || "0");
  const deposit = BigInt(input.deposit.replace(/[^0-9]/g, "") || "0");
  const maxClaims = BigInt(input.maxClaims);
  if (reward <= BigInt(0) || deposit <= BigInt(0) || maxClaims <= BigInt(0)) {
    throw new Error("Reward, maximum claims and deposit must all be positive.");
  }
  if (deposit < reward * maxClaims) {
    throw new Error("The deposit must cover reward × maximum claims.");
  }
  if (input.end <= input.start) {
    throw new Error("The campaign must end after it starts.");
  }

  const creatorSecret = crypto.getRandomValues(new Uint8Array(32));
  const tokenColor = fromHex(tokenRecord.tokenColor);
  const walletBytes = decodeAddress(session.address);

  onProgress?.("Step 1 of 3: deploy the campaign — confirm in your wallet.");
  const campaignProviders = await buildProviders(session, "claim-campaign");
  const campaign = (await deployContract(campaignProviders as never, {
    compiledContract: compiledContractFor("claim-campaign", ClaimCampaignContract) as never,
    privateStateId: "claim-campaign",
    initialPrivateState: {},
    args: [creatorSecret, tokenColor, reward, maxClaims, BigInt(input.start), BigInt(input.end)],
  } as never)) as unknown as DeployResult;
  const campaignAddress = campaign.deployTxData.public.contractAddress;

  onProgress?.("Step 2 of 3: move the deposit into your wallet — confirm in your wallet.");
  const tokenProviders = await buildProviders(session, "studio-token");
  const token = (await findDeployedContract(tokenProviders as never, {
    compiledContract: compiledContractFor("studio-token", StudioTokenContract) as never,
    contractAddress: tokenRecord.contractAddress as never,
  } as never)) as unknown as DeployResult;
  const toWallet = (await token.callTx.transfer(
    fromHex(tokenRecord.ownerSecret),
    { bytes: walletBytes },
    deposit,
  )) as unknown as { public: { txId: string } };

  onProgress?.("Waiting for the wallet to sync the deposit…");
  await waitForWalletToken(session, tokenRecord.tokenColor, deposit);

  onProgress?.("Step 3 of 3: deposit into the campaign — confirm in your wallet.");
  const funding = (await campaign.callTx.deposit(creatorSecret, deposit)) as unknown as {
    public: { txId: string };
  };

  saveCampaign({
    campaignAddress,
    tokenId: tokenRecord.contractAddress,
    creatorSecret: toHex(creatorSecret),
    reward: reward.toString(),
    maxClaims: Number(maxClaims),
    deposit: deposit.toString(),
    start: input.start,
    end: input.end,
    createdAt: new Date().toISOString(),
  });

  return {
    campaignAddress,
    deployTxId: campaign.deployTxData.public.txId,
    toWalletTxId: toWallet.public.txId,
    depositTxId: funding.public.txId,
  };
}

/** Claims once from an open campaign. The campaign enforces one claim per wallet. */
export async function claimCampaignWithWallet(
  session: WalletSession,
  campaignAddress: string,
  onProgress?: (message: string) => void,
): Promise<{ transactionId: string }> {
  if (session.networkId !== "preview") {
    throw new Error("Switch the wallet to Midnight Preview before claiming.");
  }

  onProgress?.("Preparing the campaign artifacts…");
  const providers = await buildProviders(session, "claim-campaign");
  const campaign = (await findDeployedContract(providers as never, {
    compiledContract: compiledContractFor("claim-campaign", ClaimCampaignContract) as never,
    contractAddress: campaignAddress as never,
  } as never)) as unknown as DeployResult;

  onProgress?.("Confirm the claim in your wallet…");
  const claim = (await campaign.callTx.claim({ bytes: decodeAddress(session.address) })) as unknown as {
    public: { txId: string };
  };

  return { transactionId: claim.public.txId };
}
