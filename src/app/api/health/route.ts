import { NextResponse } from "next/server";
import { getMidnightConfig } from "@/lib/midnight-config";

export function GET() {
  const config = getMidnightConfig();
  return NextResponse.json({
    status: "ok",
    app: "midnight-token-studio",
    network: config.network,
    mode: config.mode,
    configured: {
      rpc: Boolean(config.rpcUrl),
      indexer: Boolean(config.indexerUrl),
      proofServer: Boolean(config.proofServerUrl),
    },
  });
}
