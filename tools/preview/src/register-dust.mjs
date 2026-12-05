#!/usr/bin/env node
/**
 * Registers the test wallet's tNIGHT for dust generation on Preview.
 *
 * A first registration is self-funded: the fee comes from the dust the NIGHT
 * has generated retroactively. If that is not enough yet, the wallet waits for
 * the projection to cover the fee and retries once.
 */
import { createPreviewFacade, asJson } from "./preview-wallet.mjs";

const { facade, keystore } = await createPreviewFacade();

try {
  console.log("waiting for unshielded wallet sync ...");
  const unshieldedState = await facade.unshielded.waitForSyncedState();
  const coins = unshieldedState.availableCoins.filter((coin) => !coin.registeredForDustGeneration);
  console.log(`available NIGHT utxos: ${coins.length}`);
  console.log(asJson(coins.map((coin) => ({ value: coin.value, registered: coin.registeredForDustGeneration }))));

  if (coins.length === 0) {
    console.log("nothing to register");
  } else {
    const verifyingKey = keystore.getPublicKey();
    const sign = keystore.signDataAsync;

    const register = () =>
      facade.registerNightUtxosForDustGeneration(coins, verifyingKey, sign);

    let recipe;
    try {
      recipe = await register();
    } catch (error) {
      console.log("first registration attempt failed:", error?._tag ?? error?.message ?? error);
      if (typeof facade.waitForGeneratedDust === "function" && error?.fee !== undefined) {
        console.log("waiting for generated dust to cover the registration fee ...");
        await facade.waitForGeneratedDust(coins, error.fee, { timeoutMs: 300_000 });
        recipe = await register();
      } else {
        throw error;
      }
    }

    console.log("registration built, finalizing (proving + balancing) ...");
    const finalized = await facade.finalizeRecipe(recipe);
    console.log("submitting registration ...");
    const txId = await facade.submitTransaction(finalized);
    console.log(`registration submitted: ${txId}`);
  }
} finally {
  await facade.stop();
}
