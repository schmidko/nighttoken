import type { CampaignInput, CreateTokenInput, TransferInput } from "./domain";

/** Backend boundary for wallet-driven ledger actions. Never handle private keys here. */
export interface MidnightAdapter {
  connect(): Promise<{ address: string }>;
  createToken(input: CreateTokenInput): Promise<{ transactionId: string; tokenId: string }>;
  transfer(input: TransferInput): Promise<{ transactionId: string }>;
  createCampaign(input: CampaignInput): Promise<{ transactionId: string; campaignId: string }>;
  claim(campaignId: string): Promise<{ transactionId: string }>;
}

const id = (prefix: string) => `${prefix}_${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`;

/**
 * Usable local workflow for the MVP UI. It never pretends to submit a ledger
 * transaction; switching to wallet mode must replace this adapter, not add a
 * server-side signer.
 */
export const demoAdapter: MidnightAdapter = {
  async connect() { return { address: "mn_addr_preview1demo7g8h9j0k" }; },
  async createToken() { return { transactionId: id("demo_mint"), tokenId: id("token") }; },
  async transfer() { return { transactionId: id("demo_send") }; },
  async createCampaign() { return { transactionId: id("demo_campaign"), campaignId: id("campaign") }; },
  async claim() { return { transactionId: id("demo_claim") }; },
};

/**
 * Guard used until the compiled Compact artifacts and DApp Connector calls are
 * wired in. Keeping this explicit makes a deployment misconfiguration safe.
 */
export const walletAdapter: MidnightAdapter = {
  async connect() { throw new Error("Wallet mode needs the Midnight DApp Connector integration."); },
  async createToken() { throw new Error("Token contract artifacts have not been deployed for this network."); },
  async transfer() { throw new Error("Token contract artifacts have not been deployed for this network."); },
  async createCampaign() { throw new Error("Claim campaign contract artifacts have not been deployed for this network."); },
  async claim() { throw new Error("Claim campaign contract artifacts have not been deployed for this network."); },
};
