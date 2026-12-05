export type MidnightNetwork = "preview" | "preprod" | "local";

export type MidnightConfig = {
  network: MidnightNetwork;
  rpcUrl: string;
  indexerUrl: string;
  proofServerUrl: string;
  mode: "demo" | "wallet";
};

/**
 * Only public endpoints belong here. Never put a wallet seed, a Blockfrost key,
 * or a private proving key in NEXT_PUBLIC_* variables.
 */
export function getMidnightConfig(): MidnightConfig {
  const network = (process.env.NEXT_PUBLIC_MIDNIGHT_NETWORK ?? "preview") as MidnightNetwork;
  const defaults: Record<MidnightNetwork, Pick<MidnightConfig, "rpcUrl" | "indexerUrl">> = {
    preview: {
      rpcUrl: "https://rpc.preview.midnight.network",
      indexerUrl: "https://indexer.preview.midnight.network/api/v4/graphql",
    },
    preprod: {
      rpcUrl: "https://rpc.midnight-preprod.blockfrost.io",
      indexerUrl: "https://midnight-preprod.blockfrost.io/api/v0",
    },
    local: {
      rpcUrl: "http://127.0.0.1:9944",
      indexerUrl: "http://127.0.0.1:8088/api/v4/graphql",
    },
  };
  return {
    network: defaults[network] ? network : "preview",
    rpcUrl: process.env.NEXT_PUBLIC_MIDNIGHT_RPC_URL ?? defaults[network]?.rpcUrl ?? defaults.preview.rpcUrl,
    indexerUrl: process.env.NEXT_PUBLIC_MIDNIGHT_INDEXER_URL ?? defaults[network]?.indexerUrl ?? defaults.preview.indexerUrl,
    proofServerUrl: process.env.NEXT_PUBLIC_MIDNIGHT_PROOF_SERVER_URL ?? "http://127.0.0.1:6300",
    mode: process.env.NEXT_PUBLIC_MIDNIGHT_MODE === "wallet" ? "wallet" : "demo",
  };
}
