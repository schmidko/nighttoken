import { createPreviewFacade, asJson } from "./preview-wallet.mjs";

const { facade, keystore } = await createPreviewFacade();
console.log(`address: ${keystore.getBech32Address().toString()}`);
const sub = facade.state().subscribe((state) => {
  console.log("STATE", asJson({
    isSynced: state.isSynced,
    shielded: state.shielded?.progress,
    unshielded: state.unshielded?.progress,
    dust: state.dust?.progress,
    dustBalance: typeof state.dust?.balance === "function" ? state.dust.balance(new Date()) : state.dust?.balance,
    coins: state.unshielded?.availableCoins?.map((c) => ({ value: c.value, registered: c.registeredForDustGeneration })),
  }));
});
setTimeout(async () => { sub.unsubscribe(); await facade.stop(); process.exit(0); }, 20000);
