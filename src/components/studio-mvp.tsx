"use client";

import { ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { demoAdapter } from "@/lib/midnight-adapter";
import { getMidnightConfig } from "@/lib/midnight-config";
import type { WalletSession } from "@/lib/midnight-wallet";
import type { Campaign, EligibilityMode, StudioToken } from "@/lib/domain";

type Screen = "dashboard" | "token" | "send" | "bulk" | "campaign";
type BatchRow = { address: string; amount: string };
type Activity = { id: string; text: string; at: string };
type PersistedStudio = { tokens: StudioToken[]; campaigns: Campaign[]; activity: Activity[] };

const STORAGE_KEY = "midnight-token-studio:mvp:v1";
const WALLET_SESSION_KEY = "midnight-token-studio:wallet-session:v1";
const input = "mt-1 w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-sm outline-none placeholder:text-white/25 focus:border-[#b8f563]";
const defaultData: PersistedStudio = { tokens: [], campaigns: [], activity: [] };

export default function StudioMvp() {
  const config = useMemo(() => getMidnightConfig(), []);
  const [screen, setScreen] = useState<Screen>("dashboard");
  const [wallet, setWallet] = useState<string | null>(null);
  const [session, setSession] = useState<WalletSession | null>(null);
  const [wallets, setWallets] = useState<Array<{ id: string; name: string }>>([]);
  const [walletMenuOpen, setWalletMenuOpen] = useState(false);
  const [data, setData] = useState<PersistedStudio>(defaultData);
  const [ready, setReady] = useState(false);
  const [selectedTokenId, setSelectedTokenId] = useState<string>("");
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const autoConnectTried = useRef(false);

  useEffect(() => {
    const hydration = window.setTimeout(() => {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) setData(JSON.parse(saved) as PersistedStudio);
      setReady(true);
    }, 0);
    return () => window.clearTimeout(hydration);
  }, []);
  useEffect(() => { if (ready) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); }, [data, ready]);
  useEffect(() => {
    if (!notice || busy) return;
    const timer = window.setTimeout(() => setNotice(null), 10000);
    return () => window.clearTimeout(timer);
  }, [notice, busy]);
  useEffect(() => {
    let active = true;
    const load = () => {
      import("@/lib/midnight-wallet")
        .then(({ injectedWallets }) => {
          if (!active) return;
          const list = injectedWallets();
          console.info("Detected Midnight wallets", list);
          setWallets(list);
        })
        .catch(() => undefined);
    };
    load();
    const interval = window.setInterval(load, 500);
    const stop = window.setTimeout(() => window.clearInterval(interval), 10000);
    window.addEventListener("focus", load);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.clearTimeout(stop);
      window.removeEventListener("focus", load);
    };
  }, []);

  const selected = data.tokens.find((token) => token.id === selectedTokenId) ?? data.tokens[0];
  const appendActivity = (text: string) => setData((current) => ({ ...current, activity: [{ id: crypto.randomUUID(), text, at: new Date().toISOString() }, ...current.activity].slice(0, 12) }));
  const connect = useCallback(async (selectedWalletId?: string) => {
    if (config.mode === "wallet") {
      try {
        const { connectWallet } = await import("@/lib/midnight-wallet");
        const connected = await connectWallet(config.network, selectedWalletId);
        setSession(connected);
        setWallet(connected.address);
        window.localStorage.setItem(WALLET_SESSION_KEY, JSON.stringify({ walletId: connected.id, networkId: connected.networkId }));
        setNotice(`${connected.name} connected on ${connected.networkId}. tDUST: ${connected.dust.balance.toString()}.`);
      } catch (error) {
        setNotice(error instanceof Error ? error.message : "Wallet connection failed.");
      }
      return;
    }
    const result = await demoAdapter.connect();
    setWallet(result.address);
    setNotice("Demo wallet connected. Set NEXT_PUBLIC_MIDNIGHT_MODE=wallet to use a real Midnight wallet.");
  }, [config]);
  useEffect(() => {
    if (autoConnectTried.current || wallets.length === 0) return;
    let saved: { walletId?: string } | null = null;
    try {
      saved = JSON.parse(window.localStorage.getItem(WALLET_SESSION_KEY) ?? "null") as { walletId?: string } | null;
    } catch {
      saved = null;
    }
    if (!saved?.walletId) return;
    if (!wallets.some((entry) => entry.id === saved?.walletId)) return;
    autoConnectTried.current = true;
    const timer = window.setTimeout(() => { void connect(saved.walletId); }, 0);
    return () => window.clearTimeout(timer);
  }, [wallets, connect]);

  const createToken = async (values: { name: string; symbol: string; supply: string; decimals: number }) => {
    if (config.mode === "wallet") {
    if (!session) { setNotice("Connect a wallet first."); return; }
    setBusy(true);
    setNotice("Preparing the deployment…");
    try {
      const { createTokenWithWallet } = await import("@/lib/midnight-token");
      const result = await createTokenWithWallet(session, { name: values.name, symbol: values.symbol, totalSupply: values.supply, decimals: values.decimals }, setNotice);
      const token: StudioToken = { id: result.tokenId, name: values.name, symbol: values.symbol, totalSupply: values.supply, decimals: values.decimals, balance: values.supply, locked: "0", color: result.tokenColor };
      setData((current) => ({ ...current, tokens: [...current.tokens, token] }));
      setSelectedTokenId(token.id);
      appendActivity(`Deployed ${token.symbol} at ${result.tokenId} (${result.transactionId}).`);
      setScreen("dashboard");
      setNotice(`${token.symbol} deployed on Preview. The fixed supply sits in the contract treasury; use Send to distribute it.`);
    } catch (error) {
      console.error("Token deployment failed", error);
      setNotice(errorText(error));
    } finally {
      setBusy(false);
    }
    return;
  }
    const result = await demoAdapter.createToken({ name: values.name, symbol: values.symbol, totalSupply: values.supply, decimals: values.decimals });
    const token: StudioToken = { id: result.tokenId, name: values.name, symbol: values.symbol, totalSupply: values.supply, decimals: values.decimals, balance: values.supply, locked: "0" };
    setData((current) => ({ ...current, tokens: [...current.tokens, token] })); setSelectedTokenId(token.id); appendActivity(`Created ${token.symbol} draft (${result.transactionId}).`); setScreen("dashboard"); setNotice(`${token.symbol} created in demo mode. Its mint action is ready to map to the wallet adapter.`);
  };
  const fetchTreasuryMax = async (tokenId: string): Promise<string | null> => {
    const token = data.tokens.find((item) => item.id === tokenId);
    if (config.mode !== "wallet" || !session) return token?.balance ?? null;
    const { getTreasuryBalance } = await import("@/lib/midnight-token");
    const treasury = await getTreasuryBalance(tokenId);
    return treasury ? treasury.balance.toString() : null;
  };
  const send = async (recipient: string, amount: string) => { if (!selected) return; if (config.mode === "wallet") {
    if (!session) { setNotice("Connect a wallet first."); return; }
    setBusy(true);
    setNotice("Approve the transfer in your wallet. After signing, the app waits for block inclusion.");
    try {
      const { transferWithWallet } = await import("@/lib/midnight-token");
      const result = await transferWithWallet(session, { tokenId: selected.id, recipient, amount });
      appendActivity(`Sent ${amount} ${selected.symbol} to ${recipient.slice(0, 15)}… (${result.transactionId}).`);
      setData((current) => ({ ...current, tokens: current.tokens.map((item) => item.id === selected.id ? { ...item, balance: debitBalance(item.balance, amount) } : item) }));
      setNotice("Transfer submitted to Preview.");
      setScreen("dashboard");
    } catch (error) {
      console.error("Transfer failed", error);
      setNotice(errorText(error));
    } finally {
      setBusy(false);
    }
    return;
  } const result = await demoAdapter.transfer({ tokenId: selected.id, recipient, amount }); appendActivity(`Prepared ${amount} ${selected.symbol} for ${recipient.slice(0, 15)}… (${result.transactionId}).`); setData((current) => ({ ...current, tokens: current.tokens.map((item) => item.id === selected.id ? { ...item, balance: debitBalance(item.balance, amount) } : item) })); setNotice("Transfer validated and added to activity. Wallet confirmation is required in live mode."); setScreen("dashboard"); };
  const createCampaign = async (form: Omit<Campaign, "id" | "claimCount">) => {
    if (config.mode === "wallet") {
    if (!session) { setNotice("Connect a wallet first."); return; }
    if (form.eligibility !== "open") { setNotice("V1 supports open campaigns only. Whitelist and NIGHT eligibility are not enforced yet."); return; }
    const tokenId = form.tokenId ?? "";
    const token = data.tokens.find((item) => item.id === tokenId);
    if (!token) { setNotice("Select a token created in wallet mode."); return; }
    const start = Math.floor(new Date(form.startsAt).getTime() / 1000);
    const end = Math.floor(new Date(form.endsAt).getTime() / 1000);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) { setNotice("Choose a valid start and end time."); return; }
    if (!form.deposit || Number(form.deposit) <= 0) { setNotice("Enter the campaign deposit."); return; }
    setBusy(true);
    setNotice("Preparing the campaign…");
    try {
      const { createCampaignWithWallet } = await import("@/lib/midnight-token");
      const result = await createCampaignWithWallet(session, {
        tokenId,
        name: form.name,
        reward: form.reward,
        maxClaims: form.maxClaims,
        deposit: form.deposit,
        start,
        end,
      }, setNotice);
      const campaign: Campaign = { ...form, id: result.campaignAddress, contractAddress: result.campaignAddress, tokenId, claimCount: 0, walletMode: true };
      setData((current) => ({ ...current, campaigns: [...current.campaigns, campaign] }));
      appendActivity(`Deployed campaign “${form.name}” at ${result.campaignAddress} (${result.deployTxId}).`);
      setScreen("dashboard");
      setNotice(`${form.name} is live. Claim page: /claim/${result.campaignAddress}`);
    } catch (error) {
      console.error("Campaign creation failed", error);
      setNotice(errorText(error));
    } finally {
      setBusy(false);
    }
    return;
  } const result = await demoAdapter.createCampaign(form); setData((current) => ({ ...current, campaigns: [...current.campaigns, { ...form, id: result.campaignId, claimCount: 0 }] })); appendActivity(`Prepared campaign “${form.name}” (${result.transactionId}).`); setScreen("dashboard"); setNotice("Campaign draft created. Vault deployment and token deposit are the remaining wallet-mode actions."); };

  return <main className="min-h-screen bg-[#09090d] text-[#f7f4ed]"><header className="border-b border-white/10"><div className="mx-auto flex max-w-7xl items-center justify-between px-5 py-4 lg:px-8"><button onClick={() => setScreen("dashboard")} className="flex items-center gap-3 text-left"><span className="grid size-9 place-items-center rounded-xl bg-[#b8f563] font-black text-[#12170b]">M</span><span className="font-semibold">Midnight <span className="text-white/45">Token Studio</span></span></button><div className="flex items-center gap-3"><span className="hidden rounded-full bg-white/7 px-3 py-1.5 text-xs text-white/55 sm:inline">{config.network} · {config.mode}</span>{session && <span className="hidden rounded-full bg-white/7 px-3 py-1.5 text-xs text-white/55 sm:inline">{session.dust.balance.toString()} tDUST</span>}<button onClick={() => { if (!wallet && wallets.length <= 1 && wallets[0]) { void connect(wallets[0].id); } else { setWalletMenuOpen(true); } }} className="rounded-full border border-[#b8f563]/60 px-4 py-2 text-sm font-medium text-[#d8ff9b] hover:bg-[#b8f563] hover:text-[#12170b]">{wallet ? `${session?.name ?? "Wallet"} · ${shorten(wallet)}` : "Connect wallet"}</button></div></div></header><div className="mx-auto grid max-w-7xl gap-8 px-5 py-8 lg:grid-cols-[210px_1fr] lg:px-8"><nav className="flex gap-2 overflow-auto text-sm lg:flex-col"><Nav label="Dashboard" active={screen === "dashboard"} onClick={() => setScreen("dashboard")} /><Nav label="Create token" active={screen === "token"} onClick={() => setScreen("token")} /><Nav label="Send tokens" active={screen === "send"} disabled={!selected} onClick={() => setScreen("send")} /><Nav label="Bulk distribution" active={screen === "bulk"} disabled={!selected} onClick={() => setScreen("bulk")} /><Nav label="Claim campaigns" active={screen === "campaign"} disabled={!selected} onClick={() => setScreen("campaign")} /></nav><section className="min-w-0">{notice && !busy && <Notice text={notice} onClose={() => setNotice(null)} />}{busy && notice && <div className="fixed inset-x-0 bottom-6 z-50 flex justify-center px-4" role="status"><div className="flex max-w-lg items-start gap-3 rounded-xl border border-[#b8f563]/30 bg-[#10140b]/95 px-4 py-3 text-sm text-[#d8ff9b] shadow-2xl backdrop-blur"><span className="mt-0.5 size-3 shrink-0 animate-spin rounded-full border-2 border-[#b8f563]/30 border-t-[#b8f563]" /><span>{notice}</span></div></div>}{screen === "dashboard" && <Dashboard data={data} config={config} onCreate={() => setScreen("token")} onToken={(id, action) => { setSelectedTokenId(id); setScreen(action); }} />}{screen === "token" && <TokenForm onCancel={() => setScreen("dashboard")} onSubmit={createToken} />}{screen === "send" && selected && <SendForm token={selected} tokens={data.tokens} onToken={setSelectedTokenId} onCancel={() => setScreen("dashboard")} onSubmit={send} onMax={() => fetchTreasuryMax(selected.id)} connectedAddress={session?.address} />}{screen === "bulk" && selected && <BulkForm token={selected} tokens={data.tokens} onToken={setSelectedTokenId} onCancel={() => setScreen("dashboard")} onSubmit={(rows) => { appendActivity(`Prepared ${rows.length} ${selected.symbol} distribution entries.`); setNotice("Batch plan saved in activity. Live mode will submit wallet-approved batches."); setScreen("dashboard"); }} />}{screen === "campaign" && selected && <CampaignForm token={selected} tokens={data.tokens} onCancel={() => setScreen("dashboard")} onSubmit={createCampaign} />}</section></div>{walletMenuOpen && <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-5" onClick={() => setWalletMenuOpen(false)}><div className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#15151b] p-5" onClick={(event) => event.stopPropagation()}><div className="flex items-center justify-between"><h2 className="text-lg font-semibold">Choose a wallet</h2><button onClick={() => setWalletMenuOpen(false)} aria-label="Close wallet picker">×</button></div><div className="mt-4 space-y-2">{wallets.length === 0 ? <p className="text-sm text-white/50">No Midnight wallet detected. Install Lace or 1AM and reload.</p> : wallets.map((candidate) => <button key={candidate.id} onClick={() => { setWalletMenuOpen(false); void connect(candidate.id); }} className="flex w-full items-center justify-between rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-left text-sm hover:border-[#b8f563]/50"><span>{candidate.name}</span><span className="text-xs text-white/40">{candidate.id}</span></button>)}</div><p className="mt-4 text-xs text-white/40">Approve the connection in the wallet you pick.</p></div></div>}</main>;
}

