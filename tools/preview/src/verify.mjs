#!/usr/bin/env node
/**
 * Reads the deployed contract back from the Preview indexer and prints the
 * recorded smoke-test result. No wallet sync required.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { indexerPublicDataProvider } from "@midnight-ntwrk/midnight-js-indexer-public-data-provider";
import { asJson, PREVIEW } from "./preview-wallet.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const runPath = path.resolve(here, "..", "preview-run.json");

const provider = indexerPublicDataProvider({
  queryURL: PREVIEW.indexerHttpUrl,
  subscriptionURL: PREVIEW.indexerWsUrl,
});

const run = fs.existsSync(runPath) ? JSON.parse(fs.readFileSync(runPath, "utf8")) : undefined;
const address = process.argv[2] ?? run?.contractAddress;
if (!address) {
  console.error("No contract address. Pass one as an argument or run `npm run deploy` first.");
  process.exit(1);
}

const read = await provider.queryContractState(address);
console.log(
  asJson({
    contractAddress: address,
    exists: read !== null,
    era: read?.contractState?.era,
    protocolVersion: read?.protocolVersion,
    ...(run && run.contractAddress === address ? { run } : {}),
  }),
);
