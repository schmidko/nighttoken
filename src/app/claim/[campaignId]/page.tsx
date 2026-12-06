"use client";

import Link from "next/link";
import { use, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { connectWallet, WALLET_SESSION_KEY, type WalletSession } from "@/lib/midnight-wallet";

type CampaignView = {
  name: string;
  symbol: string;
  reward: string;
  maxClaims: number;
  deposit: string;
  startsAt?: string;
  endsAt?: string;
};

const MVP_STORAGE_KEY = "midnight-token-studio:mvp:v1";

function errorText(error: unknown): string {
  if (!(error instanceof Error)) return "Unknown error.";
  const cause = error.cause;
  return cause ? `${error.message} (${cause instanceof Error ? cause.message : String(cause)})` : error.message;
}

export default function ClaimPage({ params }: PageProps<"/claim/[campaignId]">) {
  const { campaignId } = use(params);
  const search = useSearchParams();
  const isOnChain = /^[0-9a-f]{64}$/i.test(campaignId);
  const [campaign, setCampaign] = useState<CampaignView | null>(null);
  const [session, setSession] = useState<WalletSession | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [treasury, setTreasury] = useState<string | null>(null);
  const [now, setNow] = useState(0);

  useEffect(() => {
    let stored: { name?: string; token?: string; reward?: string; maxClaims?: number; deposit?: string; startsAt?: string; endsAt?: string } | undefined;
    try {
      const raw = window.localStorage.getItem(MVP_STORAGE_KEY);
      const data = raw ? (JSON.parse(raw) as { campaigns?: Array<Record<string, unknown>> }) : null;
      stored = data?.campaigns?.find(
        (entry) => entry.contractAddress === campaignId || entry.id === campaignId,
      ) as typeof stored;
    } catch {
      stored = undefined;
    }

    const startParam = search.get("start");
    const endParam = search.get("end");
    const timer = window.setTimeout(() => {
      setCampaign({
        name: search.get("name") ?? stored?.name ?? "Claim campaign",
        symbol: search.get("symbol") ?? stored?.token ?? "TOKEN",
        reward: search.get("reward") ?? stored?.reward ?? "0",
        maxClaims: Number(search.get("max") ?? stored?.maxClaims ?? 0),
        deposit: search.get("deposit") ?? stored?.deposit ?? "0",
        startsAt: stored?.startsAt ?? (startParam ? new Date(Number(startParam) * 1000).toISOString() : undefined),
        endsAt: stored?.endsAt ?? (endParam ? new Date(Number(endParam) * 1000).toISOString() : undefined),
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [campaignId, search]);

  useEffect(() => {
    let active = true;
    import("@/lib/midnight-token")
      .then(({ getTreasuryBalance }) => getTreasuryBalance(campaignId))
      .then((result) => {
        if (active) setTreasury(result?.balance.toString() ?? "0");
      })
      .catch(() => {
        if (active) setTreasury(null);
      });
    return () => {
      active = false;
    };
  }, [campaignId]);

  useEffect(() => {
    const update = () => setNow(Date.now());
    const initial = window.setTimeout(update, 0);
    const timer = window.setInterval(update, 30_000);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    let active = true;
    try {
      const saved = JSON.parse(window.localStorage.getItem(WALLET_SESSION_KEY) ?? "null") as { walletId?: string } | null;
      if (saved?.walletId) {
        connectWallet("preview", saved.walletId)
          .then((connected) => {
            if (active) setSession(connected);
          })
          .catch(() => undefined);
      }
    } catch {
      // ignore a malformed stored session
    }
    return () => {
      active = false;
    };
  }, []);

  const connect = async () => {
    setConnecting(true);
    setNotice(null);
    try {
      const connected = await connectWallet("preview");
      setSession(connected);
      window.localStorage.setItem(WALLET_SESSION_KEY, JSON.stringify({ walletId: connected.id, networkId: connected.networkId }));
      setNotice(`${connected.name} connected on ${connected.networkId}.`);
    } catch (error) {
      setNotice(errorText(error));
    } finally {
      setConnecting(false);
    }
  };

  const claim = async () => {
    if (!session) return;
    setClaiming(true);
    setNotice("Confirm the claim in your wallet; the app then waits for block inclusion.");
    try {
      const { claimCampaignWithWallet, getTreasuryBalance } = await import("@/lib/midnight-token");
      const result = await claimCampaignWithWallet(session, campaignId, setNotice);
      const next = await getTreasuryBalance(campaignId);
      setTreasury(next?.balance.toString() ?? "0");
      setNotice(`Claim confirmed (${result.transactionId}).`);
    } catch (error) {
      console.error("Claim failed", error);
      setNotice(errorText(error));
    } finally {
      setClaiming(false);
    }
  };

  const status = useMemo(() => {
    if (!campaign || !now) return "ACTIVE";
    const start = campaign.startsAt ? new Date(campaign.startsAt).getTime() : 0;
    const end = campaign.endsAt ? new Date(campaign.endsAt).getTime() : 0;
    if (start && now < start) return "UPCOMING";
    if (end && now > end) return "ENDED";
    return "ACTIVE";
  }, [campaign, now]);

  const rewardLabel = campaign ? `${campaign.reward} ${campaign.symbol}` : "…";
  const remaining = treasury ?? campaign?.deposit ?? "…";
  const claimable = status === "ACTIVE" && !claiming && isOnChain;

  return (
    <main className="grid min-h-screen place-items-center bg-[#09090d] px-5 text-[#f7f4ed]">
      <section className="w-full max-w-lg rounded-3xl border border-white/10 bg-[#121218] p-7 shadow-2xl sm:p-10">
        <Link href="/" className="text-sm text-white/50 hover:text-white">
          ← Midnight Token Studio
        </Link>
        <div className="mt-10">
          <span className="rounded-full bg-[#b8f563]/15 px-3 py-1 text-xs font-bold tracking-wider text-[#d8ff9b]">
            {status} CAMPAIGN
          </span>
          <h1 className="mt-5 text-3xl font-semibold tracking-tight">{campaign?.name ?? "Claim campaign"}</h1>
          <p className="mt-2 text-white/50">A community reward campaign on Midnight.</p>
        </div>
        <div className="mt-8 grid grid-cols-2 gap-px overflow-hidden rounded-2xl bg-white/10">
          <div className="bg-[#121218] p-4">
            <p className="text-xs uppercase tracking-wider text-white/40">Reward</p>
            <p className="mt-2 font-semibold">{rewardLabel}</p>
          </div>
          <div className="bg-[#121218] p-4">
            <p className="text-xs uppercase tracking-wider text-white/40">Remaining</p>
            <p className="mt-2 font-semibold">{remaining} {campaign?.symbol}</p>
          </div>
        </div>
        <div className="mt-7 rounded-xl border border-white/10 p-4 text-sm">
          <p className="font-medium">Requirements</p>
          <p className="mt-2 text-white/55">Open campaign: one claim per wallet address. The contract enforces the time window and the maximum number of claims.</p>
        </div>
        {!isOnChain && (
          <p className="mt-4 text-xs text-amber-300">This is a demo campaign draft. Deploy it in wallet mode to make claims on-chain.</p>
        )}
        {notice && (
          <div className="mt-5 rounded-xl border border-[#b8f563]/25 bg-[#b8f563]/10 px-4 py-3 text-sm text-[#d8ff9b]">
            {notice}
          </div>
        )}
        {session ? (
          <div className="mt-6">
            <div className="mb-4 flex items-center gap-2 text-sm text-[#b8f563]">
              <span>✓</span> {session.name} connected
            </div>
            <button
              onClick={claim}
              disabled={!claimable}
              className="w-full rounded-xl bg-[#b8f563] py-3 text-sm font-bold text-[#12170b] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {claiming ? "Waiting for confirmation…" : `Claim ${rewardLabel}`}
            </button>
          </div>
        ) : (
          <button
            onClick={connect}
            disabled={connecting}
            className="mt-6 w-full rounded-xl bg-[#b8f563] py-3 text-sm font-bold text-[#12170b] disabled:opacity-60"
          >
            {connecting ? "Connecting…" : "Connect wallet to claim"}
          </button>
        )}
        <p className="mt-5 break-all text-center text-xs text-white/35">
          Campaign: {campaignId}. You approve every transaction in your wallet.
        </p>
      </section>
    </main>
  );
}