function debitBalance(balance: string, amount: string): string {
  try {
    const next = BigInt(balance.replace(/[^0-9]/g, "") || "0") - BigInt(amount.replace(/[^0-9]/g, "") || "0");
    return (next < BigInt(0) ? BigInt(0) : next).toString();
  } catch {
    return balance;
  }
}

function errorText(error: unknown): string {
  if (!(error instanceof Error)) return "Unknown error.";
  const cause = error.cause;
  return cause ? `${error.message} (${cause instanceof Error ? cause.message : String(cause)})` : error.message;
}

function Nav({ label, active, disabled, onClick }: { label: string; active: boolean; disabled?: boolean; onClick: () => void }) { return <button disabled={disabled} onClick={onClick} className={`shrink-0 rounded-lg px-3 py-2.5 text-left disabled:cursor-not-allowed disabled:opacity-30 ${active ? "bg-white/10 font-medium" : "text-white/55 hover:bg-white/5 hover:text-white"}`}>{label}</button>; }
function Notice({ text, onClose }: { text: string; onClose: () => void }) { return <div className="mb-6 flex items-start justify-between gap-4 rounded-xl border border-[#b8f563]/25 bg-[#b8f563]/10 px-4 py-3 text-sm text-[#d8ff9b]"><span>{text}</span><button onClick={onClose} aria-label="Dismiss notice">×</button></div>; }
function Dashboard({ data, config, onCreate, onToken }: { data: PersistedStudio; config: ReturnType<typeof getMidnightConfig>; onCreate: () => void; onToken: (id: string, screen: Screen) => void }) { return <><div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end"><div><p className="text-sm uppercase tracking-[.2em] text-[#b8f563]">Create. Distribute. Reward.</p><h1 className="mt-2 text-4xl font-semibold tracking-tight">Token MVP</h1><p className="mt-3 max-w-xl text-white/55">Create a token draft, validate distributions, and prepare reward campaigns. No private key enters this app.</p></div><button onClick={onCreate} className="rounded-xl bg-[#b8f563] px-5 py-3 text-sm font-bold text-[#12170b]">Create token →</button></div><div className="mt-8 grid gap-4 sm:grid-cols-3"><Metric label="Network" value={config.network} note={config.mode === "demo" ? "Safe demo mode" : "Wallet mode"} /><Metric label="Tokens" value={String(data.tokens.length)} note="Created in this browser" /><Metric label="Campaigns" value={String(data.campaigns.length)} note="Ready for vault deployment" /></div><section className="mt-10"><h2 className="text-xl font-semibold">My tokens</h2>{data.tokens.length === 0 ? <Empty title="Create your first token" text="Token data stays in this browser until wallet mode is configured." action="Create token" onClick={onCreate} /> : <div className="mt-4 grid gap-4 xl:grid-cols-2">{data.tokens.map((token) => <article key={token.id} className="rounded-2xl border border-white/10 bg-[#121218] p-5"><div className="flex justify-between"><div><p className="font-semibold">{token.symbol}</p><p className="text-sm text-white/45">{token.name}</p></div><span className="rounded-full bg-white/8 px-2.5 py-1 text-xs text-white/55">{token.decimals} decimals</span></div><div className="mt-6 grid grid-cols-2 border-t border-white/8 pt-4 text-sm"><div><p className="text-white/40">Supply</p><p className="mt-1 font-medium">{token.totalSupply}</p></div><div><p className="text-white/40">Locked</p><p className="mt-1 font-medium">{token.locked}</p></div></div><div className="mt-5 flex flex-wrap gap-2"><SmallButton onClick={() => onToken(token.id, "send")}>Send</SmallButton><SmallButton onClick={() => onToken(token.id, "bulk")}>Bulk send</SmallButton><SmallButton primary onClick={() => onToken(token.id, "campaign")}>Campaign</SmallButton></div></article>)}</div>}</section><section className="mt-10"><h2 className="text-xl font-semibold">Claim campaigns</h2>{data.campaigns.length === 0 ? <Empty title="No campaign yet" text="A campaign vault will hold your deposited token balance and control who can claim." /> : <div className="mt-4 overflow-hidden rounded-2xl border border-white/10 bg-[#121218]">{data.campaigns.map((campaign) => <div key={campaign.id} className="flex flex-col gap-3 border-b border-white/8 p-5 last:border-0 sm:flex-row sm:items-center sm:justify-between"><div><p className="font-medium">{campaign.name}</p><p className="mt-1 text-sm text-white/45">{campaign.reward} {campaign.token} · {campaign.claimCount}/{campaign.maxClaims} claims · {campaign.eligibility}</p></div><a href={`/claim/${campaign.id}?name=${encodeURIComponent(campaign.name)}&symbol=${encodeURIComponent(campaign.token)}&reward=${encodeURIComponent(campaign.reward)}&max=${campaign.maxClaims}${campaign.deposit ? `&deposit=${encodeURIComponent(campaign.deposit)}` : ""}`} className="rounded-lg border border-white/15 px-3 py-2 text-center text-sm hover:border-[#b8f563]">Claim page</a></div>)}</div>}</section>{data.activity.length > 0 && <section className="mt-10"><h2 className="text-xl font-semibold">Activity</h2><div className="mt-4 rounded-2xl border border-white/10 bg-[#121218]">{data.activity.map((event) => <div className="border-b border-white/8 px-5 py-3 text-sm last:border-0" key={event.id}><p>{event.text}</p><p className="mt-1 text-xs text-white/35">{new Date(event.at).toLocaleString()}</p></div>)}</div></section>}</>; }
function Metric({ label, value, note }: { label: string; value: string; note: string }) { return <div className="rounded-2xl border border-white/10 bg-[#121218] p-5"><p className="text-sm text-white/50">{label}</p><p className="mt-2 text-3xl font-semibold capitalize">{value}</p><p className="mt-2 text-xs text-white/35">{note}</p></div>; }
function Empty({ title, text, action, onClick }: { title: string; text: string; action?: string; onClick?: () => void }) { return <div className="mt-4 rounded-2xl border border-dashed border-white/15 p-6"><p className="font-medium">{title}</p><p className="mt-2 text-sm leading-6 text-white/50">{text}</p>{action && <button onClick={onClick} className="mt-4 rounded-lg bg-white/8 px-3 py-2 text-sm">{action}</button>}</div>; }
function SmallButton({ children, primary, onClick }: { children: React.ReactNode; primary?: boolean; onClick: () => void }) { return <button onClick={onClick} className={`rounded-lg px-3 py-2 text-xs font-semibold ${primary ? "bg-[#b8f563] text-[#12170b]" : "bg-white/8"}`}>{children}</button>; }
function TokenForm({ onCancel, onSubmit }: { onCancel: () => void; onSubmit: (values: { name: string; symbol: string; supply: string; decimals: number }) => void }) { return <form onSubmit={(event) => { event.preventDefault(); const form = new FormData(event.currentTarget); onSubmit({ name: String(form.get("name")), symbol: String(form.get("symbol")).toUpperCase(), supply: String(form.get("supply")), decimals: Number(form.get("decimals")) }); }} className="max-w-2xl"><Title title="Create a token" text="The first live wallet transaction will deploy the token contract and mint this supply to the creator wallet." /><div className="mt-7 grid gap-4 sm:grid-cols-2"><Label label="Name"><input className={input} required name="name" placeholder="Fluff Token" /></Label><Label label="Symbol"><input className={input} required name="symbol" maxLength={10} pattern="[A-Za-z0-9]+" placeholder="FLUFF" /></Label><Label label="Total supply"><input className={input} required name="supply" inputMode="decimal" pattern="[0-9.,]+" placeholder="10000000" /></Label><Label label="Decimals"><select className={input} name="decimals" defaultValue="6"><option value="0">0</option><option value="6">6</option><option value="8">8</option><option value="18">18</option></select></Label></div><Actions onCancel={onCancel} submit="Create draft" /></form>; }
function SendForm({ token, tokens, onToken, onCancel, onSubmit, onMax, connectedAddress }: { token: StudioToken; tokens: StudioToken[]; onToken: (value: string) => void; onCancel: () => void; onSubmit: (recipient: string, amount: string) => void; onMax: () => Promise<string | null>; connectedAddress?: string }) {
  const [amount, setAmount] = useState("");
  const [recipient, setRecipient] = useState("");
  const [maxBusy, setMaxBusy] = useState(false);
  const [maxError, setMaxError] = useState<string | null>(null);
  const fillMax = async () => {
    setMaxBusy(true);
    setMaxError(null);
    try {
      const value = await onMax();
      if (value) setAmount(value);
      else setMaxError("No treasury balance found for this token.");
    } catch (error) {
      setMaxError(error instanceof Error ? error.message : "Could not read the treasury balance.");
    } finally {
      setMaxBusy(false);
    }
  };
  return <form onSubmit={(event) => { event.preventDefault(); const form = new FormData(event.currentTarget); onSubmit(String(form.get("recipient")), String(form.get("amount"))); }} className="max-w-2xl"><Title title="Send tokens" text="In wallet mode this becomes a signed token-contract transfer." /><Label label="Token"><select value={token.id} onChange={(event) => onToken(event.target.value)} className={input}>{tokens.map((item) => <option key={item.id} value={item.id}>{item.symbol}</option>)}</select></Label><Label label="Recipient address"><div className="flex gap-2"><input className={input} required name="recipient" minLength={8} placeholder="mn_addr_preview1…" value={recipient} onChange={(event) => setRecipient(event.target.value)} />{connectedAddress && <button type="button" onClick={() => setRecipient(connectedAddress)} className="mt-1 shrink-0 self-start rounded-xl border border-white/15 px-3 py-2.5 text-xs text-white/70 hover:border-[#b8f563]/50">My address</button>}</div></Label><Label label={`Amount · treasury ${token.balance} ${token.symbol}`}><div className="flex gap-2"><input className={input} required name="amount" inputMode="decimal" pattern="[0-9.,]+" placeholder="5000" value={amount} onChange={(event) => setAmount(event.target.value)} /><button type="button" onClick={fillMax} disabled={maxBusy} className="mt-1 shrink-0 self-start rounded-xl border border-[#b8f563]/40 px-3 py-2.5 text-xs font-medium text-[#d8ff9b] disabled:opacity-40">{maxBusy ? "…" : "Max"}</button></div>{maxError && <span className="mt-1 block text-xs text-red-300">{maxError}</span>}</Label><Actions onCancel={onCancel} submit="Prepare transfer" /></form>;
}
function BulkForm({ token, tokens, onToken, onCancel, onSubmit }: { token: StudioToken; tokens: StudioToken[]; onToken: (value: string) => void; onCancel: () => void; onSubmit: (rows: BatchRow[]) => void }) { const [rows, setRows] = useState<BatchRow[]>([]); const invalid = rows.filter((row) => !row.address.startsWith("mn_addr_") || !Number(row.amount) || Number(row.amount) <= 0).length; const total = useMemo(() => rows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0), [rows]); const readCsv = (event: ChangeEvent<HTMLInputElement>) => { const file = event.target.files?.[0]; if (!file) return; const reader = new FileReader(); reader.onload = () => { const lines = String(reader.result).trim().split(/\r?\n/); setRows(lines.slice(1).map((line) => { const [address = "", amount = ""] = line.split(","); return { address: address.trim(), amount: amount.trim() }; })); }; reader.readAsText(file); }; return <form onSubmit={(event) => { event.preventDefault(); if (!invalid && rows.length) onSubmit(rows); }} className="max-w-2xl"><Title title="Bulk distribution" text="Upload address,amount. The live adapter will split this plan into wallet-approved, idempotent batches." /><Label label="Token"><select value={token.id} onChange={(event) => onToken(event.target.value)} className={input}>{tokens.map((item) => <option key={item.id} value={item.id}>{item.symbol}</option>)}</select></Label><label className="mt-5 block rounded-2xl border border-dashed border-white/20 p-8 text-center text-sm text-white/55"><input type="file" accept=".csv,text/csv" onChange={readCsv} className="sr-only" /><span className="font-medium text-white">Choose CSV file</span><span className="mt-1 block">Header required: address,amount</span></label>{rows.length > 0 && <div className="mt-5 rounded-xl border border-white/10 bg-white/5 p-4 text-sm"><p>{rows.length} recipients · {total.toLocaleString()} {token.symbol}</p><p className={`mt-2 ${invalid ? "text-red-300" : "text-[#b8f563]"}`}>{invalid ? `${invalid} invalid rows` : "All addresses and amounts pass local validation."}</p></div>}<Actions onCancel={onCancel} submit="Prepare batch" disabled={!rows.length || Boolean(invalid)} /></form>; }
function CampaignForm({ token, tokens, onCancel, onSubmit }: { token: StudioToken; tokens: StudioToken[]; onCancel: () => void; onSubmit: (campaign: Omit<Campaign, "id" | "claimCount">) => void }) { const [eligibility, setEligibility] = useState<EligibilityMode>("open"); return <form onSubmit={(event) => { event.preventDefault(); const form = new FormData(event.currentTarget); onSubmit({ name: String(form.get("name")), token: tokens.find((item) => item.id === String(form.get("token")))?.symbol ?? token.symbol, tokenId: String(form.get("token")), reward: String(form.get("reward")), maxClaims: Number(form.get("maxClaims")), deposit: String(form.get("deposit")), startsAt: String(form.get("startsAt")), endsAt: String(form.get("endsAt")), eligibility, minimumNight: String(form.get("minimumNight")) || undefined, holdingDays: Number(form.get("holdingDays")) || undefined }); }} className="max-w-2xl"><Title title="Create claim campaign" text="The live campaign contract will enforce timing, allocation, one claim per identity, and creator-only withdrawals." /><div className="mt-7 grid gap-4 sm:grid-cols-2"><Label label="Campaign name"><input className={input} required name="name" placeholder="FLUFF Community Drop" /></Label><Label label="Token"><select name="token" defaultValue={token.id} className={input}>{tokens.map((item) => <option key={item.id} value={item.id}>{item.symbol}</option>)}</select></Label><Label label="Reward per claim"><input className={input} required name="reward" inputMode="decimal" placeholder="1000" /></Label><Label label="Maximum claims"><input className={input} required name="maxClaims" type="number" min="1" placeholder="1000" /></Label><Label label="Deposit (tokens)"><input className={input} required name="deposit" inputMode="decimal" placeholder="10000" /></Label><Label label="Starts"><input className={input} required name="startsAt" type="datetime-local" /></Label><Label label="Ends"><input className={input} required name="endsAt" type="datetime-local" /></Label></div><p className="mt-4 text-xs text-white/40">V1 supports open campaigns only. The creator deposits the reward pool into the campaign.</p><fieldset className="mt-6 rounded-2xl border border-white/10 p-4"><legend className="px-2 text-sm font-medium">Eligibility</legend>{(["open", "whitelist", "night"] as EligibilityMode[]).map((mode) => <label key={mode} className="mr-5 inline-flex items-center gap-2 text-sm"><input type="radio" checked={eligibility === mode} onChange={() => setEligibility(mode)} />{mode === "night" ? "NIGHT holder" : mode}</label>)}{eligibility === "whitelist" && <p className="mt-4 text-sm text-white/50">Whitelist CSV storage and Merkle/contract proof ingestion is part of the vault deployment adapter.</p>}{eligibility === "night" && <div className="mt-4 grid gap-4 sm:grid-cols-2"><Label label="Minimum NIGHT"><input className={input} name="minimumNight" inputMode="decimal" placeholder="5000" /></Label><Label label="Holding duration"><select className={input} name="holdingDays" defaultValue="0"><option value="0">At claim time</option><option value="7">7 days</option><option value="30">30 days</option><option value="90">90 days</option></select></Label></div>}</fieldset><Actions onCancel={onCancel} submit="Create campaign draft" /></form>; }
function Title({ title, text }: { title: string; text: string }) { return <div><p className="text-sm uppercase tracking-[.2em] text-[#b8f563]">MVP · {getMidnightConfig().network}</p><h1 className="mt-2 text-3xl font-semibold">{title}</h1><p className="mt-3 max-w-xl text-sm leading-6 text-white/55">{text}</p></div>; }
function Label({ label, children }: { label: string; children: React.ReactNode }) { return <label className="mt-5 block text-sm text-white/70">{label}{children}</label>; }
function Actions({ onCancel, submit, disabled }: { onCancel: () => void; submit: string; disabled?: boolean }) { return <div className="mt-7 flex gap-3"><button type="button" onClick={onCancel} className="rounded-xl border border-white/15 px-4 py-2.5 text-sm">Cancel</button><button disabled={disabled} className="rounded-xl bg-[#b8f563] px-4 py-2.5 text-sm font-bold text-[#12170b] disabled:cursor-not-allowed disabled:opacity-40">{submit}</button></div>; }
function shorten(value: string) { return `${value.slice(0, 11)}…${value.slice(-5)}`; }
