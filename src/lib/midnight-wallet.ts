"use client";

import type { Configuration, ConnectedAPI } from "@midnight-ntwrk/dapp-connector-api";

export const WALLET_SESSION_KEY = "midnight-token-studio:wallet-session:v1";

type InjectedWallet = {
  name?: string;
  icon?: string;
  apiVersion?: string;
  connect: (networkId: string) => Promise<ConnectedAPI>;
};

type MidnightWindow = Window & {
  midnight?: Record<string, InjectedWallet>;
};

export type WalletSession = {
  id: string;
  name: string;
  networkId: string;
  address: string;
  dust: { balance: bigint; cap: bigint };
  shielded: {
    shieldedAddress: string;
    shieldedCoinPublicKey: string;
    shieldedEncryptionPublicKey: string;
  };
  configuration: Configuration;
  api: ConnectedAPI;
};

/** Wallets injected through the Midnight DApp Connector, for a picker or diagnostics. */
export function injectedWallets(): Array<{ id: string; name: string }> {
  const wallets = (window as MidnightWindow).midnight ?? {};
  return Object.entries(wallets)
    .filter(([, wallet]) => typeof wallet?.connect === "function")
    .map(([id, wallet]) => ({ id, name: wallet.name ?? id }));
}

/**
 * Connects to the first injected Midnight wallet and reads the identity the UI
 * needs. The keys never leave the wallet; this module only holds the connector.
 */
export async function connectWallet(networkId = "preview", walletId?: string): Promise<WalletSession> {
  const wallets = (window as MidnightWindow).midnight;
  if (!wallets || Object.keys(wallets).length === 0) {
    throw new Error("No Midnight wallet detected. Install Lace (or another DApp Connector wallet) and reload.");
  }

  const entries = Object.entries(wallets).filter(([, wallet]) => typeof wallet?.connect === "function");
  const entry = walletId ? entries.find(([id]) => id === walletId) : entries[0];
  if (!entry) {
    throw new Error(walletId ? `Wallet "${walletId}" is not injected.` : "The injected wallet does not expose connect().");
  }
  const [id, wallet] = entry;

  const api = await wallet.connect(networkId);
  const [unshielded, dust, shielded, configuration] = await Promise.all([
    api.getUnshieldedAddress(),
    api.getDustBalance(),
    api.getShieldedAddresses(),
    api.getConfiguration(),
  ]);
  console.info("Midnight wallet configuration", configuration);

  return {
    id,
    name: wallet.name ?? id,
    networkId,
    address: unshielded.unshieldedAddress,
    dust,
    shielded,
    configuration,
    api,
  };
}
